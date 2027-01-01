"""Native Adobe Illustrator 8.0 (.ai) exporter with real Top-Level Layers, CMYK & Spot Colors."""

from __future__ import annotations

import math
from io import BytesIO

import cv2
import numpy as np
import pymupdf as fitz
from PIL import Image, ImageOps

from app.schemas.export import (
    ExportArtworkItem,
    ExportTextItem,
    ExportVectorItem,
    PrepressExportRequest,
)
from app.services.layers import get_konva_render_order_layers
from app.services.marks import calculate_registration_marks
from app.services.tracer import extract_foreground_mask

MM_TO_PT = 72.0 / 25.4
_BEZIER_KAPPA = 0.5522847498307936
_MAX_RASTER_DIM_PX = 1800

# Standard Illustrator layer UI colors (RGB 0..255) & color index
_LAYER_UI_COLORS: dict[str, tuple[int, int, int, int]] = {
    "registration_mark": (0, 0, 0, 0),
    "die_cut": (4, 255, 0, 255),
    "kiss_cut": (2, 0, 180, 220),
    "crease": (3, 0, 180, 60),
    "print_artwork": (1, 79, 128, 255),
    "white_ink_mask": (5, 140, 150, 165),
}

# Prepress Spot Color CMYK definitions (0..1)
_SPOT_COLOR_CMYK: dict[str, tuple[str, tuple[float, float, float, float]]] = {
    "die_cut": ("CutContour", (0.0, 1.0, 0.0, 0.0)),
    "kiss_cut": ("KissCut", (1.0, 0.0, 0.0, 0.0)),
    "crease": ("Crease", (1.0, 0.0, 1.0, 0.0)),
    "white_ink_mask": ("RDG_WHITE", (0.0, 0.0, 0.0, 0.2)),
}


def _ps_escape(text: str) -> str:
    """Escape a string for safe inclusion inside PostScript (...) literals."""
    ascii_safe = text.encode("ascii", errors="replace").decode("ascii")
    return (
        ascii_safe.replace("\\", "\\\\")
        .replace("(", "\\(")
        .replace(")", "\\)")
        .replace("\r", " ")
        .replace("\n", " ")
    )


def _fmt(value: float) -> str:
    """Format a float cleanly for PostScript / AI8."""
    if abs(value) < 1e-6:
        return "0"
    s = f"{value:.3f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def _to_ai_pt(x_mm: float, y_mm: float, height_mm: float) -> tuple[float, float]:
    """Convert top-left canvas mm coordinates to upright bottom-left AI points."""
    return (x_mm * MM_TO_PT, (height_mm - y_mm) * MM_TO_PT)


def _hex_to_cmyk(hex_color: str | None) -> tuple[float, float, float, float]:
    """Convert a #RRGGBB hex string into naive CMYK (0..1) values."""
    if not hex_color:
        return (0.0, 0.0, 0.0, 1.0)
    value = hex_color.strip().lstrip("#")
    if len(value) != 6:
        return (0.0, 0.0, 0.0, 1.0)
    try:
        r = int(value[0:2], 16) / 255.0
        g = int(value[2:4], 16) / 255.0
        b = int(value[4:6], 16) / 255.0
    except ValueError:
        return (0.0, 0.0, 0.0, 1.0)
    k = 1.0 - max(r, g, b)
    if k >= 1.0 - 1e-6:
        return (0.0, 0.0, 0.0, 1.0)
    c = (1.0 - r - k) / (1.0 - k)
    m = (1.0 - g - k) / (1.0 - k)
    y = (1.0 - b - k) / (1.0 - k)
    return (c, m, y, k)


def _rgba_to_cmyk_white_bg(rgba: np.ndarray) -> np.ndarray:
    """Composite RGBA onto white background and convert to 8-bit CMYK (H, W, 4)."""
    rgb = rgba[:, :, :3].astype(np.float32)
    alpha = rgba[:, :, 3:4].astype(np.float32) / 255.0
    # Composite onto pure white so transparent cutouts never get dark halos
    comp_rgb = rgb * alpha + 255.0 * (1.0 - alpha)
    comp_u8 = np.clip(comp_rgb, 0, 255).astype(np.uint8)
    pil_cmyk = Image.fromarray(comp_u8, mode="RGB").convert("CMYK")
    return np.array(pil_cmyk, dtype=np.uint8)


