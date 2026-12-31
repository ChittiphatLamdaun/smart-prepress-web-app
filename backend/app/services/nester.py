"""Auto Duplicate (Grid Packing) & Smart Polygon Nesting service using Shapely."""

from __future__ import annotations

import math
import re
from dataclasses import dataclass

from shapely import affinity
from shapely.geometry import Polygon, box
from shapely.geometry.base import BaseGeometry
from shapely.ops import unary_union
from shapely.strtree import STRtree

from app.schemas.layout import (
    DuplicateLayoutRequest,
    DuplicateLayoutResponse,
    PlacementItem,
)
from app.schemas.prepress import BoundingBoxMm, SafeZoneMm

_SVG_TOKEN_RE = re.compile(
    r"[MLHVZmlhvz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?"
)


@dataclass(frozen=True)
class _PlacedCandidate:
    x_anchor: float
    y_anchor: float
    rotation: float
    geom: BaseGeometry
    buf_geom: BaseGeometry


def parse_svg_path_to_polygon_mm(svg_path: str) -> BaseGeometry | None:
    """Parse an SVG path string (M/L/H/V/Z) in millimeters into a valid Shapely geometry."""
    tokens = _SVG_TOKEN_RE.findall(svg_path)
    if not tokens:
        return None

    polygons: list[Polygon] = []
    current_ring: list[tuple[float, float]] = []
    cmd: str | None = None
    idx = 0
    cur_x = 0.0
    cur_y = 0.0
    start_x = 0.0
    start_y = 0.0

    def _flush_ring() -> None:
        nonlocal current_ring
        if len(current_ring) >= 3:
            if current_ring[0] != current_ring[-1]:
                current_ring.append(current_ring[0])
            poly = Polygon(current_ring)
            if not poly.is_valid:
                poly = poly.buffer(0)
            if not poly.is_empty and poly.area > 1e-6:
                polygons.append(poly)  # type: ignore[arg-type]
        current_ring = []

    while idx < len(tokens):
        tok = tokens[idx]
        if tok.isalpha():
            cmd = tok
            idx += 1
            if cmd in ("Z", "z"):
                _flush_ring()
                cur_x, cur_y = start_x, start_y
                cmd = None
            continue

        if cmd is None:
            idx += 1
            continue

        if cmd in ("M", "m"):
            if idx + 1 >= len(tokens):
                break
            _flush_ring()
            x_val = float(tokens[idx])
            y_val = float(tokens[idx + 1])
            idx += 2
            if cmd == "m":
                cur_x += x_val
                cur_y += y_val
                cmd = "l"
            else:
                cur_x, cur_y = x_val, y_val
                cmd = "L"
            start_x, start_y = cur_x, cur_y
            current_ring.append((cur_x, cur_y))
        elif cmd in ("L", "l"):
            if idx + 1 >= len(tokens):
                break
            x_val = float(tokens[idx])
            y_val = float(tokens[idx + 1])
            idx += 2
            if cmd == "l":
                cur_x += x_val
                cur_y += y_val
            else:
                cur_x, cur_y = x_val, y_val
            current_ring.append((cur_x, cur_y))
        elif cmd in ("H", "h"):
            x_val = float(tokens[idx])
            idx += 1
            cur_x = cur_x + x_val if cmd == "h" else x_val
            current_ring.append((cur_x, cur_y))
        elif cmd in ("V", "v"):
            y_val = float(tokens[idx])
            idx += 1
            cur_y = cur_y + y_val if cmd == "v" else y_val
            current_ring.append((cur_x, cur_y))
        else:
            idx += 1

    _flush_ring()
    if not polygons:
        return None

    merged = unary_union(polygons)
    if not merged.is_valid:
        merged = merged.buffer(0)
    if merged.is_empty or merged.area <= 1e-6:
        return None
    return merged


def _build_local_footprint(request: DuplicateLayoutRequest) -> BaseGeometry:
    """Resolve the local unrotated item footprint polygon in millimeters."""
    if request.polygon_mm and len(request.polygon_mm) >= 3:
        poly = Polygon(request.polygon_mm)
        if not poly.is_valid:
            poly = poly.buffer(0)
        if not poly.is_empty and poly.area > 1e-6:
            return poly

    if request.die_cut_svg_path_mm:
        parsed = parse_svg_path_to_polygon_mm(request.die_cut_svg_path_mm)
        if parsed is not None:
            return parsed

    pad = request.bleed_pad_mm
    return box(
        -pad,
        -pad,
        request.item_width_mm + pad,
        request.item_height_mm + pad,
    )


