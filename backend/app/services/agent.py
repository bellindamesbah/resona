"""Lightweight agent loop for the chat tab.

Why this exists
---------------
Before this, every chat message hit ``POST /api/research`` and span up a
brand-new ``ResearchProject`` — which is why a single conversation showed up
as three sidebar rows. The chat UI treats the project as a *workspace*, so
the agent should reason inside that workspace, calling tools that operate
on its papers, chunks, and notes.

Design
------
* The conversation lives in ``chat_messages`` (one row per turn).
* Each user turn calls ``run_agent_turn(...)`` which:
    1. Loads recent messages as memory ("memory palace" = the project).
    2. Asks the LLM to either produce a final answer **or** emit a single
       tool call as a JSON object on the first line of its response.
    3. If a tool was called, executes it, appends the result, and asks the
       LLM again. Loops up to ``MAX_STEPS``.
* All tools are local to the project and read from the database. No web /
  external memory layers — keeping it open-source friendly.

Tools
-----
* ``list_papers``        — titles + sources currently indexed
* ``search_papers``      — fetch papers with ``fetch_papers_exact`` (quota +
                           dedupe across HF / arXiv / SS / IEEE)
* ``retrieve_passages``  — RAG over indexed chunks
* ``recall``             — read older messages in this project as memory
* ``finish``             — emits the final answer back to the user

The agent is intentionally LLM-friendly: tools are JSON objects, so any
provider can produce them without "function calling" support.
"""

from __future__ import annotations

import json
import logging
import re
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ChatMessage, Paper, ResearchProject
from app.services import citations as citations_service
from app.services.llm import complete_chat

log = logging.getLogger(__name__)

MAX_STEPS = 4
RECENT_TURNS = 12

SYSTEM_PROMPT = """You are Resona, an open-source research agent. Each user
works inside a "project" which contains: a research query, a keyword list,
fetched papers, indexed text chunks, and the prior turns of this chat.

Every turn you MUST do exactly ONE of the following — nothing else:
  (A) Reply with a single JSON object that calls a tool. Output ONLY the JSON
      object — no prose before or after, no markdown, no code fences, no
      "Here's a JSON object…", no "Let me know if…". The very first character
      of your response must be `{` and the very last must be `}`.
  (B) Reply with a final answer to the user using the `finish` tool, e.g.
      {"tool": "finish", "arguments": {"answer": "...markdown..."}}

NEVER ask the user for permission to call a tool. NEVER show the user what
JSON you're about to send. Just call it. The frontend renders tool calls as
small status pills automatically.

Available tools:
  - list_papers          {}                              -> titles in this project
  - search_papers        {"keywords": ["..."], "max_results": N}
                                                         -> persist up to N *new,distinct*
                                                            papers into this project (N capped at backend fuse)
  - retrieve_passages    {"query": "...", "top_k": 5}    -> grounded passages
  - recall               {"limit": 20}                   -> older messages in this project
  - finish               {"answer": "..."}               -> final reply to the user

Routing rules:
  - If the user says "more papers", "fetch more", "find more sources", "every
    paper on the topic", or otherwise asks to expand the corpus → call
    `search_papers` with sharpened keywords (re-use / refine the project's
    keyword list; never copy the user's whole sentence).
  - Before making factual claims about the project's papers, call
    `retrieve_passages` and cite paper titles in your final answer.
  - Use `recall` only when the user references something earlier in the chat
    that isn't in the visible window.
  - When you have enough context to answer, call `finish` with a concise,
    well-structured markdown reply.

Examples (study the *exact* shape — only the JSON, nothing else):

User: more papers please
Assistant: {"tool": "search_papers", "arguments": {"keywords": ["arabic dialect ASR", "MGB-3", "QASR", "Casablanca dataset"], "max_results": 12}}

User: what does QASR cover?
Assistant: {"tool": "retrieve_passages", "arguments": {"query": "QASR dataset coverage hours dialects", "top_k": 5}}

User: thanks, summarize what we have
Assistant: {"tool": "finish", "arguments": {"answer": "We have N papers across X dialects. Top systems: ..."}}
"""


