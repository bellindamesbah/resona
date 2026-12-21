from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app import runtime_settings

router = APIRouter(prefix="/api/settings", tags=["settings"])


class SettingsUpdate(BaseModel):
    """Partial update. Any of the editable fields can be sent.

    Send an empty string for a secret to clear the runtime override and
    fall back to the value from `.env` (or empty if none).
    """

    llm_provider: str | None = None

    ollama_host: str | None = None
    ollama_model: str | None = None
    ollama_embed_model: str | None = None

    openai_api_key: str | None = None
    openai_model: str | None = None
    openai_embed_model: str | None = None

    anthropic_api_key: str | None = None
    anthropic_model: str | None = None

    google_api_key: str | None = None
    google_model: str | None = None
    google_embed_model: str | None = None

    kimi_api_key: str | None = None
    kimi_model: str | None = None
    kimi_base_url: str | None = None
    kimi_embed_model: str | None = None

    voyage_api_key: str | None = None
    voyage_model: str | None = None

    semantic_scholar_api_key: str | None = None
    ieee_api_key: str | None = None


VALID_PROVIDERS = {"none", "ollama", "openai", "anthropic", "google", "kimi"}


@router.get("")
async def get_settings():
    return runtime_settings.current_view()


@router.put("")
async def update_settings(body: SettingsUpdate):
    payload = body.model_dump(exclude_none=True)

    if "llm_provider" in payload and payload["llm_provider"] not in VALID_PROVIDERS:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid provider '{payload['llm_provider']}'. "
            f"Allowed: {sorted(VALID_PROVIDERS)}",
        )

    runtime_settings.save_overrides(payload)
    return runtime_settings.current_view()
