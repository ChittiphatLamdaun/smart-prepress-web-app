"""Unit tests for Phase 3 Auto Duplicate (Grid) & Smart Polygon Nesting."""

from __future__ import annotations

import math

import pytest
from fastapi.testclient import TestClient
from shapely import affinity
from shapely.geometry import Point, Polygon

from app.main import app
from app.schemas.layout import DuplicateLayoutRequest
from app.services.nester import compute_duplicate_layout, parse_svg_path_to_polygon_mm

client = TestClient(app)


def _konva_rotate_point(lx: float, ly: float, angle_deg: float) -> tuple[float, float]:
    """Konva top-left anchor rotation matrix (+x right, +y down)."""
    rad = math.radians(angle_deg)
    c = math.cos(rad)
    s = math.sin(rad)
    return (lx * c - ly * s, lx * s + ly * c)


class TestGridPackingAndSafeZone:
    """Validate 1 -> 100 A0 grid packing, overflow detection, and 6mm mark safe zone."""

    def test_a0_grid_duplicate_100_items_respects_6mm_mark_safe_zone(self) -> None:
        req = DuplicateLayoutRequest(
            item_width_mm=50.0,
            item_height_mm=50.0,
            count=100,
            spacing_mm=3.0,
            paper_width_mm=841.0,
            paper_height_mm=1189.0,
            mark_enabled=True,
            mark_diameter_mm=6.0,
            mark_inset_mm=5.0,
            mode="grid",
        )
        res = compute_duplicate_layout(req)

        assert res.placed_count == 100
        assert res.overflow_count == 0
        assert res.safe_zone_mm.x_mm == pytest.approx(11.0)
        assert res.safe_zone_mm.y_mm == pytest.approx(11.0)
        assert res.safe_zone_mm.width_mm == pytest.approx(819.0)
        assert res.safe_zone_mm.height_mm == pytest.approx(1167.0)

        for p in res.placements:
            assert p.bounds_mm.min_x_mm >= 11.0 - 1e-3
            assert p.bounds_mm.min_y_mm >= 11.0 - 1e-3
            assert p.bounds_mm.max_x_mm <= 830.0 + 1e-3
            assert p.bounds_mm.max_y_mm <= 1178.0 + 1e-3

        # Verify exact 3.0 mm gap between first two adjacent items in row 0
        first, second = res.placements[0], res.placements[1]
        assert second.bounds_mm.min_x_mm - first.bounds_mm.max_x_mm == pytest.approx(3.0, abs=1e-3)

    def test_overflow_detection_and_auto_fill(self) -> None:
        req_overflow = DuplicateLayoutRequest(
            item_width_mm=150.0,
            item_height_mm=150.0,
            count=100,
            spacing_mm=5.0,
            paper_width_mm=841.0,
            paper_height_mm=1189.0,
            mode="grid",
        )
        res = compute_duplicate_layout(req_overflow)
        assert res.placed_count < 100
        assert res.overflow_count > 0
        assert res.placed_count + res.overflow_count == 100

        req_fill = req_overflow.model_copy(update={"auto_fill": True})
        res_fill = compute_duplicate_layout(req_fill)
        assert res_fill.placed_count == res_fill.max_capacity
        assert res_fill.overflow_count == 0
        assert res_fill.placed_count == res.placed_count

    def test_negative_die_cut_bleed_stays_strictly_inside_safe_zone(self) -> None:
        # 50x50 mm artwork with 2mm outward die-cut -> path spans [-2..52]
        req = DuplicateLayoutRequest(
            item_width_mm=50.0,
            item_height_mm=50.0,
            count=4,
            spacing_mm=3.0,
            paper_width_mm=841.0,
            paper_height_mm=1189.0,
            mark_enabled=True,
            mark_diameter_mm=6.0,
            mark_inset_mm=5.0,
            die_cut_svg_path_mm="M -2 -2 L 52 -2 L 52 52 L -2 52 Z",
            mode="grid",
        )
        res = compute_duplicate_layout(req)
        first = res.placements[0]
        # Outer die-cut edge touches safe zone (11.0), so Konva artwork anchor is 13.0
        assert first.bounds_mm.min_x_mm == pytest.approx(11.0, abs=1e-3)
        assert first.bounds_mm.min_y_mm == pytest.approx(11.0, abs=1e-3)
        assert first.x == pytest.approx(13.0, abs=1e-3)
        assert first.y == pytest.approx(13.0, abs=1e-3)


