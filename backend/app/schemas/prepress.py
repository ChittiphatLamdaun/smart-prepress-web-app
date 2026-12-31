"""Strict Pydantic v2 schemas for Prepress units, marks, and auto-layering."""

from typing import Literal

from pydantic import BaseModel, Field

PaperPreset = Literal["A0", "A1", "A2", "A3", "A4", "A5", "Custom"]
MarkCorner = Literal["top_left", "top_right", "bottom_left", "bottom_right"]
LayerId = Literal[
    "registration_mark",
    "die_cut",
    "kiss_cut",
    "crease",
    "print_artwork",
    "white_ink_mask",
]
ItemKind = Literal[
    "registration_mark",
    "die_cut_path",
    "kiss_cut_path",
    "crease_path",
    "raster_artwork",
    "vector_artwork",
    "white_ink_mask",
]


class PaperSpec(BaseModel):
    """Physical paper specification in millimeters."""

    preset: PaperPreset
    width_mm: float = Field(..., gt=0, description="Paper width in millimeters.")
    height_mm: float = Field(..., gt=0, description="Paper height in millimeters.")


class BoundingBoxMm(BaseModel):
    """Axis-aligned bounding box in millimeters."""

    min_x_mm: float
    min_y_mm: float
    max_x_mm: float
    max_y_mm: float


class RegistrationMarkPoint(BaseModel):
    """Single circular corner registration mark measured in millimeters."""

    id: str
    corner: MarkCorner
    cx_mm: float
    cy_mm: float
    radius_mm: float = Field(..., gt=0)
    diameter_mm: float = Field(..., gt=0)
    outer_bounds_mm: BoundingBoxMm
    cx_px_96dpi: float
    cy_px_96dpi: float
    cx_px_300dpi: float
    cy_px_300dpi: float


class SafeZoneMm(BaseModel):
    """Printable/nesting safe zone inside the inner edge of all 4 corner marks."""

    x_mm: float = Field(..., ge=0)
    y_mm: float = Field(..., ge=0)
    width_mm: float = Field(..., gt=0)
    height_mm: float = Field(..., gt=0)


class CalculateMarksRequest(BaseModel):
    """Request payload for calculating 4-corner registration marks."""

    preset: PaperPreset = "A0"
    width_mm: float | None = Field(default=None, gt=0)
    height_mm: float | None = Field(default=None, gt=0)
    diameter_mm: float = Field(default=6.0, gt=0, le=50.0)
    inset_mm: float = Field(default=5.0, ge=0, le=100.0)


class CalculateMarksResponse(BaseModel):
    """Calculated registration mark coordinates and sheet safe zone."""

    paper: PaperSpec
    diameter_mm: float
    inset_mm: float
    inset_reference: Literal["edge_to_outer_circle"] = "edge_to_outer_circle"
    center_offset_mm: float
    marks: list[RegistrationMarkPoint]
    safe_zone_mm: SafeZoneMm


class LayerSpec(BaseModel):
    """Standard prepress layer metadata."""

    id: LayerId
    name: str
    thai_description: str
    z_index: int = Field(..., ge=1, le=6)
    color: str
    spot_color_name: str
    overprint_stroke: bool = False
    dashed: bool = False
    choke_mm: float | None = None
    visible: bool = True
    locked: bool = False


class RouteLayerRequest(BaseModel):
    """Request payload to auto-route a canvas item into its standard layer."""

    item_kind: ItemKind


class RouteLayerResponse(BaseModel):
    """Auto-routing result."""

    item_kind: ItemKind
    layer: LayerSpec


class PresetsResponse(BaseModel):
    """Default prepress configuration and presets for frontend bootstrap."""

    default_paper_preset: PaperPreset
    paper_sizes_mm: dict[str, PaperSpec]
    default_mark_diameter_mm: float
    default_mark_inset_mm: float
    default_mark_color: str
    screen_dpi: float
    print_dpi: float
    layers: list[LayerSpec]
    konva_render_order: list[LayerId]
