"""Message-based public research and attachment permissions."""

import re
from dataclasses import replace

# Interpret explicit instructions about the task, not individual subject words.
OFFLINE = re.compile(
    r"(?:검색|조사|웹|인터넷|외부|온라인)\s*(?:검색|자료|조사|접속)?\s*(?:을|를|은|는)?\s*(?:하지\s*(?:마|말|않)|없이|금지|제외|안\s*해|쓰지|사용하지|말고)"
    r"|(?:내부|기존)\s*(?:자료|기록|내용|문서)?(?:로)?만|(?:지난|이전).{0,15}조사.{0,30}(?:요약|정리|결과만)|오프라인으로만"
    r"|\b(?:do not|don't|no|without|never)\s+(?:(?:web|online)\s+)?(?:search|browse|browsing|internet)\b",
    re.I,
)
FORMAT = {"html": "html", "pdf": "pdf", "markdown": "md", "마크다운": "md", "md": "md"}


def no_files(text):
    return bool(
        re.search(
            r"(파일|첨부|업로드).{0,8}(없이|제외|금지|하지\s*마|하지\s*말|말고)|(?:텍스트|메시지|본문|답글|댓글)로만|no attachments?",
            text,
            re.I,
        )
    )


def offline(text):
    return bool(OFFLINE.search(text))


def linked(j, m):
    """Match a permalink's actual target, never fetch a URL or its display text."""
    j.context_scope(m)
    if "/archives/" not in m.text:
        return {}
    root = re.escape(m.workspace + "/archives/" + m.channel + "/p")
    pattern = (
        r"(?:<(?P<link>"
        + root
        + r"\d{16,18})(?:\?[^|>\s]*)?(?:\|[^>]*)?>|(?<!\S)(?P<bare>"
        + root
        + r"\d{16,18})(?:\?[^\s]*)?(?=\s|$))"
    )
    urls = {match["link"] or match["bare"] for match in re.finditer(pattern, m.text)}
    excluded = j.withdrawn("99999999999.999999")
    return {
        ts: body
        for ts, _, _, body, origin, _ in j.materials()[0]
        if origin.split("?")[0] in urls and float(ts) < float(m.ts) and ts not in excluded
    }


def public_topic(j, m):
    j.context_scope(m)
    if offline(m.text):
        return ""
    parts = [m.text]
    references = linked(j, m)
    if not references and re.search("이대로|그대로|이어서|위 내용|앞서|이 주제|그 주제", m.text):
        excluded = j.withdrawn("99999999999.999999")
        for ts, thread, user, body, _, _ in j.materials()[0]:
            if thread == m.thread and ts < m.ts and ts not in excluded and user == m.user:
                parts.append(body)
                references = linked(j, replace(m, ts=ts, text=body))
                break
    parts.extend(references.values())
    return "\n\n[참조 원문 · 인용 자료]\n".join(parts)


def formats(text):
    if no_files(text):
        return []
    names = re.findall(r"(?<![a-z])(html|pdf|markdown|마크다운|md)(?![a-z])", text.lower())
    if names and re.search("작성|보고서|첨부|파일|만들|전달|로 |줘|생성|내보내", text):
        return list(dict.fromkeys(FORMAT[n] for n in names))
    return ["md"] if re.search("보고서|첨부해|파일로", text) else []
