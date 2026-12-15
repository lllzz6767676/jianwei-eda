"""Reproduce the field-board inputs from pinned, locally stored EAGLE schematics."""

import argparse
from base64 import b64encode
from copy import deepcopy
from hashlib import sha256
from html.parser import HTMLParser
import json
from pathlib import Path, PurePosixPath
import re
import xml.etree.ElementTree as ET


ROOT = Path(__file__).resolve().parents[1] / 'examples' / 'field-boards'


def unique(items, label):
    matches = list(items)
    if len(matches) != 1:
        raise ValueError(f'{label}: expected one match, found {len(matches)}')
    return matches[0]


class Description(HTMLParser):
    def __init__(self):
        super().__init__()
        self.content = []
        self.heading = []
        self.in_heading = False

    def handle_starttag(self, tag, _attrs):
        if tag in ('h1', 'h2', 'h3', 'h4', 'h5', 'h6'):
            self.in_heading = True

    def handle_endtag(self, tag):
        if tag in ('h1', 'h2', 'h3', 'h4', 'h5', 'h6'):
            self.in_heading = False

    def handle_data(self, data):
        self.content.append(data)
        if self.in_heading:
            self.heading.append(data)

    def short_text(self):
        return ' '.join(' '.join(self.heading or self.content).split())[:160]


def symbol_pins(library, deviceset):
    symbols = {item.attrib['name']: item for item in library.findall('./symbols/symbol')}
    return {
        (gate.attrib['name'], pin.attrib['name']): pin
        for gate in deviceset.findall('./gates/gate')
        for pin in symbols[gate.attrib['symbol']].findall('pin')
    }


def part_definition(part, libraries):
    name = part.attrib['name']
    library = unique(
        (entry for entry in libraries if entry.get('name') == part.get('library')
         and entry.get('urn', '') == part.get('library_urn', '')),
        f'{name} library',
    )
    deviceset = unique(
        (entry for entry in library.findall('./devicesets/deviceset') if entry.get('name') == part.get('deviceset')),
        f'{name} deviceset',
    )
    device = unique(
        (entry for entry in deviceset.findall('./devices/device') if entry.get('name') == part.get('device')),
        f'{name} device',
    )
    return deviceset, device, symbol_pins(library, deviceset)


def electrical_nets(schematic, *, flat_pages=False):
    sheets = schematic.findall('./sheets/sheet')
    if not flat_pages or not sheets:
        unique(sheets, 'EAGLE schematic sheet')
    # Flat EAGLE sheets share named nets. Module instances have their own
    # namespaces; never flatten them as if they were ordinary sheets.
    if flat_pages and (schematic.find('.//moduleinst') is not None or
                       schematic.find('.//portref') is not None):
        raise ValueError('Hierarchical EAGLE module needs a separate resolver')
    names = {}
    for net in schematic.findall('./sheets/sheet/nets/net'):
        for pinref in net.findall('./segment/pinref'):
            key = tuple(pinref.attrib[name] for name in ('part', 'gate', 'pin'))
            previous = names.setdefault(key, net.attrib['name'])
            if previous != net.attrib['name']:
                raise ValueError(f'{key} has conflicting electrical nets')
    return names


