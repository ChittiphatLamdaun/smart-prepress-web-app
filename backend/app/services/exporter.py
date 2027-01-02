"""Prepress Export service: layered PDF (OCGs via PyMuPDF), layered SVG (mm), and Spec Sheet."""

from __future__ import annotations

import base64
import json
import math
import re
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape, quoteattr

import pymupdf as fitz
from PIL import Image, ImageOps

from app.core.config import settings
from app.schemas.export import (
    ExportArtworkItem,
    ExportLayerState,
    PrepressExportRequest,
    ProductionSpecRequest,
)
from app.services.layers import get_konva_render_order_layers, get_standard_layers
from app.services.marks import calculate_registration_marks
from app.services.units import mm_to_px

MM_TO_PT = 72.0 / 25.4

_SVG_TOKEN_RE = re.compile(
    r"[MLHVZmlhvz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?"
)


def sanitize_filename(name: str, ext: str) -> str:
    """Sanitize a download filename and ensure the requested extension."""
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", name.strip()).strip("-.")
    if not cleaned:
        cleaned = "smart-prepress-export"
    if not cleaned.lower().endswith(f".{ext.lower()}"):
        cleaned = f"{cleaned}.{ext.lower()}"
    return cleaned


def _hex_to_rgb01(hex_color: str) -> tuple[float, float, float]:
    value = hex_color.strip().lstrip("#")
    if len(value) != 6:
        return (0.0, 0.0, 0.0)
    return (
        int(value[0:2], 16) / 255.0,
        int(value[2:4], 16) / 255.0,
        int(value[4:6], 16) / 255.0,
    )


def _parse_data_url_bytes(data_url: str) -> tuple[str, bytes]:
    comma_idx = data_url.find(",")
    if not data_url.startswith("data:") or comma_idx == -1:
        raise ValueError("Invalid Data URL provided for export artwork.")

    header = data_url[5:comma_idx]
    body = data_url[comma_idx + 1 :]
    mime_type = header.split(";")[0].strip().lower() or "application/octet-stream"
    if ";base64" in header:
        return mime_type, base64.b64decode(body)
    return mime_type, body.encode("utf-8")


def _transform_local_point(
    lx: float,
    ly: float,
    x_mm: float,
    y_mm: float,
    scale_x: float,
    scale_y: float,
    rotation_deg: float,
) -> tuple[float, float]:
    """Match Konva's exact top-left anchor transform: scale -> rotate -> translate."""
    sx = lx * scale_x
    sy = ly * scale_y
    rad = math.radians(rotation_deg)
    c = math.cos(rad)
    s = math.sin(rad)
    rx = sx * c - sy * s
    ry = sx * s + sy * c
    return (x_mm + rx, y_mm + ry)


def _svg_path_to_polylines_mm(svg_path: str) -> list[list[tuple[float, float]]]:
    """Parse M/L/H/V/Z SVG path commands into polylines in local millimeter coordinates."""
    tokens = _SVG_TOKEN_RE.findall(svg_path)
    polylines: list[list[tuple[float, float]]] = []
    current: list[tuple[float, float]] = []
    cmd: str | None = None
    idx = 0
    cx = 0.0
    cy = 0.0
    sx = 0.0
    sy = 0.0

    def _flush() -> None:
        nonlocal current
        if len(current) >= 2:
            polylines.append(current)
        current = []

    while idx < len(tokens):
        tok = tokens[idx]
        if tok.isalpha():
            cmd = tok
            idx += 1
            if cmd in ("Z", "z"):
                if current and current[0] != current[-1]:
                    current.append(current[0])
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
    return polylines


def _layer_state_map(states: list[ExportLayerState]) -> dict[str, ExportLayerState]:
    return {state.id: state for state in states}


def _collect_custom_layers(request: PrepressExportRequest) -> list[ExportLayerState]:
    standard_ids = {layer.id for layer in get_standard_layers()}
    custom: list[ExportLayerState] = []
    seen: set[str] = set()
    for st in request.layers:
        if st.id not in standard_ids and st.id not in seen:
            custom.append(st)
            seen.add(st.id)
    for vec in request.vector_items:
        if vec.layer_id not in standard_ids and vec.layer_id not in seen:
            custom.append(ExportLayerState(id=vec.layer_id, name=vec.layer_id, color="#0EA5E9"))
            seen.add(vec.layer_id)
    for txt in request.text_items:
        if txt.layer_id not in standard_ids and txt.layer_id not in seen:
            custom.append(ExportLayerState(id=txt.layer_id, name=txt.layer_id, color="#0EA5E9"))
            seen.add(txt.layer_id)
    return custom