def _compute_safe_zone(request: DuplicateLayoutRequest) -> SafeZoneMm:
    """Calculate printable safe zone respecting paper margins and 4-corner mark bounds."""
    mark_margin = (
        request.mark_inset_mm + request.mark_diameter_mm
        if request.mark_enabled
        else 0.0
    )
    safe_margin = max(request.margin_mm, mark_margin)
    usable_w = request.paper_width_mm - 2.0 * safe_margin
    usable_h = request.paper_height_mm - 2.0 * safe_margin
    if usable_w <= 0 or usable_h <= 0:
        raise ValueError(
            f"Paper size ({request.paper_width_mm} x {request.paper_height_mm} mm) "
            f"is too small for safe margin {safe_margin:.2f} mm."
        )
    return SafeZoneMm(
        x_mm=round(safe_margin, 3),
        y_mm=round(safe_margin, 3),
        width_mm=round(usable_w, 3),
        height_mm=round(usable_h, 3),
    )


def _anchor_for_bbox(
    local_geom: BaseGeometry,
    angle_deg: float,
    target_min_x: float,
    target_min_y: float,
) -> tuple[float, float, BaseGeometry, tuple[float, float, float, float]]:
    """Compute Konva top-left anchor (x, y) placing rotated local_geom bbox at target."""
    rot_geom = affinity.rotate(local_geom, angle_deg, origin=(0.0, 0.0), use_radians=False)
    r_min_x, r_min_y, r_max_x, r_max_y = rot_geom.bounds
    anchor_x = target_min_x - r_min_x
    anchor_y = target_min_y - r_min_y
    placed = affinity.translate(rot_geom, xoff=anchor_x, yoff=anchor_y)
    return (
        anchor_x,
        anchor_y,
        placed,
        (target_min_x, target_min_y, target_min_x + (r_max_x - r_min_x), target_min_y + (r_max_y - r_min_y)),
    )


def _make_placement_item(
    x_anchor: float,
    y_anchor: float,
    rotation: float,
    bounds: tuple[float, float, float, float],
) -> PlacementItem:
    return PlacementItem(
        x=round(x_anchor, 3),
        y=round(y_anchor, 3),
        rotation=round(rotation, 3),
        bounds_mm=BoundingBoxMm(
            min_x_mm=round(bounds[0], 3),
            min_y_mm=round(bounds[1], 3),
            max_x_mm=round(bounds[2], 3),
            max_y_mm=round(bounds[3], 3),
        ),
    )


def _pack_grid(
    local_geom: BaseGeometry,
    safe_zone: SafeZoneMm,
    spacing_mm: float,
    allow_rotation: bool,
) -> list[_PlacedCandidate]:
    """Compute full-capacity grid packing in the best axis-aligned orientation."""
    rotations = [0.0, 90.0] if allow_rotation else [0.0]
    best_candidates: list[_PlacedCandidate] = []

    for angle in rotations:
        rot_geom = affinity.rotate(local_geom, angle, origin=(0.0, 0.0), use_radians=False)
        r_min_x, r_min_y, r_max_x, r_max_y = rot_geom.bounds
        rot_w = r_max_x - r_min_x
        rot_h = r_max_y - r_min_y

        cols = int(math.floor((safe_zone.width_mm + spacing_mm + 1e-9) / (rot_w + spacing_mm)))
        rows = int(math.floor((safe_zone.height_mm + spacing_mm + 1e-9) / (rot_h + spacing_mm)))
        if cols <= 0 or rows <= 0:
            continue

        if cols * rows <= len(best_candidates):
            continue

        placed_list: list[_PlacedCandidate] = []
        for row in range(rows):
            target_y = safe_zone.y_mm + row * (rot_h + spacing_mm)
            for col in range(cols):
                target_x = safe_zone.x_mm + col * (rot_w + spacing_mm)
                ax, ay, geom, _ = _anchor_for_bbox(local_geom, angle, target_x, target_y)
                placed_list.append(
                    _PlacedCandidate(
                        x_anchor=ax,
                        y_anchor=ay,
                        rotation=angle,
                        geom=geom,
                        buf_geom=geom,
                    )
                )
        best_candidates = placed_list

    return best_candidates


