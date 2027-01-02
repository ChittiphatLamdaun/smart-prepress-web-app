"""Application configuration settings for Smart Prepress API."""

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings with safe local defaults."""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    APP_NAME: str = "Smart Prepress API"
    APP_VERSION: str = "1.1.1"
    GITHUB_REPO: str = "ChittiphatLamdaun/smart-prepress-web-app"
    API_V1_PREFIX: str = "/api/v1"
    ENVIRONMENT: str = "development"

    CORS_ORIGINS: list[str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]

    SCREEN_DPI: float = 96.0
    PRINT_DPI: float = 300.0
    MM_PER_INCH: float = 25.4


settings = Settings()
