from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    """App settings. Values can be overridden in a .env file."""

    DATABASE_URL: str = "sqlite:///./codeduel.db"
    SECRET_KEY: str = "dev-secret-key-change-in-production"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 1440
    FRONTEND_URL: str = "http://localhost:3000"
    CHROMA_PATH: str = "./chroma_db"
    EMBEDDING_MODEL: str = "all-MiniLM-L6-v2"
    # Local model that makes Nova speak naturally (no external API). Set False to use templates only.
    LLM_ENABLED: bool = True
    LLM_MODEL: str = "Qwen/Qwen2.5-1.5B-Instruct"
    UPLOAD_DIR: str = "./uploads"
    # Interview integrity: encryption key for evidence and notes (falls back to SECRET_KEY)
    INTEGRITY_KEY: str = ""
    # Integrity events and live monitoring data are deleted this many days after an interview ends
    INTEGRITY_RETENTION_DAYS: int = 180
    CONSENT_VERSION: str = "2026-12"
    # AI interviewer (SRS FR4.1, FR4.5). Any OpenAI-compatible chat API works:
    #   openai  GPT-4o, paid, also gives Nova the OpenAI voice
    #   groq    free tier, very fast, default model openai/gpt-oss-120b (https://console.groq.com/keys)
    #   gemini  free tier (https://aistudio.google.com/apikey)
    # Empty key = the offline RAG interviewer is used.
    AI_PROVIDER: str = "openai"
    AI_API_KEY: str = ""
    AI_MODEL: str = ""  # empty = the provider's default model (services/gpt.py)
    OPENAI_API_KEY: str = ""  # same as AI_API_KEY with AI_PROVIDER=openai
    OPENAI_MODEL: str = "gpt-4o"
    # Natural interviewer voice (SRS FE-4, OpenAI TTS). Only with OpenAI; otherwise the free Kokoro voice in the browser.
    OPENAI_TTS_MODEL: str = "gpt-4o-mini-tts"
    GROQ_TTS_VOICE: str = "hannah"  # Groq Orpheus voices: hannah, diana, autumn, austin, daniel, troy
    # Groq's free tier allows Orpheus 3600 characters a day. An interview only starts with this voice
    # when enough is left for the whole interview, so Nova's voice never changes half way.
    GROQ_TTS_DAILY_CHARS: int = 3600
    VOICE_INTERVIEW_CHARS: int = 2200
    OPENAI_TTS_VOICE: str = "coral"

    class Config:
        env_file = ".env"


settings = Settings()
