"""Precision millimeter Shapely geometry builders for Acrylic Keychain & Standee Die-Cut modes."""

from __future__ import annotations

import math
from typing import Literal

from shapely import affinity
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from shapely.geometry.base import BaseGeometry
from shapely.ops import nearest_points, unary_union

from app.schemas.image_pipeline import (
    KeychainHolePosition,
    KeychainHoleStyle,
    PointMm,
    StandeeBaseInfo,
    StandeeBaseShape,
)
from app.schemas.prepress import BoundingBoxMm


def clipper_paths_to_shapely(
    paths: list[list[list[int]]],
    clipper_scale: float = 1000.0,
) -> BaseGeometry:
    """Convert micron-scaled Clipper polygon paths into a clean valid Shapely geometry in mm."""
    polys: list[Polygon] = []
    for raw in paths:
        if len(raw) < 3:
            continue
        coords = [(pt[0] / clipper_scale, pt[1] / clipper_scale) for pt in raw]
        poly = Polygon(coords)
        if not poly.is_valid:
            poly = poly.buffer(0)
        if not poly.is_empty and poly.area > 1e-4:
            polys.append(poly)
    if not polys:
        return Polygon()
    merged = unary_union(polys)
    if not merged.is_valid:
        merged = merged.buffer(0)
    return merged


def _ring_to_svg_subpath(coords: list[tuple[float, float]]) -> str:
    if len(coords) < 3:
        return ""
    pts = list(coords)
    if len(pts) > 1 and pts[0] == pts[-1]:
        pts = pts[:-1]
    if len(pts) < 3:
        return ""
    parts = [f"M {pts[0][0]:.3f} {pts[0][1]:.3f}"]
    for x, y in pts[1:]:
        parts.append(f"L {x:.3f} {y:.3f}")
    parts.append("Z")
    return " ".join(parts)


def _iter_polygons(geom: BaseGeometry) -> list[Polygon]:
    if geom.is_empty:
        return []
    if isinstance(geom, Polygon):
        return [geom] if geom.area > 1e-4 else []
    if isinstance(geom, MultiPolygon):
        return [p for p in geom.geoms if p.area > 1e-4]
    if hasattr(geom, "geoms"):
        out: list[Polygon] = []
        for g in geom.geoms:
            out.extend(_iter_polygons(g))
        return out
    return []


def shapely_to_svg_and_bounds(
    geom: BaseGeometry,
) -> tuple[str, BoundingBoxMm | None]:
    """Serialize a Shapely geometry (with exterior & interior hole rings) into SVG path + bounds in mm."""
    polys = _iter_polygons(geom)
    if not polys:
        return "", None

    subpaths: list[str] = []
    for poly in polys:
        ext = _ring_to_svg_subpath(list(poly.exterior.coords))
        if ext:
            subpaths.append(ext)
        for interior in poly.interiors:
            hole = _ring_to_svg_subpath(list(interior.coords))
            if hole:
                subpaths.append(hole)

    if not subpaths:
        return "", None

    min_x, min_y, max_x, max_y = geom.bounds
    bounds = BoundingBoxMm(
        min_x_mm=round(float(min_x), 3),
        min_y_mm=round(float(min_y), 3),
        max_x_mm=round(float(max_x), 3),
        max_y_mm=round(float(max_y), 3),
    )
    return " ".join(subpaths), bounds


def _collect_exterior_vertices(geom: BaseGeometry) -> list[tuple[float, float]]:
    pts: list[tuple[float, float]] = []
    for poly in _iter_polygons(geom):
        pts.extend((float(x), float(y)) for x, y in poly.exterior.coords)
    return pts


