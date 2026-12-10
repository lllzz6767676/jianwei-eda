"""Generate the browser/test fixture from the bundled Kurisu schematic and BOM."""

import hashlib
import json
import math
from collections import defaultdict
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
PROJECT = ROOT / 'upstream/Hardware/ProPrj_stm32_2025-12-13.epro'
BOM = ROOT / 'upstream/Fabrication/BOM_Board1_1_PCB1_1_2025-12-13.xlsx'
FIXTURE = ROOT / 'tests/fixtures/sample.json'
SPREADSHEET_NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}


def records(archive, path):
    return [json.loads(line) for line in archive.read(path).decode('utf-8').splitlines() if line]


def collect_attributes(rows):
    result = defaultdict(dict)
    for row in rows:
        if row[0] == 'ATTR':
            _, _, owner, key, value, *_ = row
            result[owner][key] = value
    return result


def read_bom():
    with ZipFile(BOM) as archive:
        strings = ElementTree.fromstring(archive.read('xl/sharedStrings.xml'))
        shared_strings = [''.join(item.itertext()) for item in strings]
        sheet = ElementTree.fromstring(archive.read('xl/worksheets/sheet1.xml'))
    rows = []
    for row in sheet.findall('m:sheetData/m:row', SPREADSHEET_NS):
        values = []
        for cell in row.findall('m:c', SPREADSHEET_NS):
            value = cell.findtext('m:v', '', SPREADSHEET_NS)
            if cell.get('t') == 's':
                value = shared_strings[int(value)]
            elif cell.get('t') == 'inlineStr':
                value = ''.join(cell.find('m:is', SPREADSHEET_NS).itertext())
            values.append(value)
        rows.append(values)
    headings, *body = rows
    bom = {}
    for values in body:
        entry = dict(zip(headings, values))
        if entry.get('Designator'):
            for ref in entry['Designator'].split(','):
                key = ref.strip()
                if key in bom:
                    raise ValueError(f'Duplicate BOM designator {key}')
                bom[key] = entry
    return bom


def xy(x, y):
    # The legacy archive stores rotated grid coordinates with floating-point noise.
    return round(x, 6), round(y, 6)


def lies_on(point, first, last):
    x, y = point
    x1, y1 = first
    x2, y2 = last
    return (
        min(x1, x2) <= x <= max(x1, x2)
        and min(y1, y2) <= y <= max(y1, y2)
        and abs((x2 - x1) * (y - y1) - (y2 - y1) * (x - x1)) < 1e-6
    )


def collect_pins(archive, row, props):
    _, component_id, part, x, y, angle, mirror, *_ = row
    if mirror:
        raise ValueError(f'Unexpected mirrored component {component_id}')
    symbol = records(archive, f"SYMBOL/{props['Symbol']}.esym")
    pin_attrs = collect_attributes(symbol)
    cosine = math.cos(math.radians(angle))
    sine = math.sin(math.radians(angle))
    current_part = None
    for element in symbol:
        if element[0] == 'PART':
            current_part = element[1]
        if element[0] == 'PIN' and current_part == part:
            _, pin_id, _, _, local_x, local_y, *_ = element
            point = xy(x + local_x * cosine - local_y * sine, y + local_x * sine + local_y * cosine)
            attrs = pin_attrs[pin_id]
            endpoint = {
                'componentId': component_id, 'pin': attrs['NUMBER'], 'pinName': attrs['NAME'],
            }
            yield component_id + pin_id, point, endpoint


