"""Strict Pydantic v2 schemas for Phase 2 image & vector pipeline endpoints."""

from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.prepress import BoundingBoxMm


class RemoveBgResponse(BaseModel):
    """Background removal output returned as a transparent PNG data URL."""

    data_url: str
    image_base64: str
    width_px: int = Field(..., gt=0)
    height_px: int = Field(..., gt=0)
    engine: Literal["rembg", "opencv_fallback", "custom"]


class AutoTraceResponse(BaseModel):
    """Die-cut & white ink mask SVG paths strictly in millimeters (local artwork origin)."""

    width_px: int = Field(..., gt=0)
    height_px: int = Field(..., gt=0)
    artwork_width_mm: float = Field(..., gt=0)
    artwork_height_mm: float = Field(..., gt=0)
    offset_mm: float = Field(..., ge=0)
    choke_mm: float = Field(..., le=0)
    die_cut_svg_path_mm: str
    white_ink_svg_path_mm: str
    die_cut_bounds_mm: BoundingBoxMm | None = None
    white_ink_bounds_mm: BoundingBoxMm | None = None
    die_cut_layer_id: Literal["die_cut"] = "die_cut"
    white_ink_layer_id: Literal["white_ink_mask"] = "white_ink_mask"


class QuickTraceResponse(BaseModel):
    """Bitmap-to-SVG vectorization output generated via VTracer."""

    svg_content: str
    svg_data_url: str
    width_px: int = Field(..., gt=0)
    height_px: int = Field(..., gt=0)
    width_mm: float = Field(..., gt=0)
    height_mm: float = Field(..., gt=0)
    colormode: Literal["color", "binary"]
    trace_mode: Literal["quick", "high_quality"] = "quick"
    path_count: int = Field(default=0, ge=0)
