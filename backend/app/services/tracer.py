"""Vector tracing services: Auto Trace (OpenCV + Pyclipper in mm) & Quick Trace (VTracer)."""

from __future__ import annotations

import base64
import math
import re
from typing import Literal

import cv2
import numpy as np
import pyclipper
import vtracer

from app.core.config import settings
from app.schemas.image_pipeline import (
    AutoTraceResponse,
    DieCutMode,
    KeychainHolePosition,
    KeychainHoleStyle,
    QuickTraceResponse,
    StandeeBaseShape,
)
from app.schemas.prepress import BoundingBoxMm
from app.services.bg_remover import decode_image_rgba, encode_rgba_png_bytes
from app.services.diecut_modes import (
    apply_keychain_diecut,
    apply_standee_diecut,
    clipper_paths_to_shapely,
    shapely_to_svg_and_bounds,
)
from app.services.units import px_to_mm

# 1 Clipper integer unit = 0.001 mm (1 micron) for high-precision prepress geometry
CLIPPER_SCALE = 1000.0
ARC_TOLERANCE_MM = 0.025
CLEAN_TOLERANCE_MM = 0.02


def extract_foreground_mask(rgba: np.ndarray) -> np.ndarray:
    """Extract a clean uint8 binary mask (0 or 255) from an RGBA image."""
    height, width = rgba.shape[:2]
    alpha = rgba[:, :, 3]

    if int(alpha.min()) < 250 and int(alpha.max()) >= 20:
        mask = np.where(alpha >= 20, 255, 0).astype(np.uint8)
    else:
        rgb = rgba[:, :, :3].astype(np.float32)
        border = np.concatenate(
            [
                rgb[: min(2, height), :, :].reshape(-1, 3),
                rgb[max(0, height - 2) :, :, :].reshape(-1, 3),
                rgb[:, : min(2, width), :].reshape(-1, 3),
                rgb[:, max(0, width - 2) :, :].reshape(-1, 3),
            ],
            axis=0,
        )
        bg_color = np.median(border, axis=0)
        dist = np.linalg.norm(rgb - bg_color, axis=2)
        mask = np.where(dist > 18.0, 255, 0).astype(np.uint8)

        # Uniform solid opaque image (e.g. solid sticker card) traces its full boundary
        if int(mask.max()) == 0:
            mask = np.full((height, width), 255, dtype=np.uint8)

    # Gently seal tiny 1px pinholes without distorting silhouette bounds
    if width >= 8 and height >= 8:
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
        mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel)

    return mask


def _contour_to_clipper_mm_path(
    contour: np.ndarray,
    dx_mm: float,
    dy_mm: float,
    expect_positive_orientation: bool,
) -> list[list[int]] | None:
    """Convert an OpenCV pixel-center contour to a Clipper integer polygon in microns."""
    points = contour.reshape(-1, 2)
    if len(points) < 3:
        return None

    poly: list[list[int]] = []
    for ix, iy in points:
        x_mm = (float(ix) + 0.5) * dx_mm
        y_mm = (float(iy) + 0.5) * dy_mm
        poly.append([int(round(x_mm * CLIPPER_SCALE)), int(round(y_mm * CLIPPER_SCALE))])

    if abs(pyclipper.Area(poly)) < 1.0:
        return None

    is_positive = pyclipper.Orientation(poly)
    if is_positive != expect_positive_orientation:
        poly.reverse()

    return poly


def _offset_paths_mm(
    paths: list[list[list[int]]],
    delta_mm: float,
    join_type: int = pyclipper.JT_ROUND,
) -> list[list[list[int]]]:
    """Run PyclipperOffset on micron-scaled millimeter polygons."""
    if not paths:
        return []

    pco = pyclipper.PyclipperOffset()
    pco.ArcTolerance = ARC_TOLERANCE_MM * CLIPPER_SCALE
    pco.AddPaths(paths, join_type, pyclipper.ET_CLOSEDPOLYGON)
    result = pco.Execute(delta_mm * CLIPPER_SCALE)
    cleaned: list[list[list[int]]] = []
    for poly in result:
        simplified = pyclipper.CleanPolygon(poly, CLEAN_TOLERANCE_MM * CLIPPER_SCALE)
        if len(simplified) >= 3:
            cleaned.append(simplified)
    return cleaned


