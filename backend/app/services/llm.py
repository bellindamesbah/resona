import json
import ollama as ollama_client

from app.config import settings

KEYWORD_EXTRACTION_PROMPT = """You are a research assistant. Given a user's research query, extract structured keywords and assess clarity.

Respond ONLY with valid JSON in this exact format:
{{
  "keywords": ["keyword1", "keyword2", ...],
  "categories": ["category1", "category2", ...],
  "needs_clarification": false,
  "clarification_questions": []
}}

If the query is too vague or ambiguous, set needs_clarification to true and provide 1-3 specific questions.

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

GRAPH_EXTRACTION_PROMPT = """Given these research papers, extract concepts and their relationships for a knowledge graph.

Papers:
{papers}

Respond ONLY with valid JSON:
{{
  "nodes": [
    {{"label": "concept name", "type": "concept|method|benchmark|theory"}},
    ...
  ],
  "edges": [
    {{"source": "concept A", "target": "concept B", "relation": "extends|uses|compares|improves|contradicts"}},
    ...
  ]
}}"""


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


async def extract_keywords(query: str) -> dict:
    response = ollama_client.chat(
        model=settings.ollama_model,
        messages=[{"role": "user", "content": KEYWORD_EXTRACTION_PROMPT.format(query=query)}],
        options={"temperature": 0.1},
    )
    return _parse_json_response(response["message"]["content"])


async def generate_summary(title: str, abstract: str, content: str = "") -> dict:
    response = ollama_client.chat(
        model=settings.ollama_model,
        messages=[{
            "role": "user",
            "content": SUMMARIZATION_PROMPT.format(title=title, abstract=abstract, content=content[:3000]),
        }],
        options={"temperature": 0.2},
    )
    return _parse_json_response(response["message"]["content"])


async def auto_tag(text: str) -> dict:
    response = ollama_client.chat(
        model=settings.ollama_model,
        messages=[{"role": "user", "content": AUTO_TAG_PROMPT.format(text=text[:2000])}],
        options={"temperature": 0.1},
    )
    return _parse_json_response(response["message"]["content"])


async def extract_graph_relations(papers_text: str) -> dict:
    response = ollama_client.chat(
        model=settings.ollama_model,
        messages=[{"role": "user", "content": GRAPH_EXTRACTION_PROMPT.format(papers=papers_text[:5000])}],
        options={"temperature": 0.2},
    )
    return _parse_json_response(response["message"]["content"])