def _has_collision(a: BaseGeometry, b: BaseGeometry) -> bool:
    """Fast collision check allowing exact boundary contact without floating-point noise."""
    ax0, ay0, ax1, ay1 = a.bounds
    bx0, by0, bx1, by1 = b.bounds
    if ax1 <= bx0 + 1e-6 or bx1 <= ax0 + 1e-6 or ay1 <= by0 + 1e-6 or by1 <= ay0 + 1e-6:
        return False
    return a.intersection(b).area > 1e-3


def _find_min_offset_x(
    fixed_buf: BaseGeometry,
    moving_buf: BaseGeometry,
    dy: float,
    start_x: float,
    max_x: float,
) -> float:
    """Scan coarsely then binary-refine the smallest non-overlapping X offset."""
    if max_x <= start_x:
        return max_x

    step = max(1.0, (max_x - start_x) / 48.0)
    x = start_x
    found_x: float | None = None
    prev_x = start_x

    while x <= max_x + 1e-6:
        cand = affinity.translate(moving_buf, xoff=x, yoff=dy)
        if not _has_collision(fixed_buf, cand):
            found_x = x
            break
        prev_x = x
        x += step

    if found_x is None:
        return max_x

    lo = max(start_x, prev_x)
    hi = found_x
    for _ in range(10):
        mid = 0.5 * (lo + hi)
        cand = affinity.translate(moving_buf, xoff=mid, yoff=dy)
        if _has_collision(fixed_buf, cand):
            lo = mid
        else:
            hi = mid
    return hi


def _find_min_offset_y(
    fixed_buf: BaseGeometry,
    moving_buf: BaseGeometry,
    dx: float,
    start_y: float,
    max_y: float,
) -> float:
    """Scan coarsely then binary-refine the smallest non-overlapping Y offset."""
    if max_y <= start_y:
        return max_y

    step = max(1.0, (max_y - start_y) / 48.0)
    y = start_y
    found_y: float | None = None
    prev_y = start_y

    while y <= max_y + 1e-6:
        cand = affinity.translate(moving_buf, xoff=dx, yoff=y)
        if not _has_collision(fixed_buf, cand):
            found_y = y
            break
        prev_y = y
        y += step

    if found_y is None:
        return max_y

    lo = max(start_y, prev_y)
    hi = found_y
    for _ in range(10):
        mid = 0.5 * (lo + hi)
        cand = affinity.translate(moving_buf, xoff=dx, yoff=mid)
        if _has_collision(fixed_buf, cand):
            lo = mid
        else:
            hi = mid
    return hi


def _within_safe_zone(bounds: tuple[float, float, float, float], safe_zone: SafeZoneMm) -> bool:
    eps = 1e-3
    return (
        bounds[0] >= safe_zone.x_mm - eps
        and bounds[1] >= safe_zone.y_mm - eps
        and bounds[2] <= safe_zone.x_mm + safe_zone.width_mm + eps
        and bounds[3] <= safe_zone.y_mm + safe_zone.height_mm + eps
    )


def _layout_score(items: list[_PlacedCandidate]) -> tuple[int, float]:
    """Higher count wins; tie-breaker favors lower total vertical sheet span."""
    if not items:
        return (0, 0.0)
    max_y = max(item.geom.bounds[3] for item in items)
    return (len(items), -max_y)


