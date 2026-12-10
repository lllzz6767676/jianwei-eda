"""Check an archived Ollama manifest or restore its immutable blobs into a dedicated cache."""
import argparse
import hashlib
from http.client import HTTPException
import json
from pathlib import Path
import re
import shutil
from tempfile import NamedTemporaryFile
import time
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parents[1]
DIGEST = re.compile(r"sha256:([0-9a-f]{64})")


def fingerprint(file):
    h = hashlib.sha256()
    with file.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch_blob(cache, base, layer):
    match = DIGEST.fullmatch(layer["digest"])
    if not match or not isinstance(layer["size"], int) or layer["size"] <= 0:
        raise ValueError("模型层元数据无效")
    checksum, size = match.group(1), layer["size"]
    dest = cache / "blobs" / ("sha256-" + checksum)
    if dest.exists():
        if dest.stat().st_size != size or fingerprint(dest) != checksum:
            raise ValueError("已有缓存与记录不符，请选一个独立缓存目录")
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    url = f"{base}/blobs/sha256:{checksum}"
    with NamedTemporaryFile(dir=dest.parent, suffix=".part", delete=False) as temp:
        partial = Path(temp.name)
    try:
        failures = 0
        while partial.stat().st_size < size:
            start = partial.stat().st_size
            end = min(start + 32 * 1024 * 1024, size) - 1
            request = Request(url, headers={"Range": f"bytes={start}-{end}"})
            try:
                with urlopen(request, timeout=90) as reply:
                    if reply.status == 206:
                        if reply.headers.get("Content-Range") != f"bytes {start}-{end}/{size}":
                            raise ValueError("服务器返回的模型分段不匹配")
                    elif reply.status != 200 or start != 0 or end != size - 1:
                        raise ValueError("服务器没有返回要求的模型分段")
                    with partial.open("ab") as out:
                        shutil.copyfileobj(reply, out, 1024 * 1024)
                if partial.stat().st_size != end + 1:
                    raise OSError("模型分段不完整")
                failures = 0
            except (OSError, EOFError, HTTPException) as exc:
                failures += 1
                if failures == 4:
                    raise RuntimeError("模型下载中断，请检查与官方仓库的连接") from exc
                time.sleep(failures)
        if partial.stat().st_size != size or fingerprint(partial) != checksum:
            raise ValueError("下载内容与固定权重摘要不一致")
        partial.replace(dest)
    finally:
        partial.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    parser.add_argument("--cache", type=Path, help="下载到指定的独立 Ollama 模型缓存，省略则只核对清单")
    args = parser.parse_args()
    report = json.loads(args.report.read_text(encoding="utf-8"))
    digest = report.get("digest", "")
    part = r"([A-Za-z0-9][A-Za-z0-9._-]*)"
    model = re.fullmatch(r"(?:(hf\.co)/" + part + r"/)?" + part + ":" + part, report["model"])
    if not re.fullmatch(r"[0-9a-f]{64}", digest) or not model or report.get("protocol") != "ollama":
        parser.error("需要一条带完整权重摘要的 Ollama 运行记录")
    raw = (ROOT / "competition" / "manifests" / (digest + ".json")).read_bytes()
    if hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError("清单文件与运行记录的摘要不一致")
    manifest = json.loads(raw)
    layers = [manifest["config"], *manifest["layers"]]
    print(report["model"], digest, sum(layer["size"] for layer in layers), "bytes")
    if not args.cache:
        return
    registry, namespace, name, tag = model.groups()
    registry = registry or "registry.ollama.ai"
    namespace = namespace or "library"
    base = f"https://{registry}/v2/{namespace}/{name}"
    cache = args.cache.resolve()
    dest = cache / "manifests" / registry / namespace / name / tag
    if dest.exists() and dest.read_bytes() != raw:
        raise ValueError("缓存中已有同名的其他版本，请选择新的目录")
    for layer in layers:
        fetch_blob(cache, base, layer)
    dest.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=dest.parent, delete=False) as temp:
        temp.write(raw)
        prepared = Path(temp.name)
    try:
        # An atomic hard link avoids replacing an existing tag from another simultaneous restore.
        try:
            dest.hardlink_to(prepared)
        except FileExistsError:
            if dest.read_bytes() != raw:
                raise ValueError("缓存标签在还原期间发生变化")
    finally:
        prepared.unlink(missing_ok=True)
    print("OLLAMA_MODELS =", cache)


if __name__ == "__main__":
    main()
