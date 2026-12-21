from __future__ import annotations

import hashlib
import logging
import re
from collections.abc import Awaitable, Callable
from typing import Any

import arxiv
import httpx

from app.config import settings

log = logging.getLogger(__name__)

SEMANTIC_SCHOLAR_BASE = "https://api.semanticscholar.org/graph/v1"
IEEE_BASE = "https://ieeexploreapi.ieee.org/api/v1/search/articles"

HF_API_SEARCH = "https://huggingface.co/api/papers/search"
HF_HTML_INDEX = "https://huggingface.co/papers"

# HTTP client limits (per request, not per user quota).
_HTTP_TIMEOUT = httpx.Timeout(connect=5.0, read=45.0, write=10.0, pool=5.0)

# Hard fuse so a typo like ``max_papers=999999`` cannot melt a laptop GPU farm.
MAX_USER_QUOTA_HARD = 8_000

# arXiv API requires ~3s between paginated calls — see
# https://arxiv.org/help/api/tou (we use the official ``arxiv`` client).
_ARXIV_CLIENT = arxiv.Client(page_size=200, delay_seconds=3.0, num_retries=3)

ARXIV_ID_RE = re.compile(
    r"arxiv\.org/(?:abs|pdf)/(?P<id>\d{4}\.\d{4,5})(?:v\d+)?",
    re.IGNORECASE,
)


def _norm_title(title: str) -> str:
    return " ".join((title or "").lower().split())


def _paper_fingerprint(row: dict[str, Any]) -> str:
    """Stable key for cross-source deduplication."""
    for field in ("url", "pdf_url"):
        u = (row.get(field) or "").strip()
        m = ARXIV_ID_RE.search(u)
        if m:
            return f"arxiv:{m.group('id')}"
    # Semantic Scholar often has no arXiv URL but many HF rows do.
    title = _norm_title(str(row.get("title") or ""))
    if not title:
        return f"empty:{hash(str(row))}"
    digest = hashlib.sha256(title.encode("utf-8")).hexdigest()[:20]
    src = (row.get("source") or "na").lower()
    return f"{src}:t:{digest}"


def _result_to_row(result: arxiv.Result) -> dict[str, Any]:
    return {
        "title": result.title,
        "authors": [a.name for a in result.authors],
        "abstract": result.summary,
        "source": "arxiv",
        "url": result.entry_id,
        "pdf_url": result.pdf_url or "",
        "category": result.primary_category or "",
    }


async def search_arxiv(keywords: list[str], max_results: int) -> list[dict]:
    if max_results <= 0:
        return []
    query = " AND ".join(keywords)
    search = arxiv.Search(
        query=query,
        max_results=max_results,
        sort_by=arxiv.SortCriterion.Relevance,
    )
    out: list[dict] = []
    for result in _ARXIV_CLIENT.results(search):
        out.append(_result_to_row(result))
        if len(out) >= max_results:
            break
    return out


async def search_semantic_scholar(
    keywords: list[str],
    max_results: int,
    *,
    offset: int = 0,
) -> list[dict]:
    if max_results <= 0:
        return []
    query = " ".join(keywords)
    headers: dict[str, str] = {}
    if settings.semantic_scholar_api_key:
        headers["x-api-key"] = settings.semantic_scholar_api_key

    limit = min(100, max(1, max_results))
    async with httpx.AsyncClient(timeout=_HTTP_TIMEOUT) as client:
        response = await client.get(
            f"{SEMANTIC_SCHOLAR_BASE}/paper/search",
            params={
                "query": query,
                "limit": limit,
                "offset": max(0, offset),
                "fields": "title,authors,abstract,url,externalIds",
            },
            headers=headers,
        )
        if response.status_code != 200:
            return []

        data = response.json()
        papers: list[dict] = []
        for item in data.get("data", []):
            ext = item.get("externalIds") or {}
            arxiv_id = (ext.get("ArXiv") or "").strip()
            url = (item.get("url") or "").strip()
            if arxiv_id and not url:
                url = f"https://arxiv.org/abs/{arxiv_id}"
            pdf_url = f"https://arxiv.org/pdf/{arxiv_id}.pdf" if arxiv_id else ""
            papers.append({
                "title": item.get("title", ""),
                "authors": [a.get("name", "") for a in item.get("authors", [])],
                "abstract": item.get("abstract", "") or "",
                "source": "semantic_scholar",
                "url": url,
                "pdf_url": pdf_url,
                "category": "",
            })
        return papers


