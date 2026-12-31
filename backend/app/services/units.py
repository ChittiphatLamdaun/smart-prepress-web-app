"""Unit conversion utilities between millimeters (mm) and pixels (px)."""

import math

from app.core.config import settings
from app.core.constants import PAPER_SIZES_MM
from app.schemas.prepress import PaperPreset


def mm_to_px(mm: float, dpi: float = settings.SCREEN_DPI, zoom_scale: float = 1.0) -> float:
    """Convert millimeters to pixels using the exact DPI ratio.

    Print Export (300 DPI): px = mm * (300 / 25.4)
    Screen Preview (96 DPI): px = mm * (96 / 25.4) * zoom_scale
    """
    if not math.isfinite(mm):
        raise ValueError("mm must be a finite number.")
    if not math.isfinite(dpi) or dpi <= 0:
        raise ValueError("dpi must be a positive finite number.")
    if not math.isfinite(zoom_scale) or zoom_scale <= 0:
        raise ValueError("zoom_scale must be a positive finite number.")

    return mm * (dpi / settings.MM_PER_INCH) * zoom_scale


def px_to_mm(px: float, dpi: float = settings.SCREEN_DPI, zoom_scale: float = 1.0) -> float:
    """Convert pixels back to millimeters using the exact DPI ratio."""
    if not math.isfinite(px):
        raise ValueError("px must be a finite number.")
    if not math.isfinite(dpi) or dpi <= 0:
        raise ValueError("dpi must be a positive finite number.")
    if not math.isfinite(zoom_scale) or zoom_scale <= 0:
        raise ValueError("zoom_scale must be a positive finite number.")

    return px / ((dpi / settings.MM_PER_INCH) * zoom_scale)


def resolve_paper_dimensions_mm(
    preset: PaperPreset,
    custom_width_mm: float | None = None,
    custom_height_mm: float | None = None,
) -> tuple[float, float]:
    """Resolve sheet (width_mm, height_mm) from a preset or custom dimensions."""
    if preset == "Custom":
        if custom_width_mm is None or custom_height_mm is None:
            raise ValueError("Custom paper preset requires both width_mm and height_mm.")
        if custom_width_mm <= 0 or custom_height_mm <= 0:
            raise ValueError("Paper width_mm and height_mm must be greater than 0.")
        return (float(custom_width_mm), float(custom_height_mm))

    width_mm, height_mm = PAPER_SIZES_MM[preset]
    return (float(width_mm), float(height_mm))