def _clipper_paths_to_svg_and_bounds(
    paths: list[list[list[int]]],
) -> tuple[str, BoundingBoxMm | None]:
    """Serialize micron-scaled Clipper paths into an SVG path string in mm and its bounds."""
    if not paths:
        return "", None

    segments: list[str] = []
    min_x = math.inf
    min_y = math.inf
    max_x = -math.inf
    max_y = -math.inf

    for poly in paths:
        if len(poly) < 3:
            continue
        coords: list[tuple[float, float]] = []
        for pt in poly:
            x_mm = pt[0] / CLIPPER_SCALE
            y_mm = pt[1] / CLIPPER_SCALE
            coords.append((x_mm, y_mm))
            if x_mm < min_x:
                min_x = x_mm
            if x_mm > max_x:
                max_x = x_mm
            if y_mm < min_y:
                min_y = y_mm
            if y_mm > max_y:
                max_y = y_mm

        head_x, head_y = coords[0]
        parts = [f"M {head_x:.3f} {head_y:.3f}"]
        for x_mm, y_mm in coords[1:]:
            parts.append(f"L {x_mm:.3f} {y_mm:.3f}")
        parts.append("Z")
        segments.append(" ".join(parts))

    if not segments:
        return "", None

    bounds = BoundingBoxMm(
        min_x_mm=round(min_x, 3),
        min_y_mm=round(min_y, 3),
        max_x_mm=round(max_x, 3),
        max_y_mm=round(max_y, 3),
    )
    return " ".join(segments), bounds