async def search_ieee(
    keywords: list[str],
    max_records: int,
    *,
    start_record: int = 1,
) -> list[dict]:
    if not settings.ieee_api_key or max_records <= 0:
        return []

    query = " ".join(keywords)
    mr = min(200, max(1, max_records))
    async with httpx.AsyncClient(timeout=_HTTP_TIMEOUT) as client:
        response = await client.get(
            IEEE_BASE,
            params={
                "querytext": query,
                "max_records": mr,
                "start_record": max(1, start_record),
                "apikey": settings.ieee_api_key,
            },
        )
        if response.status_code != 200:
            return []

        data = response.json()
        papers: list[dict] = []
        for article in data.get("articles", []):
            authors = [a.get("full_name", "") for a in article.get("authors", {}).get("authors", [])]
            papers.append({
                "title": article.get("title", ""),
                "authors": authors,
                "abstract": article.get("abstract", "") or "",
                "source": "ieee",
                "url": article.get("html_url", "") or article.get("pdf_url", ""),
                "pdf_url": article.get("pdf_url", ""),
                "category": article.get("content_type", ""),
            })
        return papers


# ---------------------------------------------------------------------------
# Hugging Face Daily Papers
# ---------------------------------------------------------------------------
# Prefer the JSON search endpoint over HTML scraping. HTML fallback may be
# brittle and can conflict with site terms — keep it as a last resort.

_HF_PAPER_ID_RE = re.compile(r"/papers/(\d{4}\.\d{4,6})(?:v\d+)?")
_HF_HEADERS = {
    "User-Agent": (
        "ResonaBot/0.1 (+https://github.com/bellindamesbah/resona; "
        "open-source research assistant)"
    ),
    "Accept": "application/json",
}


async def _search_hf_api(query: str, max_results: int) -> list[dict]:
    async with httpx.AsyncClient(timeout=_HTTP_TIMEOUT, headers=_HF_HEADERS) as client:
        try:
            r = await client.get(HF_API_SEARCH, params={"q": query})
        except httpx.HTTPError:
            return []
        if r.status_code != 200:
            return []
        try:
            data = r.json()
        except ValueError:
            return []

    if not isinstance(data, list):
        return []

    out: list[dict] = []
    for item in data[:max_results]:
        if not isinstance(item, dict):
            continue
        paper = item.get("paper") if isinstance(item.get("paper"), dict) else item
        title = (paper.get("title") or "").strip()
        if not title:
            continue
        aid = (paper.get("id") or item.get("id") or "").strip().split("v")[0]
        authors_raw = paper.get("authors") or []
        authors: list[str] = []
        for a in authors_raw:
            if isinstance(a, dict):
                name = a.get("name") or a.get("user") or ""
            else:
                name = str(a)
            name = (name or "").strip()
            if name:
                authors.append(name)
        abstract = (paper.get("summary") or paper.get("abstract") or "").strip()
        url = f"https://huggingface.co/papers/{aid}" if aid else ""
        pdf_url = f"https://arxiv.org/pdf/{aid}.pdf" if aid else ""
        out.append({
            "title": title,
            "authors": authors,
            "abstract": abstract,
            "source": "huggingface",
            "url": url,
            "pdf_url": pdf_url,
            "category": "",
        })
    return out


async def _search_hf_html(query: str, max_results: int) -> list[dict]:
    async with httpx.AsyncClient(
        timeout=_HTTP_TIMEOUT,
        headers={"User-Agent": _HF_HEADERS["User-Agent"]},
        follow_redirects=True,
    ) as client:
        try:
            r = await client.get(HF_HTML_INDEX, params={"q": query})
        except httpx.HTTPError:
            return []
        if r.status_code != 200:
            return []
        html = r.text

    seen: set[str] = set()
    arxiv_ids: list[str] = []
    for m in _HF_PAPER_ID_RE.finditer(html):
        pid = m.group(1)
        if pid in seen:
            continue
        seen.add(pid)
        arxiv_ids.append(pid)
        if len(arxiv_ids) >= max_results:
            break

    if not arxiv_ids:
        return []

    out: list[dict] = []
    try:
        client_arxiv = arxiv.Client(delay_seconds=3.0, page_size=min(50, len(arxiv_ids)), num_retries=3)
        for result in client_arxiv.results(arxiv.Search(id_list=arxiv_ids, max_results=len(arxiv_ids))):
            arx_id = result.entry_id.rsplit("/", 1)[-1].split("v")[0]
            row = _result_to_row(result)
            row["source"] = "huggingface"
            row["url"] = f"https://huggingface.co/papers/{arx_id}"
            out.append(row)
    except Exception:
        for aid in arxiv_ids[:max_results]:
            out.append({
                "title": f"Hugging Face paper {aid}",
                "authors": [],
                "abstract": "",
                "source": "huggingface",
                "url": f"https://huggingface.co/papers/{aid}",
                "pdf_url": f"https://arxiv.org/pdf/{aid}.pdf",
                "category": "",
            })
    return out


