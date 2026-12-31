"""Unit tests for millimeter/pixel conversions and 4-corner 6mm registration marks."""

import pytest

from app.services.marks import calculate_registration_marks
from app.services.units import mm_to_px, px_to_mm, resolve_paper_dimensions_mm


class TestUnitConversions:
    """Validate mm <-> px conversions at 96 DPI (screen) and 300 DPI (print)."""

    def test_one_inch_exact_dpi_conversion(self) -> None:
        assert mm_to_px(25.4, dpi=96.0) == pytest.approx(96.0, rel=1e-9)
        assert mm_to_px(25.4, dpi=300.0) == pytest.approx(300.0, rel=1e-9)

    def test_a0_dimensions_at_300_dpi(self) -> None:
        width_mm, height_mm = resolve_paper_dimensions_mm("A0")
        assert (width_mm, height_mm) == (841.0, 1189.0)
        assert mm_to_px(width_mm, dpi=300.0) == pytest.approx(9933.070866141732, rel=1e-6)
        assert mm_to_px(height_mm, dpi=300.0) == pytest.approx(14043.307086614174, rel=1e-6)

    @pytest.mark.parametrize("zoom_scale", [0.25, 0.5, 1.0, 2.5, 4.0])
    def test_roundtrip_mm_px_with_zoom(self, zoom_scale: float) -> None:
        original_mm = 123.456
        px_value = mm_to_px(original_mm, dpi=96.0, zoom_scale=zoom_scale)
        converted_back = px_to_mm(px_value, dpi=96.0, zoom_scale=zoom_scale)
        assert converted_back == pytest.approx(original_mm, rel=1e-9)

    @pytest.mark.parametrize(
        ("preset", "expected"),
        [
            ("A0", (841.0, 1189.0)),
            ("A1", (594.0, 841.0)),
            ("A2", (420.0, 594.0)),
            ("A3", (297.0, 420.0)),
            ("A4", (210.0, 297.0)),
            ("A5", (148.0, 210.0)),
        ],
    )
    def test_standard_paper_sizes_mm(self, preset: str, expected: tuple[float, float]) -> None:
        assert resolve_paper_dimensions_mm(preset) == expected  # type: ignore[arg-type]

    def test_custom_paper_size_requires_both_dimensions(self) -> None:
        assert resolve_paper_dimensions_mm("Custom", 500.0, 700.0) == (500.0, 700.0)
        with pytest.raises(ValueError, match="Custom paper preset requires"):
            resolve_paper_dimensions_mm("Custom", 500.0, None)

    def test_invalid_dpi_or_zoom_raises(self) -> None:
        with pytest.raises(ValueError):
            mm_to_px(10.0, dpi=0.0)
        with pytest.raises(ValueError):
            px_to_mm(10.0, dpi=96.0, zoom_scale=-1.0)


