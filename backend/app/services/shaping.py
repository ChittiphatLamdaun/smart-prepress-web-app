"""Exact millimeter Boolean Shaping engine powered by Shapely.

Implements all 7 CorelDRAW Shaping operations:
- weld: union all selected shapes into a single shape
- trim: frontmost shape cuts all shapes behind it (keeps frontmost shape)
- intersect: creates new shape from the overlapping region of all selected shapes (keeps originals)
- simplify: trims hidden overlapped areas from every shape behind higher shapes
- front_minus_back: keeps frontmost shape minus union of back shapes (removes originals)
- back_minus_front: keeps union of back shapes minus frontmost shape (removes originals)
- create_boundary: creates an outer boundary outline around all selected shapes (keeps originals)
"""

from __future__ import annotations

import re
from functools import reduce

from shapely.geometry import GeometryCollection, MultiPolygon, Polygon
from shapely.geometry.base import BaseGeometry
from shapely.ops import unary_union
from shapely.validation import make_valid

from app.schemas.shaping import (
    BooleanShapeOp,
    ShapeBooleanInput,
    ShapeBooleanResponse,
    ShapeBooleanResultItem,
)

_SVG_TOKEN_RE = re.compile(
    r"[MLHVZmlhvz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?"
)
_MIN_AREA_MM2 = 1e-3


def _parse_svg_rings_mm(svg_path: str) -> list[list[tuple[float, float]]]:
    """Parse M/L/H/V/Z SVG path commands into closed coordinate rings in mm."""
    tokens = _SVG_TOKEN_RE.findall(svg_path)
    rings: list[list[tuple[float, float]]] = []
    current: list[tuple[float, float]] = []
    cmd: str | None = None
    idx = 0
    cx = 0.0
    cy = 0.0
    sx = 0.0
    sy = 0.0

    def _flush() -> None:
        nonlocal current
        if len(current) >= 3:
            rings.append(current)
        current = []

    while idx < len(tokens):
        tok = tokens[idx]
        if tok.isalpha():
            cmd = tok
            idx += 1
            if cmd in ("Z", "z"):
                _flush()
                cx, cy = sx, sy
                cmd = None
            continue

        if cmd is None:
            idx += 1
            continue

        if cmd in ("M", "m"):
            if idx + 1 >= len(tokens):
                break
            _flush()
            xv = float(tokens[idx])
            yv = float(tokens[idx + 1])
            idx += 2
            if cmd == "m":
                cx += xv
                cy += yv
                cmd = "l"
            else:
                cx, cy = xv, yv
                cmd = "L"
            sx, sy = cx, cy
            current.append((cx, cy))
        elif cmd in ("L", "l"):
            if idx + 1 >= len(tokens):
                break
            xv = float(tokens[idx])
            yv = float(tokens[idx + 1])
            idx += 2
            if cmd == "l":
                cx += xv
                cy += yv
            else:
                cx, cy = xv, yv
            current.append((cx, cy))
        elif cmd in ("H", "h"):
            xv = float(tokens[idx])
            idx += 1
            cx = cx + xv if cmd == "h" else xv
            current.append((cx, cy))
        elif cmd in ("V", "v"):
            yv = float(tokens[idx])
            idx += 1
            cy = cy + yv if cmd == "v" else yv
            current.append((cx, cy))
        else:
            idx += 1

    _flush()
    return rings


def _extract_polygons(geom: BaseGeometry) -> list[Polygon]:
    """Extract all valid non-trivial Polygon instances from any Shapely geometry."""
    if geom.is_empty:
        return []
    if not geom.is_valid:
        geom = make_valid(geom)
    if isinstance(geom, Polygon):
        return [geom] if geom.area > _MIN_AREA_MM2 else []
    if isinstance(geom, (MultiPolygon, GeometryCollection)):
        out: list[Polygon] = []
        for sub in geom.geoms:
            out.extend(_extract_polygons(sub))
        return out
    return []