def export_prepress_svg(request: PrepressExportRequest) -> bytes:
    """Export a 1:1 millimeter layered SVG containing standard and custom prepress layers."""
    width_mm = request.paper.width_mm
    height_mm = request.paper.height_mm
    state_map = _layer_state_map(request.layers)
    custom_layers = _collect_custom_layers(request)

    lines: list[str] = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        (
            '<svg xmlns="http://www.w3.org/2000/svg" '
            'xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" '
            f'width="{width_mm:.3f}mm" height="{height_mm:.3f}mm" '
            f'viewBox="0 0 {width_mm:.3f} {height_mm:.3f}">'
        ),
        f"  <title>{escape(request.filename)} ({request.paper.preset})</title>",
    ]

    marks_result = None
    if request.auto_mark.enabled:
        marks_result = calculate_registration_marks(
            width_mm=width_mm,
            height_mm=height_mm,
            diameter_mm=request.auto_mark.diameter_mm,
            inset_mm=request.auto_mark.inset_mm,
            preset=request.paper.preset,
        )

    # Bottom-to-top paint order (6 -> 1) so marks & cut lines remain on top
    for layer in get_konva_render_order_layers():
        override = state_map.get(layer.id)
        if override is not None and not override.printable:
            continue
        is_visible = override.visible if override is not None else layer.visible
        display = "inline" if is_visible else "none"
        lines.append(
            f'  <g id="{layer.id}" '
            f'inkscape:groupmode="layer" '
            f'inkscape:label={quoteattr(f"{layer.id} ({layer.spot_color_name})")} '
            f'data-z-index="{layer.z_index}" '
            f'data-spot-color={quoteattr(layer.spot_color_name)} '
            f'data-overprint="{str(layer.overprint_stroke).lower()}" '
            f'style="display:{display}">'
        )

        if layer.id == "registration_mark" and marks_result is not None:
            for mark in marks_result.marks:
                lines.append(
                    f'    <circle id="{mark.id}" cx="{mark.cx_mm:.3f}" cy="{mark.cy_mm:.3f}" '
                    f'r="{mark.radius_mm:.3f}" fill={quoteattr(request.auto_mark.color)} />'
                )
        elif layer.id == "print_artwork":
            for art in request.artwork_items:
                lines.append(
                    f'    <image id={quoteattr(art.id)} '
                    f'href={quoteattr(art.data_url)} '
                    f'x="0" y="0" width="{art.width_mm:.3f}" height="{art.height_mm:.3f}" '
                    f'preserveAspectRatio="none" '
                    f'transform="translate({art.x_mm:.3f} {art.y_mm:.3f}) '
                    f'rotate({art.rotation_deg:.3f})" />'
                )
            for vec in request.vector_items:
                if vec.layer_id != layer.id:
                    continue
                fill_attr = "none" if (not vec.fill or vec.fill == "transparent") else vec.fill
                fill_rule_attr = ' fill-rule="evenodd"' if fill_attr != "none" else ""
                stroke_attr = vec.stroke if vec.stroke else layer.color
                lines.append(
                    f'    <path id={quoteattr(vec.id)} '
                    f'd={quoteattr(vec.svg_path_data)} '
                    f'fill={quoteattr(fill_attr)}{fill_rule_attr} '
                    f'stroke={quoteattr(stroke_attr)} '
                    f'stroke-width="{vec.stroke_width_mm:.3f}" '
                    f'transform="translate({vec.x_mm:.3f} {vec.y_mm:.3f}) '
                    f'rotate({vec.rotation_deg:.3f}) '
                    f'scale({vec.scale_x:.6f} {vec.scale_y:.6f})" />'
                )
            for txt in request.text_items:
                if txt.layer_id != layer.id:
                    continue
                font_mm = txt.font_size_pt * (25.4 / 72.0)
                lines.append(
                    f'    <text id={quoteattr(txt.id)} '
                    f'x="{txt.x_mm:.3f}" y="{(txt.y_mm + font_mm):.3f}" '
                    f'font-size="{font_mm:.3f}" fill={quoteattr(txt.fill)} '
                    f'font-family="Tahoma, sans-serif" '
                    f'transform="rotate({txt.rotation_deg:.3f} {txt.x_mm:.3f} {txt.y_mm:.3f})">'
                    f'{escape(txt.text)}</text>'
                )
        else:
            is_white_ink = layer.id == "white_ink_mask"
            for vec in request.vector_items:
                if vec.layer_id != layer.id:
                    continue
                fill_attr = (
                    "none"
                    if vec.fill == "transparent"
                    else (
                        vec.fill
                        if vec.fill
                        else ("rgba(148,163,184,0.35)" if is_white_ink else "none")
                    )
                )
                stroke_attr = vec.stroke if vec.stroke else layer.color
                fill_rule_attr = ' fill-rule="evenodd"' if fill_attr != "none" else ""
                dash_attr = ' stroke-dasharray="2 1.5"' if layer.dashed else ""
                lines.append(
                    f'    <path id={quoteattr(vec.id)} '
                    f'd={quoteattr(vec.svg_path_data)} '
                    f'fill={quoteattr(fill_attr)}{fill_rule_attr} '
                    f'stroke={quoteattr(stroke_attr)} '
                    f'stroke-width="{vec.stroke_width_mm:.3f}"{dash_attr} '
                    f'transform="translate({vec.x_mm:.3f} {vec.y_mm:.3f}) '
                    f'rotate({vec.rotation_deg:.3f}) '
                    f'scale({vec.scale_x:.6f} {vec.scale_y:.6f})" />'
                )
            for txt in request.text_items:
                if txt.layer_id != layer.id:
                    continue
                font_mm = txt.font_size_pt * (25.4 / 72.0)
                lines.append(
                    f'    <text id={quoteattr(txt.id)} '
                    f'x="{txt.x_mm:.3f}" y="{(txt.y_mm + font_mm):.3f}" '
                    f'font-size="{font_mm:.3f}" fill={quoteattr(txt.fill)} '
                    f'font-family="Tahoma, sans-serif" '
                    f'transform="rotate({txt.rotation_deg:.3f} {txt.x_mm:.3f} {txt.y_mm:.3f})">'
                    f'{escape(txt.text)}</text>'
                )

        lines.append("  </g>")

    for c_layer in custom_layers:
        if not c_layer.printable:
            continue
        display = "inline" if c_layer.visible else "none"
        label = c_layer.name or c_layer.id
        fallback_color = c_layer.color or "#0EA5E9"
        lines.append(
            f'  <g id={quoteattr(c_layer.id)} '
            f'inkscape:groupmode="layer" '
            f'inkscape:label={quoteattr(label)} '
            f'style="display:{display}">'
        )
        for vec in request.vector_items:
            if vec.layer_id != c_layer.id:
                continue
            fill_attr = "none" if (not vec.fill or vec.fill == "transparent") else vec.fill
            fill_rule_attr = ' fill-rule="evenodd"' if fill_attr != "none" else ""
            stroke_attr = vec.stroke if vec.stroke else fallback_color
            lines.append(
                f'    <path id={quoteattr(vec.id)} '
                f'd={quoteattr(vec.svg_path_data)} '
                f'fill={quoteattr(fill_attr)}{fill_rule_attr} '
                f'stroke={quoteattr(stroke_attr)} '
                f'stroke-width="{vec.stroke_width_mm:.3f}" '
                f'transform="translate({vec.x_mm:.3f} {vec.y_mm:.3f}) '
                f'rotate({vec.rotation_deg:.3f}) '
                f'scale({vec.scale_x:.6f} {vec.scale_y:.6f})" />'
            )
        for txt in request.text_items:
            if txt.layer_id != c_layer.id:
                continue
            font_mm = txt.font_size_pt * (25.4 / 72.0)
            lines.append(
                f'    <text id={quoteattr(txt.id)} '
                f'x="{txt.x_mm:.3f}" y="{(txt.y_mm + font_mm):.3f}" '
                f'font-size="{font_mm:.3f}" fill={quoteattr(txt.fill)} '
                f'font-family="Tahoma, sans-serif" '
                f'transform="rotate({txt.rotation_deg:.3f} {txt.x_mm:.3f} {txt.y_mm:.3f})">'
                f'{escape(txt.text)}</text>'
            )
        lines.append("  </g>")

    lines.append("</svg>")
    return "\n".join(lines).encode("utf-8")


