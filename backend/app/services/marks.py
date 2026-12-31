"""Auto Mark calculation service (4-corner circular registration marks in mm)."""

from app.core.config import settings
from app.core.constants import DEFAULT_MARK_DIAMETER_MM, DEFAULT_MARK_INSET_MM
from app.schemas.prepress import (
    BoundingBoxMm,
    CalculateMarksResponse,
    MarkCorner,
    PaperPreset,
    PaperSpec,
    RegistrationMarkPoint,
    SafeZoneMm,
)
from app.services.units import mm_to_px


def calculate_registration_marks(
    width_mm: float,
    height_mm: float,
    diameter_mm: float = DEFAULT_MARK_DIAMETER_MM,
    inset_mm: float = DEFAULT_MARK_INSET_MM,
    preset: PaperPreset = "Custom",
) -> CalculateMarksResponse:
    """Calculate 4-corner circular mark centers and outer bounds in millimeters.

    The ``inset_mm`` parameter is measured from the paper edge to the **outer edge**
    of each mark circle:
        radius_mm = diameter_mm / 2
        center_offset_mm = inset_mm + radius_mm

    On A0 (841 x 1189 mm) with diameter_mm=6, inset_mm=5:
        center_offset_mm = 8.0 mm
        top_left     = (8.0, 8.0)
        top_right    = (833.0, 8.0)
        bottom_left  = (8.0, 1181.0)
        bottom_right = (833.0, 1181.0)
    """
    if width_mm <= 0 or height_mm <= 0:
        raise ValueError("Paper width_mm and height_mm must be greater than 0.")
    if diameter_mm <= 0:
        raise ValueError("Mark diameter_mm must be greater than 0.")
    if inset_mm < 0:
        raise ValueError("Mark inset_mm cannot be negative.")

    min_span_mm = 2.0 * (inset_mm + diameter_mm)
    if width_mm <= min_span_mm or height_mm <= min_span_mm:
        raise ValueError(
            f"Paper size ({width_mm} x {height_mm} mm) is too small to fit marks "
            f"(minimum width & height must exceed {min_span_mm:.2f} mm)."
        )

    radius_mm = diameter_mm / 2.0
    center_offset_mm = inset_mm + radius_mm

    corners: list[tuple[MarkCorner, float, float]] = [
        ("top_left", center_offset_mm, center_offset_mm),
        ("top_right", width_mm - center_offset_mm, center_offset_mm),
        ("bottom_left", center_offset_mm, height_mm - center_offset_mm),
        ("bottom_right", width_mm - center_offset_mm, height_mm - center_offset_mm),
    ]

    marks: list[RegistrationMarkPoint] = []
    for corner, cx_mm, cy_mm in corners:
        marks.append(
            RegistrationMarkPoint(
                id=f"mark_{corner}",
                corner=corner,
                cx_mm=cx_mm,
                cy_mm=cy_mm,
                radius_mm=radius_mm,
                diameter_mm=diameter_mm,
                outer_bounds_mm=BoundingBoxMm(
                    min_x_mm=cx_mm - radius_mm,
                    min_y_mm=cy_mm - radius_mm,
                    max_x_mm=cx_mm + radius_mm,
                    max_y_mm=cy_mm + radius_mm,
                ),
                cx_px_96dpi=mm_to_px(cx_mm, dpi=settings.SCREEN_DPI),
                cy_px_96dpi=mm_to_px(cy_mm, dpi=settings.SCREEN_DPI),
                cx_px_300dpi=mm_to_px(cx_mm, dpi=settings.PRINT_DPI),
                cy_px_300dpi=mm_to_px(cy_mm, dpi=settings.PRINT_DPI),
            )
        )

    safe_margin_mm = inset_mm + diameter_mm
    safe_zone_mm = SafeZoneMm(
        x_mm=safe_margin_mm,
        y_mm=safe_margin_mm,
        width_mm=width_mm - (2.0 * safe_margin_mm),
        height_mm=height_mm - (2.0 * safe_margin_mm),
    )

    return CalculateMarksResponse(
        paper=PaperSpec(preset=preset, width_mm=width_mm, height_mm=height_mm),
        diameter_mm=diameter_mm,
        inset_mm=inset_mm,
        center_offset_mm=center_offset_mm,
        marks=marks,
        safe_zone_mm=safe_zone_mm,
    )
