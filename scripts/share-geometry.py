"""Build an SVG and aligned interaction geometry from the bundled sample files."""

import argparse
import json
import math
import runpy
from collections import defaultdict
from pathlib import Path
from zipfile import ZipFile

import pymupdf


HERE = Path(__file__).resolve().parent
EXTRACTOR = runpy.run_path(HERE / 'extract-sample.py')
PDF = HERE.parent / 'upstream/Fabrication/SCH_Schematic1_1_2025-12-13.pdf'
POINTS_PER_GRID_UNIT = 0.72  # 1/100 inch in the legacy EDA schematic.


def read_spans(page):
    # The full font boxes overlap neighboring texts spaced one grid line apart.
    pymupdf.TOOLS.set_small_glyph_heights(True)
    by_text = defaultdict(list)
    for block in page.get_text('dict')['blocks']:
        for line in block.get('lines', []):
            for span in line['spans']:
                if span['color'] in (0x000080, 0x0000FF):
                    by_text[span['text'].strip()].append(span['bbox'])
    return by_text


def outside_distance(bounds, point):
    left, top, right, bottom = bounds
    x, y = point
    return math.hypot(max(left - x, x - right, 0), max(top - y, y - bottom, 0))


def match_text(by_text, label, point, max_distance):
    candidates = by_text[label.strip()]
    rect = min(candidates, key=lambda bounds: outside_distance(bounds, point), default=None)
    if rect is None or outside_distance(rect, point) > max_distance:
        raise ValueError(f'Visible label {label!r} was not found near {point} in the source PDF')
    return rect


def rect(bounds):
    left, top, right, bottom = bounds
    return [round(value, 3) for value in (left, top, right - left, bottom - top)]


def part_bounds(row, library_rows, transform):
    _, _, part, x, y, angle, mirror, *_ = row
    if mirror:
        raise ValueError(f'Unexpected mirrored symbol {row[1]}')
    library_part, = (record for record in library_rows if record[0] == 'PART' and record[1] == part)
    x1, y1, x2, y2 = library_part[2]['BBOX']
    sine = math.sin(math.radians(angle))
    cosine = math.cos(math.radians(angle))
    corners = [
        transform(x + px * cosine - py * sine, y + px * sine + py * cosine)
        for px in (x1, x2)
        for py in (y1, y2)
    ]
    xs, ys = zip(*corners)
    return min(xs), min(ys), max(xs), max(ys)


def pdf_wire_paths(page):
    drawn = set()
    for drawing in page.get_drawings():
        color = drawing['color']
        if not color or color[0] != 0 or not 0.52 < color[1] < 0.54 or color[2] != 0:
            continue
        for item in drawing['items']:
            if item[0] == 'l':
                drawn.add(segment_key(tuple(item[1]) + tuple(item[2])))
    return drawn


def segment_key(segment):
    first = tuple(round(value, 2) for value in segment[:2])
    last = tuple(round(value, 2) for value in segment[2:])
    return tuple(sorted((first, last)))