def auto_trace_image(
    image_bytes: bytes,
    offset_mm: float = 2.0,
    choke_mm: float = -0.2,
    target_width_mm: float | None = None,
    target_height_mm: float | None = None,
    die_cut_mode: DieCutMode = "standard",
    hole_diameter_mm: float = 3.0,
    hole_ear_border_mm: float = 2.5,
    hole_style: KeychainHoleStyle = "ear",
    hole_position: KeychainHolePosition = "top_center",
    hole_x_mm: float | None = None,
    hole_y_mm: float | None = None,
    standee_tab_count: Literal[1, 2] = 1,
    standee_tab_width_mm: float = 20.0,
    standee_tab_height_mm: float = 3.2,
    standee_material_thickness_mm: float = 3.0,
    standee_slot_tolerance_mm: float = -0.1,
    standee_tab_offset_x_mm: float = 0.0,
    standee_tab_spacing_mm: float = 16.0,
    standee_base_shape: StandeeBaseShape = "oval",
    standee_base_width_mm: float | None = None,
    standee_base_height_mm: float | None = None,
) -> AutoTraceResponse:
    """Trace image silhouette into exact millimeter Die-Cut (Standard / Keychain / Standee+Base) and White Ink Mask."""
    if not math.isfinite(offset_mm) or offset_mm < 0:
        raise ValueError("offset_mm must be a finite number >= 0.")
    if not math.isfinite(choke_mm) or choke_mm > 0:
        raise ValueError("choke_mm must be a finite number <= 0.")
    if target_width_mm is not None and (not math.isfinite(target_width_mm) or target_width_mm <= 0):
        raise ValueError("target_width_mm must be greater than 0.")
    if target_height_mm is not None and (not math.isfinite(target_height_mm) or target_height_mm <= 0):
        raise ValueError("target_height_mm must be greater than 0.")

    rgba, width_px, height_px = decode_image_rgba(image_bytes)
    artwork_width_mm = (
        float(target_width_mm)
        if target_width_mm is not None
        else px_to_mm(width_px, dpi=settings.PRINT_DPI)
    )
    artwork_height_mm = (
        float(target_height_mm)
        if target_height_mm is not None
        else px_to_mm(height_px, dpi=settings.PRINT_DPI)
    )

    dx_mm = artwork_width_mm / float(width_px)
    dy_mm = artwork_height_mm / float(height_px)
    half_pixel_mm = 0.5 * min(dx_mm, dy_mm)

    mask = extract_foreground_mask(rgba)

    # 1) External contours -> continuous true outer boundary -> positive offset for die_cut
    ext_contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    ext_paths: list[list[list[int]]] = []
    for cnt in ext_contours:
        poly = _contour_to_clipper_mm_path(cnt, dx_mm, dy_mm, expect_positive_orientation=True)
        if poly is not None:
            ext_paths.append(poly)

    die_cut_base = _offset_paths_mm(ext_paths, half_pixel_mm, join_type=pyclipper.JT_MITER)
    if offset_mm > 0:
        die_cut_paths = _offset_paths_mm(die_cut_base, offset_mm, join_type=pyclipper.JT_ROUND)
    else:
        die_cut_paths = die_cut_base

    # 2) Two-level contours (with holes) -> continuous boundary -> negative choke for white_ink_mask
    ccomp_contours, hierarchy = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    white_raw_paths: list[list[list[int]]] = []
    if hierarchy is not None:
        hier = hierarchy[0]
        for idx, cnt in enumerate(ccomp_contours):
            parent = int(hier[idx][3])
            is_outer = parent == -1
            poly = _contour_to_clipper_mm_path(
                cnt, dx_mm, dy_mm, expect_positive_orientation=is_outer
            )
            if poly is not None:
                white_raw_paths.append(poly)

    # Expand pixel centers by +half_pixel_mm first so full foreground spans true pixel edges,
    # then apply negative choke_mm inward. Combining both avoids rounding loss and keeps exact bounds.
    white_net_delta_mm = half_pixel_mm + choke_mm
    white_paths = _offset_paths_mm(
        white_raw_paths,
        white_net_delta_mm,
        join_type=pyclipper.JT_MITER if choke_mm == 0 else pyclipper.JT_ROUND,
    )

    hole_center_mm = None
    standee_tab_centers_x_mm = None
    standee_base = None

    if die_cut_mode == "keychain" and die_cut_paths:
        base_geom = clipper_paths_to_shapely(die_cut_paths, CLIPPER_SCALE)
        keychain_geom, hole_center_mm = apply_keychain_diecut(
            base_geom,
            hole_diameter_mm=hole_diameter_mm,
            hole_ear_border_mm=hole_ear_border_mm,
            hole_style=hole_style,
            hole_position=hole_position,
            hole_x_mm=hole_x_mm,
            hole_y_mm=hole_y_mm,
        )
        die_cut_svg, die_cut_bounds = shapely_to_svg_and_bounds(keychain_geom)
    elif die_cut_mode == "standee" and die_cut_paths:
        base_geom = clipper_paths_to_shapely(die_cut_paths, CLIPPER_SCALE)
        standee_geom, standee_base, standee_tab_centers_x_mm = apply_standee_diecut(
            base_geom,
            tab_count=standee_tab_count,
            tab_width_mm=standee_tab_width_mm,
            tab_height_mm=standee_tab_height_mm,
            material_thickness_mm=standee_material_thickness_mm,
            slot_tolerance_mm=standee_slot_tolerance_mm,
            tab_offset_x_mm=standee_tab_offset_x_mm,
            tab_spacing_mm=standee_tab_spacing_mm,
            base_shape=standee_base_shape,
            base_width_mm=standee_base_width_mm,
            base_height_mm=standee_base_height_mm,
        )
        die_cut_svg, die_cut_bounds = shapely_to_svg_and_bounds(standee_geom)
    else:
        die_cut_svg, die_cut_bounds = _clipper_paths_to_svg_and_bounds(die_cut_paths)

    white_svg, white_bounds = _clipper_paths_to_svg_and_bounds(white_paths)

    return AutoTraceResponse(
        width_px=width_px,
        height_px=height_px,
        artwork_width_mm=round(artwork_width_mm, 3),
        artwork_height_mm=round(artwork_height_mm, 3),
        offset_mm=offset_mm,
        choke_mm=choke_mm,
        die_cut_mode=die_cut_mode,
        die_cut_svg_path_mm=die_cut_svg,
        white_ink_svg_path_mm=white_svg,
        die_cut_bounds_mm=die_cut_bounds,
        white_ink_bounds_mm=white_bounds,
        hole_center_mm=hole_center_mm,
        standee_tab_centers_x_mm=standee_tab_centers_x_mm,
        standee_base=standee_base,
    )