def _build_pair_tile_layout(
    local_geom: BaseGeometry,
    simplified_geom: BaseGeometry,
    safe_zone: SafeZoneMm,
    spacing_mm: float,
    rot_a: float,
    rot_b: float,
) -> list[_PlacedCandidate]:
    """Pack interlocking 2-piece tiles (0+180 or staggered identical rows) inside safe_zone."""
    buf_radius = max(0.0, spacing_mm / 2.0)

    # Rotate A and normalize its unbuffered bbox top-left to (0, 0)
    geom_a_rot = affinity.rotate(local_geom, rot_a, origin=(0.0, 0.0), use_radians=False)
    a_min_x, a_min_y, a_max_x, a_max_y = geom_a_rot.bounds
    w_a = a_max_x - a_min_x
    h_a = a_max_y - a_min_y

    simp_a = affinity.translate(
        affinity.rotate(simplified_geom, rot_a, origin=(0.0, 0.0), use_radians=False),
        xoff=-a_min_x,
        yoff=-a_min_y,
    )
    buf_a = simp_a.buffer(buf_radius, quad_segs=10) if buf_radius > 0 else simp_a

    # Rotate B and normalize its unbuffered bbox top-left to (0, 0)
    geom_b_rot = affinity.rotate(local_geom, rot_b, origin=(0.0, 0.0), use_radians=False)
    b_min_x, b_min_y, b_max_x, b_max_y = geom_b_rot.bounds
    w_b = b_max_x - b_min_x
    h_b = b_max_y - b_min_y

    simp_b = affinity.translate(
        affinity.rotate(simplified_geom, rot_b, origin=(0.0, 0.0), use_radians=False),
        xoff=-b_min_x,
        yoff=-b_min_y,
    )
    buf_b = simp_b.buffer(buf_radius, quad_segs=10) if buf_radius > 0 else simp_b

    # Find tightest interlocking (dx_b, dy_b) for the 2-piece tile
    candidate_dys = sorted(
        {
            0.0,
            round(h_a - h_b, 3),
            round(0.5 * (h_a - h_b), 3),
            round(0.15 * h_a, 3),
            round(-0.15 * h_b, 3),
        }
    )

    best_pair: tuple[float, float, float, float] | None = None  # (area, width, dx_b, dy_b)
    for dy_b in candidate_dys:
        dx_b = _find_min_offset_x(
            buf_a,
            buf_b,
            dy=dy_b,
            start_x=0.0,
            max_x=w_a + spacing_mm + 0.5,
        )
        p_min_x = min(0.0, dx_b)
        p_min_y = min(0.0, dy_b)
        p_max_x = max(w_a, dx_b + w_b)
        p_max_y = max(h_a, dy_b + h_b)
        pw = p_max_x - p_min_x
        ph = p_max_y - p_min_y
        if pw > safe_zone.width_mm + 1e-3 or ph > safe_zone.height_mm + 1e-3:
            continue
        score = (pw * ph, pw, dx_b, dy_b)
        if best_pair is None or score < best_pair:
            best_pair = score

    if best_pair is None:
        return []

    _, _, best_dx_b, best_dy_b = best_pair
    norm_x = min(0.0, best_dx_b)
    norm_y = min(0.0, best_dy_b)
    a_off = (-norm_x, -norm_y)
    b_off = (best_dx_b - norm_x, best_dy_b - norm_y)

    pair_buf = unary_union(
        [
            affinity.translate(buf_a, xoff=a_off[0], yoff=a_off[1]),
            affinity.translate(buf_b, xoff=b_off[0], yoff=b_off[1]),
        ]
    )
    pair_unbuf_w = max(a_off[0] + w_a, b_off[0] + w_b)
    pair_unbuf_h = max(a_off[1] + h_a, b_off[1] + h_b)

    step_x = _find_min_offset_x(
        pair_buf,
        pair_buf,
        dy=0.0,
        start_x=max(0.0, min(w_a, w_b) * 0.25),
        max_x=pair_unbuf_w + spacing_mm + 0.5,
    )

    # Also compute a compact row strip union for accurate vertical row pitch search
    sample_cols = max(1, min(3, int(math.ceil(safe_zone.width_mm / max(step_x, 1.0)))))
    strip_buf = unary_union([affinity.translate(pair_buf, xoff=i * step_x, yoff=0.0) for i in range(sample_cols)])

    best_candidates: list[_PlacedCandidate] = []
    stagger_options = [0.0] if rot_a != rot_b else [0.0, 0.5 * step_x]
    if rot_a == rot_b:
        # For single-orientation staggered hex packing, also test half of single item pitch
        single_step_x = _find_min_offset_x(
            buf_a,
            buf_a,
            dy=0.0,
            start_x=max(0.0, w_a * 0.5),
            max_x=w_a + spacing_mm + 0.5,
        )
        stagger_options.append(0.5 * single_step_x)

    for stagger_x in stagger_options:
        # Shift strip by stagger_x and find minimum non-overlapping row pitch step_y
        step_y = _find_min_offset_y(
            strip_buf,
            strip_buf,
            dx=stagger_x,
            start_y=max(0.0, min(h_a, h_b) * 0.25),
            max_y=pair_unbuf_h + spacing_mm + 0.5,
        )

        # Lay out all candidate pieces row by row
        placed_items: list[_PlacedCandidate] = []
        placed_bufs: list[BaseGeometry] = []
        max_rows = int(math.floor((safe_zone.height_mm + pair_unbuf_h) / max(step_y, 1.0))) + 2
        max_cols = int(math.floor((safe_zone.width_mm + pair_unbuf_w) / max(step_x, 1.0))) + 2

        for row in range(max_rows):
            row_y = safe_zone.y_mm + row * step_y
            if row_y > safe_zone.y_mm + safe_zone.height_mm:
                break
            row_shift = stagger_x if (row % 2 == 1) else 0.0
            for col in range(-1, max_cols):
                base_x = safe_zone.x_mm + col * step_x + row_shift
                for angle, (ox, oy) in ((rot_a, a_off), (rot_b, b_off)):
                    tx = base_x + ox
                    ty = row_y + oy
                    ax, ay, geom, bounds = _anchor_for_bbox(local_geom, angle, tx, ty)
                    if not _within_safe_zone(bounds, safe_zone):
                        continue
                    simp_local = simp_a if angle == rot_a else simp_b
                    buf_local = buf_a if angle == rot_a else buf_b
                    _ = simp_local
                    buf_placed = affinity.translate(buf_local, xoff=tx, yoff=ty)
                    # Check against nearby already-placed pieces
                    collides = False
                    for prev_buf in reversed(placed_bufs):
                        if prev_buf.bounds[3] < buf_placed.bounds[1] - 1.0:
                            break
                        if _has_collision(prev_buf, buf_placed):
                            collides = True
                            break
                    if not collides:
                        placed_items.append(
                            _PlacedCandidate(
                                x_anchor=ax,
                                y_anchor=ay,
                                rotation=angle,
                                geom=geom,
                                buf_geom=buf_placed,
                            )
                        )
                        placed_bufs.append(buf_placed)

        if _layout_score(placed_items) > _layout_score(best_candidates):
            best_candidates = placed_items

    return best_candidates