def read_schematic(wire_net_ids=None):
    bom = read_bom()
    with ZipFile(PROJECT) as archive:
        project = json.loads(archive.read('project.json'))
        sheet_path, = (path for path in archive.namelist() if path.endswith('.esch'))
        _, schematic_id, _ = sheet_path.split('/')
        sheet, = project['schematics'][schematic_id]['sheets']
        sheet_id = sheet['uuid']
        rows = records(archive, sheet_path)
        attrs = collect_attributes(rows)
        components = []
        pins = []
        segments = []
        port_names = {}
        label_owners = {}
        for row in rows:
            if row[0] == 'WIRE':
                wire_id = row[1]
                segments.extend((wire_id, xy(*s[:2]), xy(*s[2:])) for s in row[2])
                label_owners[wire_id] = attrs[wire_id].get('NET') or ''
            elif row[0] == 'COMPONENT':
                component_id = row[1]
                props = attrs[component_id]
                device = project['devices'][props['Device']]
                symbol = project['symbols'][props['Symbol']]
                ref = props.get('Designator')
                if ref:
                    metadata = device['attributes'] | props
                    part_number = metadata['Supplier Part']
                    model = metadata.get('Manufacturer Part') or device['title']
                    bom_part = bom.pop(ref)
                    if (part_number, model) != (bom_part['Supplier Part'], bom_part['Manufacturer Part']):
                        raise ValueError(f'Project and BOM identifying data differ for {ref}')
                    component = {
                        'id': component_id, 'ref': ref, 'model': model, 'partNumber': part_number,
                        'sheetId': sheet_id,
                    }
                    if metadata.get('Value'):
                        component['value'] = metadata['Value']
                    descriptions = [metadata.get('Description', ''), symbol.get('desc', '')]
                    component['description'] = ' '.join(dict.fromkeys(filter(None, descriptions)))
                    components.append(component)
                    pins.extend(collect_pins(archive, row, props))
                elif symbol['type'] == 18:
                    name = props.get('Global Net Name') or device['attributes'].get('Global Net Name')
                    if name:
                        port_names[xy(row[3], row[4])] = name
        if bom:
            raise ValueError(f'BOM designators missing on the schematic: {list(bom)}')
        nets = connect_wires(segments, label_owners, port_names, pins, attrs, sheet_id, wire_net_ids)
        return {
            'source': {
                'projectSha256': hashlib.sha256(PROJECT.read_bytes()).hexdigest(),
                'bomSha256': hashlib.sha256(BOM.read_bytes()).hexdigest(),
                'editorVersion': project['config']['editorVersion'],
            },
            'components': components,
            'nets': nets,
        }


def connect_wires(segments, label_owners, port_names, pins, attrs, sheet_id, wire_net_ids=None):
    # Segment endpoints encode the wire junctions. Two crossing interiors stay separate.
    points = {point for _, first, last in segments for point in (first, last)}
    points.update(point for _, point, _ in pins)
    points.update(port_names)
    parent = {point: point for point in points}

    def root(point):
        while parent[point] != point:
            point = parent[point]
        return point

    def join(first, second):
        parent[root(second)] = root(first)

    for _, first, last in segments:
        for point in points:
            if lies_on(point, first, last):
                join(first, point)

    names = defaultdict(set)
    for wire_id, first, _ in segments:
        if label_owners[wire_id]:
            names[root(first)].add(label_owners[wire_id])
    for point, name in port_names.items():
        names[root(point)].add(name)

    local_ids = {}
    for wire_id, first, _ in segments:
        local_ids.setdefault(root(first), wire_id)
    for pin_id, point, _ in pins:
        local_ids.setdefault(root(point), pin_id)

    global_names = set(port_names.values())

    def identity(node):
        node_names = names[node]
        if len(node_names) > 1:
            raise ValueError(f'Conflicting names for one net at {node}: {sorted(node_names)}')
        name = next(iter(node_names), '')
        scope = 'global' if name in global_names else f'sheet:{sheet_id}'
        net_id = f'{scope}:{name or local_ids[node]}'
        return net_id, name, scope

    nets = {}
    for pin_id, point, endpoint in pins:
        if attrs[pin_id].get('NO_CONNECT') == 'yes':
            continue
        net_id, name, scope = identity(root(point))
        net = nets.setdefault(net_id, {
            'id': net_id, 'name': name, 'endpoints': [], 'scope': scope,
        })
        net['endpoints'].append(endpoint)
    connected = {net_id: net for net_id, net in nets.items() if net['name'] or len(net['endpoints']) > 1}
    if wire_net_ids is not None:
        for wire_id, first, _ in segments:
            net_id, _, _ = identity(root(first))
            if net_id in connected:
                wire_net_ids[wire_id] = net_id
    return list(connected.values())


if __name__ == '__main__':
    fixture = read_schematic()
    FIXTURE.parent.mkdir(parents=True, exist_ok=True)
    FIXTURE.write_text(json.dumps(fixture, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
    print(f"Extracted {len(fixture['components'])} components and {len(fixture['nets'])} nets")