def part_record(part, deviceset, device, pins, electrical, connected):
    name = part.attrib['name']
    mapping = device.findall('./connects/connect')
    if not device.get('package') or not mapping:
        # EAGLE uses non-physical supply symbols to name nets. The named nets were kept above.
        if not all(pins[key].get('direction') == 'sup' for key in connected):
            raise ValueError(f'{name}: connected component has no package pad mapping')
        return None

    mapped = {(c.attrib['gate'], c.attrib['pin']) for c in mapping}
    if not connected <= mapped:
        raise ValueError(f'{name}: connected EAGLE pins have no pad {sorted(connected - mapped)}')
    device_name = deviceset.attrib['name']
    plain = Description()
    plain.feed(deviceset.findtext('description') or '')
    two_pin_led = re.match(r'^LED(?:[-_]|$)', device_name, re.IGNORECASE) and {key[1] for key in mapped} == {'A', 'C'}
    pads = {}
    for entry in mapping:
        gate, pin = entry.attrib['gate'], entry.attrib['pin']
        for pad in entry.attrib['pad'].split():
            row = {
                'name': 'K' if two_pin_led and pin == 'C' else pin,
                'number': pad,
                'net': electrical.get((name, gate, pin), ''),
                'eagleGate': gate,
                'eaglePin': pin,
                'eagleDirection': pins[(gate, pin)].get('direction', 'pas'),
            }
            if entry.get('route'):
                row['eagleRoute'] = entry.get('route')
            if pad in pads and pads[pad] != row:
                raise ValueError(f'{name}.{pad}: different EAGLE pins map to one pad')
            pads[pad] = row

    props = {
        'Designator': name,
        'DeviceName': device_name,
        'Value': part.get('value', ''),
        'Description': plain.short_text(),
        'FootprintName': device.attrib['package'],
        'EAGLE library': part.attrib['library'],
        'EAGLE device': device.attrib['name'],
    }
    if part.get('library_urn'):
        props['EAGLE library URN'] = part.attrib['library_urn']
    return {'props': props, 'pinInfoMap': pads}


def board_netlist(raw, source, license_id, license_url, *, flat_pages=False):
    schematic = ET.fromstring(raw).find('./drawing/schematic')
    if schematic is None:
        raise ValueError('EAGLE drawing has no schematic')
    libraries = schematic.findall('./libraries/library')
    electrical = electrical_nets(schematic, flat_pages=flat_pages)
    components = {}
    seen = set()
    for part in schematic.findall('./parts/part'):
        name = part.attrib['name']
        if name in seen:
            raise ValueError(f"Duplicated part {name}")
        seen.add(name)
        definitions = part_definition(part, libraries)
        connected = {(gate, pin) for ref, gate, pin in electrical if ref == name}
        record = part_record(part, *definitions, electrical, connected)
        if record is not None:
            components[name] = record
    if any(ref not in seen for ref, _, _ in electrical):
        raise ValueError('EAGLE pinref names an unknown part')

    return {
        'version': '2.0.0',
        'source': {
            'name': source['title'],
            'author': source['author'],
            **({'commit': source['commit']} if source.get('commit') else {}),
            'schematic': source.get('schematicUrl') or source['repository'] + '/blob/' + source['commit'] + '/' + source['schematic'],
            'sha256': source['sha256'],
            'license': license_id,
            'licenseUrl': license_url,
            'transformation': 'EAGLE schematic electrical connections converted to JLCEDA JSON shape',
        },
        'components': components,
    }


def rewritten(netlist, change):
    copy = deepcopy(netlist)
    pin = copy['components'][change['ref']]['pinInfoMap'][change['pin']]
    if pin['net'] != change['from'] or not any(
        item['net'] == change['to'] for part in netlist['components'].values() for item in part['pinInfoMap'].values()
    ):
        raise ValueError('Single-pin variant does not match the original electrical nets')
    pin['net'] = change['to']
    return copy


def checked_bytes(path, expected_sha256):
    raw = path.read_bytes()
    if sha256(raw).hexdigest() != expected_sha256:
        raise ValueError(f'{path.name}: SHA-256 differs from sources.json')
    return raw


def emit(path, content, check):
    raw = (json.dumps(content, ensure_ascii=False, indent=2) + '\n').encode('utf-8')
    if check:
        if not path.is_file() or path.read_bytes() != raw:
            raise ValueError(f'{path.relative_to(ROOT)}: differs from the EAGLE extraction')
    else:
        path.write_bytes(raw)


