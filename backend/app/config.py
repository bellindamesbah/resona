from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings

LlmProvider = Literal["none", "ollama", "openai", "anthropic", "google", "kimi"]


class Settings(BaseSettings):
    database_url: str = "sqlite+aiosqlite:///./resona.db"
    ollama_host: str = "http://localhost:11434"
    ollama_model: str = "llama3"
    # Paid / remote APIs: set RESONA_LLM_PROVIDER and the matching API key + model.
    llm_provider: LlmProvider = Field(
        default="ollama",
        description="none (disabled) or ollama (local) / openai / anthropic / google / kimi",
    )
    openai_api_key: str = ""
    openai_model: str = "gpt-6-luna"
    anthropic_api_key: str = ""
    anthropic_model: str = "claude-haiku-5-5"
    google_api_key: str = ""
    google_model: str = "gemini-helium"
    kimi_api_key: str = ""
    kimi_model: str = "kimi-k3.1-pro"
    kimi_base_url: str = "https://api.moonshot.ai/v1"
    # Embedding model overrides per provider. The active embedding provider
    # follows `llm_provider`, except Anthropic (no native embeddings) which
    # falls back to `voyage` -> `openai` -> `ollama` based on which key is set.
    ollama_embed_model: str = "nomic-embed-text"
    openai_embed_model: str = "text-embedding-3-small"
    google_embed_model: str = "gemini-embedding-2"
    kimi_embed_model: str = "moonshot-embedding-v1"
    voyage_api_key: str = ""
    voyage_model: str = "voyage-4"
    semantic_scholar_api_key: str = ""
    ieee_api_key: str = ""
    cors_origins: list[str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
    ]
    data_dir: str = "./data"

    model_config = {"env_prefix": "RESONA_", "env_file": ".env"}


settings = Settings()
