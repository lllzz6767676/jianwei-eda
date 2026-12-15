"""Check the public schematic files against immutable revisions. No EDA project is read."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import runpy
import urllib.parse
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / "examples/validation-v240"
CONVERT = runpy.run_path(str(ROOT / "scripts/field-boards.py"))["board_netlist"]


def verify(meta, base, cache, download):
    repo = meta["title"]
    revision = meta["commit"]
    schematic = meta["schematic"]
    if not (re.fullmatch(r"[A-Za-z0-9_-]+", repo) and re.fullmatch(r"[a-f0-9]{40}", revision)
            and schematic.endswith(".sch") and ".." not in schematic):
        raise ValueError("Unexpected source")
    path = urllib.parse.quote(schematic)
    link = f"https://github.com/sparkfun/{repo}/blob/{revision}/{path}"
    if meta["schematicUrl"] != link:
        raise ValueError("Source link mismatch " + repo)
    archive = cache / (repo + ".zip")
    if archive.exists():
        with zipfile.ZipFile(archive) as z:
            if z.comment != revision.encode():
                raise ValueError("Cached revision mismatch " + repo)
            entry, = [f for f in z.namelist() if f.endswith("/" + schematic)]
            raw = z.read(entry)
    elif download:
        url = f"https://raw.githubusercontent.com/sparkfun/{repo}/{revision}/{path}"
        with urllib.request.urlopen(url, timeout=45) as response:
            raw = response.read(12_000_000)
    else:
        raise FileNotFoundError(f"{archive} 未缓存。加 --download 按固定版本读取上游原图。")
    if hashlib.sha256(raw).hexdigest() != meta["sha256"]:
        raise ValueError("SHA-256 mismatch " + repo)
    data = CONVERT(raw, meta, "CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/")
    expected = base / meta.get("id", repo) / "original.netlist.json"
    if data != json.loads(expected.read_text(encoding="utf8")):
        raise ValueError("Netlist mismatch " + str(expected))
    print("OK", expected.parent.name, len(data["components"]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--download", action="store_true")
    args = parser.parse_args()
    for directory, name in [(BASE, "upstream"), (BASE / "holdout", "test-new")]:
        for source in json.loads((directory / "sources.json").read_text(encoding="utf8")):
            verify(source, directory, ROOT / "build/host/qa-v240" / name, args.download)