def _ensure_svg_mm_dimensions(
    svg: str,
    viewbox_w: int,
    viewbox_h: int,
    width_mm: float,
    height_mm: float,
) -> str:
    """Attach an accurate viewBox and physical millimeter width/height attributes to root <svg>."""
    match = re.search(r"<svg\b[^>]*>", svg)
    if not match:
        return svg

    tag = match.group(0)
    if re.search(r'\bviewBox="[^"]*"', tag):
        tag = re.sub(
            r'\bviewBox="[^"]*"',
            f'viewBox="0 0 {viewbox_w} {viewbox_h}"',
            tag,
            count=1,
        )
    else:
        tag = tag[:-1] + f' viewBox="0 0 {viewbox_w} {viewbox_h}">'
    if re.search(r'\bwidth="[^"]*"', tag):
        tag = re.sub(r'\bwidth="[^"]*"', f'width="{width_mm:.2f}mm"', tag, count=1)
    else:
        tag = tag[:-1] + f' width="{width_mm:.2f}mm">'
    if re.search(r'\bheight="[^"]*"', tag):
        tag = re.sub(r'\bheight="[^"]*"', f'height="{height_mm:.2f}mm"', tag, count=1)
    else:
        tag = tag[:-1] + f' height="{height_mm:.2f}mm">'

    return svg[: match.start()] + tag + svg[match.end() :]


def _decontaminate_edge_colors(
    rgb: np.ndarray,
    fg_mask: np.ndarray,
    solid_interior: np.ndarray,
) -> np.ndarray:
    """Replace anti-aliased fringe RGB with nearest solid interior pixel RGB to eliminate gray/white halos."""
    fringe = (fg_mask == 255) & (~solid_interior)
    if not np.any(fringe) or not np.any(solid_interior):
        return rgb

    inv_solid = np.where(solid_interior, 0, 255).astype(np.uint8)
    _, labels = cv2.distanceTransformWithLabels(
        inv_solid, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL
    )
    solid_ys, solid_xs = np.where(solid_interior)
    idx = np.clip(labels - 1, 0, len(solid_ys) - 1)
    cleaned = rgb.copy()
    cleaned[fringe] = rgb[solid_ys[idx[fringe]], solid_xs[idx[fringe]]]
    return cleaned