def _signed_area_2(pts: list[tuple[float, float]]) -> float:
    """Twice the signed area of a closed polygon (positive = CCW in bottom-up coords)."""
    n = len(pts)
    if n < 3:
        return 0.0
    total = 0.0
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        total += (x1 * y2) - (x2 * y1)
    return total


def _emit_circle_path(lines: list[str], cx_pt: float, cy_pt: float, r_pt: float) -> None:
    """Emit a smooth 4-segment cubic Bezier closed circle path."""
    k = r_pt * _BEZIER_KAPPA
    lines.append(f"{_fmt(cx_pt + r_pt)} {_fmt(cy_pt)} m")
    lines.append(
        f"{_fmt(cx_pt + r_pt)} {_fmt(cy_pt + k)} "
        f"{_fmt(cx_pt + k)} {_fmt(cy_pt + r_pt)} "
        f"{_fmt(cx_pt)} {_fmt(cy_pt + r_pt)} c"
    )
    lines.append(
        f"{_fmt(cx_pt - k)} {_fmt(cy_pt + r_pt)} "
        f"{_fmt(cx_pt - r_pt)} {_fmt(cy_pt + k)} "
        f"{_fmt(cx_pt - r_pt)} {_fmt(cy_pt)} c"
    )
    lines.append(
        f"{_fmt(cx_pt - r_pt)} {_fmt(cy_pt - k)} "
        f"{_fmt(cx_pt - k)} {_fmt(cy_pt - r_pt)} "
        f"{_fmt(cx_pt)} {_fmt(cy_pt - r_pt)} c"
    )
    lines.append(
        f"{_fmt(cx_pt + k)} {_fmt(cy_pt - r_pt)} "
        f"{_fmt(cx_pt + r_pt)} {_fmt(cy_pt - k)} "
        f"{_fmt(cx_pt + r_pt)} {_fmt(cy_pt)} c"
    )


def _emit_polyline_subpath(
    lines: list[str],
    pts_pt: list[tuple[float, float]],
    closed: bool,
) -> None:
    """Emit a single PostScript/AI8 subpath (m ... L/l ...)."""
    if len(pts_pt) < 2:
        return
    draw_pts = pts_pt
    if closed and len(draw_pts) > 2:
        if abs(draw_pts[0][0] - draw_pts[-1][0]) < 1e-3 and abs(draw_pts[0][1] - draw_pts[-1][1]) < 1e-3:
            draw_pts = draw_pts[:-1]
    if len(draw_pts) < 2:
        return
    x0, y0 = draw_pts[0]
    lines.append(f"{_fmt(x0)} {_fmt(y0)} m")
    for x, y in draw_pts[1:]:
        lines.append(f"{_fmt(x)} {_fmt(y)} L")
    if closed:
        lines.append(f"{_fmt(x0)} {_fmt(y0)} L")


def _build_clip_contours_pt(
    rgba: np.ndarray,
    left_pt: float,
    top_pt: float,
    draw_w_pt: float,
    draw_h_pt: float,
) -> list[list[tuple[float, float]]]:
    """Extract outer + hole clipping contours in AI points from an RGBA cutout."""
    mask = extract_foreground_mask(rgba)
    img_h, img_w = mask.shape[:2]
    if img_h < 2 or img_w < 2 or int(mask.max()) == 0:
        return []

    contours, hierarchy = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    if not contours or hierarchy is None:
        return []

    hier = hierarchy[0]
    sx = draw_w_pt / float(img_w)
    sy = draw_h_pt / float(img_h)
    eps = max(0.75, min(img_w, img_h) * 0.002)

    subpaths: list[list[tuple[float, float]]] = []
    for idx, cnt in enumerate(contours):
        if abs(cv2.contourArea(cnt)) < 9.0:
            continue
        approx = cv2.approxPolyDP(cnt, eps, True)
        if len(approx) < 3:
            continue
        pts_pt = [
            (left_pt + float(pt[0][0]) * sx, top_pt - float(pt[0][1]) * sy)
            for pt in approx
        ]
        is_hole = hier[idx][3] != -1
        area2 = _signed_area_2(pts_pt)
        # Ensure outer contours are CCW (+area) and holes are CW (-area) for nonzero winding clip
        if (not is_hole and area2 < 0) or (is_hole and area2 > 0):
            pts_pt.reverse()
        subpaths.append(pts_pt)

    return subpaths


