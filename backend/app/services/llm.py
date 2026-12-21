import asyncio
import json
from functools import lru_cache

from anthropic import AsyncAnthropic
from ollama import Client as OllamaClient
from openai import AsyncOpenAI

from app.config import settings
from app.errors import AiRoutingDisabledError

KEYWORD_EXTRACTION_PROMPT = """You are Resona — a senior research assistant guiding a researcher through a literature review.

Read the user's query carefully and decide:
  (1) Are the search terms sharp enough that we'd retrieve mostly relevant papers? OR
  (2) Is the query ambiguous in a way that 1–3 targeted multiple-choice questions would unblock?

When unclear, prefer asking — but make every question a *concrete decision* the user can answer in seconds. Each question MUST have 2–6 short options. Always allow free-text "Other" as a fallback. Never invent options that overlap (e.g. avoid "general" and "broad").

Respond with ONLY a single JSON object, no markdown, no comments:
{{
  "keywords": ["keyword1", "keyword2", ...],   // 3–8 search terms or short phrases
  "categories": ["category1", ...],            // optional broad fields, e.g. "NLP"
  "needs_clarification": true | false,
  "clarification_questions": [
    {{
      "question": "Which sub-topic do you want to focus on first?",
      "why": "Helps us narrow papers from a very broad area.",
      "options": [
        {{"id": "opt-a", "label": "Concrete option label"}},
        {{"id": "opt-b", "label": "Another concrete option"}}
      ],
      "allow_multiple": false,
      "allow_other": true
    }}
  ]
}}

Rules:
  - When `needs_clarification` is false, return an empty `clarification_questions` array.
  - Keep option labels under 80 characters.
  - Use distinct, lowercase, hyphenated `id`s such as "opt-llms" / "opt-vision".
  - Do not echo the user's query verbatim into options.

User query: {query}"""

SUMMARIZATION_PROMPT = """Summarize this research paper in 100-300 words. Focus on:
1. Key contributions
2. Mathematical insights (formulas, proofs) if any
3. Benchmarks and comparisons
4. Open challenges

Paper title: {title}
Abstract: {abstract}
Content: {content}

Respond ONLY with valid JSON:
{{
  "summary": "...",
  "key_contributions": ["..."],
  "math_insights": ["..."],
  "benchmarks": ["..."],
  "challenges": ["..."]
}}"""

AUTO_TAG_PROMPT = """Given this text from a research paper, suggest relevant tags.
Categories: definition, mathematical_formulation, benchmark, open_problem, algorithm, theorem, proof, dataset, evaluation

Text: {text}

Respond ONLY with valid JSON:
{{
  "tags": ["tag1", "tag2"],
  "highlight_color": "yellow"
}}

Color mapping: yellow=definition, blue=mathematical_formulation, green=benchmark, red=open_problem"""


ANNOTATIONS_PROMPT = """You are Resona's reading assistant — like NotebookLM, but for academic papers.

Your job: read the paper below and produce {max_annotations} *high-signal* annotations that a busy researcher would actually want highlighted. Each annotation pulls a short, **verbatim quote** from the paper and adds a one-line explanation of *why it matters*.

Return ONLY a JSON object with a single key ``annotations``:
{{
  "annotations": [
    {{
      "tag": "Definition",                       // 1–4 words, e.g. "Method", "Benchmark", "Open question"
      "text": "exact quote from the paper, ≤ 280 chars and unmodified",
      "comment": "one sentence (≤ 220 chars) explaining significance to the project",
      "highlight_color": "yellow"                 // see color rules below
    }}
  ]
}}

Color rules (use these four exactly):
  - yellow = definition, key term, novel concept
  - blue   = mathematical formulation, model, algorithm, method
  - green  = benchmark result, dataset, empirical finding, evaluation
  - red    = open problem, limitation, contradiction, future work

Quality bar:
  - Each `text` MUST be a substring of the source content (case- and punctuation-preserving). If you cannot find a great quote, skip rather than invent.
  - Cover *different* parts of the paper (intro, method, results, limitations) when possible.
  - Skip metadata (author lists, bibliography, "Acknowledgements", "Section 3.").
  - Do NOT include the same quote twice.
  - Avoid hedge phrases ("This paper shows…"). Pull statements that *advance the argument*.

Paper title: {title}
Authors: {authors}

Abstract:
{abstract}

Source content (may be truncated):
{content}
"""

