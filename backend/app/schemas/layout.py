"""Strict Pydantic v2 schemas for Phase 3 Auto Duplicate & Smart Nesting."""

from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.prepress import BoundingBoxMm, SafeZoneMm

LayoutMode = Literal["grid", "nest"]


class PlacementItem(BaseModel):
    """Single item placement on the sheet using Konva's top-left anchor convention (mm)."""

    x: float
    y: float
    rotation: float
    bounds_mm: BoundingBoxMm


class DuplicateLayoutRequest(BaseModel):
    """Request payload for /api/v1/layout/duplicate."""

    item_width_mm: float = Field(..., gt=0, description="Artwork base width in millimeters.")
    item_height_mm: float = Field(..., gt=0, description="Artwork base height in millimeters.")
    count: int = Field(default=10, ge=1, le=2000)
    spacing_mm: float = Field(default=3.0, ge=0, le=200.0)
    paper_width_mm: float = Field(default=841.0, gt=0)
    paper_height_mm: float = Field(default=1189.0, gt=0)
    margin_mm: float = Field(default=0.0, ge=0, le=200.0)
    mark_enabled: bool = True
    mark_diameter_mm: float = Field(default=6.0, gt=0, le=50.0)
    mark_inset_mm: float = Field(default=5.0, ge=0, le=100.0)
    mode: LayoutMode = "grid"
    allow_rotation: bool = True
    auto_fill: bool = False
    die_cut_svg_path_mm: str | None = None
    polygon_mm: list[tuple[float, float]] | None = None
    bleed_pad_mm: float = Field(default=0.0, ge=0, le=50.0)


class DuplicateLayoutResponse(BaseModel):
    """Computed placements, overflow count, and sheet utilization metrics."""

    mode: LayoutMode
    requested_count: int
    placed_count: int
    overflow_count: int
    max_capacity: int
    spacing_mm: float
    safe_zone_mm: SafeZoneMm
    sheet_utilization_pct: float
    placements: list[PlacementItem]
