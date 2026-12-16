"""Turn the one verified non-XML EAGLE file into a regular conversion failure.
No network error or failed scoring decision is eligible for this treatment.
Run only for the original draw. Normal replays read the pinned input manifest.
"""
import hashlib
import runpy
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

root = Path(__file__).resolve().parents[1]
original = ET.fromstring
binary = '6ec2ffb5577ff8899ee35f2cb4a82c77f981ee72bfdf13f0083d1815d27bc941'

def read_xml(data, *args, **kwargs):
    try:
        return original(data, *args, **kwargs)
    except ET.ParseError as exc:
        if not isinstance(data, bytes) or hashlib.sha256(data).hexdigest() != binary:
            raise
        # draw-270 already advances to the next .sch on ValueError.
        raise ValueError('Binary file cannot be extracted as EAGLE XML') from exc

assert sys.argv[1:] == ['--draw']
ET.fromstring = read_xml
try:
    runpy.run_path(str(root / 'scripts/new-280.py'), run_name='__main__')
finally:
    ET.fromstring = original
