import type { RuntimeSettings } from "@/types";

/** Mirrors defaults in backend/app/config.py — used before first successful GET /api/settings. */
export function defaultRuntimeSettings(): RuntimeSettings {
  return {
    llm_provider: "ollama",
    ollama_host: "http://localhost:11434",
    ollama_model: "llama3",
    ollama_embed_model: "nomic-embed-text",

    openai_api_key: "",
    openai_api_key__set: false,
    openai_model: "gpt-6-luna",
    openai_embed_model: "text-embedding-3-small",

    anthropic_api_key: "",
    anthropic_api_key__set: false,
    anthropic_model: "claude-haiku-5-5",

    google_api_key: "",
    google_api_key__set: false,
    google_model: "gemini-helium",
    google_embed_model: "gemini-embedding-2",

    kimi_api_key: "",
    kimi_api_key__set: false,
    kimi_model: "kimi-k3.1-pro",
    kimi_base_url: "https://api.moonshot.ai/v1",
    kimi_embed_model: "moonshot-embedding-v1",

    voyage_api_key: "",
    voyage_api_key__set: false,
    voyage_model: "voyage-4",

    semantic_scholar_api_key: "",
    semantic_scholar_api_key__set: false,
    ieee_api_key: "",
    ieee_api_key__set: false,
  };
}
