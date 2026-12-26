"""An intentionally small Markdown subset. Model-provided HTML is always text."""

import json
import os
import re
import subprocess
from html import escape
from pathlib import Path

STYLE = """
*{box-sizing:border-box}body{margin:0;color:#193449;background:#eef2f4;font:16px/1.82 system-ui,"Apple SD Gothic Neo",sans-serif;word-break:keep-all;overflow-wrap:anywhere}
main{max-width:860px;margin:3rem auto;background:white;padding:clamp(1.5rem,7vw,4.6rem);border-top:6px solid #08796b}
header{display:flex;justify-content:space-between;gap:1rem;color:#08796b;font:700 13px/1.5 system-ui;letter-spacing:.04em}
h1,h2,h3{line-height:1.45;letter-spacing:-.03em;break-after:avoid}h1{font-size:clamp(1.7rem,4vw,2.3rem);margin:2rem 0;border-bottom:1px solid #adbec8;padding-bottom:1.6rem}
h2{font-size:1.38rem;color:#11675e;margin:2em 0 .6em}h3{font-size:1.13rem}
p{margin:.65rem 0}blockquote,pre{margin:1rem 0;padding:.8rem 1.1rem;background:#eff6f5;border-left:3px solid #08796b;white-space:pre-wrap}
pre,code{font: .92em/1.65 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
code{background:#edf2f5;padding:2px 4px}
table{border-collapse:collapse;width:100%;margin:1rem 0}th,td{padding:.55rem .75rem;text-align:left;vertical-align:top;border-bottom:1px solid #dae3e5}th{background:#e6f3f1}
tr{break-inside:avoid}footer{border-top:1px solid #adbec8;margin-top:3rem;padding-top:1rem;color:#526b78;font-size:.83rem}
@media(max-width:860px),print{main{margin:0}body{background:white}}
@media print{main{padding:0}body{font-size:11pt}@page{size:A4;margin:18mm}}
"""


def blocks(body):
    code = None
    for line in body.splitlines():
        s = line.strip()
        if s.startswith("```"):
            if code is None:
                code = []
            else:
                yield "pre", "\n".join(code)
                code = None
        elif code is not None:
            code.append(line)
        elif not s or s == "---":
            continue
        elif s.startswith("|") and s.endswith("|"):
            yield "row", s[1:-1]
        elif re.match(r"^#{1,6} ", s):
            yield ("h3" if s.startswith("###") else "h2"), s.lstrip("# ")
        elif s.startswith("> "):
            yield "blockquote", s[2:]
        elif s.startswith(("- ", "* ")):
            yield "p", "•  " + s[2:]
        else:
            yield "p", line
    if code is not None:
        yield "pre", "\n".join(code)


INLINE = re.compile(r"\*\*([^*\n]{1,400})\*\*|`([^`\n]{1,400})`")


def inline(text):
    return INLINE.sub(
        lambda m: f"<strong>{m[1]}</strong>" if m[1] else f"<code>{m[2]}</code>", escape(text)
    )


def html(key, title, body):
    rows = []
    table = False
    for tag, text in blocks(body):
        if tag == "row":
            if re.fullmatch(r"[-| :]+", text):
                continue
            if not table:
                rows.append("<table>")
            col = "td" if table else "th"
            rows.append(
                "<tr>"
                + "".join(f"<{col}>{inline(s.strip())}</{col}>" for s in text.split("|"))
                + "</tr>"
            )
            table = True
            continue
        if table:
            rows.append("</table>")
            table = False
        rows.append(f"<{tag}>{escape(text) if tag == 'pre' else inline(text)}</{tag}>")
    if table:
        rows.append("</table>")
    return f"""<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(title)}</title><style>{STYLE}</style></head>
<body><main><header><span>ACADEMY / AX</span><span>검토안 · {key}</span></header>
<h1>{escape(title)}</h1>
{"".join(rows)}
<footer>Academy-AX · 팀 검토용 문서 · 원문과 인용을 확인한 후 사용하세요.</footer>
</main></body></html>""".encode()


def print_blocks(body):
    table = False
    for tag, text in blocks(body):
        if tag != "pre":
            text = INLINE.sub(lambda match: match[1] or match[2], text)
        if tag == "row":
            if re.fullmatch(r"[-| :]+", text):
                continue
            tag = "row" if table else "columns"
            text = "    │    ".join(cell.strip() for cell in text.split("|"))
            table = True
        else:
            table = False
        yield tag, text


def pdf(key, title, body):
    doc = {"key": key, "title": title, "blocks": list(print_blocks(body))}
    env = {k: os.environ[k] for k in ("HOME", "TMPDIR") if k in os.environ}
    env.update(PATH="/usr/bin:/bin", LANG="en_US.UTF-8")
    data = subprocess.run(
        ["/usr/bin/swift", str(Path(__file__).with_name("print.swift").resolve())],
        env=env,
        input=json.dumps(doc, ensure_ascii=False).encode(),
        capture_output=True,
        timeout=90,
        check=True,
    ).stdout
    if not data.startswith(b"%PDF-") or not data.rstrip().endswith(b"%%EOF"):
        raise RuntimeError("PDF 렌더링 실패")
    return data
