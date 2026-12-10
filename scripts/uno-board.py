"""Rebuild the UNO Rev3e netlist and compare schematic pads with Arduino's PCB."""

import argparse
from copy import deepcopy
from hashlib import sha256
from importlib.util import module_from_spec, spec_from_file_location
import json
import sys
from pathlib import Path
import xml.etree.ElementTree as ET
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
folder = root / 'examples' / 'uno-rev3'
spec = spec_from_file_location('field_boards', Path(__file__).with_name('field-boards.py'))
eagle = module_from_spec(spec)
sys.dont_write_bytecode = True
spec.loader.exec_module(eagle)
archive = folder / 'A000066-cad-files.zip'
schematic = 'A000066-cad-files/UNO-TH_Rev3e.sch'
board = 'A000066-cad-files/UNO-TH_Rev3e.brd'
url = 'https://docs.arduino.cc/static/6bb7a3ca51ebee82a252f60c0b418787/A000066-cad-files.zip'
license_url = 'https://creativecommons.org/licenses/by-sa/4.0/'


def derive():
    eagle.checked_bytes(archive, '532b306cb153846eafc0ca9fe991d7a4dfa0c52dcefafa2efeaebf4b845ec820')
    with ZipFile(archive) as design:
        sch, brd = design.read(schematic), design.read(board)
        if b'Attribution-ShareAlike 4.0' not in design.read('A000066-cad-files/License.txt'):
            raise ValueError('Missing Arduino hardware licence')
    netlist = eagle.board_netlist(sch, {'title': 'Arduino UNO Rev3 · A000066 / UNO-TH_Rev3e', 'author': 'Arduino',
        'schematicUrl': url, 'sha256': sha256(sch).hexdigest()}, 'CC BY-SA 4.0', license_url)
    pcb = {(pin.attrib['element'], pin.attrib['pad']): wire.attrib['name']
           for wire in ET.fromstring(brd).findall('./drawing/board/signals/signal') for pin in wire.findall('contactref')}
    pins = {(ref, pin['number']): pin['net'] for ref, part in netlist['components'].items()
            for pin in part['pinInfoMap'].values() if pin['net']}
    if any(pcb.get(key) != net for key, net in pins.items()):
        raise ValueError('Schematic and PCB disagree on a pin')
    extra = {key: net for key, net in pcb.items() if key not in pins}
    if extra != {('RESET', '5'): '5-GND'}:
        raise ValueError(f'Unexpected PCB-only pads: {extra}')
    netlist['source']['pcbSha256'] = sha256(brd).hexdigest()
    netlist['source']['matchedSchematicPads'] = len(pins)
    netlist['source']['pcbOnly'] = ['RESET.5 = 5-GND']
    return netlist


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--check', action='store_true')
    check = ap.parse_args().check
    netlist = derive()
    edited = deepcopy(netlist)
    endpoint = edited['components']['ON']['pinInfoMap']['C']
    if endpoint['net'] != 'GND' or 'IO0' not in {p['net'] for p in edited['components']['RN4']['pinInfoMap'].values()}:
        raise ValueError('The single-pad change no longer applies to this version')
    endpoint['net'] = 'IO0'
    for name, obj in [('original.netlist.json', netlist), ('rewired.netlist.json', edited)]:
        raw = (json.dumps(obj, ensure_ascii=False, indent=2) + '\n').encode('utf-8')
        if check:
            if raw != (folder / name).read_bytes():
                raise ValueError(f'{name} differs from the manufacturer data or the declared edit')
        else:
            (folder / name).write_bytes(raw)
    nets = {p['net'] for part in netlist['components'].values() for p in part['pinInfoMap'].values() if p['net']}
    print(f"{len(netlist['components'])} references, {len(nets)} nets, {netlist['source']['matchedSchematicPads']} schematic pads match the official PCB; one changed pin in the study copy.")


if __name__ == '__main__':
    main()
