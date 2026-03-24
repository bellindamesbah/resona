import io
import fitz


def extract_text_from_pdf(pdf_bytes: bytes) -> str:
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    text = ""
    for page in doc:
        text += page.get_text()
    doc.close()
    return text


def parse_bibtex(bibtex_str: str) -> list[dict]:
    entries = []
    current: dict | None = None

    for line in bibtex_str.split("\n"):
        line = line.strip()
        if line.startswith("@"):
            if current:
                entries.append(current)
            current = {"title": "", "authors": [], "abstract": "", "source": "bibtex", "url": "", "pdf_url": "", "category": ""}
        elif current is not None and "=" in line:
            key, _, value = line.partition("=")
            key = key.strip().lower()
            value = value.strip().strip("{},").strip('"')
            if key == "title":
                current["title"] = value
            elif key == "author":
                current["authors"] = [a.strip() for a in value.replace(" and ", ",").split(",") if a.strip()]
            elif key == "abstract":
                current["abstract"] = value
            elif key == "url" or key == "doi":
                current["url"] = value

    if current and current.get("title"):
        entries.append(current)
    return entries