@dataclass
class AgentResult:
    final_text: str
    steps: list[dict[str, Any]]


def _to_message_role(role: str) -> str:
    return role if role in {"user", "assistant", "system", "tool"} else "user"


def _format_history(rows: list[ChatMessage]) -> str:
    """Render history for the prompt — keep last N turns to stay small."""
    rows = rows[-RECENT_TURNS:]
    parts = []
    for r in rows:
        tag = _to_message_role(r.role).upper()
        body = r.content.strip()
        if r.role == "tool" and isinstance(r.extra, dict):
            tool = r.extra.get("tool", "tool")
            body = f"[result of {tool}]\n{body}"
        parts.append(f"[{tag}] {body}")
    return "\n\n".join(parts)


_KNOWN_TOOLS = {"list_papers", "search_papers", "retrieve_passages", "recall", "finish"}


def _scan_braced_objects(text: str):
    """Yield every balanced ``{...}`` slice from ``text``.

    This is intentionally tolerant: it walks the string, opens a candidate
    region on each ``{``, balances braces while ignoring those inside
    double-quoted strings, and yields the slice on close. Supports nested
    objects so JSON like ``{"tool": "x", "arguments": {"k": 1}}`` is found
    even if it sits inside a longer prose paragraph.
    """
    i, n = 0, len(text)
    while i < n:
        if text[i] != "{":
            i += 1
            continue
        depth = 0
        in_str = False
        esc = False
        for j in range(i, n):
            ch = text[j]
            if in_str:
                if esc:
                    esc = False
                elif ch == "\\":
                    esc = True
                elif ch == '"':
                    in_str = False
                continue
            if ch == '"':
                in_str = True
                continue
            if ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    yield text[i : j + 1]
                    i = j + 1
                    break
        else:
            return
        if depth != 0:
            return


def _try_parse_tool_call(text: str) -> dict[str, Any] | None:
    """Find a tool call in the LLM output, even when wrapped in prose.

    The previous version required the JSON object to be the very first
    thing in the response. In practice, smaller open-source LLMs love to
    narrate ("Sure! Here's a JSON object: {...} Let me know if…"), which
    caused the tool call to leak straight to the user. We now scan the
    whole response for any balanced ``{...}`` whose ``"tool"`` field is
    one of our known tool names.
    """
    stripped = text.strip()
    if stripped.startswith("```"):
        stripped = re.sub(r"^```[a-zA-Z]*\n?|```\s*$", "", stripped).strip()

    for chunk in _scan_braced_objects(stripped):
        try:
            obj = json.loads(chunk)
        except json.JSONDecodeError:
            continue
        if not isinstance(obj, dict):
            continue
        tool = obj.get("tool")
        if isinstance(tool, str) and tool in _KNOWN_TOOLS:
            return obj
    return None


# ---------------------------------------------------------------------------
# Tools
# ---------------------------------------------------------------------------


async def _tool_list_papers(db: AsyncSession, project_id: int, _: dict) -> str:
    rows = (
        await db.execute(
            select(Paper).where(Paper.project_id == project_id).order_by(Paper.id)
        )
    ).scalars().all()
    if not rows:
        return "No papers in this project yet."
    lines = []
    for p in rows[:40]:
        authors = ", ".join((p.authors or [])[:2])
        if isinstance(p.authors, list) and len(p.authors) > 2:
            authors += " et al."
        lines.append(f"#{p.id} [{p.source}] {p.title} — {authors}")
    return "\n".join(lines)


