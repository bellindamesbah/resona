"""Runtime overrides for `Settings`.

The base `Settings` object is loaded from environment + `.env` at import
time. This module lets the UI mutate provider, model, and API-key fields
at runtime and persists them to a JSON file on the backend host so they
survive restarts. It deliberately does not change CORS, database URL, or
any non-LLM settings.

Storage: `<cwd>/.resona-runtime.json` by default. Gitignored. Contains
secrets, so file mode is set to 0600.
"""

from __future__ import annotations

import json
import logging
import os
from pathlib import Path

from app.config import settings

log = logging.getLogger(__name__)

RUNTIME_FILE = Path(os.environ.get("RESONA_RUNTIME_FILE", ".resona-runtime.json"))

# Only these fields are user-editable from the UI. Everything else stays
# in env / .env and requires a restart.
EDITABLE_FIELDS: set[str] = {
    "llm_provider",
    "ollama_host",
    "ollama_model",
    "ollama_embed_model",
    "openai_api_key",
    "openai_model",
    "openai_embed_model",
    "anthropic_api_key",
    "anthropic_model",
    "google_api_key",
    "google_model",
    "google_embed_model",
    "kimi_api_key",
    "kimi_model",
    "kimi_base_url",
    "kimi_embed_model",
    "voyage_api_key",
    "voyage_model",
    "semantic_scholar_api_key",
    "ieee_api_key",
}

# Secret-like fields are masked when sent back to the UI.
SECRET_FIELDS: set[str] = {
    "openai_api_key",
    "anthropic_api_key",
    "google_api_key",
    "kimi_api_key",
    "voyage_api_key",
    "semantic_scholar_api_key",
    "ieee_api_key",
}


def load_overrides() -> None:
    """Apply persisted overrides to the live `settings` object."""
    if not RUNTIME_FILE.exists():
        return
    try:
        data = json.loads(RUNTIME_FILE.read_text())
    except (OSError, json.JSONDecodeError) as exc:
        log.warning("Failed to load runtime settings from %s: %s", RUNTIME_FILE, exc)
        return
    for key, value in data.items():
        if key in EDITABLE_FIELDS:
            try:
                setattr(settings, key, value)
            except Exception as exc:
                log.warning("Skipping invalid runtime setting %s: %s", key, exc)


def save_overrides(updates: dict[str, object]) -> None:
    """Persist + apply a partial update.

    Unknown / non-editable keys are silently dropped. Empty strings are
    treated as 'unset this override' relative to the baseline `.env`.
    """
    filtered = {k: v for k, v in updates.items() if k in EDITABLE_FIELDS}

    existing: dict[str, object] = {}
    if RUNTIME_FILE.exists():
        try:
            existing = json.loads(RUNTIME_FILE.read_text())
        except (OSError, json.JSONDecodeError):
            existing = {}

    existing.update(filtered)
    # Drop empty-string overrides so the `.env` value wins again.
    cleaned = {k: v for k, v in existing.items() if v not in ("", None)}

    tmp = RUNTIME_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(cleaned, indent=2, sort_keys=True))
    os.chmod(tmp, 0o600)
    tmp.replace(RUNTIME_FILE)

    for key, value in filtered.items():
        try:
            setattr(settings, key, value)
        except Exception as exc:
            log.warning("Could not apply runtime setting %s: %s", key, exc)

    _invalidate_provider_caches()


def _invalidate_provider_caches() -> None:
    """Clear lru_cached provider clients so the new key/base URL is picked up."""
    try:
        from app.services import embeddings, llm
    except Exception:
        return
    for fn in (
        getattr(llm, "_openai_client", None),
        getattr(llm, "_anthropic_client", None),
        getattr(llm, "_kimi_client", None),
        getattr(embeddings, "_openai_embed_client", None),
        getattr(embeddings, "_kimi_embed_client", None),
    ):
        if fn is not None and hasattr(fn, "cache_clear"):
            fn.cache_clear()


def current_view() -> dict[str, object]:
    """Snapshot of the editable fields with secrets masked."""
    out: dict[str, object] = {}
    for field in EDITABLE_FIELDS:
        value = getattr(settings, field, "")
        if field in SECRET_FIELDS and isinstance(value, str) and value:
            out[field] = "********"
            out[f"{field}__set"] = True
        else:
            out[field] = value
            if field in SECRET_FIELDS:
                out[f"{field}__set"] = False
    return out