def _insert_artwork_into_pdf_page(
    page: fitz.Page,
    art: ExportArtworkItem,
    ocg_xref: int,
) -> None:
    """Embed raster PNG/JPEG or SVG artwork at exact mm bounds & rotation into PDF."""
    mime_type, raw_bytes = _parse_data_url_bytes(art.data_url)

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
    target_rect = fitz.Rect(
        min_x_mm * MM_TO_PT,
        min_y_mm * MM_TO_PT,
        max_x_mm * MM_TO_PT,
        max_y_mm * MM_TO_PT,
    )

    if mime_type == "image/svg+xml":
        try:
            svg_doc = fitz.open(stream=raw_bytes, filetype="svg")
            pdf_bytes = svg_doc.convert_to_pdf()
            svg_doc.close()
            vector_pdf = fitz.open(stream=pdf_bytes, filetype="pdf")
            page.show_pdf_page(
                target_rect,
                vector_pdf,
                0,
                rotate=int(round(art.rotation_deg)) % 360 if abs(art.rotation_deg % 90) < 0.01 else 0,
                oc=ocg_xref,
            )
            vector_pdf.close()
            return
        except Exception:
            if not art.raster_source_data_url:
                raise
            mime_type, raw_bytes = _parse_data_url_bytes(art.raster_source_data_url)

    # Raster PNG/JPEG embedding (normalize EXIF orientation + handle arbitrary rotation cleanly)
    with Image.open(BytesIO(raw_bytes)) as img:
        exif_orientation = img.getexif().get(274, 1)
        needs_rotate = abs(art.rotation_deg % 360.0) > 1e-3
        if needs_rotate or exif_orientation != 1:
            transposed = ImageOps.exif_transpose(img)
            rgba = transposed.convert("RGBA")
            if needs_rotate:
                # PIL rotates CCW while Konva rotates CW in screen coords -> negate angle
                rgba = rgba.rotate(
                    -art.rotation_deg,
                    expand=True,
                    resample=Image.Resampling.BICUBIC,
                )
            buf = BytesIO()
            rgba.save(buf, format="PNG")
            embed_bytes = buf.getvalue()
        else:
            embed_bytes = raw_bytes

    page.insert_image(target_rect, stream=embed_bytes, keep_proportion=False, oc=ocg_xref)