class TestRegistrationMarks:
    """Validate 4-corner 6mm Auto Mark coordinates (edge-to-outer-circle inset)."""

    def test_a0_default_6mm_marks_with_5mm_outer_inset(self) -> None:
        result = calculate_registration_marks(
            width_mm=841.0,
            height_mm=1189.0,
            diameter_mm=6.0,
            inset_mm=5.0,
            preset="A0",
        )

        assert result.inset_reference == "edge_to_outer_circle"
        assert result.center_offset_mm == pytest.approx(8.0)
        assert len(result.marks) == 4

        by_corner = {mark.corner: mark for mark in result.marks}

        # Centers must be inset (5mm) + radius (3mm) = 8mm from edges
        assert (by_corner["top_left"].cx_mm, by_corner["top_left"].cy_mm) == (8.0, 8.0)
        assert (by_corner["top_right"].cx_mm, by_corner["top_right"].cy_mm) == (833.0, 8.0)
        assert (by_corner["bottom_left"].cx_mm, by_corner["bottom_left"].cy_mm) == (8.0, 1181.0)
        assert (by_corner["bottom_right"].cx_mm, by_corner["bottom_right"].cy_mm) == (833.0, 1181.0)

        # Outer circle bounds must sit exactly 5.0mm from each paper edge
        assert by_corner["top_left"].outer_bounds_mm.min_x_mm == pytest.approx(5.0)
        assert by_corner["top_left"].outer_bounds_mm.min_y_mm == pytest.approx(5.0)
        assert by_corner["top_left"].outer_bounds_mm.max_x_mm == pytest.approx(11.0)
        assert by_corner["top_left"].outer_bounds_mm.max_y_mm == pytest.approx(11.0)

        assert by_corner["bottom_right"].outer_bounds_mm.max_x_mm == pytest.approx(836.0)
        assert by_corner["bottom_right"].outer_bounds_mm.max_y_mm == pytest.approx(1184.0)

        # Pixel coordinates must match exact DPI conversion
        assert by_corner["top_left"].cx_px_96dpi == pytest.approx(mm_to_px(8.0, dpi=96.0))
        assert by_corner["top_left"].cx_px_300dpi == pytest.approx(mm_to_px(8.0, dpi=300.0))

        # Safe zone inside inner edge of marks (11mm from each edge)
        assert result.safe_zone_mm.x_mm == pytest.approx(11.0)
        assert result.safe_zone_mm.y_mm == pytest.approx(11.0)
        assert result.safe_zone_mm.width_mm == pytest.approx(819.0)
        assert result.safe_zone_mm.height_mm == pytest.approx(1167.0)

    def test_a4_and_custom_mark_parameters(self) -> None:
        result = calculate_registration_marks(
            width_mm=210.0,
            height_mm=297.0,
            diameter_mm=8.0,
            inset_mm=4.0,
            preset="A4",
        )
        assert result.center_offset_mm == pytest.approx(8.0)
        by_corner = {mark.corner: mark for mark in result.marks}
        assert (by_corner["top_left"].cx_mm, by_corner["top_left"].cy_mm) == (8.0, 8.0)
        assert (by_corner["bottom_right"].cx_mm, by_corner["bottom_right"].cy_mm) == (202.0, 289.0)
        assert result.safe_zone_mm.x_mm == pytest.approx(12.0)
        assert result.safe_zone_mm.width_mm == pytest.approx(186.0)
        assert result.safe_zone_mm.height_mm == pytest.approx(273.0)

    def test_rejects_sheet_too_small_for_marks(self) -> None:
        with pytest.raises(ValueError, match="too small"):
            calculate_registration_marks(width_mm=20.0, height_mm=20.0, diameter_mm=6.0, inset_mm=5.0)

    def test_rejects_invalid_mark_dimensions(self) -> None:
        with pytest.raises(ValueError):
            calculate_registration_marks(width_mm=841.0, height_mm=1189.0, diameter_mm=0.0, inset_mm=5.0)
        with pytest.raises(ValueError):
            calculate_registration_marks(width_mm=841.0, height_mm=1189.0, diameter_mm=6.0, inset_mm=-1.0)

    @pytest.mark.parametrize(
        ("preset", "width_mm", "height_mm"),
        [
            ("A0", 841.0, 1189.0),
            ("A1", 594.0, 841.0),
            ("A2", 420.0, 594.0),
            ("A3", 297.0, 420.0),
            ("A4", 210.0, 297.0),
            ("A5", 148.0, 210.0),
            ("Custom", 320.0, 450.0),
            ("Custom", 210.0, 148.0),
        ],
    )
    def test_auto_mark_works_across_all_standard_sizes_and_custom(
        self, preset: str, width_mm: float, height_mm: float
    ) -> None:
        result = calculate_registration_marks(
            width_mm=width_mm,
            height_mm=height_mm,
            diameter_mm=6.0,
            inset_mm=5.0,
            preset=preset,  # type: ignore[arg-type]
        )
        assert result.center_offset_mm == pytest.approx(8.0)
        by_corner = {mark.corner: mark for mark in result.marks}
        assert (by_corner["top_left"].cx_mm, by_corner["top_left"].cy_mm) == (8.0, 8.0)
        assert (by_corner["top_right"].cx_mm, by_corner["top_right"].cy_mm) == (width_mm - 8.0, 8.0)
        assert (by_corner["bottom_left"].cx_mm, by_corner["bottom_left"].cy_mm) == (8.0, height_mm - 8.0)
        assert (by_corner["bottom_right"].cx_mm, by_corner["bottom_right"].cy_mm) == (
            width_mm - 8.0,
            height_mm - 8.0,
        )
        assert by_corner["top_left"].outer_bounds_mm.min_x_mm == pytest.approx(5.0)
        assert by_corner["bottom_right"].outer_bounds_mm.max_x_mm == pytest.approx(width_mm - 5.0)
        assert by_corner["bottom_right"].outer_bounds_mm.max_y_mm == pytest.approx(height_mm - 5.0)
        assert result.safe_zone_mm.x_mm == pytest.approx(11.0)
        assert result.safe_zone_mm.y_mm == pytest.approx(11.0)
        assert result.safe_zone_mm.width_mm == pytest.approx(width_mm - 22.0)
        assert result.safe_zone_mm.height_mm == pytest.approx(height_mm - 22.0)