async def _tool_search_papers(db: AsyncSession, project_id: int, args: dict) -> str:
    """Ask each source sequentially until we've accumulated ``max_results`` unique rows."""
    import asyncio as _asyncio
    from contextlib import suppress

    from sqlalchemy import func

    from app.models import Paper
    from app.services import analyzer
    from app.services.paper_fetcher import MAX_USER_QUOTA_HARD, dedupe_seed_from_rows, fetch_papers_exact
    from app.services.research_runner import _persist_papers, _set_progress

    keywords = args.get("keywords") or []
    if not isinstance(keywords, list) or not all(isinstance(k, str) for k in keywords):
        return "search_papers needs `keywords: [string, ...]`"
    keywords = [k.strip() for k in keywords if k.strip()]
    if not keywords:
        return "search_papers needs at least one non-empty keyword."

    raw_n = args.get("max_results")
    try:
        requested = int(raw_n) if raw_n is not None else 30
    except (TypeError, ValueError):
        requested = 30
    requested = max(1, min(requested, MAX_USER_QUOTA_HARD))

    project = (
        await db.execute(select(ResearchProject).where(ResearchProject.id == project_id))
    ).scalar_one_or_none()

    current_count = int(
        (
            await db.execute(
                select(func.count(Paper.id)).where(Paper.project_id == project_id)
            )
        ).scalar_one()
        or 0
    )

    existing_rows = (
        await db.execute(select(Paper).where(Paper.project_id == project_id))
    ).scalars().all()
    preload = dedupe_seed_from_rows(
        {
            "title": p.title or "",
            "url": p.url or "",
            "pdf_url": p.pdf_url or "",
            "source": p.source or "",
        }
        for p in existing_rows
    )

    await _set_progress(
        db,
        project_id,
        status="processing",
        target=current_count + requested,
        fetched=current_count,
        error=None,
    )

    new_accum: list[int] = []

    async def on_phase(_source: str, batch: list[dict]) -> None:
        if not batch:
            return
        fresh_ids = await _persist_papers(db, project_id, batch)
        new_accum.extend(fresh_ids)
        await db.commit()
        count = (
            await db.execute(
                select(func.count(Paper.id)).where(Paper.project_id == project_id)
            )
        ).scalar_one() or 0
        await _set_progress(db, project_id, fetched=int(count))

    try:
        merged_list = await fetch_papers_exact(
            keywords,
            requested,
            on_batch=on_phase,
            preload_fingerprints=preload,
        )
    except Exception as exc:
        await _set_progress(db, project_id, status="failed", error=str(exc))
        return f"search_papers failed: {exc}"

    new_count = int(
        (
            await db.execute(
                select(func.count(Paper.id)).where(Paper.project_id == project_id)
            )
        ).scalar_one()
        or 0
    )
    await _set_progress(db, project_id, status="completed", fetched=new_count)

    if project is not None:
        merged_kw = list(dict.fromkeys([*(project.keywords or []), *keywords]))
        if merged_kw != (project.keywords or []):
            project.keywords = merged_kw
            await db.commit()

    if new_accum:
        with suppress(Exception):
            _asyncio.create_task(analyzer.analyze_papers_background(new_accum))

    if not merged_list:
        return "No papers found for those keywords. Try broader terms or alternate phrasing."

    sample = ", ".join(p["title"][:72] for p in merged_list[:3])
    got_new = len(new_accum)
    note = ""
    if len(merged_list) < requested:
        note = (
            f" Note: only {len(merged_list)} distinct new candidates matched the query across APIs "
            f"(you asked for {requested})."
        )
    return (
        f"Saved {got_new} new papers (target was {requested} fresh matches not already in this project). "
        f"Total papers now: {new_count}.{note}"
        + (f" Examples: {sample}" if sample else "")
    )


async def _tool_retrieve_passages(db: AsyncSession, project_id: int, args: dict) -> str:
    query = (args.get("query") or "").strip()
    if not query:
        return "retrieve_passages needs a non-empty `query`"
    top_k = int(args.get("top_k") or 5)
    hits = await citations_service.generate_for_claim(
        db, project_id, query, top_k=top_k
    )
    if not hits:
        return (
            "No matching passages — either no papers are indexed yet (Citations tab > "
            "Index in background) or the embedding provider is misconfigured."
        )
    lines = []
    for h in hits:
        snippet = h.quote.strip().replace("\n", " ")
        if len(snippet) > 600:
            snippet = snippet[:600] + "…"
        lines.append(
            f"- ({h.score:.2f}) {h.title} [paper #{h.paper_id}, chunk #{h.chunk_id}]\n  > {snippet}"
        )
    return "\n".join(lines)