def _render_vectors_and_texts_to_pdf(
    page: fitz.Page,
    layer_id: str,
    default_color_hex: str,
    is_dashed: bool,
    is_white_ink: bool,
    vector_items: list,
    text_items: list,
    ocg_xref: int,
    font_name: str,
) -> None:
    layer_vectors = [vec for vec in vector_items if vec.layer_id == layer_id]
    default_stroke = _hex_to_rgb01(default_color_hex)
    for vec in layer_vectors:
        polylines = _svg_path_to_polylines_mm(vec.svg_path_data)
        if not polylines:
            continue
        stroke_color = _hex_to_rgb01(vec.stroke) if vec.stroke else default_stroke
        fill_color = None
        fill_opacity = 1.0
        if vec.fill and vec.fill != "transparent" and vec.fill.startswith("#"):
            fill_color = _hex_to_rgb01(vec.fill)
        elif is_white_ink:
            fill_color = (0.88, 0.91, 0.95)
            fill_opacity = 0.45
        shape = page.new_shape()
        for poly in polylines:
            pts = [
                fitz.Point(
                    *(
                        coord * MM_TO_PT
                        for coord in _transform_local_point(
                            lx,
                            ly,
                            vec.x_mm,
                            vec.y_mm,
                            vec.scale_x,
                            vec.scale_y,
                            vec.rotation_deg,
                        )
                    )
                )
                for lx, ly in poly
            ]
            shape.draw_polyline(pts)
        shape.finish(
            color=stroke_color if vec.stroke != "transparent" else None,
            fill=fill_color,
            fill_opacity=fill_opacity,
            width=max(0.25, vec.stroke_width_mm * MM_TO_PT),
            dashes="[4 3] 0" if is_dashed else None,
            even_odd=True,
            closePath=vec.closed,
            oc=ocg_xref,
        )
        shape.commit()

    layer_texts = [txt for txt in text_items if txt.layer_id == layer_id]
    for txt in layer_texts:
        text_color = _hex_to_rgb01(txt.fill)
        baseline_y_pt = (txt.y_mm * MM_TO_PT) + txt.font_size_pt * 0.85
        page.insert_text(
            fitz.Point(txt.x_mm * MM_TO_PT, baseline_y_pt),
            txt.text,
            fontsize=txt.font_size_pt,
            fontname=font_name,
            color=text_color,
            oc=ocg_xref,
        )