def _fill_remaining_gaps(
    existing: list[_PlacedCandidate],
    local_geom: BaseGeometry,
    simplified_geom: BaseGeometry,
    safe_zone: SafeZoneMm,
    spacing_mm: float,
    allow_rotation: bool,
) -> list[_PlacedCandidate]:
    """Quick greedy edge fill along right/bottom leftover strips using an STRtree index."""
    if not existing:
        return existing

    buf_radius = max(0.0, spacing_mm / 2.0)
    result = list(existing)
    buf_list = [item.buf_geom for item in result]
    angles = [0.0, 90.0, 180.0, 270.0] if allow_rotation else [0.0]

    # Precompute rotated normalized geometries once
    precomp: list[tuple[float, float, float, BaseGeometry]] = []
    for angle in angles:
        r_geom = affinity.rotate(local_geom, angle, origin=(0.0, 0.0), use_radians=False)
        min_x, min_y, max_x, max_y = r_geom.bounds
        simp_r = affinity.translate(
            affinity.rotate(simplified_geom, angle, origin=(0.0, 0.0), use_radians=False),
            xoff=-min_x,
            yoff=-min_y,
        )
        buf_r = simp_r.buffer(buf_radius, quad_segs=10) if buf_radius > 0 else simp_r
        precomp.append((angle, max_x - min_x, max_y - min_y, buf_r))

    # Build a coarse scan only in right/bottom margins outside bulk interior
    min_dim = min(min(w, h) for _, w, h, _ in precomp)
    max_x_used = max(item.geom.bounds[2] for item in result)
    max_y_used = max(item.geom.bounds[3] for item in result)
    right_rem = (safe_zone.x_mm + safe_zone.width_mm) - max_x_used
    bottom_rem = (safe_zone.y_mm + safe_zone.height_mm) - max_y_used
    if right_rem < min_dim * 0.6 and bottom_rem < min_dim * 0.6:
        return result

    tree = STRtree(buf_list)
    step = max(2.0, min_dim / 6.0)
    added = False

    def _try_strip(x_start: float, x_end: float, y_start: float, y_end: float) -> None:
        nonlocal added, tree
        y = y_start
        while y <= y_end + 1e-3:
            x = x_start
            while x <= x_end + 1e-3:
                for angle, rw, rh, buf_r in precomp:
                    bounds = (x, y, x + rw, y + rh)
                    if not _within_safe_zone(bounds, safe_zone):
                        continue
                    cand_buf = affinity.translate(buf_r, xoff=x, yoff=y)
                    hit_indices = tree.query(cand_buf)
                    if any(_has_collision(buf_list[int(idx)], cand_buf) for idx in hit_indices):
                        continue
                    ax, ay, geom, _ = _anchor_for_bbox(local_geom, angle, x, y)
                    result.append(_PlacedCandidate(ax, ay, angle, geom, cand_buf))
                    buf_list.append(cand_buf)
                    tree = STRtree(buf_list)
                    added = True
                    break
                x += step
            y += step

    if right_rem >= min_dim * 0.6:
        _try_strip(
            max(safe_zone.x_mm, max_x_used - min_dim),
            safe_zone.x_mm + safe_zone.width_mm - min_dim * 0.5,
            safe_zone.y_mm,
            safe_zone.y_mm + safe_zone.height_mm - min_dim * 0.5,
        )
    if bottom_rem >= min_dim * 0.6:
        _try_strip(
            safe_zone.x_mm,
            safe_zone.x_mm + safe_zone.width_mm - min_dim * 0.5,
            max(safe_zone.y_mm, max_y_used - min_dim),
            safe_zone.y_mm + safe_zone.height_mm - min_dim * 0.5,
        )

    _ = added
    return result


