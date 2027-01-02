"""Background removal service powered by rembg (with offline OpenCV fallback)."""

from __future__ import annotations

import base64
from collections.abc import Callable
from io import BytesIO
import os
from pathlib import Path
import threading
from typing import Any

import cv2
import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

from app.schemas.image_pipeline import RemoveBgResponse

_REMBG_SESSION: Any = None
_REMBG_SESSION_LOCK = threading.Lock()


def get_u2net_model_dir() -> Path:
    """Resolve the directory where rembg caches ONNX models (U2NET_HOME or ~/.u2net)."""
    configured = os.environ.get("U2NET_HOME")
    if configured and configured.strip():
        return Path(configured)
    return Path.home() / ".u2net"


def is_ai_bg_model_cached() -> bool:
    """Return True if the rembg u2net.onnx model file is already cached locally for offline use."""
    model_path = get_u2net_model_dir() / "u2net.onnx"
    try:
        return model_path.is_file() and model_path.stat().st_size > 1_000_000
    except OSError:
        return False


def decode_image_rgba(image_bytes: bytes) -> tuple[np.ndarray, int, int]:
    """Decode raw image bytes into an RGBA uint8 numpy array (H, W, 4)."""
    if not image_bytes:
        raise ValueError("Uploaded image file is empty.")

    head = image_bytes[:256].lstrip().lower()
    if head.startswith(b"<svg") or (head.startswith(b"<?xml") and b"<svg" in head):
        raise ValueError(
            "SVG files cannot be raster-processed directly; please supply a PNG or JPEG image."
        )

    try:
        with Image.open(BytesIO(image_bytes)) as img:
            transposed = ImageOps.exif_transpose(img)
            rgba = transposed.convert("RGBA")
            width_px, height_px = rgba.size
            if width_px <= 0 or height_px <= 0:
                raise ValueError("Image dimensions must be greater than 0.")
            return np.array(rgba, dtype=np.uint8), width_px, height_px
    except UnidentifiedImageError as exc:
        raise ValueError("Unsupported or corrupted image file. Please upload PNG or JPEG.") from exc


def encode_rgba_png_bytes(rgba: np.ndarray) -> bytes:
    """Encode an RGBA uint8 numpy array into PNG bytes."""
    buffer = BytesIO()
    Image.fromarray(rgba, mode="RGBA").save(buffer, format="PNG")
    return buffer.getvalue()


def get_rembg_session() -> Any:
    """Lazily initialize the rembg ONNX session in a thread-safe manner."""
    global _REMBG_SESSION
    if _REMBG_SESSION is None:
        with _REMBG_SESSION_LOCK:
            if _REMBG_SESSION is None:
                from rembg import new_session

                _REMBG_SESSION = new_session()
    return _REMBG_SESSION


def _opencv_border_fallback(rgba: np.ndarray, color_threshold: float = 26.0) -> np.ndarray:
    """Offline fallback removing background connected to image borders by color distance."""
    height, width = rgba.shape[:2]
    rgb = rgba[:, :, :3].astype(np.float32)

    # Sample the 2px perimeter to estimate the dominant backdrop color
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
    candidate_bg = (dist <= color_threshold).astype(np.uint8)

    # Keep only background components connected to the outer border
    num_labels, labels = cv2.connectedComponents(candidate_bg, connectivity=4)
    border_labels = set()
    border_labels.update(labels[0, :].tolist())
    border_labels.update(labels[height - 1, :].tolist())
    border_labels.update(labels[:, 0].tolist())
    border_labels.update(labels[:, width - 1].tolist())
    border_labels.discard(0)

    is_bg = np.isin(labels, list(border_labels)) if border_labels else np.zeros((height, width), dtype=bool)
    fg_mask = (~is_bg).astype(np.uint8) * 255

    # Clean tiny edge specks and preserve original alpha transparency
    if width >= 8 and height >= 8:
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
        fg_mask = cv2.morphologyEx(fg_mask, cv2.MORPH_CLOSE, kernel)

    out = rgba.copy()
    out[:, :, 3] = np.minimum(out[:, :, 3], fg_mask)
    return out


def remove_background_bytes(
    image_bytes: bytes,
    remover_fn: Callable[[bytes], bytes] | None = None,
    allow_fallback: bool = True,
) -> RemoveBgResponse:
    """Remove image background and return a transparent PNG payload."""
    rgba, width_px, height_px = decode_image_rgba(image_bytes)
    normalized_png = encode_rgba_png_bytes(rgba)

    engine: str
    output_png: bytes

    if remover_fn is not None:
        output_png = remover_fn(normalized_png)
        engine = "custom"
    else:
        try:
            from rembg import remove

            session = get_rembg_session()
            output_png = remove(normalized_png, session=session)
            engine = "rembg"
        except Exception:
            if not allow_fallback:
                raise
            fallback_rgba = _opencv_border_fallback(rgba)
            output_png = encode_rgba_png_bytes(fallback_rgba)
            engine = "opencv_fallback"

    out_rgba, out_w, out_h = decode_image_rgba(output_png)
    final_png = encode_rgba_png_bytes(out_rgba)
    encoded = base64.b64encode(final_png).decode("ascii")

    return RemoveBgResponse(
        data_url=f"data:image/png;base64,{encoded}",
        image_base64=encoded,
        width_px=out_w,
        height_px=out_h,
        engine=engine,  # type: ignore[arg-type]
    )