def svg_path_to_shapely(svg_path_mm: str) -> BaseGeometry:
    """Reconstruct exact even-odd polygon geometry (including holes/islands) from SVG path."""
    rings = _parse_svg_rings_mm(svg_path_mm)
    ring_polys: list[BaseGeometry] = []
    for ring in rings:
        poly = Polygon(ring)
        if not poly.is_valid:
            poly = make_valid(poly)
        if not poly.is_empty and poly.area > _MIN_AREA_MM2:
            ring_polys.append(poly)

    if not ring_polys:
        return Polygon()

    # Even-odd rule: XOR (symmetric_difference) cleanly reconstructs holes and nested islands
    combined = reduce(lambda acc, p: acc.symmetric_difference(p), ring_polys)
    if not combined.is_valid:
        combined = make_valid(combined)
    return combined


def _ring_to_svg_subpath(
    coords: list[tuple[float, float]],
    origin_x: float,
    origin_y: float,
) -> str:
    if len(coords) < 3:
        return ""
    # Drop duplicate closing coordinate emitted by Shapely LinearRing
    pts = coords[:-1] if len(coords) > 3 and coords[0] == coords[-1] else coords
    if len(pts) < 3:
        return ""
    parts = [f"M {(pts[0][0] - origin_x):.3f} {(pts[0][1] - origin_y):.3f}"]
    for x, y in pts[1:]:
        parts.append(f"L {(x - origin_x):.3f} {(y - origin_y):.3f}")
    parts.append("Z")
    return " ".join(parts)


def geometry_to_result_item(
    geom: BaseGeometry,
    source_id: str | None = None,
    outline_only: bool = False,
) -> ShapeBooleanResultItem | None:
    """Normalize a Shapely geometry to local (0,0) mm SVG path + world bounds."""
    polygons = _extract_polygons(geom)
    if not polygons:
        return None

    clean_geom = unary_union(polygons)
    polygons = _extract_polygons(clean_geom)
    if not polygons:
        return None

    min_x, min_y, max_x, max_y = clean_geom.bounds
    width_mm = round(max_x - min_x, 3)
    height_mm = round(max_y - min_y, 3)
    if width_mm <= 0.05 or height_mm <= 0.05:
        return None

    subpaths: list[str] = []
    for poly in polygons:
        ext = _ring_to_svg_subpath(list(poly.exterior.coords), min_x, min_y)
        if ext:
            subpaths.append(ext)
        if not outline_only:
            for interior in poly.interiors:
                hole = _ring_to_svg_subpath(list(interior.coords), min_x, min_y)
                if hole:
                    subpaths.append(hole)

    if not subpaths:
        return None

    return ShapeBooleanResultItem(
        source_id=source_id,
        svg_path_local_mm=" ".join(subpaths),
        x_mm=round(min_x, 3),
        y_mm=round(min_y, 3),
        width_mm=width_mm,
        height_mm=height_mm,
        outline_only=outline_only,
    )