def apply_keychain_diecut(
    base_geom: BaseGeometry,
    *,
    hole_diameter_mm: float = 3.0,
    hole_ear_border_mm: float = 2.5,
    hole_style: KeychainHoleStyle = "ear",
    hole_position: KeychainHolePosition = "top_center",
    hole_x_mm: float | None = None,
    hole_y_mm: float | None = None,
) -> tuple[BaseGeometry, PointMm]:
    """Weld a smooth acrylic keychain ear lug (or inner hole) onto the die-cut silhouette."""
    if not math.isfinite(hole_diameter_mm) or hole_diameter_mm < 1.0 or hole_diameter_mm > 20.0:
        raise ValueError("hole_diameter_mm must be between 1.0 and 20.0 mm.")
    if not math.isfinite(hole_ear_border_mm) or hole_ear_border_mm < 0.8 or hole_ear_border_mm > 15.0:
        raise ValueError("hole_ear_border_mm must be between 0.8 and 15.0 mm.")
    if base_geom.is_empty:
        return base_geom, PointMm(x_mm=0.0, y_mm=0.0)

    hole_r = hole_diameter_mm / 2.0
    ear_r = hole_r + hole_ear_border_mm
    min_x, min_y, max_x, max_y = base_geom.bounds
    cx = (min_x + max_x) / 2.0
    cy = (min_y + max_y) / 2.0
    bw = max(1.0, max_x - min_x)
    bh = max(1.0, max_y - min_y)

    if hole_position == "custom" and hole_x_mm is not None and hole_y_mm is not None:
        hx, hy = float(hole_x_mm), float(hole_y_mm)
    else:
        verts = _collect_exterior_vertices(base_geom)
        if not verts:
            hx, hy = cx, min_y
        elif hole_position == "top_center":
            # Probe vertical ray along center X so flat horizontal tops (rectangles) place hole at exact center!
            probe = LineString([(cx, min_y - 1.0), (cx, max_y + 1.0)])
            hit = base_geom.intersection(probe)
            if not hit.is_empty:
                anchor = (cx, float(hit.bounds[1]))
            else:
                center_band = [p for p in verts if abs(p[0] - cx) <= bw * 0.25]
                anchor = min(center_band or verts, key=lambda p: (p[1], abs(p[0] - cx)))
            if hole_style == "ear":
                hx, hy = anchor[0], anchor[1] - ear_r * 0.28
            else:
                hx, hy = anchor[0], anchor[1] + hole_r + hole_ear_border_mm
        elif hole_position == "top_left":
            anchor = min(verts, key=lambda p: (p[0] - min_x) + (p[1] - min_y))
            d = (ear_r * 0.28 if hole_style == "ear" else -(hole_r + hole_ear_border_mm)) * 0.7071
            hx, hy = anchor[0] - d, anchor[1] - d
        elif hole_position == "top_right":
            anchor = min(verts, key=lambda p: (max_x - p[0]) + (p[1] - min_y))
            d = (ear_r * 0.28 if hole_style == "ear" else -(hole_r + hole_ear_border_mm)) * 0.7071
            hx, hy = anchor[0] + d, anchor[1] - d
        elif hole_position == "left":
            mid_band = [p for p in verts if abs(p[1] - cy) <= bh * 0.25]
            anchor = min(mid_band or verts, key=lambda p: (p[0], abs(p[1] - cy)))
            if hole_style == "ear":
                hx, hy = anchor[0] - ear_r * 0.28, anchor[1]
            else:
                hx, hy = anchor[0] + hole_r + hole_ear_border_mm, anchor[1]
        else:  # "right"
            mid_band = [p for p in verts if abs(p[1] - cy) <= bh * 0.25]
            anchor = max(mid_band or verts, key=lambda p: (p[0], -abs(p[1] - cy)))
            if hole_style == "ear":
                hx, hy = anchor[0] + ear_r * 0.28, anchor[1]
            else:
                hx, hy = anchor[0] - (hole_r + hole_ear_border_mm), anchor[1]

    center_pt = Point(hx, hy)
    hole_circle = center_pt.buffer(hole_r, quad_segs=24)

    if hole_style == "ear":
        ear_disk = center_pt.buffer(ear_r, quad_segs=24)
        _, nearest_on_body = nearest_points(center_pt, base_geom)
        # Build a sturdy rounded bridge neck from ear center into the body so the ear never detaches
        dx = nearest_on_body.x - hx
        dy = nearest_on_body.y - hy
        dist = math.hypot(dx, dy)
        if dist > 1e-4:
            ux, uy = dx / dist, dy / dist
            into_body_x = nearest_on_body.x + ux * min(2.0, ear_r * 0.5)
            into_body_y = nearest_on_body.y + uy * min(2.0, ear_r * 0.5)
            neck = LineString([(hx, hy), (into_body_x, into_body_y)]).buffer(
                ear_r * 0.85, quad_segs=16
            )
            outer = unary_union([base_geom, ear_disk, neck])
        else:
            outer = unary_union([base_geom, ear_disk])
        final_geom = outer.difference(hole_circle)
    else:
        final_geom = base_geom.difference(hole_circle)

    if not final_geom.is_valid:
        final_geom = final_geom.buffer(0)

    return final_geom, PointMm(x_mm=round(hx, 3), y_mm=round(hy, 3))