def _decode_artwork_rgba(art: ExportArtworkItem) -> np.ndarray | None:
    """Decode artwork Data URL (SVG via PyMuPDF or PNG/JPEG via Pillow) into upright RGBA array."""
    from app.services.exporter import _parse_data_url_bytes

    mime_type, raw_bytes = _parse_data_url_bytes(art.data_url)

    if mime_type == "image/svg+xml":
        try:
            svg_doc = fitz.open(stream=raw_bytes, filetype="svg")
            page = svg_doc[0]
            pw = max(1.0, page.rect.width)
            ph = max(1.0, page.rect.height)
            # Rasterize at target print resolution (300 DPI), capped smoothly at _MAX_RASTER_DIM_PX
            target_px_w = art.width_mm * (300.0 / 25.4)
            target_px_h = art.height_mm * (300.0 / 25.4)
            cap_scale = min(1.0, _MAX_RASTER_DIM_PX / max(1.0, target_px_w, target_px_h))
            zoom_x = (target_px_w * cap_scale) / pw
            zoom_y = (target_px_h * cap_scale) / ph
            pix = page.get_pixmap(matrix=fitz.Matrix(zoom_x, zoom_y), alpha=True)
            svg_doc.close()
            arr = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)
            if pix.n == 4:
                rgba = arr.copy()
            elif pix.n == 3:
                alpha_ch = np.full((pix.height, pix.width, 1), 255, dtype=np.uint8)
                rgba = np.concatenate([arr, alpha_ch], axis=2)
            else:
                rgb = np.repeat(arr[:, :, :1], 3, axis=2)
                alpha_ch = np.full((pix.height, pix.width, 1), 255, dtype=np.uint8)
                rgba = np.concatenate([rgb, alpha_ch], axis=2)
            img = Image.fromarray(rgba, mode="RGBA")
        except Exception:
            if not art.raster_source_data_url:
                return None
            _, raw_bytes = _parse_data_url_bytes(art.raster_source_data_url)
            img = ImageOps.exif_transpose(Image.open(BytesIO(raw_bytes))).convert("RGBA")
    else:
        img = ImageOps.exif_transpose(Image.open(BytesIO(raw_bytes))).convert("RGBA")

    if abs(art.rotation_deg % 360.0) > 1e-3:
        # PIL rotates CCW while Konva rotates CW on screen -> negate angle
        img = img.rotate(-art.rotation_deg, expand=True, resample=Image.Resampling.BICUBIC)

    w_px, h_px = img.size
    if w_px <= 0 or h_px <= 0:
        return None
    if max(w_px, h_px) > _MAX_RASTER_DIM_PX:
        ratio = _MAX_RASTER_DIM_PX / float(max(w_px, h_px))
        new_w = max(1, int(round(w_px * ratio)))
        new_h = max(1, int(round(h_px * ratio)))
        img = img.resize((new_w, new_h), Image.Resampling.LANCZOS)

    return np.array(img, dtype=np.uint8)


