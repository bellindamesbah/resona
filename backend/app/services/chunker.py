"""Paragraph-aware text chunking with character-offset tracking.

Chunks preserve their position in the original document so the citation
UI can later highlight the exact supporting span. Greedy paragraph-pack
keeps semantic boundaries intact; we only break inside a paragraph when
it exceeds `target_chars` on its own.
"""

from __future__ import annotations

from dataclasses import dataclass
import re


@dataclass
class Chunk:
    text: str
    char_start: int
    char_end: int


_PARAGRAPH_SPLIT = re.compile(r"\n\s*\n")


def _split_paragraphs(text: str) -> list[tuple[str, int, int]]:
    paragraphs: list[tuple[str, int, int]] = []
    cursor = 0
    for match in _PARAGRAPH_SPLIT.finditer(text):
        para = text[cursor:match.start()]
        if para.strip():
            paragraphs.append((para, cursor, match.start()))
        cursor = match.end()
    tail = text[cursor:]
    if tail.strip():
        paragraphs.append((tail, cursor, len(text)))
    return paragraphs


def _split_long_paragraph(
    para: str, start: int, target_chars: int, overlap: int
) -> list[tuple[str, int, int]]:
    parts: list[tuple[str, int, int]] = []
    pos = 0
    while pos < len(para):
        end = min(pos + target_chars, len(para))
        # Try to break on a sentence boundary near `end` for readability.
        if end < len(para):
            window = para[max(pos, end - 200):end]
            sentence_end = max(window.rfind(". "), window.rfind("? "), window.rfind("! "))
            if sentence_end > 0:
                end = max(pos, end - 200) + sentence_end + 1
        parts.append((para[pos:end], start + pos, start + end))
        if end >= len(para):
            break
        pos = max(end - overlap, pos + 1)
    return parts


def chunk_text(
    text: str,
    target_chars: int = 1500,
    overlap: int = 200,
    min_chars: int = 200,
) -> list[Chunk]:
    """Greedy paragraph-pack with sentence-aware fallback for long paragraphs.

    `target_chars` is a soft target; chunks may be smaller (last chunk,
    or to avoid splitting a paragraph) or moderately larger. `overlap`
    only applies inside paragraphs that had to be hard-split.
    """
    if not text or not text.strip():
        return []

    paragraphs = _split_paragraphs(text)
    chunks: list[Chunk] = []
    buf: list[str] = []
    buf_start: int | None = None
    buf_end: int = 0
    buf_len = 0

    def flush() -> None:
        nonlocal buf, buf_start, buf_end, buf_len
        if buf and buf_start is not None:
            joined = "\n\n".join(buf).strip()
            if joined:
                chunks.append(Chunk(text=joined, char_start=buf_start, char_end=buf_end))
        buf = []
        buf_start = None
        buf_end = 0
        buf_len = 0

    for para, p_start, p_end in paragraphs:
        # Long paragraph: flush buffer, then hard-split it on its own.
        if len(para) > target_chars:
            flush()
            for piece, s, e in _split_long_paragraph(para, p_start, target_chars, overlap):
                chunks.append(Chunk(text=piece.strip(), char_start=s, char_end=e))
            continue

        # Adding this paragraph would overflow: flush first.
        if buf_len + len(para) > target_chars and buf_len >= min_chars:
            flush()

        if buf_start is None:
            buf_start = p_start
        buf.append(para)
        buf_end = p_end
        buf_len += len(para) + 2  # +2 for the joining "\n\n"

    flush()
    return chunks