def export_prepress_pdf(request: PrepressExportRequest) -> bytes:
    """Export a print-ready layered PDF using PDF Optional Content Groups (OCGs)."""
    width_mm = request.paper.width_mm
    height_mm = request.paper.height_mm
    state_map = _layer_state_map(request.layers)
    custom_layers = _collect_custom_layers(request)

    doc = fitz.open()
    page = doc.new_page(width=width_mm * MM_TO_PT, height=height_mm * MM_TO_PT)

    font_name, font_file = _resolve_unicode_font()
    if font_file is not None:
        page.insert_font(fontname=font_name, fontfile=font_file)

    # Register ONLY printable standard & custom layers as PDF Optional Content Groups
    # so UV Print exports (.pdf / .ai) never embed unwanted cut layers.
    ocgs: dict[str, int] = {}
    exported_layer_names: list[str] = []
    for layer in get_standard_layers():
        override = state_map.get(layer.id)
        if override is not None and not override.printable:
            continue
        is_visible = override.visible if override is not None else layer.visible
        ocgs[layer.id] = doc.add_ocg(layer.id, on=is_visible)
        exported_layer_names.append(layer.spot_color_name)
    for c_layer in custom_layers:
        if not c_layer.printable:
            continue
        ocgs[c_layer.id] = doc.add_ocg(c_layer.name or c_layer.id, on=c_layer.visible)
        exported_layer_names.append(c_layer.name or c_layer.id)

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

    # Paint bottom-to-top (6 -> 1)
    for layer in get_konva_render_order_layers():
        override = state_map.get(layer.id)
        if override is not None and not override.printable:
            continue
        ocg_xref = ocgs[layer.id]

        if layer.id == "registration_mark" and marks_result is not None:
            mark_color = _hex_to_rgb01(request.auto_mark.color)
            shape = page.new_shape()
            for mark in marks_result.marks:
                shape.draw_circle(
                    fitz.Point(mark.cx_mm * MM_TO_PT, mark.cy_mm * MM_TO_PT),
                    mark.radius_mm * MM_TO_PT,
                )
            shape.finish(fill=mark_color, color=None, oc=ocg_xref)
            shape.commit()
        elif layer.id == "print_artwork":
            for art in request.artwork_items:
                _insert_artwork_into_pdf_page(page, art, ocg_xref)
            _render_vectors_and_texts_to_pdf(
                page=page,
                layer_id=layer.id,
                default_color_hex=layer.color,
                is_dashed=False,
                is_white_ink=False,
                vector_items=request.vector_items,
                text_items=request.text_items,
                ocg_xref=ocg_xref,
                font_name=font_name,
            )
        else:
            _render_vectors_and_texts_to_pdf(
                page=page,
                layer_id=layer.id,
                default_color_hex=layer.color,
                is_dashed=layer.dashed,
                is_white_ink=(layer.id == "white_ink_mask"),
                vector_items=request.vector_items,
                text_items=request.text_items,
                ocg_xref=ocg_xref,
                font_name=font_name,
            )

    # Paint custom layers on top of standard content
    for c_layer in custom_layers:
        if not c_layer.printable:
            continue
        _render_vectors_and_texts_to_pdf(
            page=page,
            layer_id=c_layer.id,
            default_color_hex=c_layer.color or "#0EA5E9",
            is_dashed=False,
            is_white_ink=False,
            vector_items=request.vector_items,
            text_items=request.text_items,
            ocg_xref=ocgs[c_layer.id],
            font_name=font_name,
        )

    is_ai = request.format == "ai"
    spot_summary = ", ".join(exported_layer_names) if exported_layer_names else "None"
    doc.set_metadata(
        {
            "title": f"{request.filename} ({request.paper.preset} {width_mm}x{height_mm}mm)",
            "author": "Smart Prepress Web App",
            "subject": f"Prepress Export ({len(ocgs)} layers) | Layers: {spot_summary}",
            "creator": (
                "Adobe Illustrator compatible (Smart Prepress Backend)"
                if is_ai
                else "Smart Prepress Backend (PyMuPDF)"
            ),
        }
    )

    pdf_bytes = doc.tobytes(deflate=True)
    doc.close()
    return pdf_bytes


def export_prepress_ai(request: PrepressExportRequest) -> bytes:
    """Export a native Adobe Illustrator 8.0 (.ai) file with separate Top-Level Layers & CMYK/Spot colors."""
    from app.services.ai_exporter import export_prepress_ai_native

    ai_request = request.model_copy(update={"format": "ai"})
    return export_prepress_ai_native(ai_request)


_DXF_LAYER_STYLE: dict[str, tuple[int, str]] = {
    "registration_mark": (7, "CONTINUOUS"),
    "die_cut": (6, "CONTINUOUS"),
    "kiss_cut": (4, "CONTINUOUS"),
    "crease": (3, "DASHED"),
    "print_artwork": (5, "CONTINUOUS"),
    "white_ink_mask": (8, "CONTINUOUS"),
}


def _sanitize_dxf_layer_name(raw_name: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_-]+", "_", raw_name.strip())
    return cleaned or "LAYER"


