"""Strict Pydantic v2 schemas for Phase 4 Prepress Export & Production Spec."""

from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.prepress import LayerId, PaperSpec

ExportFormat = Literal["pdf", "ai", "dxf", "svg"]
SpecExportFormat = Literal["json", "pdf"]
ProductType = Literal["Keychain", "Standee", "Sticker", "Custom"]


class ExportAutoMarkConfig(BaseModel):
    """Auto mark configuration embedded during export."""

    enabled: bool = True
    diameter_mm: float = Field(default=6.0, gt=0, le=50.0)
    inset_mm: float = Field(default=5.0, ge=0, le=100.0)
    color: str = "#000000"


class ExportLayerState(BaseModel):
    """Per-layer visibility/lock/printable/choke override captured from the frontend Layer Panel."""

    id: str
    name: str | None = None
    color: str | None = None
    visible: bool = True
    locked: bool = False
    printable: bool = True
    choke_mm: float | None = None


class ExportArtworkItem(BaseModel):
    """Artwork placement strictly in millimeters."""

    id: str
    name: str
    data_url: str
    raster_source_data_url: str | None = None
    x_mm: float
    y_mm: float
    width_mm: float = Field(..., gt=0)
    height_mm: float = Field(..., gt=0)
    rotation_deg: float = 0.0


class ExportVectorItem(BaseModel):
    """Vector path placement strictly in millimeters (local origin)."""

    id: str
    layer_id: str
    name: str
    svg_path_data: str
    x_mm: float = 0.0
    y_mm: float = 0.0
    stroke_width_mm: float = Field(default=0.25, gt=0)
    closed: bool = True
    scale_x: float = Field(default=1.0, gt=0)
    scale_y: float = Field(default=1.0, gt=0)
    rotation_deg: float = 0.0
    fill: str | None = None
    stroke: str | None = None


class ExportTextItem(BaseModel):
    """Text object placement strictly in millimeters."""

    id: str
    layer_id: str = "print_artwork"
    name: str = "Text"
    text: str
    x_mm: float = 0.0
    y_mm: float = 0.0
    font_size_pt: float = Field(default=24.0, gt=0, le=500.0)
    fill: str = "#000000"
    rotation_deg: float = 0.0


class PrepressExportRequest(BaseModel):
    """Request payload for POST /api/v1/export/prepress."""

    filename: str = "smart-prepress-export"
    format: ExportFormat = "pdf"
    paper: PaperSpec
    auto_mark: ExportAutoMarkConfig = Field(default_factory=ExportAutoMarkConfig)
    layers: list[ExportLayerState] = Field(default_factory=list)
    artwork_items: list[ExportArtworkItem] = Field(default_factory=list)
    vector_items: list[ExportVectorItem] = Field(default_factory=list)
    text_items: list[ExportTextItem] = Field(default_factory=list)


class ProductionSpecRequest(BaseModel):
    """Request payload for POST /api/v1/export/spec."""

    job_name: str = "Prepress Production Job"
    customer_name: str = ""
    product_type: ProductType = "Keychain"
    material: str = "Clear Acrylic"
    material_thickness_mm: float = Field(default=3.0, gt=0, le=50.0)
    quantity: int = Field(default=100, ge=1, le=1_000_000)
    finish_type: str = "Gloss"
    white_ink_enabled: bool = True
    white_ink_choke_mm: float = Field(default=-0.2, le=0)
    die_cut_offset_mm: float = Field(default=2.0, ge=0)
    notes: str = ""
    paper: PaperSpec
    auto_mark: ExportAutoMarkConfig = Field(default_factory=ExportAutoMarkConfig)
    items_per_sheet: int = Field(default=1, ge=0)
    active_layers: list[LayerId] = Field(default_factory=list)
    format: SpecExportFormat = "pdf"
