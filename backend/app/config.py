from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    database_url: str = "sqlite+aiosqlite:///./resona.db"
    ollama_host: str = "http://localhost:11434"
    ollama_model: str = "llama3"
    semantic_scholar_api_key: str = ""
    ieee_api_key: str = ""
    cors_origins: list[str] = ["http://localhost:3000"]

    model_config = {"env_prefix": "RESONA_", "env_file": ".env"}


settings = Settings()