def _emit_artwork_item(
    lines: list[str],
    art: ExportArtworkItem,
    height_mm: float,
) -> None:
    """Emit an embedded CMYK raster object (with optional clipping group for transparent cutouts)."""
    from app.services.exporter import _transform_local_point

    rgba = _decode_artwork_rgba(art)
    if rgba is None:
        return

    # Compute exact axis-aligned bounding box of the 4 Konva-rotated corners in mm
    corners = [
        _transform_local_point(lx, ly, art.x_mm, art.y_mm, 1.0, 1.0, art.rotation_deg)
        for lx, ly in (
            (0.0, 0.0),
            (art.width_mm, 0.0),
            (art.width_mm, art.height_mm),
            (0.0, art.height_mm),
        )
    ]
    min_x_mm = min(pt[0] for pt in corners)
    min_y_mm = min(pt[1] for pt in corners)
    max_x_mm = max(pt[0] for pt in corners)
    max_y_mm = max(pt[1] for pt in corners)

    left_pt = min_x_mm * MM_TO_PT
    top_pt = (height_mm - min_y_mm) * MM_TO_PT
    draw_w_pt = max(0.5, (max_x_mm - min_x_mm) * MM_TO_PT)
    draw_h_pt = max(0.5, (max_y_mm - min_y_mm) * MM_TO_PT)

    img_h, img_w = rgba.shape[:2]
    sx = draw_w_pt / float(img_w)
    sy = draw_h_pt / float(img_h)

    has_transparency = int(rgba[:, :, 3].min()) < 250
    clip_contours = (
        _build_clip_contours_pt(rgba, left_pt, top_pt, draw_w_pt, draw_h_pt)
        if has_transparency
        else []
    )

    cmyk = _rgba_to_cmyk_white_bg(rgba)
    hex_str = cmyk.tobytes().hex().upper()
    hex_lines = [f"%{hex_str[i : i + 64]}\n" for i in range(0, len(hex_str), 64)]
    data_payload = "XI\n" + "".join(hex_lines)
    data_byte_len = len(data_payload.encode("ascii"))

    if clip_contours:
        lines.append("u")
        lines.append("q")
        if len(clip_contours) > 1:
            lines.append("*u")
        for poly in clip_contours:
            _emit_polyline_subpath(lines, poly, closed=True)
            if len(clip_contours) > 1:
                lines.append("n")
        if len(clip_contours) > 1:
            lines.append("*U")
        lines.append("W n")

    matrix_str = f"[ {_fmt(sx)} 0 0 {_fmt(-sy)} {_fmt(left_pt)} {_fmt(top_pt)} ]"
    lines.append("%AI5_BeginRaster")
    lines.append(f"{matrix_str} {img_w} {img_h} 0 Xh")
    lines.append(f"{matrix_str} 0 0 {img_w} {img_h} {img_w} {img_h} 8 4 0 0 0 0")
    lines.append(f"%%BeginData: {data_byte_len}")
    lines.append(data_payload.rstrip("\n"))
    lines.append("%%EndData")
    lines.append("XH")
    lines.append("%AI5_EndRaster")

    if clip_contours:
        lines.append("Q")
        lines.append("U")


def _emit_vector_item(
    lines: list[str],
    vec: ExportVectorItem,
    layer_id: str,
    default_color_hex: str,
    is_dashed: bool,
    height_mm: float,
) -> None:
    """Emit a vector path or compound path using spot color or CMYK operators."""
    from app.services.exporter import _svg_path_to_polylines_mm, _transform_local_point

    polylines = _svg_path_to_polylines_mm(vec.svg_path_data)
    if not polylines:
        return

    spot_info = _SPOT_COLOR_CMYK.get(layer_id)
    is_white_ink = layer_id == "white_ink_mask"
    stroke_w_pt = max(0.25, vec.stroke_width_mm * MM_TO_PT)

    has_fill = False
    if vec.fill and vec.fill != "transparent" and vec.fill.startswith("#"):
        has_fill = True
    elif is_white_ink and vec.fill != "transparent":
        has_fill = True

    has_stroke = vec.stroke != "transparent"
    if not has_fill and not has_stroke:
        return

    lines.append("0 A")
    lines.append("1 O" if (spot_info and is_white_ink) else "0 O")
    lines.append("1 R" if spot_info else "0 R")
    lines.append(f"{_fmt(stroke_w_pt)} w")
    lines.append("1 j 1 J")
    if is_dashed:
        lines.append("[4 3] 0 d")
    else:
        lines.append("[] 0 d")

    if has_fill:
        if spot_info is not None:
            spot_name, (c, m, y, k) = spot_info
            lines.append(f"{_fmt(c)} {_fmt(m)} {_fmt(y)} {_fmt(k)} ({_ps_escape(spot_name)}) 0 x")
        else:
            c, m, y, k = _hex_to_cmyk(vec.fill)
            lines.append(f"{_fmt(c)} {_fmt(m)} {_fmt(y)} {_fmt(k)} k")

    if has_stroke:
        if spot_info is not None:
            spot_name, (c, m, y, k) = spot_info
            lines.append(f"{_fmt(c)} {_fmt(m)} {_fmt(y)} {_fmt(k)} ({_ps_escape(spot_name)}) 0 X")
        else:
            c, m, y, k = _hex_to_cmyk(vec.stroke or default_color_hex)
            lines.append(f"{_fmt(c)} {_fmt(m)} {_fmt(y)} {_fmt(k)} K")

    if has_fill and has_stroke:
        paint_op = "b" if vec.closed else "B"
    elif has_fill:
        paint_op = "f" if vec.closed else "F"
    else:
        paint_op = "s" if vec.closed else "S"

    is_compound = len(polylines) > 1
    if is_compound:
        lines.append("*u")

    for poly in polylines:
        pts_pt = [
            _to_ai_pt(
                *_transform_local_point(
                    lx,
                    ly,
                    vec.x_mm,
                    vec.y_mm,
                    vec.scale_x,
                    vec.scale_y,
                    vec.rotation_deg,
                ),
                height_mm=height_mm,
            )
            for lx, ly in poly
        ]
        _emit_polyline_subpath(lines, pts_pt, closed=vec.closed)
        lines.append(paint_op)

    if is_compound:
        lines.append("*U")

    if is_dashed:
        lines.append("[] 0 d")


