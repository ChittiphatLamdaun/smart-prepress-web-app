"""Phase 2 image & vector pipeline endpoints: remove-bg, auto-trace, quick-trace."""

from typing import Literal

from fastapi import APIRouter, File, Form, HTTPException, UploadFile, status

from app.schemas.image_pipeline import (
    AutoTraceResponse,
    QuickTraceResponse,
    RemoveBgResponse,
)
from app.services.bg_remover import remove_background_bytes
from app.services.tracer import auto_trace_image, quick_trace_image

router = APIRouter(prefix="/image", tags=["image-pipeline"])


@router.post("/remove-bg", response_model=RemoveBgResponse)
async def post_remove_bg(file: UploadFile = File(...)) -> RemoveBgResponse:
    """Remove background from an uploaded PNG/JPEG and return a transparent PNG."""
    raw_bytes = await file.read()
    try:
        return remove_background_bytes(raw_bytes)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@router.post("/auto-trace", response_model=AutoTraceResponse)
async def post_auto_trace(
    file: UploadFile = File(...),
    offset_mm: float = Form(2.0),
    choke_mm: float = Form(-0.2),
    target_width_mm: float | None = Form(None),
    target_height_mm: float | None = Form(None),
) -> AutoTraceResponse:
    """Generate smooth die_cut (+offset_mm) and white_ink_mask (choke_mm) SVG paths in mm."""
    raw_bytes = await file.read()
    try:
        return auto_trace_image(
            image_bytes=raw_bytes,
            offset_mm=offset_mm,
            choke_mm=choke_mm,
            target_width_mm=target_width_mm,
            target_height_mm=target_height_mm,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@router.post("/quick-trace", response_model=QuickTraceResponse)
async def post_quick_trace(
    file: UploadFile = File(...),
    colormode: Literal["color", "binary"] = Form("color"),
    filter_speckle: int = Form(4),
    trace_mode: Literal["quick", "high_quality"] = Form("quick"),
    curve_mode: Literal["spline", "polygon"] = Form("spline"),
    quality: int | None = Form(None),
    sharpness: int | None = Form(None),
    remove_background: bool = Form(True),
    max_colors: int | None = Form(None),
) -> QuickTraceResponse:
    """Vectorize a bitmap image into an SVG string via VTracer (Quick or High Quality)."""
    raw_bytes = await file.read()
    try:
        return quick_trace_image(
            image_bytes=raw_bytes,
            colormode=colormode,
            filter_speckle=filter_speckle,
            trace_mode=trace_mode,
            curve_mode=curve_mode,
            quality=quality,
            sharpness=sharpness,
            remove_background=remove_background,
            max_colors=max_colors,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
