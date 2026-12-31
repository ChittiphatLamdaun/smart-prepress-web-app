from __future__ import annotations

from fastapi.testclient import TestClient
import pytest

from app.main import app
from app.schemas.shaping import ShapeBooleanInput
from app.services.shaping import execute_boolean_operation, svg_path_to_shapely

client = TestClient(app)


def _rect_path(x: float, y: float, w: float, h: float) -> str:
    return (
        f"M {x:.3f} {y:.3f} "
        f"L {x + w:.3f} {y:.3f} "
        f"L {x + w:.3f} {y + h:.3f} "
        f"L {x:.3f} {y + h:.3f} Z"
    )


def _two_overlapping_squares() -> list[ShapeBooleanInput]:
    # Back square: [0..100, 0..100] (area = 10,000 mm^2)
    # Front square: [50..150, 50..150] (area = 10,000 mm^2)
    # Overlap: [50..100, 50..100] (area = 2,500 mm^2)
    return [
        ShapeBooleanInput(id="back_sq", svg_path_mm=_rect_path(0, 0, 100, 100)),
        ShapeBooleanInput(id="front_sq", svg_path_mm=_rect_path(50, 50, 100, 100)),
    ]


def _path_area_mm2(svg_path: str) -> float:
    return svg_path_to_shapely(svg_path).area


def test_weld_unions_two_overlapping_squares_and_removes_originals() -> None:
    res = execute_boolean_operation("weld", _two_overlapping_squares())
    assert res.operation == "weld"
    assert res.remove_source_ids == ["back_sq", "front_sq"]
    assert len(res.created_shapes) == 1
    item = res.created_shapes[0]
    assert item.x_mm == pytest.approx(0.0, abs=0.05)
    assert item.y_mm == pytest.approx(0.0, abs=0.05)
    assert item.width_mm == pytest.approx(150.0, abs=0.05)
    assert item.height_mm == pytest.approx(150.0, abs=0.05)
    # 10,000 + 10,000 - 2,500 = 17,500 mm^2
    assert _path_area_mm2(item.svg_path_local_mm) == pytest.approx(17500.0, abs=5.0)
    assert item.outline_only is False


def test_trim_cuts_back_shape_and_keeps_frontmost_untouched() -> None:
    res = execute_boolean_operation("trim", _two_overlapping_squares())
    assert res.operation == "trim"
    assert res.remove_source_ids == ["back_sq"]
    assert len(res.created_shapes) == 1
    trimmed = res.created_shapes[0]
    assert trimmed.source_id == "back_sq"
    # Back area 10,000 - 2,500 overlap = 7,500 mm^2
    assert _path_area_mm2(trimmed.svg_path_local_mm) == pytest.approx(7500.0, abs=5.0)


def test_intersect_creates_overlap_shape_and_keeps_all_originals() -> None:
    res = execute_boolean_operation("intersect", _two_overlapping_squares())
    assert res.operation == "intersect"
    assert res.remove_source_ids == []
    assert len(res.created_shapes) == 1
    ov = res.created_shapes[0]
    assert ov.x_mm == pytest.approx(50.0, abs=0.05)
    assert ov.y_mm == pytest.approx(50.0, abs=0.05)
    assert ov.width_mm == pytest.approx(50.0, abs=0.05)
    assert ov.height_mm == pytest.approx(50.0, abs=0.05)
    assert _path_area_mm2(ov.svg_path_local_mm) == pytest.approx(2500.0, abs=5.0)


def test_simplify_trims_three_stacked_shapes_bottom_to_top() -> None:
    shapes = [
        ShapeBooleanInput(id="s1", svg_path_mm=_rect_path(0, 0, 100, 100)),
        ShapeBooleanInput(id="s2", svg_path_mm=_rect_path(40, 0, 100, 100)),
        ShapeBooleanInput(id="s3", svg_path_mm=_rect_path(80, 0, 100, 100)),
    ]
    res = execute_boolean_operation("simplify", shapes)
    assert res.operation == "simplify"
    # s3 is frontmost so it stays untouched; s1 and s2 are trimmed
    assert res.remove_source_ids == ["s1", "s2"]
    assert len(res.created_shapes) == 2
    by_src = {it.source_id: it for it in res.created_shapes}
    # s1: [0..40] x [0..100] = 4,000 mm^2
    assert _path_area_mm2(by_src["s1"].svg_path_local_mm) == pytest.approx(4000.0, abs=5.0)
    # s2: [40..80] x [0..100] = 4,000 mm^2
    assert _path_area_mm2(by_src["s2"].svg_path_local_mm) == pytest.approx(4000.0, abs=5.0)