def _detect_single_ink_hex(
    rgb: np.ndarray,
    fg_mask: np.ndarray,
    scale: float,
) -> str | None:
    """Detect whether foreground pixels belong to a single flat ink color (e.g., black or solid-color logo)."""
    fg_pixels = fg_mask == 255
    fg_count = int(np.count_nonzero(fg_pixels))
    if fg_count < 16:
        return None

    # Use slightly eroded core to avoid any residual 1px boundary variation
    erode_px = max(1, int(round(scale * 0.8)))
    kernel = cv2.getStructuringElement(
        cv2.MORPH_ELLIPSE, (2 * erode_px + 1, 2 * erode_px + 1)
    )
    core_mask = cv2.erode(fg_mask, kernel)
    core_rgb = rgb[core_mask == 255] if int(np.count_nonzero(core_mask)) >= 32 else rgb[fg_pixels]
    if core_rgb.shape[0] < 16:
        return None

    # Subsample deterministically for fast statistics on large upscaled masks
    if core_rgb.shape[0] > 40000:
        step = max(1, core_rgb.shape[0] // 40000)
        sample = core_rgb[::step].astype(np.float32)
    else:
        sample = core_rgb.astype(np.float32)

    median_rgb = np.median(sample, axis=0)
    dist = np.linalg.norm(sample - median_rgb, axis=1)
    within_ratio = float(np.mean(dist < 42.0))
    p90_dist = float(np.percentile(dist, 90))

    if within_ratio < 0.90 or p90_dist >= 48.0:
        return None

    r, g, b = (int(round(float(c))) for c in median_rgb)
    luminance = 0.299 * r + 0.587 * g + 0.114 * b
    if luminance < 26.0 and max(r, g, b) - min(r, g, b) < 20:
        return "#000000"
    return f"#{r:02X}{g:02X}{b:02X}"


def _prepare_rgba_for_trace(
    rgba: np.ndarray,
    *,
    colormode: Literal["color", "binary"],
    remove_background: bool,
    upscale_target: int,
    max_scale: float,
    max_trace_dim: int,
) -> tuple[np.ndarray, np.ndarray, float, bool]:
    """Normalize resolution (upscale tiny logos, cap huge DSLR photos), clean alpha, and un-fringe edges.

    Returns (cleaned_rgba, fg_mask, scale, has_transparent_bg).
    """
    orig_h, orig_w = rgba.shape[:2]
    max_dim = max(orig_w, orig_h)
    scale = 1.0
    if max_dim < upscale_target:
        scale = min(max_scale, float(upscale_target) / float(max_dim))
        if scale < 1.15:
            scale = 1.0
    elif max_dim > max_trace_dim:
        # Cap oversized camera photos (e.g., 4000x6000 DSLR) with INTER_AREA to prevent
        # tens of thousands of noisy micro-paths and multi-megabyte laggy SVGs.
        scale = float(max_trace_dim) / float(max_dim)

    if scale > 1.0:
        up_w = min(max_trace_dim, max(orig_w, int(round(orig_w * scale))))
        up_h = min(max_trace_dim, max(orig_h, int(round(orig_h * scale))))
        scale = float(up_w) / float(orig_w)
        up_rgba = cv2.resize(rgba, (up_w, up_h), interpolation=cv2.INTER_CUBIC)
    elif scale < 1.0:
        up_w = max(1, int(round(orig_w * scale)))
        up_h = max(1, int(round(orig_h * scale)))
        scale = float(up_w) / float(orig_w)
        up_rgba = cv2.resize(rgba, (up_w, up_h), interpolation=cv2.INTER_AREA)
    else:
        up_rgba = rgba.copy()
        up_h, up_w = orig_h, orig_w

    alpha = up_rgba[:, :, 3]
    rgb = up_rgba[:, :, :3]
    has_existing_alpha = int(alpha.min()) < 250 and int(alpha.max()) >= 20

    if has_existing_alpha:
        sigma = max(0.65, min(2.0, scale * 0.42))
        smooth_alpha = cv2.GaussianBlur(alpha, (0, 0), sigmaX=sigma)
        fg_mask = np.where(smooth_alpha >= 128, 255, 0).astype(np.uint8)
        if int(fg_mask.max()) == 0:
            fg_mask = np.where(alpha >= 20, 255, 0).astype(np.uint8)

        solid_interior = alpha >= 235
        if not np.any(solid_interior):
            solid_interior = alpha >= 190
        decontam_rgb = _decontaminate_edge_colors(rgb, fg_mask, solid_interior)
        out = np.zeros((up_h, up_w, 4), dtype=np.uint8)
        out[:, :, :3] = decontam_rgb
        out[:, :, 3] = fg_mask
        return out, fg_mask, scale, True

    if remove_background:
        rgb_f = rgb.astype(np.float32)
        border_w = max(2, int(round(scale * 2)))
        border = np.concatenate(
            [
                rgb_f[: min(border_w, up_h), :, :].reshape(-1, 3),
                rgb_f[max(0, up_h - border_w) :, :, :].reshape(-1, 3),
                rgb_f[:, : min(border_w, up_w), :].reshape(-1, 3),
                rgb_f[:, max(0, up_w - border_w) :, :].reshape(-1, 3),
            ],
            axis=0,
        )
        bg_color = np.median(border, axis=0)
        border_std = float(np.mean(np.std(border, axis=0)))

        if border_std < 26.0:
            dist = np.linalg.norm(rgb_f - bg_color, axis=2)
            sigma = max(0.6, min(1.8, scale * 0.35))
            smooth_dist = cv2.GaussianBlur(dist.astype(np.float32), (0, 0), sigmaX=sigma)
            bg_candidate = (smooth_dist <= 32.0).astype(np.uint8)

            # Check whether foreground is monochrome/line-art -> punch inner holes (O, A, logo cutouts)
            strong_fg = rgb[smooth_dist > 48.0]
            is_low_chroma = False
            if strong_fg.shape[0] >= 16:
                step = max(1, strong_fg.shape[0] // 20000)
                hsv_sample = cv2.cvtColor(
                    strong_fg[::step].reshape(-1, 1, 3), cv2.COLOR_RGB2HSV
                ).reshape(-1, 3)
                is_low_chroma = float(np.percentile(hsv_sample[:, 1], 90)) < 35.0

            if colormode == "binary" or is_low_chroma:
                fg_mask = np.where(bg_candidate == 0, 255, 0).astype(np.uint8)
            else:
                # Multi-color clipart/sticker: flood-fill border-connected background to keep inner white eyes/highlights
                num_labels, cc_labels = cv2.connectedComponents(bg_candidate, connectivity=4)
                border_labels = set()
                border_labels.update(cc_labels[0, :].tolist())
                border_labels.update(cc_labels[-1, :].tolist())
                border_labels.update(cc_labels[:, 0].tolist())
                border_labels.update(cc_labels[:, -1].tolist())
                border_labels.discard(0)
                if border_labels and num_labels > 1:
                    outer_bg = np.isin(cc_labels, list(border_labels))
                    fg_mask = np.where(outer_bg, 0, 255).astype(np.uint8)
                else:
                    fg_mask = np.full((up_h, up_w), 255, dtype=np.uint8)

            if int(fg_mask.max()) > 0 and int(fg_mask.min()) == 0:
                erode_px = max(1, int(round(scale * 1.1)))
                kernel = cv2.getStructuringElement(
                    cv2.MORPH_ELLIPSE, (2 * erode_px + 1, 2 * erode_px + 1)
                )
                solid_interior = cv2.erode(fg_mask, kernel) == 255
                decontam_rgb = _decontaminate_edge_colors(rgb, fg_mask, solid_interior)
                out = np.zeros((up_h, up_w, 4), dtype=np.uint8)
                out[:, :, :3] = decontam_rgb
                out[:, :, 3] = fg_mask
                return out, fg_mask, scale, True

    full_mask = np.full((up_h, up_w), 255, dtype=np.uint8)
    out = np.dstack([rgb, full_mask])
    return out, full_mask, scale, False


def _trace_binary_mask_svg(
    mask_255: np.ndarray,
    *,
    fill_hex: str,
    curve_mode: Literal["spline", "polygon"],
    scaled_speckle: int,
    corner_threshold: int,
    length_threshold: float,
    splice_threshold: int,
    path_precision: int,
    simplify: float | None,
) -> str:
    """Trace a crisp 0/255 foreground mask into clean single-color SVG path(s) via VTracer BW."""
    up_h, up_w = mask_255.shape[:2]
    bw_rgb = np.full((up_h, up_w, 3), 255, dtype=np.uint8)
    bw_rgb[mask_255 == 255] = 0
    bw_rgba = np.dstack([bw_rgb, np.full((up_h, up_w), 255, dtype=np.uint8)])

    cfg = vtracer.Config(
        clustering="bw",
        mode=curve_mode,
        filter_speckle=scaled_speckle,
        corner_threshold=corner_threshold,
        length_threshold=length_threshold,
        splice_threshold=splice_threshold,
        path_precision=path_precision,
        optimize=2,
        simplify=simplify,
    )
    svg_raw = vtracer.convert_bytes(encode_rgba_png_bytes(bw_rgba), config=cfg, format="png")
    if fill_hex.upper() != "#000000":
        svg_raw = re.sub(
            r'fill="#000000"',
            f'fill="{fill_hex}"',
            svg_raw,
            flags=re.IGNORECASE,
        )
    return svg_raw


def quick_trace_image(
    image_bytes: bytes,
    colormode: Literal["color", "binary"] = "color",
    filter_speckle: int = 4,
    trace_mode: Literal["quick", "high_quality"] = "quick",
    curve_mode: Literal["spline", "polygon"] = "spline",
    quality: int | None = None,
    sharpness: int | None = None,
    remove_background: bool = True,
    max_colors: int | None = None,
) -> QuickTraceResponse:
    """Vectorize a bitmap image into a clean, anti-halo SVG using supersampling + VTracer."""
    if filter_speckle < 0 or filter_speckle > 128:
        raise ValueError("filter_speckle must be between 0 and 128.")
    if quality is not None and (quality < 1 or quality > 100):
        raise ValueError("quality must be between 1 and 100.")
    if sharpness is not None and (sharpness < 0 or sharpness > 100):
        raise ValueError("sharpness must be between 0 and 100.")
    if max_colors is not None and (max_colors < 2 or max_colors > 128):
        raise ValueError("max_colors must be between 2 and 128.")

    rgba, width_px, height_px = decode_image_rgba(image_bytes)

    eff_quality = quality if quality is not None else (85 if trace_mode == "high_quality" else 80)
    eff_sharpness = sharpness if sharpness is not None else (75 if trace_mode == "high_quality" else 70)

    upscale_target = 1800 if trace_mode == "high_quality" else 1500
    max_trace_dim = 2000 if trace_mode == "high_quality" else 1600
    max_scale = 4.0 if trace_mode == "high_quality" else 3.0

    clean_rgba, fg_mask, scale, has_transparent_bg = _prepare_rgba_for_trace(
        rgba,
        colormode=colormode,
        remove_background=remove_background,
        upscale_target=upscale_target,
        max_scale=max_scale,
        max_trace_dim=max_trace_dim,
    )
    up_h, up_w = clean_rgba.shape[:2]

    # Scale speckle & curve thresholds proportionally when upscaled; never drop below base on downscaled photos
    upscale_factor = max(1.0, scale)
    scaled_speckle = max(
        0,
        min(512, int(round(filter_speckle * (upscale_factor ** 2)))),
    )
    corner_threshold = max(20, min(115, int(round(115 - (eff_sharpness / 100.0) * 85))))
    length_threshold = round(max(3.5, (6.5 - (eff_sharpness / 100.0) * 3.0) * max(1.0, upscale_factor * 0.65)), 2)
    splice_threshold = max(20, min(85, int(round(85 - (eff_sharpness / 100.0) * 55))))
    path_precision = max(2, min(4, int(round(2 + (eff_quality / 100.0) * 2))))
    simplify_tol = round(max(0.35, (1.35 - (eff_sharpness / 100.0) * 0.9) * max(1.0, upscale_factor * 0.55)), 2)

    if colormode == "binary":
        # Composite onto white, smooth slightly, and apply adaptive Otsu threshold for razor-sharp B&W
        white_bg = np.full((up_h, up_w, 3), 255, dtype=np.uint8)
        fg_bool = fg_mask == 255
        white_bg[fg_bool] = clean_rgba[fg_bool, :3]
        gray = cv2.cvtColor(white_bg, cv2.COLOR_RGB2GRAY)
        gray = cv2.GaussianBlur(gray, (0, 0), sigmaX=max(0.5, scale * 0.25))

        otsu_val, _ = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
        thresh = int(max(80, min(215, otsu_val)))
        bw_mask = np.where((gray < thresh) & fg_bool, 255, 0).astype(np.uint8)

        # Fallback for light-colored/white logos on transparent background
        if has_transparent_bg and int(np.count_nonzero(bw_mask)) < max(16, int(0.05 * np.count_nonzero(fg_bool))):
            bw_mask = fg_mask

        svg_raw = _trace_binary_mask_svg(
            bw_mask,
            fill_hex="#000000",
            curve_mode=curve_mode,
            scaled_speckle=scaled_speckle,
            corner_threshold=corner_threshold,
            length_threshold=length_threshold,
            splice_threshold=splice_threshold,
            path_precision=path_precision,
            simplify=simplify_tol,
        )
    else:
        # Auto-detect single flat ink color logos (e.g., black or monochrome logo) for crisp 1-path output
        single_ink_hex = (
            _detect_single_ink_hex(clean_rgba[:, :, :3], fg_mask, scale)
            if has_transparent_bg and (max_colors is None or max_colors <= 32)
            else None
        )

        if single_ink_hex is not None:
            svg_raw = _trace_binary_mask_svg(
                fg_mask,
                fill_hex=single_ink_hex,
                curve_mode=curve_mode,
                scaled_speckle=scaled_speckle,
                corner_threshold=corner_threshold,
                length_threshold=length_threshold,
                splice_threshold=splice_threshold,
                path_precision=path_precision,
                simplify=simplify_tol,
            )
        else:
            # Multi-color vectorization: edge-preserving bilateral denoise kills JPEG blotches without blurring edges
            rgb_work = clean_rgba[:, :, :3]
            if eff_quality < 94:
                sigma_color = max(14, int(round(44 - (eff_quality / 100.0) * 28)))
                rgb_work = cv2.bilateralFilter(rgb_work, d=5, sigmaColor=sigma_color, sigmaSpace=5)

            trace_rgba = np.dstack([rgb_work, clean_rgba[:, :, 3]])

            color_precision = max(4, min(8, int(round(4 + (eff_quality / 100.0) * 4))))
            layer_difference = max(10, min(48, int(round(44 - (eff_quality / 100.0) * 32))))
            eff_max_colors = (
                max_colors
                if max_colors is not None
                else (16 if trace_mode == "quick" else (None if eff_quality >= 94 else 24))
            )

            config = vtracer.Config(
                clustering="color-cluster",
                hierarchical="stacked",
                mode=curve_mode,
                filter_speckle=scaled_speckle,
                color_precision=color_precision,
                layer_difference=layer_difference,
                corner_threshold=corner_threshold,
                length_threshold=length_threshold,
                splice_threshold=splice_threshold,
                path_precision=path_precision,
                max_colors=eff_max_colors,
                optimize=2,
                simplify=simplify_tol,
            )
            svg_raw = vtracer.convert_bytes(
                encode_rgba_png_bytes(trace_rgba),
                config=config,
                format="png",
            )

    width_mm = round(px_to_mm(width_px, dpi=settings.PRINT_DPI), 3)
    height_mm = round(px_to_mm(height_px, dpi=settings.PRINT_DPI), 3)
    svg_content = _ensure_svg_mm_dimensions(svg_raw, up_w, up_h, width_mm, height_mm)
    path_count = len(re.findall(r"<path\b", svg_content))
    svg_b64 = base64.b64encode(svg_content.encode("utf-8")).decode("ascii")

    return QuickTraceResponse(
        svg_content=svg_content,
        svg_data_url=f"data:image/svg+xml;base64,{svg_b64}",
        width_px=width_px,
        height_px=height_px,
        width_mm=width_mm,
        height_mm=height_mm,
        colormode=colormode,
        trace_mode=trace_mode,
        path_count=path_count,
    )