def _pack_polygon_nest(
    local_geom: BaseGeometry,
    safe_zone: SafeZoneMm,
    spacing_mm: float,
    allow_rotation: bool,
) -> list[_PlacedCandidate]:
    """Smart polygon nesting combining interlocking pairs, staggered rows, and edge fill."""
    best_candidates = _pack_grid(local_geom, safe_zone, spacing_mm, allow_rotation)

    # Gently simplify very dense polygons without losing spacing accuracy (< 0.03 mm)
    simplified = local_geom.simplify(0.03, preserve_topology=True)
    if simplified.is_empty or simplified.area <= 1e-6:
        simplified = local_geom

    pair_configs: list[tuple[float, float]]
    if allow_rotation:
        pair_configs = [
            (0.0, 180.0),
            (90.0, 270.0),
            (0.0, 0.0),
            (90.0, 90.0),
        ]
    else:
        pair_configs = [(0.0, 0.0)]

    for rot_a, rot_b in pair_configs:
        candidate = _build_pair_tile_layout(
            local_geom=local_geom,
            simplified_geom=simplified,
            safe_zone=safe_zone,
            spacing_mm=spacing_mm,
            rot_a=rot_a,
            rot_b=rot_b,
        )
        if _layout_score(candidate) > _layout_score(best_candidates):
            best_candidates = candidate

    if best_candidates:
        filled = _fill_remaining_gaps(
            existing=best_candidates,
            local_geom=local_geom,
            simplified_geom=simplified,
            safe_zone=safe_zone,
            spacing_mm=spacing_mm,
            allow_rotation=allow_rotation,
        )
        if _layout_score(filled) > _layout_score(best_candidates):
            best_candidates = filled

    return best_candidates


def compute_duplicate_layout(request: DuplicateLayoutRequest) -> DuplicateLayoutResponse:
    """Compute grid or polygon-nested duplicate placements inside the sheet safe zone."""
    safe_zone = _compute_safe_zone(request)
    local_geom = _build_local_footprint(request)

    if request.mode == "nest":
        all_candidates = _pack_polygon_nest(
            local_geom=local_geom,
            safe_zone=safe_zone,
            spacing_mm=request.spacing_mm,
            allow_rotation=request.allow_rotation,
        )
    else:
        all_candidates = _pack_grid(
            local_geom=local_geom,
            safe_zone=safe_zone,
            spacing_mm=request.spacing_mm,
            allow_rotation=request.allow_rotation,
        )

    max_capacity = len(all_candidates)
    requested_count = max_capacity if request.auto_fill else request.count
    selected = all_candidates if request.auto_fill else all_candidates[: request.count]

    placements = [
        _make_placement_item(
            x_anchor=item.x_anchor,
            y_anchor=item.y_anchor,
            rotation=item.rotation,
            bounds=item.geom.bounds,
        )
        for item in selected
    ]

    placed_count = len(placements)
    overflow_count = 0 if request.auto_fill else max(0, request.count - placed_count)
    safe_area = safe_zone.width_mm * safe_zone.height_mm
    utilization_pct = (
        round(min(100.0, (placed_count * local_geom.area / safe_area) * 100.0), 2)
        if safe_area > 0
        else 0.0
    )

    return DuplicateLayoutResponse(
        mode=request.mode,
        requested_count=requested_count,
        placed_count=placed_count,
        overflow_count=overflow_count,
        max_capacity=max_capacity,
        spacing_mm=request.spacing_mm,
        safe_zone_mm=safe_zone,
        sheet_utilization_pct=utilization_pct,
        placements=placements,
    )