def execute_boolean_operation(
    operation: BooleanShapeOp,
    shapes: list[ShapeBooleanInput],
) -> ShapeBooleanResponse:
    """Execute one of the 7 CorelDRAW Shaping operations on back-to-front ordered shapes."""
    if len(shapes) < 2:
        raise ValueError("ต้องเลือกรูปทรงอย่างน้อย 2 ชิ้นเพื่อรวมหรือตัดเจาะ")

    parsed: list[tuple[str, BaseGeometry]] = []
    for item in shapes:
        geom = svg_path_to_shapely(item.svg_path_mm)
        if not _extract_polygons(geom):
            raise ValueError(f"รูปทรง '{item.id}' ไม่ใช่รูปทรงปิด (เส้นตรง/ลูกศรไม่สามารถทำ Boolean ได้)")
        parsed.append((item.id, geom))

    all_ids = [sid for sid, _ in parsed]
    all_geoms = [g for _, g in parsed]
    back_id = all_ids[0]
    front_id, front_geom = parsed[-1]

    if operation == "weld":
        welded = unary_union(all_geoms)
        res = geometry_to_result_item(welded, source_id=back_id)
        if res is None:
            raise ValueError("ไม่สามารถเชื่อมรวมรูปทรงได้")
        return ShapeBooleanResponse(
            operation=operation,
            remove_source_ids=all_ids,
            created_shapes=[res],
        )

    if operation == "trim":
        # Frontmost shape trims every shape behind it; frontmost shape remains intact
        remove_ids: list[str] = []
        created: list[ShapeBooleanResultItem] = []
        for sid, geom in parsed[:-1]:
            trimmed = geom.difference(front_geom)
            remove_ids.append(sid)
            res = geometry_to_result_item(trimmed, source_id=sid)
            if res is not None:
                created.append(res)
        return ShapeBooleanResponse(
            operation=operation,
            remove_source_ids=remove_ids,
            created_shapes=created,
        )

    if operation == "intersect":
        inter = reduce(lambda a, b: a.intersection(b), all_geoms)
        res = geometry_to_result_item(inter, source_id=front_id)
        if res is None:
            raise ValueError("รูปทรงที่เลือกไม่ได้ซ้อนทับกัน จึงไม่มีพื้นที่ Intersect")
        return ShapeBooleanResponse(
            operation=operation,
            remove_source_ids=[],
            created_shapes=[res],
        )

    if operation == "simplify":
        # Each shape behind higher shapes loses its overlapped/occluded regions; top shape stays intact
        remove_ids = []
        created = []
        for idx in range(len(parsed) - 1):
            sid, geom = parsed[idx]
            above_union = unary_union(all_geoms[idx + 1 :])
            trimmed = geom.difference(above_union)
            remove_ids.append(sid)
            res = geometry_to_result_item(trimmed, source_id=sid)
            if res is not None:
                created.append(res)
        return ShapeBooleanResponse(
            operation=operation,
            remove_source_ids=remove_ids,
            created_shapes=created,
        )

    if operation == "front_minus_back":
        back_union = unary_union(all_geoms[:-1])
        diff = front_geom.difference(back_union)
        res = geometry_to_result_item(diff, source_id=front_id)
        if res is None:
            raise ValueError("ชิ้นหน้าถูกชิ้นหลังทับทั้งหมด ไม่มีส่วนที่เหลือจากการทำ Front minus Back")
        return ShapeBooleanResponse(
            operation=operation,
            remove_source_ids=all_ids,
            created_shapes=[res],
        )

    if operation == "back_minus_front":
        back_union = unary_union(all_geoms[:-1])
        diff = back_union.difference(front_geom)
        res = geometry_to_result_item(diff, source_id=back_id)
        if res is None:
            raise ValueError("ชิ้นหลังถูกชิ้นหน้าทับทั้งหมด ไม่มีส่วนที่เหลือจากการทำ Back minus Front")
        return ShapeBooleanResponse(
            operation=operation,
            remove_source_ids=all_ids,
            created_shapes=[res],
        )

    if operation == "create_boundary":
        # Outer boundary silhouette of the combined union; original shapes remain untouched
        unioned = unary_union(all_geoms)
        outer_shells = [Polygon(p.exterior) for p in _extract_polygons(unioned)]
        boundary = unary_union(outer_shells) if outer_shells else unioned
        res = geometry_to_result_item(boundary, source_id=front_id, outline_only=True)
        if res is None:
            raise ValueError("ไม่สามารถสร้างเส้นขอบนอก (Boundary) ได้")
        return ShapeBooleanResponse(
            operation=operation,
            remove_source_ids=[],
            created_shapes=[res],
        )

    raise ValueError(f"Unsupported boolean operation: {operation}")
