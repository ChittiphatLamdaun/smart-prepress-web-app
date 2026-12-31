"""Phase 1 prepress endpoints: presets, registration marks, and auto-layering."""

from fastapi import APIRouter, HTTPException, status

from app.core.config import settings
from app.core.constants import (
    DEFAULT_MARK_COLOR,
    DEFAULT_MARK_DIAMETER_MM,
    DEFAULT_MARK_INSET_MM,
    DEFAULT_PAPER_PRESET,
    PAPER_SIZES_MM,
)
from app.schemas.prepress import (
    CalculateMarksRequest,
    CalculateMarksResponse,
    PaperSpec,
    PresetsResponse,
    RouteLayerRequest,
    RouteLayerResponse,
)
from app.services.layers import (
    get_konva_render_order_layers,
    get_standard_layers,
    route_item_to_layer,
)
from app.services.marks import calculate_registration_marks
from app.services.units import resolve_paper_dimensions_mm

router = APIRouter(prefix="/prepress", tags=["prepress"])


@router.get("/presets", response_model=PresetsResponse)
def get_prepress_presets() -> PresetsResponse:
    """Return standard paper sizes (mm), mark defaults, DPI rules, and 6-layer schema."""
    paper_sizes = {
        key: PaperSpec(preset=key, width_mm=dims[0], height_mm=dims[1])
        for key, dims in PAPER_SIZES_MM.items()
    }
    return PresetsResponse(
        default_paper_preset=DEFAULT_PAPER_PRESET,
        paper_sizes_mm=paper_sizes,
        default_mark_diameter_mm=DEFAULT_MARK_DIAMETER_MM,
        default_mark_inset_mm=DEFAULT_MARK_INSET_MM,
        default_mark_color=DEFAULT_MARK_COLOR,
        screen_dpi=settings.SCREEN_DPI,
        print_dpi=settings.PRINT_DPI,
        layers=get_standard_layers(),
        konva_render_order=[layer.id for layer in get_konva_render_order_layers()],
    )


@router.post("/calculate-marks", response_model=CalculateMarksResponse)
def post_calculate_marks(payload: CalculateMarksRequest) -> CalculateMarksResponse:
    """Calculate exact 4-corner circular registration marks in millimeters."""
    try:
        width_mm, height_mm = resolve_paper_dimensions_mm(
            preset=payload.preset,
            custom_width_mm=payload.width_mm,
            custom_height_mm=payload.height_mm,
        )
        return calculate_registration_marks(
            width_mm=width_mm,
            height_mm=height_mm,
            diameter_mm=payload.diameter_mm,
            inset_mm=payload.inset_mm,
            preset=payload.preset,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@router.post("/route-layer", response_model=RouteLayerResponse)
def post_route_layer(payload: RouteLayerRequest) -> RouteLayerResponse:
    """Resolve the standard prepress layer for a given item kind."""
    layer = route_item_to_layer(payload.item_kind)
    return RouteLayerResponse(item_kind=payload.item_kind, layer=layer)
