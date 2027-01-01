"""Health check endpoint."""

import os

from fastapi import APIRouter

from app.core.config import settings
from app.services.bg_remover import is_ai_bg_model_cached

router = APIRouter(tags=["health"])


@router.get("/health")
def health_check() -> dict[str, str | bool]:
    """Service readiness & desktop offline-capability check."""
    return {
        "status": "ok",
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "desktop_mode": os.environ.get("SMART_PREPRESS_DESKTOP") == "1",
        "ai_bg_model_ready": is_ai_bg_model_cached(),
    }