def export_prepress_dxf(request: PrepressExportRequest) -> bytes:
    """Export a universal AutoCAD R12 (AC1009) 1:1 millimeter DXF for laser & high-speed cutters.

    Coordinates flip the Y-axis from top-left screen coordinates into upright CAD coordinates
    (dxf_y = height_mm - canvas_y) so cut lines match the UV printed sheet accurately.
    """
    width_mm = float(request.paper.width_mm)
    height_mm = float(request.paper.height_mm)
    state_map = _layer_state_map(request.layers)
    custom_layers = _collect_custom_layers(request)

    active_layer_defs: list[tuple[str, int, str]] = []
    printable_layer_ids: set[str] = set()
    layer_dxf_names: dict[str, str] = {}

    for layer in get_standard_layers():
        override = state_map.get(layer.id)
        if override is not None and not override.printable:
            continue
        aci, ltype = _DXF_LAYER_STYLE.get(layer.id, (7, "CONTINUOUS"))
        dxf_name = _sanitize_dxf_layer_name(layer.id)
        active_layer_defs.append((dxf_name, aci, ltype))
        printable_layer_ids.add(layer.id)
        layer_dxf_names[layer.id] = dxf_name

    for c_layer in custom_layers:
        if not c_layer.printable:
            continue
        dxf_name = _sanitize_dxf_layer_name(c_layer.name or c_layer.id)
        active_layer_defs.append((dxf_name, 5, "CONTINUOUS"))
        printable_layer_ids.add(c_layer.id)
        layer_dxf_names[c_layer.id] = dxf_name

    lines: list[str] = [
        # HEADER
        "0", "SECTION",
        "2", "HEADER",
        "9", "$ACADVER", "1", "AC1009",
        "9", "$INSUNITS", "70", "4",
        "9", "$MEASUREMENT", "70", "1",
        "9", "$EXTMIN", "10", "0.000", "20", "0.000", "30", "0.000",
        "9", "$EXTMAX", "10", f"{width_mm:.3f}", "20", f"{height_mm:.3f}", "30", "0.000",
        "0", "ENDSEC",
        # TABLES (LTYPE + LAYER)
        "0", "SECTION",
        "2", "TABLES",
        "0", "TABLE",
        "2", "LTYPE",
        "70", "2",
        "0", "LTYPE",
        "2", "CONTINUOUS", "70", "0", "3", "Solid line", "72", "65", "73", "0", "40", "0.0",
        "0", "LTYPE",
        "2", "DASHED", "70", "0", "3", "Dashed __ __ __", "72", "65", "73", "2", "40", "4.0",
        "49", "2.5", "49", "-1.5",
        "0", "ENDTAB",
        "0", "TABLE",
        "2", "LAYER",
        "70", str(len(active_layer_defs)),
    ]

    for dxf_name, aci, ltype in active_layer_defs:
        lines.extend([
            "0", "LAYER",
            "2", dxf_name,
            "70", "0",
            "62", str(aci),
            "6", ltype,
        ])

    lines.extend([
        "0", "ENDTAB",
        "0", "ENDSEC",
        # ENTITIES
        "0", "SECTION",
        "2", "ENTITIES",
    ])

    # 1) Registration marks (4 x CIRCLE in upright CAD mm coordinates)
    if request.auto_mark.enabled and "registration_mark" in printable_layer_ids:
        marks_result = calculate_registration_marks(
            width_mm=width_mm,
            height_mm=height_mm,
            diameter_mm=request.auto_mark.diameter_mm,
            inset_mm=request.auto_mark.inset_mm,
            preset=request.paper.preset,
        )
        mark_layer_name = layer_dxf_names.get("registration_mark", "registration_mark")
        for mark in marks_result.marks:
            dxf_y = height_mm - mark.cy_mm
            lines.extend([
                "0", "CIRCLE",
                "8", mark_layer_name,
                "62", "7",
                "10", f"{mark.cx_mm:.3f}",
                "20", f"{dxf_y:.3f}",
                "30", "0.000",
                "40", f"{mark.radius_mm:.3f}",
            ])

    # 2) Vector cut paths across printable layers (POLYLINE / VERTEX / SEQEND)
    for vec in request.vector_items:
        if vec.layer_id not in printable_layer_ids:
            continue
        polylines = _svg_path_to_polylines_mm(vec.svg_path_data)
        if not polylines:
            continue

        dxf_layer_name = layer_dxf_names.get(vec.layer_id, _sanitize_dxf_layer_name(vec.layer_id))
        aci, _ = _DXF_LAYER_STYLE.get(vec.layer_id, (5, "CONTINUOUS"))

        for raw_poly in polylines:
            pts = [
                _transform_local_point(
                    lx,
                    ly,
                    vec.x_mm,
                    vec.y_mm,
                    vec.scale_x,
                    vec.scale_y,
                    vec.rotation_deg,
                )
                for lx, ly in raw_poly
            ]
            # Deduplicate closing seam point so laser cutters never double-burn the start vertex
            if vec.closed and len(pts) > 2:
                if abs(pts[0][0] - pts[-1][0]) < 1e-4 and abs(pts[0][1] - pts[-1][1]) < 1e-4:
                    pts = pts[:-1]
            if len(pts) < 2:
                continue

            lines.extend([
                "0", "POLYLINE",
                "8", dxf_layer_name,
                "62", str(aci),
                "66", "1",
                "70", "1" if vec.closed else "0",
            ])
            for wx, wy in pts:
                dxf_y = height_mm - wy
                lines.extend([
                    "0", "VERTEX",
                    "8", dxf_layer_name,
                    "10", f"{wx:.3f}",
                    "20", f"{dxf_y:.3f}",
                    "30", "0.000",
                ])
            lines.extend([
                "0", "SEQEND",
                "8", dxf_layer_name,
            ])

    lines.extend([
        "0", "ENDSEC",
        "0", "EOF",
        "",
    ])
    return "\n".join(lines).encode("utf-8")