GRAPH_EXTRACTION_PROMPT = """You are building a *knowledge graph* across these research papers so a researcher can see what they share and where they diverge.

Each paper is prefixed with ``[i]`` where ``i`` is its index. **Use those indices when listing which papers a concept came from.**

Papers:
{papers}

Return ONLY a JSON object — no markdown — with this exact shape:
{{
  "nodes": [
    {{
      "label": "Concept name (≤ 60 chars, Title Case)",
      "type": "concept" | "method" | "benchmark" | "theory" | "dataset",
      "paper_indices": [0, 2, 7]                  // indices of papers that mention this concept
    }}
  ],
  "edges": [
    {{
      "source": "Concept A",                       // must match a node label exactly
      "target": "Concept B",
      "relation": "extends" | "uses" | "compares" | "improves" | "contradicts" | "related_to"
    }}
  ]
}}

Rules:
  - 12–25 nodes total — favour concepts that show up in *multiple* papers.
  - ``paper_indices`` MUST be subset of the indices shown above; integers only.
  - Edge ``source`` and ``target`` MUST be exact label matches of nodes you returned.
  - Skip generic filler ("This paper", "Method", "Approach"); aim for the actual *named* concepts (e.g. "FlashAttention", "MMLU", "Diffusion Policy").
  - Avoid duplicates; merge near-synonyms into one node.
"""


def _parse_json_response(text: str) -> dict:
    text = text.strip()
    if text.startswith("```"):
        lines = text.split("\n")
        text = "\n".join(lines[1:-1])
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        start = text.find("{")
        end = text.rfind("}") + 1
        if start != -1 and end > start:
            return json.loads(text[start:end])
        raise


def _ensure_provider_credentials() -> None:
    p = settings.llm_provider
    if p == "none":
        raise AiRoutingDisabledError()
    if p == "ollama":
        return
    if p == "openai" and not settings.openai_api_key.strip():
        raise ValueError(
            "RESONA_LLM_PROVIDER=openai requires RESONA_OPENAI_API_KEY to be set"
        )
    if p == "anthropic" and not settings.anthropic_api_key.strip():
        raise ValueError(
            "RESONA_LLM_PROVIDER=anthropic requires RESONA_ANTHROPIC_API_KEY to be set"
        )
    if p == "google" and not settings.google_api_key.strip():
        raise ValueError(
            "RESONA_LLM_PROVIDER=google requires RESONA_GOOGLE_API_KEY to be set"
        )
    if p == "kimi" and not settings.kimi_api_key.strip():
        raise ValueError(
            "RESONA_LLM_PROVIDER=kimi requires RESONA_KIMI_API_KEY to be set"
        )


@lru_cache(maxsize=1)
def _openai_client() -> AsyncOpenAI:
    return AsyncOpenAI(api_key=settings.openai_api_key)


@lru_cache(maxsize=1)
def _anthropic_client() -> AsyncAnthropic:
    return AsyncAnthropic(api_key=settings.anthropic_api_key)


@lru_cache(maxsize=1)
def _kimi_client() -> AsyncOpenAI:
    return AsyncOpenAI(
        api_key=settings.kimi_api_key,
        base_url=settings.kimi_base_url,
    )


async def _complete_ollama(user_content: str, temperature: float) -> str:
    def run() -> str:
        client = OllamaClient(host=settings.ollama_host)
        response = client.chat(
            model=settings.ollama_model,
            messages=[{"role": "user", "content": user_content}],
            options={"temperature": temperature},
        )
        return response["message"]["content"]

    return await asyncio.to_thread(run)


def _rejects_temperature(model: str) -> bool:
    """Current hosted models fix or reject a custom temperature."""
    name = model.strip().lower()
    if name.startswith(("gpt-6", "o1", "o3", "o4", "kimi-k3")):
        return True
    if name.startswith(
        (
            "claude-fable-",
            "claude-mythos-",
            "claude-opus-5",
            "claude-sonnet-5",
            "claude-haiku-5",
            "claude-opus-4-7",
            "claude-opus-4-8",
        )
    ):
        return True
    if name.startswith(("gemini-4", "gemini-3.6", "gemini-3.8")) or name == "gemini-helium":
        return True
    return False


def _temperature_error(exc: Exception) -> bool:
    return "temperature" in str(exc).lower()


async def _complete_openai(user_content: str, temperature: float) -> str:
    client = _openai_client()
    kwargs: dict = {
        "model": settings.openai_model,
        "messages": [{"role": "user", "content": user_content}],
    }
    if not _rejects_temperature(settings.openai_model):
        kwargs["temperature"] = temperature
    try:
        response = await client.chat.completions.create(**kwargs)
    except Exception as exc:
        if "temperature" not in kwargs or not _temperature_error(exc):
            raise
        kwargs.pop("temperature")
        response = await client.chat.completions.create(**kwargs)
    choice = response.choices[0].message.content
    if not choice:
        raise RuntimeError("OpenAI returned empty content")
    return choice


def _anthropic_max_tokens(model: str) -> int:
    # Thinking counts toward max_tokens on current Claude models.
    return 16384 if _rejects_temperature(model) else 8192