def apply_standee_diecut(
    base_geom: BaseGeometry,
    *,
    tab_count: Literal[1, 2] = 1,
    tab_width_mm: float = 20.0,
    tab_height_mm: float = 3.2,
    material_thickness_mm: float = 3.0,
    slot_tolerance_mm: float = -0.1,
    tab_offset_x_mm: float = 0.0,
    tab_spacing_mm: float = 16.0,
    base_shape: StandeeBaseShape = "oval",
    base_width_mm: float | None = None,
    base_height_mm: float | None = None,
) -> tuple[BaseGeometry, StandeeBaseInfo, list[float]]:
    """Weld 1 or 2 interlocking bottom tabs onto a standee die-cut and generate a matching slotted base."""
    if tab_count not in (1, 2):
        raise ValueError("standee_tab_count must be 1 or 2.")
    if not math.isfinite(tab_width_mm) or tab_width_mm < 4.0 or tab_width_mm > 200.0:
        raise ValueError("standee_tab_width_mm must be between 4.0 and 200.0 mm.")
    if not math.isfinite(tab_height_mm) or tab_height_mm < 1.5 or tab_height_mm > 25.0:
        raise ValueError("standee_tab_height_mm must be between 1.5 and 25.0 mm.")
    if not math.isfinite(material_thickness_mm) or material_thickness_mm < 1.0 or material_thickness_mm > 20.0:
        raise ValueError("standee_material_thickness_mm must be between 1.0 and 20.0 mm.")
    if not math.isfinite(slot_tolerance_mm) or slot_tolerance_mm < -1.0 or slot_tolerance_mm > 1.0:
        raise ValueError("standee_slot_tolerance_mm must be between -1.0 and 1.0 mm.")
    if not math.isfinite(tab_spacing_mm) or tab_spacing_mm < 2.0 or tab_spacing_mm > 250.0:
        raise ValueError("standee_tab_spacing_mm must be between 2.0 and 250.0 mm.")

    if base_geom.is_empty:
        raise ValueError("Cannot generate standee die-cut on an empty silhouette.")

    min_x, min_y, max_x, max_y = base_geom.bounds
    body_w = max(1.0, max_x - min_x)
    body_h = max(1.0, max_y - min_y)
    group_center_x = (min_x + max_x) / 2.0 + float(tab_offset_x_mm)

    if tab_count == 1:
        tab_centers = [group_center_x]
    else:
        half_pitch = (tab_width_mm + tab_spacing_mm) / 2.0
        tab_centers = [group_center_x - half_pitch, group_center_x + half_pitch]

    shoulder_y = float(max_y)
    tab_bottom_y = shoulder_y + float(tab_height_mm)

    tab_parts: list[BaseGeometry] = []
    for tx in tab_centers:
        x1 = tx - tab_width_mm / 2.0
        x2 = tx + tab_width_mm / 2.0

        # Probe silhouette directly above this tab so it bridges cleanly even under raised legs/curves
        probe_strip = box(x1, min_y, x2, shoulder_y + 1.0)
        inter = base_geom.intersection(probe_strip)
        if not inter.is_empty:
            contact_y = float(inter.bounds[3])
            top_weld_y = max(min_y + body_h * 0.15, contact_y - 3.5)
        else:
            top_weld_y = shoulder_y - 3.5

        tab_box = box(x1, top_weld_y, x2, tab_bottom_y)
        tab_parts.append(tab_box)

        # If user dragged a tab slightly outside the silhouette width, bridge it cleanly to the body
        if base_geom.distance(tab_box) > 0.05:
            p_tab, p_body = nearest_points(Point(tx, top_weld_y + 1.0), base_geom)
            bridge = LineString([(p_tab.x, p_tab.y), (p_body.x, p_body.y)]).buffer(
                max(2.0, tab_height_mm * 0.6), quad_segs=8
            )
            tab_parts.append(bridge)

    final_standee = unary_union([base_geom, *tab_parts])
    if not final_standee.is_valid:
        final_standee = final_standee.buffer(0)

    # --- Build matching Acrylic Base piece (local mm coordinates: [0..base_w] x [0..base_h]) ---
    total_tab_span = tab_width_mm if tab_count == 1 else (2.0 * tab_width_mm + tab_spacing_mm)
    slot_w = max(2.0, round(tab_width_mm + slot_tolerance_mm, 3))
    slot_h = max(0.8, round(material_thickness_mm + slot_tolerance_mm, 3))

    min_base_w = total_tab_span + 10.0
    eff_base_w = (
        max(min_base_w, float(base_width_mm))
        if base_width_mm is not None and base_width_mm > 0
        else round(max(total_tab_span + 24.0, body_w * 0.78), 1)
    )

    if base_shape == "circle":
        diameter = max(
            eff_base_w,
            float(base_height_mm) if base_height_mm is not None and base_height_mm > 0 else 0.0,
            slot_h + 16.0,
        )
        eff_base_w = round(diameter, 1)
        eff_base_h = round(diameter, 1)
        base_outer = Point(eff_base_w / 2.0, eff_base_h / 2.0).buffer(
            eff_base_w / 2.0, quad_segs=32
        )
    elif base_shape == "rounded_rect":
        eff_base_h = (
            max(slot_h + 10.0, float(base_height_mm))
            if base_height_mm is not None and base_height_mm > 0
            else round(max(slot_h + 18.0, eff_base_w * 0.44), 1)
        )
        eff_base_w = round(eff_base_w, 1)
        eff_base_h = round(eff_base_h, 1)
        r = min(eff_base_w, eff_base_h) * 0.28
        base_outer = box(r, r, eff_base_w - r, eff_base_h - r).buffer(r, quad_segs=16)
    else:  # "oval"
        eff_base_h = (
            max(slot_h + 10.0, float(base_height_mm))
            if base_height_mm is not None and base_height_mm > 0
            else round(max(slot_h + 18.0, eff_base_w * 0.44), 1)
        )
        eff_base_w = round(eff_base_w, 1)
        eff_base_h = round(eff_base_h, 1)
        unit_circle = Point(0.0, 0.0).buffer(1.0, quad_segs=32)
        scaled = affinity.scale(unit_circle, xfact=eff_base_w / 2.0, yfact=eff_base_h / 2.0)
        base_outer = affinity.translate(scaled, xoff=eff_base_w / 2.0, yoff=eff_base_h / 2.0)

    # Cut precision matching slot hole(s) centered on the base
    base_cy = eff_base_h / 2.0
    if tab_count == 1:
        slot_centers_x = [eff_base_w / 2.0]
    else:
        pitch = tab_width_mm + tab_spacing_mm
        slot_centers_x = [eff_base_w / 2.0 - pitch / 2.0, eff_base_w / 2.0 + pitch / 2.0]

    slots = [
        box(sx - slot_w / 2.0, base_cy - slot_h / 2.0, sx + slot_w / 2.0, base_cy + slot_h / 2.0)
        for sx in slot_centers_x
    ]
    base_with_slots = base_outer.difference(unary_union(slots))
    if not base_with_slots.is_valid:
        base_with_slots = base_with_slots.buffer(0)

    base_svg, _ = shapely_to_svg_and_bounds(base_with_slots)

    base_info = StandeeBaseInfo(
        svg_path_local_mm=base_svg,
        width_mm=eff_base_w,
        height_mm=eff_base_h,
        base_shape=base_shape,
        tab_count=tab_count,
        slot_width_mm=slot_w,
        slot_height_mm=slot_h,
    )
    return final_standee, base_info, [round(tx, 3) for tx in tab_centers]