def collect_geometry(page):
    wire_ids = {}
    sample = EXTRACTOR['read_schematic'](wire_ids)
    component_ids = {component['id'] for component in sample['components']}
    components = {key: {'rects': []} for key in sorted(component_ids)}
    nets = {net['id']: {'rects': [], 'segments': []} for net in sample['nets']}
    point_connections = defaultdict(list)
    by_text = read_spans(page)
    drawn = pdf_wire_paths(page)

    read = EXTRACTOR['records']
    with ZipFile(EXTRACTOR['PROJECT']) as archive:
        project = json.loads(archive.read('project.json'))
        sheet_path, = (name for name in archive.namelist() if name.endswith('.esch'))
        rows = read(archive, sheet_path)
        attributes = EXTRACTOR['collect_attributes'](rows)
        title_id, = (row[1] for row in rows if row[0] == 'COMPONENT'
                     and project['symbols'][attributes[row[1]]['Symbol']]['type'] == 20)
        width = round(page.rect.width, 2)
        height = round(page.rect.height, 2)
        sheet_width = float(attributes[title_id]['Width']) * POINTS_PER_GRID_UNIT
        sheet_height = float(attributes[title_id]['Height']) * POINTS_PER_GRID_UNIT
        margin_x = (width - sheet_width) / 2
        margin_y = (height - sheet_height) / 2

        def to_pdf(x, y):
            return margin_x + x * POINTS_PER_GRID_UNIT, height - margin_y - y * POINTS_PER_GRID_UNIT

        for row in rows:
            kind = row[0]
            if kind == 'COMPONENT':
                component_id = row[1]
                props = attributes[component_id]
                symbol_id = props['Symbol']
                symbol = project['symbols'][symbol_id]
                if component_id not in components and symbol['type'] != 18:
                    continue
                body = rect(part_bounds(row, read(archive, f'SYMBOL/{symbol_id}.esym'), to_pdf))
                component = components.get(component_id)
                if component:
                    component['rects'].insert(0, body)
                else:
                    name = props.get('Global Net Name') or project['devices'][props['Device']]['attributes'].get('Global Net Name')
                    net = nets.get(f'global:{name}')
                    if net:
                        net['rects'].append(body)
                        # Ground flags consist of a graphic only. The power flags print their names.
                        if name != 'GND':
                            net['rects'].append(rect(match_text(by_text, name, to_pdf(row[3], row[4]), 16)))
            elif kind == 'ATTR' and row[6] and row[4]:
                _, _, owner, key, value, _, _, x, y, *_ = row
                if key == 'Designator' and owner in components:
                    components[owner]['rects'].append(rect(match_text(by_text, value, to_pdf(x, y), 2)))
                elif key == 'NET' and owner in wire_ids:
                    nets[wire_ids[owner]]['rects'].append(rect(match_text(by_text, value, to_pdf(x, y), 2)))
            elif kind == 'WIRE' and row[1] in wire_ids:
                net_id = wire_ids[row[1]]
                output = nets[net_id]['segments']
                for x1, y1, x2, y2 in row[2]:
                    if (x1, y1) == (x2, y2):
                        point_connections[net_id].append(to_pdf(x1, y1))
                        continue
                    segment = to_pdf(x1, y1) + to_pdf(x2, y2)
                    if segment_key(segment) not in drawn:
                        raise ValueError(f'Wire {row[1]} at {segment} does not align with a line in the PDF')
                    output.append([round(value, 3) for value in segment])

    for component_id, hit in components.items():
        if len(hit['rects']) != 2:
            raise ValueError(f'Component {component_id} needs a body and a designator')
    for net_id, hit in nets.items():
        if not (hit['rects'] or hit['segments']):
            # Direct pin-to-pin contact has no drawn wire length.
            for x, y in point_connections[net_id]:
                hit['rects'].append(rect((x - 2, y - 2, x + 2, y + 2)))
        hit['rects'] = [list(bounds) for bounds in dict.fromkeys(map(tuple, hit['rects']))]
        if not (hit['rects'] or hit['segments']):
            raise ValueError(f'Network {net_id} has no clickable geometry')
    return {'width': width, 'height': height, 'components': components, 'nets': nets}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out-dir', type=Path, default=HERE.parent / 'build/share')
    out_dir = parser.parse_args().out_dir
    out_dir.mkdir(parents=True, exist_ok=True)
    with pymupdf.open(PDF) as document:
        if len(document) != 1 or document[0].rotation:
            raise ValueError('Expected the unrotated, single-page original schematic')
        page = document[0]
        geometry = collect_geometry(page)
        (out_dir / 'geometry.json').write_text(
            json.dumps(geometry, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8',
        )
        (out_dir / 'schematic.svg').write_text(page.get_svg_image(text_as_path=True), encoding='utf-8')
    print(f"Mapped {len(geometry['components'])} components and {len(geometry['nets'])} networks")


if __name__ == '__main__':
    main()
