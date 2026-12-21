"""Local PDF parse with page-level text. Source text is data, never instructions."""

from __future__ import annotations

from dataclasses import dataclass, field

import fitz


PARSER_VERSION = "pymupdf-pages-v1"


@dataclass
class ParsedPage:
    page: int
    text: str
    width: float
    height: float
    rotation: int
    char_count: int


@dataclass
class ParsedPdf:
    pages: list[ParsedPage] = field(default_factory=list)
    title: str = ""
    authors: list[str] = field(default_factory=list)
    encrypted: bool = False
    needs_ocr: bool = False
    error: str | None = None
    parser_version: str = PARSER_VERSION

    @property
    def full_text(self) -> str:
        return "\n\n".join(page.text for page in self.pages if page.text.strip())


def _guess_title(pages: list[ParsedPage], metadata_title: str) -> str:
    if metadata_title.strip():
        return metadata_title.strip()
    if not pages:
        return ""
    skip = {"axiom", "index test", "synthetic data only"}
    for line in pages[0].text.splitlines():
        cleaned = " ".join(line.split())
        if len(cleaned) < 8:
            continue
        if cleaned.lower() in skip or cleaned.lower().startswith("test-"):
            continue
        if "synthetic" in cleaned.lower():
            continue
        return cleaned
    return ""


def parse_pdf(pdf_bytes: bytes) -> ParsedPdf:
    try:
        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    except Exception as exc:
        return ParsedPdf(error=f"unreadable_pdf: {exc}")

    try:
        if doc.is_encrypted and not doc.authenticate(""):
            return ParsedPdf(encrypted=True, error="encrypted_pdf")

        pages: list[ParsedPage] = []
        for index, page in enumerate(doc, start=1):
            text = page.get_text("text") or ""
            rect = page.rect
            pages.append(
                ParsedPage(
                    page=index,
                    text=text,
                    width=float(rect.width),
                    height=float(rect.height),
                    rotation=int(page.rotation or 0),
                    char_count=len(text.strip()),
                )
            )
        meta = doc.metadata or {}
        title = _guess_title(pages, str(meta.get("title") or ""))
        author_raw = str(meta.get("author") or "").strip()
        authors = [part.strip() for part in author_raw.split(",") if part.strip()]
        needs_ocr = bool(pages) and all(page.char_count == 0 for page in pages)
        return ParsedPdf(
            pages=pages,
            title=title,
            authors=authors,
            needs_ocr=needs_ocr,
        )
    except Exception as exc:
        return ParsedPdf(error=f"parse_failed: {exc}")
    finally:
        doc.close()