def render_artwork(directory, source, output):
    import pymupdf

    raw = checked_bytes(directory / source['file'], source['sha256'])
    crop = pymupdf.Rect(*source['clip'])
    with pymupdf.open(stream=raw, filetype='pdf') as pdf:
        if len(pdf) != 1 or not pdf[0].rect.contains(crop):
            raise ValueError('The original PDF does not match the configured page crop')
        page = pdf[0]
        labels = page.get_text('words', clip=crop)
        for ref, bounds in source['components'].items():
            box = pymupdf.Rect(*bounds)
            if not crop.contains(box) or not any(row[4] == ref and box.intersects(pymupdf.Rect(*row[:4])) for row in labels):
                raise ValueError(f'{ref} overlay does not contain its label in the original PDF')
        segments = [tuple(round(value, 2) for point in item[1:] for value in point)
                    for drawing in page.get_drawings() if drawing['color'] and drawing['color'][1] > .3 and drawing['color'][0] == 0
                    for item in drawing['items'] if item[0] == 'l']
        png = page.get_pixmap(matrix=pymupdf.Matrix(4, 4), clip=crop, alpha=False).tobytes('png')

    svg = ET.Element('svg', {'xmlns': 'http://www.w3.org/2000/svg', 'viewBox': f'0 0 {crop.width:g} {crop.height:g}'})
    ET.SubElement(svg, 'image', {
        'width': f'{crop.width:g}', 'height': f'{crop.height:g}',
        'href': 'data:image/png;base64,' + b64encode(png).decode('ascii'),
    })
    for net, lines in source['wires'].items():
        for x1, y1, x2, y2 in lines:
            if (x1, y1, x2, y2) not in segments and (x2, y2, x1, y1) not in segments:
                raise ValueError(f'{net} overlay does not match a line in the original PDF')
            ET.SubElement(svg, 'line', {
                'data-net': net, 'stroke': 'transparent',
                'x1': f'{x1 - crop.x0:g}', 'y1': f'{y1 - crop.y0:g}', 'x2': f'{x2 - crop.x0:g}', 'y2': f'{y2 - crop.y0:g}',
            })
    for ref, (left, top, right, bottom) in source['components'].items():
        ET.SubElement(svg, 'rect', {
            'data-component': ref, 'fill': 'transparent', 'x': f'{left - crop.x0:g}', 'y': f'{top - crop.y0:g}',
            'width': f'{right - left:g}', 'height': f'{bottom - top:g}',
        })
    output.write_bytes(ET.tostring(svg, encoding='utf-8'))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--check', action='store_true', help='validate the stored inputs without rewriting them')
    mode.add_argument('--artwork', type=Path, help='render the pinned Pro Micro manufacturer drawing section for the HTML demo')
    args = parser.parse_args()
    manifest = json.loads((ROOT / 'sources.json').read_text(encoding='utf-8'))
    if args.artwork:
        source = unique((board for board in manifest['boards'] if board.get('artwork')), 'demo artwork')
        render_artwork(ROOT / source['id'], source['artwork'], args.artwork)
        return
    for source in manifest['boards']:
        directory = ROOT / source['id']
        raw = checked_bytes(directory / PurePosixPath(source['schematic']).name, source['sha256'])
        checked_bytes(directory / 'LICENSE.upstream.md', manifest['upstreamLicenseSha256'])
        if source.get('artwork'):
            checked_bytes(directory / source['artwork']['file'], source['artwork']['sha256'])
        data = board_netlist(raw, source, manifest['hardwareLicense'], manifest['hardwareLicenseUrl'])
        emit(directory / 'original.netlist.json', data, args.check)
        if source.get('variant'):
            emit(directory / source['variant']['file'], rewritten(data, source['variant']), args.check)
        nets = {pin['net'] for part in data['components'].values() for pin in part['pinInfoMap'].values()} - {''}
        print(f"{source['id']}: {len(data['components'])} electrical components, {len(nets)} nets")


if __name__ == '__main__':
    main()
