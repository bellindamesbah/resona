from __future__ import annotations

import arxiv
import httpx

from app.config import settings

SEMANTIC_SCHOLAR_BASE = "https://api.semanticscholar.org/graph/v1"
IEEE_BASE = "https://ieeexploreapi.ieee.org/api/v1/search/articles"


async def search_arxiv(keywords: list[str], max_results: int = 10) -> list[dict]:
    query = " AND ".join(keywords)
    client = arxiv.Client()
    search = arxiv.Search(query=query, max_results=max_results, sort_by=arxiv.SortCriterion.Relevance)

    papers = []
    for result in client.results(search):
        papers.append({
            "title": result.title,
            "authors": [a.name for a in result.authors],
            "abstract": result.summary,
            "source": "arxiv",
            "url": result.entry_id,
            "pdf_url": result.pdf_url or "",
            "category": result.primary_category or "",
        })
    return papers


async def search_semantic_scholar(keywords: list[str], max_results: int = 10) -> list[dict]:
    query = " ".join(keywords)
    headers = {}
    if settings.semantic_scholar_api_key:
        headers["x-api-key"] = settings.semantic_scholar_api_key

    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.get(
            f"{SEMANTIC_SCHOLAR_BASE}/paper/search",
            params={"query": query, "limit": max_results, "fields": "title,authors,abstract,url,externalIds"},
            headers=headers,
        )
        if response.status_code != 200:
            return []

        data = response.json()
        papers = []
        for item in data.get("data", []):
            papers.append({
                "title": item.get("title", ""),
                "authors": [a.get("name", "") for a in item.get("authors", [])],
                "abstract": item.get("abstract", "") or "",
                "source": "semantic_scholar",
                "url": item.get("url", ""),
                "pdf_url": "",
                "category": "",
            })
        return papers


async def search_ieee(keywords: list[str], max_results: int = 10) -> list[dict]:
    if not settings.ieee_api_key:
        return []

    query = " ".join(keywords)
    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.get(
            IEEE_BASE,
            params={"querytext": query, "max_records": max_results, "apikey": settings.ieee_api_key},
        )
        if response.status_code != 200:
            return []

        data = response.json()
        papers = []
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


async def fetch_all(keywords: list[str], max_per_source: int = 10) -> list[dict]:
    results = []
    for fetcher in [search_arxiv, search_semantic_scholar, search_ieee]:
        try:
            papers = await fetcher(keywords, max_per_source)
            results.extend(papers)
        except Exception:
            continue
    return results
