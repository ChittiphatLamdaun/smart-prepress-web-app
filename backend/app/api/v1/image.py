"""Phase 2 image & vector pipeline endpoints: remove-bg, auto-trace, quick-trace."""

from typing import Literal

from fastapi import APIRouter, File, Form, HTTPException, UploadFile, status
from starlette.concurrency import run_in_threadpool

from app.schemas.image_pipeline import (
    AutoTraceResponse,
    DieCutMode,
    KeychainHolePosition,
    KeychainHoleStyle,
    QuickTraceResponse,
    RemoveBgResponse,
    StandeeBaseShape,
)
from app.services.bg_remover import remove_background_bytes
from app.services.tracer import auto_trace_image, quick_trace_image

router = APIRouter(prefix="/image", tags=["image-pipeline"])


@router.post("/remove-bg", response_model=RemoveBgResponse)
async def post_remove_bg(file: UploadFile = File(...)) -> RemoveBgResponse:
    """Remove background from an uploaded PNG/JPEG and return a transparent PNG."""
    raw_bytes = await file.read()
    try:
        return await run_in_threadpool(remove_background_bytes, raw_bytes)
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
    die_cut_mode: DieCutMode = Form("standard"),
    hole_diameter_mm: float = Form(3.0),
    hole_ear_border_mm: float = Form(2.5),
    hole_style: KeychainHoleStyle = Form("ear"),
    hole_position: KeychainHolePosition = Form("top_center"),
    hole_x_mm: float | None = Form(None),
    hole_y_mm: float | None = Form(None),
    standee_tab_count: int = Form(1),
    standee_tab_width_mm: float = Form(20.0),
    standee_tab_height_mm: float = Form(3.2),
    standee_material_thickness_mm: float = Form(3.0),
    standee_slot_tolerance_mm: float = Form(-0.1),
    standee_tab_offset_x_mm: float = Form(0.0),
    standee_tab_spacing_mm: float = Form(16.0),
    standee_base_shape: StandeeBaseShape = Form("oval"),
    standee_base_width_mm: float | None = Form(None),
    standee_base_height_mm: float | None = Form(None),
) -> AutoTraceResponse:
    """Generate die_cut (Standard / Keychain / Standee+Base) and white_ink_mask SVG paths in mm."""
    raw_bytes = await file.read()
    if standee_tab_count not in (1, 2):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="standee_tab_count must be 1 or 2.",
        )
    tab_count_literal: Literal[1, 2] = 2 if standee_tab_count == 2 else 1
    try:
        return await run_in_threadpool(
            auto_trace_image,
            image_bytes=raw_bytes,
            offset_mm=offset_mm,
            choke_mm=choke_mm,
            target_width_mm=target_width_mm,
            target_height_mm=target_height_mm,
            die_cut_mode=die_cut_mode,
            hole_diameter_mm=hole_diameter_mm,
            hole_ear_border_mm=hole_ear_border_mm,
            hole_style=hole_style,
            hole_position=hole_position,
            hole_x_mm=hole_x_mm,
            hole_y_mm=hole_y_mm,
            standee_tab_count=tab_count_literal,
            standee_tab_width_mm=standee_tab_width_mm,
            standee_tab_height_mm=standee_tab_height_mm,
            standee_material_thickness_mm=standee_material_thickness_mm,
            standee_slot_tolerance_mm=standee_slot_tolerance_mm,
            standee_tab_offset_x_mm=standee_tab_offset_x_mm,
            standee_tab_spacing_mm=standee_tab_spacing_mm,
            standee_base_shape=standee_base_shape,
            standee_base_width_mm=standee_base_width_mm,
            standee_base_height_mm=standee_base_height_mm,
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
        return await run_in_threadpool(
            quick_trace_image,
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
