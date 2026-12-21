"""Provider-routed embeddings.

Mirrors the dispatch pattern in `llm.py`. Returns a tuple of
(vectors, model_name) so callers can record which model produced the
embeddings for later debugging or re-indexing decisions.
"""

from __future__ import annotations

import asyncio
from functools import lru_cache

import httpx
from openai import AsyncOpenAI

from app.config import settings
from app.errors import AiRoutingDisabledError


def active_embedding_provider() -> str:
    """The provider that should be used for embeddings.

    Anthropic and Kimi have no native embeddings API. We fall back in order:
    Voyage (Anthropic's recommended partner) > OpenAI > Ollama.
    """
    p = settings.llm_provider
    if p == "none":
        raise AiRoutingDisabledError()
    if p not in {"anthropic", "kimi"}:
        return p
    if settings.voyage_api_key.strip():
        return "voyage"
    if settings.openai_api_key.strip():
        return "openai"
    return "ollama"


def active_embedding_model() -> str:
    p = active_embedding_provider()
    return {
        "ollama": settings.ollama_embed_model,
        "openai": settings.openai_embed_model,
        "google": settings.google_embed_model,
        "kimi": settings.kimi_embed_model,
        "voyage": settings.voyage_model,
    }[p]


@lru_cache(maxsize=1)
def _openai_embed_client() -> AsyncOpenAI:
    return AsyncOpenAI(api_key=settings.openai_api_key)


@lru_cache(maxsize=1)
def _kimi_embed_client() -> AsyncOpenAI:
    return AsyncOpenAI(
        api_key=settings.kimi_api_key,
        base_url=settings.kimi_base_url,
    )


async def _embed_ollama(texts: list[str]) -> list[list[float]]:
    from ollama import Client as OllamaClient

    def run() -> list[list[float]]:
        client = OllamaClient(host=settings.ollama_host)
        out: list[list[float]] = []
        for text in texts:
            resp = client.embeddings(model=settings.ollama_embed_model, prompt=text)
            out.append(list(resp["embedding"]))
        return out

    return await asyncio.to_thread(run)


async def _embed_openai_compatible(
    client: AsyncOpenAI, model: str, texts: list[str]
) -> list[list[float]]:
    response = await client.embeddings.create(model=model, input=texts)
    return [list(item.embedding) for item in response.data]


async def _embed_openai(texts: list[str]) -> list[list[float]]:
    return await _embed_openai_compatible(
        _openai_embed_client(), settings.openai_embed_model, texts
    )


async def _embed_kimi(texts: list[str]) -> list[list[float]]:
    return await _embed_openai_compatible(
        _kimi_embed_client(), settings.kimi_embed_model, texts
    )


async def _embed_google(texts: list[str]) -> list[list[float]]:
    import google.generativeai as genai

    genai.configure(api_key=settings.google_api_key)

    def run() -> list[list[float]]:
        out: list[list[float]] = []
        model = settings.google_embed_model
        model_name = model if model.startswith("models/") else f"models/{model}"
        embedding_2 = model.removeprefix("models/") == "gemini-embedding-2"
        for text in texts:
            kwargs: dict = {"model": model_name, "content": text}
            if embedding_2:
                # Embedding 2 rejects task_type; retrieval docs use this prefix.
                kwargs["content"] = f"title: none | text: {text}"
            else:
                kwargs["task_type"] = "retrieval_document"
            res = genai.embed_content(**kwargs)
            out.append(list(res["embedding"]))
        return out

    return await asyncio.to_thread(run)


async def _embed_voyage(texts: list[str]) -> list[list[float]]:
    if not settings.voyage_api_key.strip():
        raise ValueError(
            "Voyage embeddings require RESONA_VOYAGE_API_KEY to be set"
        )
    async with httpx.AsyncClient(timeout=60) as client:
        resp = await client.post(
            "https://api.voyageai.com/v1/embeddings",
            headers={"Authorization": f"Bearer {settings.voyage_api_key}"},
            json={"input": texts, "model": settings.voyage_model, "input_type": "document"},
        )
        resp.raise_for_status()
        data = resp.json()
        return [item["embedding"] for item in data["data"]]


async def embed_texts(texts: list[str]) -> tuple[list[list[float]], str]:
    """Embed a batch of texts using the active provider.

    Returns (vectors, model_name). Raises on provider misconfiguration
    so callers can surface a clear error to the user instead of silently
    indexing an empty project.
    """
    if not texts:
        return [], active_embedding_model()

    provider = active_embedding_provider()
    model = active_embedding_model()

    if provider == "ollama":
        vectors = await _embed_ollama(texts)
    elif provider == "openai":
        vectors = await _embed_openai(texts)
    elif provider == "google":
        vectors = await _embed_google(texts)
    elif provider == "kimi":
        vectors = await _embed_kimi(texts)
    elif provider == "voyage":
        vectors = await _embed_voyage(texts)
    else:
        raise ValueError(f"No embedding implementation for provider: {provider}")

    return vectors, model