def test_front_minus_back_removes_all_originals_and_keeps_notched_front() -> None:
    res = execute_boolean_operation("front_minus_back", _two_overlapping_squares())
    assert res.remove_source_ids == ["back_sq", "front_sq"]
    assert len(res.created_shapes) == 1
    item = res.created_shapes[0]
    assert item.source_id == "front_sq"
    assert _path_area_mm2(item.svg_path_local_mm) == pytest.approx(7500.0, abs=5.0)


def test_back_minus_front_punches_hole_and_supports_chained_boolean() -> None:
    # Big outer square [0..100, 0..100] with small inner square [25..75, 25..75] in front
    shapes = [
        ShapeBooleanInput(id="outer", svg_path_mm=_rect_path(0, 0, 100, 100)),
        ShapeBooleanInput(id="hole", svg_path_mm=_rect_path(25, 25, 50, 50)),
    ]
    res = execute_boolean_operation("back_minus_front", shapes)
    assert res.remove_source_ids == ["outer", "hole"]
    assert len(res.created_shapes) == 1
    frame = res.created_shapes[0]
    # 10,000 - 2,500 = 7,500 mm^2 with 1 interior hole subpath (2 'M' commands)
    assert _path_area_mm2(frame.svg_path_local_mm) == pytest.approx(7500.0, abs=5.0)
    assert frame.svg_path_local_mm.count("M ") == 2

    # Chain another Weld with a tab crossing the right edge (frame starts at x=0,y=0)
    chained = execute_boolean_operation(
        "weld",
        [
            ShapeBooleanInput(id="frame", svg_path_mm=frame.svg_path_local_mm),
            ShapeBooleanInput(id="tab", svg_path_mm=_rect_path(90, 40, 30, 20)),
        ],
    )
    # Tab adds [100..120, 40..60] = 400 mm^2 outside the frame (90..100 overlaps frame)
    assert _path_area_mm2(chained.created_shapes[0].svg_path_local_mm) == pytest.approx(
        7900.0, abs=5.0
    )


def test_create_boundary_outputs_outline_only_and_preserves_originals() -> None:
    res = execute_boolean_operation("create_boundary", _two_overlapping_squares())
    assert res.remove_source_ids == []
    assert len(res.created_shapes) == 1
    boundary = res.created_shapes[0]
    assert boundary.outline_only is True
    assert boundary.width_mm == pytest.approx(150.0, abs=0.05)
    assert boundary.height_mm == pytest.approx(150.0, abs=0.05)
    assert _path_area_mm2(boundary.svg_path_local_mm) == pytest.approx(17500.0, abs=5.0)


def test_intersect_non_overlapping_returns_400_via_http_api() -> None:
    resp = client.post(
        "/api/v1/shapes/boolean",
        json={
            "operation": "intersect",
            "shapes": [
                {"id": "a", "svg_path_mm": _rect_path(0, 0, 20, 20)},
                {"id": "b", "svg_path_mm": _rect_path(80, 80, 20, 20)},
            ],
        },
    )
    assert resp.status_code == 400


def test_boolean_shapes_http_endpoint_weld_succeeds() -> None:
    resp = client.post(
        "/api/v1/shapes/boolean",
        json={
            "operation": "weld",
            "shapes": [
                {"id": "a", "svg_path_mm": _rect_path(10, 10, 40, 40)},
                {"id": "b", "svg_path_mm": _rect_path(30, 10, 40, 40)},
            ],
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["operation"] == "weld"
    assert body["remove_source_ids"] == ["a", "b"]
    assert len(body["created_shapes"]) == 1
    assert body["created_shapes"][0]["width_mm"] == pytest.approx(60.0, abs=0.05)
    assert body["created_shapes"][0]["height_mm"] == pytest.approx(40.0, abs=0.05)
    assert _path_area_mm2(body["created_shapes"][0]["svg_path_local_mm"]) == pytest.approx(
        2400.0, abs=5.0
    )