def build_production_spec_dict(request: ProductionSpecRequest) -> dict[str, object]:
    """Compute structured production specification sheet dictionary."""
    sheets_needed = (
        math.ceil(request.quantity / request.items_per_sheet)
        if request.items_per_sheet > 0
        else 1
    )
    safe_zone_dict: dict[str, float] | None = None
    if request.auto_mark.enabled:
        try:
            marks_res = calculate_registration_marks(
                width_mm=request.paper.width_mm,
                height_mm=request.paper.height_mm,
                diameter_mm=request.auto_mark.diameter_mm,
                inset_mm=request.auto_mark.inset_mm,
                preset=request.paper.preset,
            )
            safe_zone_dict = marks_res.safe_zone_mm.model_dump()
        except ValueError:
            safe_zone_dict = None

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "job_name": request.job_name,
        "customer_name": request.customer_name,
        "product_type": request.product_type,
        "material": request.material,
        "material_thickness_mm": request.material_thickness_mm,
        "finish_type": request.finish_type,
        "quantity": request.quantity,
        "items_per_sheet": request.items_per_sheet,
        "sheets_needed": sheets_needed,
        "paper": {
            "preset": request.paper.preset,
            "width_mm": request.paper.width_mm,
            "height_mm": request.paper.height_mm,
            "width_px_300dpi": round(mm_to_px(request.paper.width_mm, dpi=settings.PRINT_DPI)),
            "height_px_300dpi": round(mm_to_px(request.paper.height_mm, dpi=settings.PRINT_DPI)),
        },
        "auto_mark": request.auto_mark.model_dump(),
        "safe_zone_mm": safe_zone_dict,
        "die_cut_offset_mm": request.die_cut_offset_mm,
        "white_ink_enabled": request.white_ink_enabled,
        "white_ink_choke_mm": request.white_ink_choke_mm,
        "active_layers": (
            list(request.active_layers)
            if request.active_layers
            else [layer.id for layer in get_standard_layers()]
        ),
        "notes": request.notes,
    }


def export_production_spec_json(request: ProductionSpecRequest) -> bytes:
    """Serialize production spec sheet as UTF-8 JSON bytes."""
    data = build_production_spec_dict(request)
    return json.dumps(data, ensure_ascii=False, indent=2).encode("utf-8")


def _resolve_unicode_font() -> tuple[str, str | None]:
    """Use a Thai/Unicode font across Windows, Linux CI, and macOS when available."""
    explicit_candidates = [
        # Windows
        Path("C:/Windows/Fonts/tahoma.ttf"),
        Path("C:/Windows/Fonts/arialuni.ttf"),
        # macOS
        Path("/System/Library/Fonts/Supplemental/Tahoma.ttf"),
        Path("/System/Library/Fonts/Thonburi.ttc"),
    ]
    for path in explicit_candidates:
        if path.exists():
            return ("spec_unicode", str(path))

    # Linux (Ubuntu/Debian fonts-tlwg-* / fonts-thai-tlwg / Noto may live in truetype/ or opentype/ as .ttf/.otf)
    linux_fonts_root = Path("/usr/share/fonts")
    if linux_fonts_root.is_dir():
        keywords = ("garuda", "waree", "loma", "notosansthai", "tlwg")
        matches: list[Path] = []
        for pattern in ("*.ttf", "*.otf"):
            for font_path in linux_fonts_root.rglob(pattern):
                lower_name = font_path.name.lower()
                if any(kw in lower_name for kw in keywords):
                    matches.append(font_path)
        if matches:
            # Prefer regular (non-bold, non-oblique, non-italic) font files first
            def _sort_key(p: Path) -> tuple[int, int, str]:
                n = p.name.lower()
                is_styled = any(s in n for s in ("bold", "oblique", "italic"))
                kw_rank = next((i for i, kw in enumerate(keywords) if kw in n), len(keywords))
                return (1 if is_styled else 0, kw_rank, n)

            matches.sort(key=_sort_key)
            return ("spec_unicode", str(matches[0]))

    return ("helv", None)


