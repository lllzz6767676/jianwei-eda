"""Place labelled electrical hotspots on two registered crops of Arduino's UNO R3 PDF."""
import argparse
from base64 import b64encode
from hashlib import sha256
from pathlib import Path
from xml.etree import ElementTree as ET

import pymupdf


PDF_SHA256 = '2c1041200352485393108e03c5117a07d4ea03954654485526c2c56cd01f7a42'
CROPS = [
    {
        'title': 'ON 电源指示',
        'clip': (821, 294, 926, 379),
        'origin': (120, 28),
        'scale': 1.45,
        'parts': [
            ('ON', 'ON', (871, 312, 896, 341)),
            ('RN4', 'RN4D', (839, 320, 865, 339.25)),
            ('RN4', 'RN4C', (839, 339.25, 865, 357)),
        ],
        'nets': [
            ('+5V', (838.7, 328.9, 838.7, 314.5)),
            ('N$3', (867.5, 343.3, 867.5, 357.7)),
            ('GND', (903.5, 328.9, 896.3, 328.9)),
        ],
    },
    {
        'title': 'USB 串口和 RX / TX 指示',
        'clip': (482, 590, 848, 724),
        'origin': (13, 183),
        'scale': 1,
        'parts': [
            ('TX', 'TX', (555, 614, 579, 640)),
            ('RX', 'RX', (555, 646, 579, 679)),
            ('RN2', 'RN2C', (590, 613, 625, 627)),
            ('RN2', 'RN2B', (590, 647, 625, 667)),
            ('RN4', 'RN4B', (735, 669, 768, 684)),
            ('RN4', 'RN4A', (735, 684, 768, 701)),
        ],
        'nets': [
            ('RXLED', (550.8, 609.6, 493.2, 609.6)),
            ('TXLED', (557.9, 624, 557.9, 602.4)),
            ('M8RXD', (665.9, 681.6, 737.9, 681.6)),
            ('M8TXD', (737.9, 696, 687.5, 696)),
            ('IO0', (838.7, 652.8, 795.5, 652.8)),
            ('IO1', (795.5, 645.6, 845.9, 645.6)),
        ],
    },
]


def fmt(value):
    return f'{value:g}'


def render_crop(svg, page, section, drawn_lines):
    clip = pymupdf.Rect(*section['clip'])
    if not page.rect.contains(clip):
        raise ValueError('Schematic crop lies outside the original PDF')
    ox, oy = section['origin']
    scale = section['scale']

    def x(value):
        return fmt(ox + (value - clip.x0) * scale)

    def y(value):
        return fmt(oy + (value - clip.y0) * scale)

    ET.SubElement(svg, 'text', {
        'x': '13', 'y': fmt(oy - 9), 'font-size': '13', 'font-weight': '600',
        'fill': '#205b4c', 'font-family': 'Microsoft YaHei, sans-serif',
    }).text = section['title']
    png = page.get_pixmap(matrix=pymupdf.Matrix(4, 4), clip=clip, alpha=False).tobytes('png')
    ET.SubElement(svg, 'image', {
        'x': fmt(ox), 'y': fmt(oy), 'width': fmt(clip.width * scale), 'height': fmt(clip.height * scale),
        'href': 'data:image/png;base64,' + b64encode(png).decode('ascii'),
    })
    for net, (x0, y0, x1, y1) in section['nets']:
        if (x0, y0, x1, y1) not in drawn_lines and (x1, y1, x0, y0) not in drawn_lines:
            raise ValueError(f'{net}: line is missing from the official artwork')
        ET.SubElement(svg, 'line', {
            'data-net': net, 'stroke': 'transparent', 'x1': x(x0), 'y1': y(y0), 'x2': x(x1), 'y2': y(y1),
        })
    words = page.get_text('words', clip=clip)
    for ref, glyph, bounds in section['parts']:
        part = pymupdf.Rect(*bounds)
        if not clip.contains(part) or not any(w[4].lstrip('0123456789') == glyph and part.intersects(pymupdf.Rect(*w[:4])) for w in words):
            raise ValueError(f'{glyph} hotspot does not cover its original label')
        ET.SubElement(svg, 'rect', {
            'data-component': ref, 'fill': 'transparent', 'x': x(part.x0), 'y': y(part.y0),
            'width': fmt(part.width * scale), 'height': fmt(part.height * scale),
        })


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pdf', type=Path)
    parser.add_argument('output', type=Path)
    options = parser.parse_args()
    raw = options.pdf.read_bytes()
    if sha256(raw).hexdigest() != PDF_SHA256:
        raise ValueError('Expected the pinned Arduino UNO Rev3 A000066 schematic')
    with pymupdf.open(stream=raw, filetype='pdf') as pdf:
        if len(pdf) != 2 or 'Creative Commons Attribution-ShareAlike 4.0' not in pdf[1].get_text():
            raise ValueError('Expected the original schematic followed by its licensing page')
        page = pdf[0]
        drawn_lines = {
            tuple(round(coordinate, 1) for point in item[1:] for coordinate in point)
            for drawing in page.get_drawings()
            if drawing['color'] and drawing['color'][0] == 0 and drawing['color'][1] > .3
            for item in drawing['items'] if item[0] == 'l'
        }
        svg = ET.Element('svg', {'xmlns': 'http://www.w3.org/2000/svg', 'viewBox': '0 0 392 322'})
        ET.SubElement(svg, 'rect', {'width': '392', 'height': '322', 'fill': '#ffffff'})
        ET.SubElement(svg, 'line', {'x1': '13', 'x2': '379', 'y1': '156', 'y2': '156', 'stroke': '#dce8e2'})
        for section in CROPS:
            render_crop(svg, page, section, drawn_lines)
    options.output.write_bytes(ET.tostring(svg, encoding='utf-8'))


if __name__ == '__main__':
    main()
