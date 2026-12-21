"""Build the self-contained release guide. Requires markdown-it-py."""
import base64
import hashlib
import html
import json
import re
from pathlib import Path

from markdown_it import MarkdownIt

root = Path(__file__).resolve().parents[1]
manifest = json.loads((root / "extension.json").read_text(encoding="utf-8"))
version = manifest["version"]
dist = root / "build/dist"
extension = f"{manifest['name']}_v{version}.eext"
archive = dist / "marketplace" / extension
source = (root / "INSTALL.md").read_text(encoding="utf-8")
digest = hashlib.sha256(archive.read_bytes()).hexdigest()
if extension not in source or digest not in source:
    raise ValueError("安装教程的文件名或校验值与广场安装包不符")

md = MarkdownIt("commonmark", {"html": False}).enable("table")
tokens = md.parse(source)
links = []
for i, token in enumerate(tokens):
    if token.type == "heading_open" and token.tag == "h2":
        anchor = f"section-{len(links) + 1}"
        token.attrSet("id", anchor)
        title = html.escape(tokens[i + 1].content)
        links.append(f'<a href="#{anchor}">{title}</a>')
    for child in token.children or []:
        if child.type != "image":
            continue
        name = child.attrGet("src") or ""
        if not re.fullmatch(r"(docs/installation|marketplace/images)/[\w.-]+\.png", name):
            raise ValueError(f"未识别的安装示意图 {name}")
        image = (root / name).resolve()
        image.relative_to(root)
        data = image.read_bytes()
        if not data.startswith(b"\x89PNG\r\n\x1a\n"):
            raise ValueError(f"无效的安装示意图 {name}")
        child.attrSet("src", "data:image/png;base64," + base64.b64encode(data).decode())
body = md.renderer.render(tokens, md.options, {})
style = """
*{box-sizing:border-box}
body{margin:0 auto;max-width:990px;padding:clamp(16px,4vw,50px);font:17px/1.8 "Segoe UI","Microsoft YaHei",sans-serif;color:#192e44;overflow-wrap:anywhere}
h1,h2,h3{line-height:1.35;letter-spacing:.01em}h1{font-size:clamp(25px,5vw,39px)}
h2{margin:2.2em 0 .8em;padding-top:1em;border-top:2px solid #dce6f0;font-size:1.45em;color:#074789}
h3{font-size:1.08em;margin:1.8em 0 .5em}
nav{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(310px,100%),1fr));gap:5px;padding:1em;background:#f0f7ff;border-radius:10px}
a{color:#075eb6;text-underline-offset:.2em}a:hover{color:#04386b}
ol{padding-left:1.6em}li{padding:.3em 0 .3em .3em}li::marker{color:#075eb6;font-weight:bold}
img{display:block;margin:1.3em auto;max-width:100%;height:auto;border:1px solid #c7d3df;border-radius:6px}
table{width:100%;border-collapse:collapse;font-size:.92em}th,td{border:1px solid #ccd9e7;padding:.6em;text-align:left;vertical-align:top}
th{background:#eef5fd}code{font: .94em/1.55 Consolas,monospace;background:#eff4fa;padding:.12em .22em;border-radius:4px}
pre{white-space:pre-wrap;padding:.65em;background:#eff4fa;border-left:4px solid #076acb}
@media(max-width:550px){body{font-size:15px}th,td{padding:.35em}table{table-layout:fixed}}
@media print{nav{display:none}img{max-height:65vh;object-fit:contain}tr,img,li{break-inside:avoid}h2,h3{break-after:avoid}}
"""
page = ('<!doctype html><html lang="zh-CN"><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        f'<title>见微 v{html.escape(version)} 安装与升级图解</title><style>{style}</style>'
        '<body>' + body.replace('</h1>', '</h1><nav aria-label="目录">' + ''.join(links) + '</nav>', 1)
        + '</body></html>\n')
output = dist / f"v{version}" / "jianwei-install.html"
output.parent.mkdir(parents=True, exist_ok=True)
output.write_bytes(page.encode("utf-8"))
print(output.name, len(links), page.count("data:image/png;base64,"))