async def search_huggingface(keywords: list[str], max_results: int) -> list[dict]:
    query = " ".join(k.strip() for k in keywords if k and k.strip()).strip()
    if not query:
        return []
    api_results = await _search_hf_api(query, max_results)
    if api_results:
        return api_results
    return await _search_hf_html(query, max_results)


BatchHook = Callable[[str, list[dict]], Awaitable[None]]


def dedupe_seed_from_rows(rows: Iterable[dict[str, Any]]) -> set[str]:
    """Fingerprint set for corpus rows already persisted (URLs / titles).

    Passed into ``fetch_papers_exact(..., preload_fingerprints=…)`` so a follow-up
    retrieval doesn't re-save the same arXiv id the user already has.
    """
    return {_paper_fingerprint(r) for r in rows}


async def fetch_papers_exact(
    keywords: list[str],
    target: int,
    on_batch: BatchHook | None = None,
    *,
    preload_fingerprints: set[str] | None = None,
) -> list[dict]:
    """Return up to *target* deduplicated papers, paging APIs until exhausted.

    Preference order fills gaps: arXiv → Semantic Scholar → Hugging Face → IEEE.

    ``preload_fingerprints`` should contain fingerprints for papers already in the
    project DB so retrieval runs widen the corpus instead of cloning rows.
    """
    if target <= 0:
        return []
    eff = min(MAX_USER_QUOTA_HARD, max(1, int(target)))

    seen: set[str] = set(preload_fingerprints) if preload_fingerprints else set()
    merged: list[dict] = []

    async def _emit(source: str, rows: list[dict]) -> None:
        if not rows:
            return
        if on_batch:
            await on_batch(source, rows)

    async def ingest(source: str, candidates: list[dict]) -> None:
        newly: list[dict] = []
        for row in candidates:
            if len(merged) >= eff:
                break
            fp = _paper_fingerprint(row)
            if fp in seen:
                continue
            seen.add(fp)
            merged.append(row)
            newly.append(row)
        await _emit(source, newly)

    # 1 — arXiv (primary retrieval engine — one Search streams all pages internally)
    remaining = eff - len(merged)
    if remaining > 0:
        arx_batch = await search_arxiv(keywords, remaining)
        await ingest("arxiv", arx_batch)

    # 2 — Semantic Scholar (offset paging)
    ss_offset = 0
    stagnant = 0
    max_ss_iterations = max(120, eff // 2 + 80)
    for _ in range(max_ss_iterations):
        if len(merged) >= eff:
            break
        need = eff - len(merged)
        limit = min(100, max(need, 20) + min(40, eff // 4))
        ss_batch = await search_semantic_scholar(keywords, limit, offset=ss_offset)
        if not ss_batch:
            break
        prev_len = len(merged)
        await ingest("semantic_scholar", ss_batch)
        if len(merged) == prev_len:
            stagnant += 1
            if stagnant >= 8:
                break
        else:
            stagnant = 0
        ss_offset += len(ss_batch)

    # 3 — Hugging Face curated search (overlap-heavy — ask for slack)
    if len(merged) < eff:
        need = eff - len(merged)
        hf_batch = await search_huggingface(keywords, min(MAX_USER_QUOTA_HARD, max(need * 4, need + 50)))
        await ingest("huggingface", hf_batch)

    # 4 — IEEE (optional key)
    if len(merged) < eff:
        ieee_start = 1
        ie_stalls = 0
        while len(merged) < eff:
            need = eff - len(merged)
            batch = await search_ieee(keywords, min(200, need + 35), start_record=ieee_start)
            if not batch:
                break
            before = len(merged)
            await ingest("ieee", batch)
            if len(merged) == before:
                ie_stalls += 1
                if ie_stalls >= 3:
                    break
            ieee_start += len(batch)

    if len(merged) < eff:
        log.info(
            "fetch_papers_exact: collected %d / %d unique papers (sources exhausted or sparse query)",
            len(merged),
            eff,
        )
    return merged

