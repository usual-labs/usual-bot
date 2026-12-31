"""Markdown's words, as a notification shows them: no heading, list, quote, table or code fence
marks, bold and code as plain words, links by their text, and none of the lines the app draws
something for, `::preview{file=…}` and `::artifact{id=…}` ("Sent a widget" or "Sent an artifact" when
that's all there is).

Usual Bot does the same to the alerts it posts itself (`AgentAlert.plain`). Not for a command to
approve, where a `*` is part of the command.
"""

from __future__ import annotations

import re
import unicodedata

_FENCES = ("```", "~~~")
_ONLY_MARKS = re.compile(r"[-*_=|: ]*")  # A rule, a table's divider or the line under a heading.
_BLOCK = re.compile(r"(>\s*)*(#{1,6}\s+|[-*+]\s+)?")
# Code and escaped marks, set aside so the marks in them stay.
_KEPT = re.compile(r"(`+)(.+?)\1|\\([!-/:-@\[-`{-~])")
_PUT_BACK = re.compile("\0(\\d+)\0")
_DRAWN = re.compile(r"::(preview|artifact)\{.*\}")
_DRAWN_WORDS = {"preview": "Sent a widget", "artifact": "Sent an artifact"}
_LINK = re.compile(r"!?\[([^\]]*)\]\([^)]*\)")
# Bold before italic, so `***both***` loses all its marks. An underscore inside a word is a name's.
_EMPHASIS = [
    re.compile(pattern)
    for pattern in (
        r"\*\*(?=\S)(.+?)(?<=\S)\*\*",
        r"(?<!\w)__(?=\S)(.+?)(?<=\S)__(?!\w)",
        r"\*(?=\S)(.+?)(?<=\S)\*",
        r"(?<!\w)_(?=\S)(.+?)(?<=\S)_(?!\w)",
        r"~~(?=\S)(.+?)(?<=\S)~~",
    )
]


def plain(markdown: str) -> str:
    lines: list[str] = []
    in_code = False
    drawn = None
    for line in markdown.splitlines():
        line = line.strip()
        if line.startswith(_FENCES):
            in_code = not in_code
        elif in_code:
            lines.append(line)
        elif found := _DRAWN.fullmatch(line):
            drawn = drawn or _DRAWN_WORDS[found.group(1)]
        elif not _ONLY_MARKS.fullmatch(line):
            line = line[_BLOCK.match(line).end() :]
            if line.startswith("|"):
                line = " · ".join(cell.strip() for cell in line.strip("|").split("|"))
            lines.append(_inline(line))
    said = " ".join(" ".join(lines).split())
    return said or drawn or ""


_LIMIT = 140
_ABBREVIATIONS = {"e.g", "i.e", "vs", "etc"}
_LEAD = re.compile(r"^(?:>\s*)*(?:#{1,6}\s+|[-*+]\s+|\d+\.\s+)?(?:\[[ xX]\]\s+)?")
_IMAGE = re.compile(r"!\[.*?\]\(.*?\)")


def banner(markdown: str) -> str:
    """A reply's first line, as a notification shows it. `AgentAlert.banner` does the same in the app.

    The first non-empty line that isn't a fence, a table row or rule, or an image or attachment
    marker. Markdown marks come off that line. Longer than 140 characters, the first sentence is
    kept when one ends in time; longer still, the line is cut at a word and ends in `…`. A reply
    with no such line falls back to `plain`, then the same length rules.
    """
    in_fence = False
    chosen = ""
    for raw in markdown.splitlines():
        line = raw.strip()
        if line.startswith(_FENCES):
            in_fence = not in_fence
            continue
        if in_fence or not line or _skipped(line):
            continue
        chosen = " ".join(_inline(_LEAD.sub("", line)).split())
        if chosen:
            break
    return _shortened(chosen or plain(markdown))


def notification_text(markdown: str, kind: str) -> str:
    """A question or approval keeps today's flattened text and its 240-character limit."""
    if kind == "needsYou":
        line = " ".join(plain(markdown).split())
        return line if len(line) <= 240 else line[:239] + "…"
    return banner(markdown)


def _skipped(line: str) -> bool:
    if _DRAWN.fullmatch(line) or line.startswith(("MEDIA:", "@image:", "@file:")):
        return True
    if _IMAGE.fullmatch(line):
        return True
    if line.startswith("|") or (line.endswith("|") and "|" in line):
        return True
    return _ONLY_MARKS.fullmatch(line) is not None


def _graphemes(text: str) -> list[str]:
    """Extended grapheme clusters, so a cut never splits a combining mark or a joined emoji."""
    clusters: list[str] = []
    index = 0
    while index < len(text):
        cluster = text[index]
        index += 1
        while index < len(text):
            char = text[index]
            category = unicodedata.category(char)
            if category in {"Mn", "Me", "Mc"} or char in "\ufe0e\ufe0f\u200c\u200d" or cluster.endswith("\u200d"):
                cluster += char
                index += 1
                continue
            if (
                cluster
                and 0x1F1E6 <= ord(char) <= 0x1F1FF
                and 0x1F1E6 <= ord(cluster[-1]) <= 0x1F1FF
                and sum(0x1F1E6 <= ord(part) <= 0x1F1FF for part in cluster) % 2 == 1
            ):
                cluster += char
                index += 1
                continue
            break
        clusters.append(cluster)
    return clusters


def _shortened(line: str) -> str:
    characters = _graphemes(line)
    if len(characters) <= _LIMIT:
        return line
    sentence = _first_sentence(characters)
    if sentence and len(sentence) <= _LIMIT:
        return "".join(sentence)
    return _cut(sentence or characters)


def _first_sentence(characters: list[str]) -> list[str] | None:
    for index, mark in enumerate(characters):
        if mark in "。！？":
            if index + 1 >= 20:
                return characters[: index + 1]
            continue
        if mark not in ".!?":
            continue
        nxt = index + 1
        if nxt >= len(characters) or characters[nxt] != " " or nxt < 20:
            continue
        previous = characters[index - 1] if index else ""
        if previous.isdigit():
            continue
        if previous.isupper() and len(previous) == 1 and (index == 1 or characters[index - 2].isspace()):
            continue
        before = "".join(characters[:index]).rstrip()
        token = before.split()[-1].lower() if before.split() else ""
        if token in _ABBREVIATIONS:
            continue
        return characters[: index + 1]
    return None


def _cut(characters: list[str]) -> str:
    head = characters[:_LIMIT]
    space = next((index for index in range(len(head) - 1, -1, -1) if head[index].isspace()), None)
    kept = "".join(head[:space]).rstrip() if space else "".join(head)
    return kept + "…"


def _inline(line: str) -> str:
    kept: list[str] = []

    def keep(match: re.Match) -> str:
        kept.append(match.group(3) or match.group(2).strip())
        return f"\0{len(kept) - 1}\0"

    line = _LINK.sub(r"\1", _KEPT.sub(keep, line))
    for emphasis in _EMPHASIS:
        line = emphasis.sub(r"\1", line)
    return _PUT_BACK.sub(lambda match: kept[int(match.group(1))], line)