async def _tool_recall(db: AsyncSession, project_id: int, args: dict) -> str:
    limit = int(args.get("limit") or 20)
    rows = (
        await db.execute(
            select(ChatMessage)
            .where(ChatMessage.project_id == project_id)
            .order_by(ChatMessage.id.desc())
            .limit(limit)
        )
    ).scalars().all()
    if not rows:
        return "No prior messages in this project."
    rows = list(reversed(rows))
    return _format_history(rows)


TOOLS = {
    "list_papers": _tool_list_papers,
    "search_papers": _tool_search_papers,
    "retrieve_passages": _tool_retrieve_passages,
    "recall": _tool_recall,
}


# ---------------------------------------------------------------------------
# Driver
# ---------------------------------------------------------------------------


async def run_agent_turn(
    db: AsyncSession,
    project: ResearchProject,
    user_text: str,
) -> AgentResult:
    """Execute one user turn end-to-end, persisting messages as we go."""
    user_msg = ChatMessage(project_id=project.id, role="user", content=user_text, extra={})
    db.add(user_msg)
    await db.commit()
    await db.refresh(user_msg)

    history = (
        await db.execute(
            select(ChatMessage)
            .where(ChatMessage.project_id == project.id)
            .order_by(ChatMessage.id)
        )
    ).scalars().all()

    steps: list[dict[str, Any]] = []
    final_text: str | None = None

    for step in range(MAX_STEPS):
        rendered_history = _format_history(history)
        prompt = (
            SYSTEM_PROMPT
            + "\n\nProject: "
            + (project.query or "")[:500]
            + "\nKeywords: "
            + ", ".join(project.keywords or [])
            + "\n\n--- transcript ---\n"
            + rendered_history
            + "\n\n[ASSISTANT]"
        )
        try:
            raw = await complete_chat(prompt, temperature=0.2)
        except Exception as exc:
            final_text = f"LLM error: {exc}. Check your provider settings."
            break

        call = _try_parse_tool_call(raw)
        if call is None:
            final_text = raw.strip()
            break

        tool_name = str(call.get("tool", ""))
        args = call.get("arguments", {}) or {}

        if tool_name == "finish":
            final_text = str(args.get("answer") or "").strip() or raw.strip()
            steps.append({"tool": "finish", "arguments": args})
            break

        handler = TOOLS.get(tool_name)
        if handler is None:
            tool_output = f"Unknown tool: {tool_name}. Allowed: {sorted(TOOLS) + ['finish']}"
        else:
            try:
                tool_output = await handler(db, project.id, args)
            except Exception as exc:
                log.exception("agent tool %s failed", tool_name)
                tool_output = f"Tool {tool_name} failed: {exc}"

        steps.append({"tool": tool_name, "arguments": args, "output": tool_output[:1000]})
        tool_msg = ChatMessage(
            project_id=project.id,
            role="tool",
            content=tool_output,
            extra={"tool": tool_name, "arguments": args},
        )
        db.add(tool_msg)
        await db.commit()
        await db.refresh(tool_msg)
        history.append(tool_msg)

    if final_text is None:
        final_text = (
            "I couldn't finish this turn within my tool-call budget. "
            "Try rephrasing or checking the project's papers / index."
        )

    assistant_msg = ChatMessage(
        project_id=project.id,
        role="assistant",
        content=final_text,
        extra={"steps": steps},
    )
    db.add(assistant_msg)
    await db.commit()
    await db.refresh(assistant_msg)

    return AgentResult(final_text=final_text, steps=steps)
