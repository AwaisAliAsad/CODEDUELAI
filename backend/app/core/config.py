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

    class Config:
        env_file = ".env"


settings = Settings()
