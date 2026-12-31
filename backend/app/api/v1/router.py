"""API v1 router aggregator."""

from fastapi import APIRouter

from app.api.v1 import export, health, image, layout, prepress, shaping

api_v1_router = APIRouter()
api_v1_router.include_router(health.router)
api_v1_router.include_router(prepress.router)
api_v1_router.include_router(image.router)
api_v1_router.include_router(layout.router)
api_v1_router.include_router(export.router)
api_v1_router.include_router(shaping.router)