class TestSmartPolygonNesting:
    """Validate Shapely polygon nesting efficiency, zero overlap, and Konva rotation anchors."""

    def test_svg_path_parser_handles_compound_paths(self) -> None:
        geom = parse_svg_path_to_polygon_mm("M 0 0 L 40 0 L 0 40 Z M 60 0 H 80 V 20 H 60 Z")
        assert geom is not None
        assert geom.area == pytest.approx(800.0 + 400.0, abs=1e-2)

    @pytest.mark.parametrize(
        "svg_path",
        [
            "M 0 0 L 80 0 L 0 80 Z",  # Right triangle
            "M 0 0 L 80 0 L 80 25 L 25 25 L 25 80 L 0 80 Z",  # Concave L-shape
        ],
    )
    def test_nest_beats_grid_on_irregular_shapes_with_zero_collision(self, svg_path: str) -> None:
        base_poly = parse_svg_path_to_polygon_mm(svg_path)
        assert base_poly is not None
        spacing = 3.0

        common = dict(
            item_width_mm=80.0,
            item_height_mm=80.0,
            count=50,
            spacing_mm=spacing,
            paper_width_mm=300.0,
            paper_height_mm=300.0,
            mark_enabled=False,
            margin_mm=5.0,
            auto_fill=True,
            allow_rotation=True,
            die_cut_svg_path_mm=svg_path,
        )
        grid_res = compute_duplicate_layout(DuplicateLayoutRequest(mode="grid", **common))
        nest_res = compute_duplicate_layout(DuplicateLayoutRequest(mode="nest", **common))

        assert nest_res.max_capacity > grid_res.max_capacity

        # Verify every placed polygon using Konva's exact anchor rotation formula
        placed_polys: list[Polygon] = []
        ext_coords = list(base_poly.exterior.coords)  # type: ignore[union-attr]
        for p in nest_res.placements:
            transformed = [
                (
                    p.x + _konva_rotate_point(lx, ly, p.rotation)[0],
                    p.y + _konva_rotate_point(lx, ly, p.rotation)[1],
                )
                for lx, ly in ext_coords
            ]
            poly = Polygon(transformed)
            min_x, min_y, max_x, max_y = poly.bounds
            assert min_x == pytest.approx(p.bounds_mm.min_x_mm, abs=0.05)
            assert min_y == pytest.approx(p.bounds_mm.min_y_mm, abs=0.05)
            assert max_x == pytest.approx(p.bounds_mm.max_x_mm, abs=0.05)
            assert max_y == pytest.approx(p.bounds_mm.max_y_mm, abs=0.05)
            assert min_x >= 5.0 - 0.05
            assert min_y >= 5.0 - 0.05
            assert max_x <= 295.0 + 0.05
            assert max_y <= 295.0 + 0.05
            placed_polys.append(poly)

        # Pairwise separation must respect spacing_mm with zero overlaps
        for i in range(len(placed_polys)):
            for j in range(i + 1, len(placed_polys)):
                assert placed_polys[i].distance(placed_polys[j]) >= spacing - 0.05

    def test_nest_handles_circle_hex_packing_without_overlap(self) -> None:
        circle = Point(25.0, 25.0).buffer(25.0, quad_segs=16)
        coords = [(round(x, 3), round(y, 3)) for x, y in list(circle.exterior.coords)[:-1]]
        common = dict(
            item_width_mm=50.0,
            item_height_mm=50.0,
            count=100,
            spacing_mm=3.0,
            paper_width_mm=300.0,
            paper_height_mm=300.0,
            mark_enabled=False,
            margin_mm=5.0,
            auto_fill=True,
            polygon_mm=coords,
        )
        grid_res = compute_duplicate_layout(DuplicateLayoutRequest(mode="grid", **common))
        nest_res = compute_duplicate_layout(DuplicateLayoutRequest(mode="nest", **common))
        assert nest_res.max_capacity >= grid_res.max_capacity

        placed = [
            affinity.translate(
                affinity.rotate(circle, p.rotation, origin=(0.0, 0.0)),
                xoff=p.x,
                yoff=p.y,
            )
            for p in nest_res.placements
        ]
        for i in range(len(placed)):
            for j in range(i + 1, len(placed)):
                assert placed[i].distance(placed[j]) >= 3.0 - 0.1


class TestDuplicateLayoutApi:
    """Contract tests for POST /api/v1/layout/duplicate."""

    def test_duplicate_endpoint_grid_and_overflow(self) -> None:
        response = client.post(
            "/api/v1/layout/duplicate",
            json={
                "item_width_mm": 50.0,
                "item_height_mm": 50.0,
                "count": 100,
                "spacing_mm": 3.0,
                "paper_width_mm": 841.0,
                "paper_height_mm": 1189.0,
                "mode": "grid",
            },
        )
        assert response.status_code == 200
        data = response.json()
        assert data["placed_count"] == 100
        assert data["overflow_count"] == 0
        assert len(data["placements"]) == 100

    def test_duplicate_endpoint_item_larger_than_sheet_returns_zero_placed(self) -> None:
        response = client.post(
            "/api/v1/layout/duplicate",
            json={
                "item_width_mm": 1000.0,
                "item_height_mm": 1000.0,
                "count": 5,
                "spacing_mm": 3.0,
                "paper_width_mm": 210.0,
                "paper_height_mm": 297.0,
                "mode": "grid",
            },
        )
        assert response.status_code == 200
        data = response.json()
        assert data["placed_count"] == 0
        assert data["overflow_count"] == 5

    def test_duplicate_endpoint_rejects_negative_spacing(self) -> None:
        response = client.post(
            "/api/v1/layout/duplicate",
            json={
                "item_width_mm": 50.0,
                "item_height_mm": 50.0,
                "count": 5,
                "spacing_mm": -1.0,
            },
        )
        assert response.status_code == 422
