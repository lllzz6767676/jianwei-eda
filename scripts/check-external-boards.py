"""Convert public test inputs in memory and check them without a model."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import runpy
import subprocess
import urllib.parse
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
convert = runpy.run_path(str(ROOT / "scripts/field-boards.py"))["board_netlist"]
parser = argparse.ArgumentParser()
parser.add_argument("--download", action="store_true")
parser.add_argument("--save", action="store_true")
parser.add_argument("--locked", action="store_true")
parser.add_argument("--compare", action="store_true")
parser.add_argument("--complex", action="store_true")
parser.add_argument("--unseen", action="store_true")
args = parser.parse_args()
if args.unseen:
    if args.complex:
        parser.error("Select one group")
    args.complex = True
if args.complex and args.locked:
    parser.error("Select one board group")
if args.compare and not (args.locked or args.complex):
    parser.error("--compare requires --locked or --complex")
cases = []
manifest = ROOT / "examples/validation-v240" / ("locked.json" if args.locked else "external.json")
if args.complex:
    manifest = ROOT / "examples/validation-v250" / ("unseen.json" if args.unseen else "complex.json")
spec = json.loads(manifest.read_text(encoding="utf8"))
for item in (spec["cases"] if args.locked or args.complex else spec):
    org = item.get("org", "adafruit")
    if org not in ("adafruit", "sparkfun"):
        raise ValueError("Unexpected source")
    repo, commit, file = [item[k] for k in ("repo", "commit", "schematic")]
    if not re.fullmatch(r"[a-zA-Z0-9_-]+", repo) or not re.fullmatch(r"[a-f0-9]{40}", commit):
        raise ValueError("Unexpected repository or commit")
    cache = ROOT / "build/host/qa-v240" / ("locked" if args.locked else "transfer") / (repo + ".zip")
    if args.complex:
        cache = ROOT / "build/host/qa-v250/complex" / (repo + ".zip")
    if cache.is_file():
        with zipfile.ZipFile(cache) as z:
            if z.comment.decode() != commit:
                raise ValueError("Unexpected revision " + repo)
            raw = z.read(repo + "-HEAD/" + file)
    elif args.download:
        url = f"https://raw.githubusercontent.com/{org}/{repo}/{commit}/{urllib.parse.quote(file)}"
        with urllib.request.urlopen(url, timeout=45) as response:
            raw = response.read(12_000_000)
    else:
        raise FileNotFoundError(f"{cache} 未缓存。加 --download 从固定版本读取上游原图。")
    if hashlib.sha256(raw).hexdigest() != item["sha256"]:
        raise ValueError("Schematic mismatch " + file)
    source = dict(item, title=repo, author="Adafruit Industries" if org == "adafruit" else "SparkFun Electronics",
                  repository=f"https://github.com/{org}/{repo}")
    source["schematicUrl"] = source["repository"] + "/blob/" + commit + "/" + urllib.parse.quote(file)
    data = convert(raw, source, "see upstream", source["repository"], flat_pages=args.complex)
    cases.append({"netlist": data, "protect": item["protect"], "name": file})
runner = "verify-locked" if args.locked else "verify-complex" if args.complex else "verify-external"
command = ["node", "scripts/" + runner + ".cjs"] + (["--save"] if args.save else [])
if args.unseen:
    command.append("--unseen")
if args.compare:
    command.append("--compare")
raise SystemExit(subprocess.run(command, cwd=ROOT, input=json.dumps(cases).encode()).returncode)