def _emit_text_item(
    lines: list[str],
    txt: ExportTextItem,
    height_mm: float,
) -> None:
    """Emit an ASCII-safe point text object in AI8 format."""
    tx_pt, ty_pt = _to_ai_pt(txt.x_mm, txt.y_mm, height_mm)
    baseline_y_pt = ty_pt - txt.font_size_pt * 0.85
    rad = math.radians(-txt.rotation_deg)
    ca = math.cos(rad)
    sa = math.sin(rad)
    c, m, y, k = _hex_to_cmyk(txt.fill)
    escaped = _ps_escape(txt.text)

    lines.append("0 To")
    lines.append(f"{_fmt(ca)} {_fmt(sa)} {_fmt(-sa)} {_fmt(ca)} {_fmt(tx_pt)} {_fmt(baseline_y_pt)} 0 Tp")
    lines.append("TP")
    lines.append("0 Tr")
    lines.append(f"{_fmt(c)} {_fmt(m)} {_fmt(y)} {_fmt(k)} k")
    lines.append(f"/_Helvetica { _fmt(txt.font_size_pt) } Tf")
    lines.append(f"({escaped}) Tx")
    lines.append("TO")


def export_prepress_ai_native(request: PrepressExportRequest) -> bytes:
    """Export a native Adobe Illustrator 8.0 (.ai) file with separate Top-Level Layers, CMYK & Spot Colors."""
    from app.services.exporter import _collect_custom_layers, _layer_state_map

    width_mm = float(request.paper.width_mm)
    height_mm = float(request.paper.height_mm)
    w_pt = width_mm * MM_TO_PT
    h_pt = height_mm * MM_TO_PT

    state_map = _layer_state_map(request.layers)
    custom_layers = _collect_custom_layers(request)

    # Determine which printable layers will be emitted and which spot colors are used
    printable_std_layers = []
    used_spots: list[tuple[str, tuple[float, float, float, float]]] = []
    seen_spots: set[str] = set()

    for layer in get_konva_render_order_layers():
        override = state_map.get(layer.id)
        if override is not None and not override.printable:
            continue
        printable_std_layers.append(layer)
        spot_info = _SPOT_COLOR_CMYK.get(layer.id)
        if spot_info is not None and spot_info[0] not in seen_spots:
            used_spots.append(spot_info)
            seen_spots.add(spot_info[0])

    printable_custom_layers = [c for c in custom_layers if c.printable]

    title_name = request.filename if request.filename.lower().endswith(".ai") else f"{request.filename}.ai"

    lines: list[str] = [
        "%!PS-Adobe-3.0",
        "%%Creator: Adobe Illustrator(R) 8.0",
        "%%AI8_CreatorVersion: 8.0.0",
        f"%%Title: ({_ps_escape(title_name)})",
        f"%%BoundingBox: 0 0 {math.ceil(w_pt)} {math.ceil(h_pt)}",
        f"%%HiResBoundingBox: 0.000 0.000 {w_pt:.3f} {h_pt:.3f}",
        "%%DocumentProcessColors: Cyan Magenta Yellow Black",
    ]

    if used_spots:
        spot_list_str = " ".join(f"({_ps_escape(name)})" for name, _ in used_spots)
        lines.append(f"%%DocumentCustomColors: {spot_list_str}")
        for idx, (name, (c, m, y, k)) in enumerate(used_spots):
            prefix = "%%CMYKCustomColor:" if idx == 0 else "%%+"
            lines.append(f"{prefix} {_fmt(c)} {_fmt(m)} {_fmt(y)} {_fmt(k)} ({_ps_escape(name)})")

    lines.extend([
        "%AI5_FileFormat 4.0",
        f"%AI5_ArtSize: {w_pt:.3f} {h_pt:.3f}",
        "%AI5_RulerUnits: 4",
        "%AI5_TargetResolution: 300",
        "%AI5_NumLayers: " + str(len(printable_std_layers) + len(printable_custom_layers)),
        "%%EndComments",
        "%%BeginProlog",
        "%%EndProlog",
        "%%BeginSetup",
        "%%EndSetup",
    ])

    marks_result = None
    reg_override = state_map.get("registration_mark")
    reg_printable = reg_override is None or reg_override.printable
    if request.auto_mark.enabled and reg_printable:
        marks_result = calculate_registration_marks(
            width_mm=width_mm,
            height_mm=height_mm,
            diameter_mm=request.auto_mark.diameter_mm,
            inset_mm=request.auto_mark.inset_mm,
            preset=request.paper.preset,
        )

    # Emit Top-Level Layers in bottom-to-top paint order (6 -> 1)
    for layer in printable_std_layers:
        override = state_map.get(layer.id)
        is_visible = 1 if (override.visible if override is not None else layer.visible) else 0
        is_unlocked = 0 if (override.locked if override is not None else layer.locked) else 1
        color_idx, r, g, b = _LAYER_UI_COLORS.get(layer.id, (1, 79, 128, 255))

        lines.append("%AI5_BeginLayer")
        lines.append(f"{is_visible} 1 {is_unlocked} 1 0 0 {color_idx} {r} {g} {b} Lb")
        lines.append(f"({_ps_escape(layer.id)}) Ln")

        if layer.id == "registration_mark" and marks_result is not None:
            mc, mm_c, my, mk = _hex_to_cmyk(request.auto_mark.color)
            lines.append("0 O")
            lines.append("0 R")
            lines.append(f"{_fmt(mc)} {_fmt(mm_c)} {_fmt(my)} {_fmt(mk)} k")
            for mark in marks_result.marks:
                cx_pt, cy_pt = _to_ai_pt(mark.cx_mm, mark.cy_mm, height_mm)
                _emit_circle_path(lines, cx_pt, cy_pt, mark.radius_mm * MM_TO_PT)
                lines.append("f")
        elif layer.id == "print_artwork":
            for art in request.artwork_items:
                _emit_artwork_item(lines, art, height_mm)
            for vec in request.vector_items:
                if vec.layer_id == layer.id:
                    _emit_vector_item(lines, vec, layer.id, layer.color, False, height_mm)
            for txt in request.text_items:
                if txt.layer_id == layer.id:
                    _emit_text_item(lines, txt, height_mm)
        else:
            for vec in request.vector_items:
                if vec.layer_id == layer.id:
                    _emit_vector_item(lines, vec, layer.id, layer.color, layer.dashed, height_mm)
            for txt in request.text_items:
                if txt.layer_id == layer.id:
                    _emit_text_item(lines, txt, height_mm)

        lines.append("LB")
        lines.append("%AI5_EndLayer")

    # Emit custom printable layers on top
    for c_layer in printable_custom_layers:
        is_visible = 1 if c_layer.visible else 0
        is_unlocked = 0 if c_layer.locked else 1
        layer_label = c_layer.name or c_layer.id
        lines.append("%AI5_BeginLayer")
        lines.append(f"{is_visible} 1 {is_unlocked} 1 0 0 1 79 128 255 Lb")
        lines.append(f"({_ps_escape(layer_label)}) Ln")
        fallback_color = c_layer.color or "#0EA5E9"
        for vec in request.vector_items:
            if vec.layer_id == c_layer.id:
                _emit_vector_item(lines, vec, c_layer.id, fallback_color, False, height_mm)
        for txt in request.text_items:
            if txt.layer_id == c_layer.id:
                _emit_text_item(lines, txt, height_mm)
        lines.append("LB")
        lines.append("%AI5_EndLayer")

    lines.extend([
        "%%PageTrailer",
        "%%Trailer",
        "%%EOF",
        "",
    ])

    return "\n".join(lines).encode("ascii")