def export_production_spec_pdf(request: ProductionSpecRequest) -> bytes:
    """Generate a clean A4 Production Spec Sheet PDF."""
    spec = build_production_spec_dict(request)
    doc = fitz.open()
    page = doc.new_page(width=210.0 * MM_TO_PT, height=297.0 * MM_TO_PT)

    font_name, font_file = _resolve_unicode_font()
    if font_file is not None:
        page.insert_font(fontname=font_name, fontfile=font_file)

    margin = 16.0 * MM_TO_PT
    page_w = 210.0 * MM_TO_PT

    # Header bar
    header_rect = fitz.Rect(margin, margin, page_w - margin, margin + 22.0 * MM_TO_PT)
    page.draw_rect(header_rect, fill=(0.06, 0.09, 0.16), color=None)
    page.insert_text(
        fitz.Point(margin + 6 * MM_TO_PT, margin + 10 * MM_TO_PT),
        "Smart Prepress — Production Spec Sheet",
        fontsize=15,
        fontname=font_name,
        color=(1, 1, 1),
    )
    page.insert_text(
        fitz.Point(margin + 6 * MM_TO_PT, margin + 17 * MM_TO_PT),
        f"Generated: {str(spec['generated_at'])[:19]} UTC",
        fontsize=8.5,
        fontname=font_name,
        color=(0.75, 0.82, 0.90),
    )

    rows: list[tuple[str, str]] = [
        ("Job Name", str(spec["job_name"])),
        ("Customer", str(spec["customer_name"] or "-")),
        ("Product Type", str(spec["product_type"])),
        ("Material", str(spec["material"])),
        ("Material Thickness", f"{float(request.material_thickness_mm):.1f} mm"),
        ("Finish", str(spec["finish_type"])),
        ("Quantity", f"{request.quantity:,} pcs"),
        ("Items per Sheet", f"{request.items_per_sheet:,} pcs"),
        ("Estimated Sheets Needed", f"{spec['sheets_needed']} sheets"),
        (
            "Paper Size",
            f"{request.paper.preset} ({request.paper.width_mm} x {request.paper.height_mm} mm)",
        ),
        (
            "Export Pixels (300 DPI)",
            f"{spec['paper']['width_px_300dpi']:,} x {spec['paper']['height_px_300dpi']:,} px",  # type: ignore[index]
        ),
        (
            "Auto Mark (4 corners)",
            (
                f"Enabled ({request.auto_mark.diameter_mm} mm, inset {request.auto_mark.inset_mm} mm)"
                if request.auto_mark.enabled
                else "Disabled"
            ),
        ),
        ("Die-Cut Offset", f"{request.die_cut_offset_mm} mm"),
        (
            "White Ink Mask",
            (
                f"Enabled (choke {request.white_ink_choke_mm} mm)"
                if request.white_ink_enabled
                else "Disabled"
            ),
        ),
        ("Active Layers", ", ".join(spec["active_layers"])),  # type: ignore[arg-type]
    ]

    y = margin + 32.0 * MM_TO_PT
    row_h = 9.0 * MM_TO_PT
    label_w = 58.0 * MM_TO_PT

    for idx, (label, value) in enumerate(rows):
        row_rect = fitz.Rect(margin, y, page_w - margin, y + row_h)
        bg = (0.95, 0.97, 0.99) if idx % 2 == 0 else (1.0, 1.0, 1.0)
        page.draw_rect(row_rect, fill=bg, color=(0.86, 0.89, 0.93), width=0.5)
        page.insert_text(
            fitz.Point(margin + 3 * MM_TO_PT, y + 6.0 * MM_TO_PT),
            label,
            fontsize=9.5,
            fontname=font_name,
            color=(0.28, 0.33, 0.41),
        )
        page.insert_text(
            fitz.Point(margin + label_w, y + 6.0 * MM_TO_PT),
            value,
            fontsize=9.5,
            fontname=font_name,
            color=(0.06, 0.09, 0.16),
        )
        y += row_h

    if request.notes.strip():
        y += 6.0 * MM_TO_PT
        page.insert_text(
            fitz.Point(margin, y + 4 * MM_TO_PT),
            "Production Notes:",
            fontsize=10,
            fontname=font_name,
            color=(0.06, 0.09, 0.16),
        )
        notes_rect = fitz.Rect(margin, y + 7 * MM_TO_PT, page_w - margin, y + 40 * MM_TO_PT)
        page.draw_rect(notes_rect, fill=(0.98, 0.98, 0.99), color=(0.82, 0.86, 0.90), width=0.5)
        page.insert_textbox(
            fitz.Rect(
                notes_rect.x0 + 3 * MM_TO_PT,
                notes_rect.y0 + 3 * MM_TO_PT,
                notes_rect.x1 - 3 * MM_TO_PT,
                notes_rect.y1 - 3 * MM_TO_PT,
            ),
            request.notes,
            fontsize=9.5,
            fontname=font_name,
            color=(0.15, 0.20, 0.28),
        )

    pdf_bytes = doc.tobytes(deflate=True)
    doc.close()
    return pdf_bytes