async def _complete_anthropic(user_content: str, temperature: float) -> str:
    client = _anthropic_client()
    kwargs: dict = {
        "model": settings.anthropic_model,
        "max_tokens": _anthropic_max_tokens(settings.anthropic_model),
        "messages": [{"role": "user", "content": user_content}],
    }
    if not _rejects_temperature(settings.anthropic_model):
        kwargs["temperature"] = temperature
    try:
        message = await client.messages.create(**kwargs)
    except Exception as exc:
        if "temperature" not in kwargs or not _temperature_error(exc):
            raise
        kwargs.pop("temperature")
        message = await client.messages.create(**kwargs)
    parts: list[str] = []
    for block in message.content:
        if block.type == "text":
            parts.append(block.text)
    if not parts:
        raise RuntimeError("Anthropic returned no text blocks")
    return "".join(parts)


async def _complete_kimi(user_content: str, temperature: float) -> str:
    client = _kimi_client()
    kwargs: dict = {
        "model": settings.kimi_model,
        "messages": [{"role": "user", "content": user_content}],
    }
    if not _rejects_temperature(settings.kimi_model):
        kwargs["temperature"] = temperature
    try:
        response = await client.chat.completions.create(**kwargs)
    except Exception as exc:
        if "temperature" not in kwargs or not _temperature_error(exc):
            raise
        kwargs.pop("temperature")
        response = await client.chat.completions.create(**kwargs)
    choice = response.choices[0].message.content
    if not choice:
        raise RuntimeError("Kimi returned empty content")
    return choice


async def _complete_google(user_content: str, temperature: float) -> str:
    import google.generativeai as genai

    genai.configure(api_key=settings.google_api_key)
    model = genai.GenerativeModel(settings.google_model)
    send_temperature = not _rejects_temperature(settings.google_model)

    def run() -> str:
        config = (
            genai.types.GenerationConfig(temperature=temperature)
            if send_temperature
            else None
        )
        response = model.generate_content(user_content, generation_config=config)
        if not response.candidates:
            raise RuntimeError("Gemini returned no candidates (blocked or empty)")
        part = response.text
        if not part:
            raise RuntimeError("Gemini returned empty text")
        return part

    return await asyncio.to_thread(run)


async def complete_chat(user_content: str, temperature: float = 0.2) -> str:
    """Single user-message completion routed by RESONA_LLM_PROVIDER."""
    _ensure_provider_credentials()
    p = settings.llm_provider
    if p == "ollama":
        return await _complete_ollama(user_content, temperature)
    if p == "openai":
        return await _complete_openai(user_content, temperature)
    if p == "anthropic":
        return await _complete_anthropic(user_content, temperature)
    if p == "google":
        return await _complete_google(user_content, temperature)
    if p == "kimi":
        return await _complete_kimi(user_content, temperature)
    raise ValueError(f"Unknown LLM provider: {p}")


async def extract_keywords(query: str) -> dict:
    text = await complete_chat(
        KEYWORD_EXTRACTION_PROMPT.format(query=query),
        temperature=0.1,
    )
    return _parse_json_response(text)


async def generate_summary(title: str, abstract: str, content: str = "") -> dict:
    text = await complete_chat(
        SUMMARIZATION_PROMPT.format(title=title, abstract=abstract, content=content[:3000]),
        temperature=0.2,
    )
    return _parse_json_response(text)


async def auto_tag(text: str) -> dict:
    out = await complete_chat(
        AUTO_TAG_PROMPT.format(text=text[:2000]),
        temperature=0.1,
    )
    return _parse_json_response(out)


async def generate_annotations(
    *,
    title: str,
    authors: list[str],
    abstract: str,
    content: str,
    max_annotations: int = 8,
) -> list[dict]:
    """NotebookLM-style structured annotations for a single paper.

    Returns a list of ``{tag, text, comment, highlight_color}`` dicts that
    are *not yet validated against the source*; the caller is expected to
    verify quotes before persisting.
    """
    prompt = ANNOTATIONS_PROMPT.format(
        max_annotations=max(2, min(20, max_annotations)),
        title=(title or "").strip()[:240] or "(untitled)",
        authors=", ".join((authors or [])[:8]) or "(unknown)",
        abstract=(abstract or "(no abstract provided)")[:2000],
        content=(content or "")[:6000],
    )
    raw = await complete_chat(prompt, temperature=0.2)
    parsed = _parse_json_response(raw)
    items = parsed.get("annotations") if isinstance(parsed, dict) else None
    if not isinstance(items, list):
        return []
    cleaned: list[dict] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        cleaned.append(
            {
                "tag": str(item.get("tag", "")).strip()[:128],
                "text": str(item.get("text", "")).strip(),
                "comment": str(item.get("comment", "")).strip(),
                "highlight_color": str(item.get("highlight_color", "yellow")).strip().lower(),
            }
        )
    return cleaned


async def extract_graph_relations(papers_text: str) -> dict:
    text = await complete_chat(
        GRAPH_EXTRACTION_PROMPT.format(papers=papers_text[:5000]),
        temperature=0.2,
    )
    return _parse_json_response(text)
