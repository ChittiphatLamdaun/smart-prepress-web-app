"""Unit tests for Phase 2 image pipeline: remove-bg, auto-trace (mm), quick-trace, and API."""

from __future__ import annotations

import base64
from io import BytesIO

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.main import app
from app.services.bg_remover import decode_image_rgba, remove_background_bytes
from app.services.tracer import auto_trace_image, quick_trace_image

client = TestClient(app)


def _make_transparent_square_png(size: int = 200, start: int = 50, end: int = 150) -> bytes:
    """Create a transparent PNG containing a centered opaque red square."""
    arr = np.zeros((size, size, 4), dtype=np.uint8)
    arr[start:end, start:end, 0] = 230
    arr[start:end, start:end, 1] = 40
    arr[start:end, start:end, 2] = 60
    arr[start:end, start:end, 3] = 255
    buf = BytesIO()
    Image.fromarray(arr, mode="RGBA").save(buf, format="PNG")
    return buf.getvalue()


def _make_opaque_white_bg_circle_png(size: int = 200) -> bytes:
    """Create an opaque RGB PNG with a blue circle on a solid white backdrop."""
    yy, xx = np.ogrid[:size, :size]
    center = size / 2.0
    mask = (xx - center) ** 2 + (yy - center) ** 2 <= (size * 0.28) ** 2
    arr = np.full((size, size, 3), 255, dtype=np.uint8)
    arr[mask] = [30, 110, 220]
    buf = BytesIO()
    Image.fromarray(arr, mode="RGB").save(buf, format="PNG")
    return buf.getvalue()


class TestAutoTraceMillimeterAccuracy:
    """Validate OpenCV + Pyclipper millimeter offsets and white ink choke."""

    def test_exact_die_cut_offset_and_white_choke_on_25mm_square(self) -> None:
        # 200x200 px mapped to 50x50 mm (4 px/mm); opaque square [50..149] = [12.5..37.5 mm]
        png_bytes = _make_transparent_square_png(size=200, start=50, end=150)
        result = auto_trace_image(
            image_bytes=png_bytes,
            offset_mm=2.0,
            choke_mm=-0.2,
            target_width_mm=50.0,
            target_height_mm=50.0,
        )

        assert result.die_cut_svg_path_mm.startswith("M ")
        assert result.die_cut_svg_path_mm.endswith("Z")
        assert result.white_ink_svg_path_mm.startswith("M ")
        assert result.white_ink_svg_path_mm.endswith("Z")

        assert result.die_cut_bounds_mm is not None
        assert result.die_cut_bounds_mm.min_x_mm == pytest.approx(10.5, abs=0.1)
        assert result.die_cut_bounds_mm.min_y_mm == pytest.approx(10.5, abs=0.1)
        assert result.die_cut_bounds_mm.max_x_mm == pytest.approx(39.5, abs=0.1)
        assert result.die_cut_bounds_mm.max_y_mm == pytest.approx(39.5, abs=0.1)

        assert result.white_ink_bounds_mm is not None
        assert result.white_ink_bounds_mm.min_x_mm == pytest.approx(12.7, abs=0.1)
        assert result.white_ink_bounds_mm.min_y_mm == pytest.approx(12.7, abs=0.1)
        assert result.white_ink_bounds_mm.max_x_mm == pytest.approx(37.3, abs=0.1)
        assert result.white_ink_bounds_mm.max_y_mm == pytest.approx(37.3, abs=0.1)

    def test_opaque_white_background_traces_foreground_circle(self) -> None:
        png_bytes = _make_opaque_white_bg_circle_png(size=200)
        result = auto_trace_image(
            image_bytes=png_bytes,
            offset_mm=1.5,
            choke_mm=-0.2,
            target_width_mm=50.0,
            target_height_mm=50.0,
        )
        assert result.die_cut_bounds_mm is not None
        # Circle radius = 28% of 50mm = 14mm -> span 28mm + 2*1.5mm offset = 31mm
        die_width = result.die_cut_bounds_mm.max_x_mm - result.die_cut_bounds_mm.min_x_mm
        assert die_width == pytest.approx(31.0, abs=0.6)

    def test_rejects_negative_offset_or_positive_choke(self) -> None:
        png_bytes = _make_transparent_square_png()
        with pytest.raises(ValueError, match="offset_mm"):
            auto_trace_image(png_bytes, offset_mm=-0.5, choke_mm=-0.2)
        with pytest.raises(ValueError, match="choke_mm"):
            auto_trace_image(png_bytes, offset_mm=2.0, choke_mm=0.5)


class TestBackgroundRemoverAndQuickTrace:
    """Validate rembg integration hooks, offline fallback, and VTracer SVG generation."""

    def test_exif_orientation_camera_jpeg_is_transposed_upright(self) -> None:
        # Simulate a camera photo stored as 120x80 landscape with EXIF Orientation=6 (90 deg CW -> 80x120 portrait)
        raw = Image.new("RGB", (120, 80), color=(255, 255, 255))
        # Paint a distinct red marker on the left side (which becomes the TOP after 90 deg CW transpose)
        for y in range(20, 60):
            for x in range(10, 40):
                raw.putpixel((x, y), (220, 30, 30))

        exif = raw.getexif()
        exif[274] = 6  # Orientation: Rotate 90 CW
        buf = BytesIO()
        raw.save(buf, format="JPEG", exif=exif.tobytes())
        jpeg_bytes = buf.getvalue()

        rgba, w, h = decode_image_rgba(jpeg_bytes)
        assert (w, h) == (80, 120)
        # Left strip (x=10..40) rotated 90 CW lands near the top (y=10..40, x=20..60)
        assert int(rgba[25, 40, 0]) > 180

        res = remove_background_bytes(jpeg_bytes, remover_fn=lambda png: png)
        assert (res.width_px, res.height_px) == (80, 120)

    def test_remove_background_with_custom_remover_fn(self) -> None:
        png_bytes = _make_transparent_square_png(size=64, start=16, end=48)
        result = remove_background_bytes(png_bytes, remover_fn=lambda b: b)
        assert result.engine == "custom"
        assert result.data_url.startswith("data:image/png;base64,")
        assert result.width_px == 64
        assert result.height_px == 64

    def test_remove_background_offline_fallback_clears_white_corners(self) -> None:
        png_bytes = _make_opaque_white_bg_circle_png(size=120)
        # Force fallback by pointing to a raising remover? Wait: test fallback directly via monkeypatch
        import app.services.bg_remover as bg_mod

        orig_get_session = bg_mod.get_rembg_session

        def _offline_boom() -> None:
            raise RuntimeError("No network available to download u2net.onnx")

        bg_mod.get_rembg_session = _offline_boom  # type: ignore[assignment]
        try:
            result = remove_background_bytes(png_bytes, allow_fallback=True)
        finally:
            bg_mod.get_rembg_session = orig_get_session

        assert result.engine == "opencv_fallback"
        decoded_rgba, _, _ = decode_image_rgba(base64.b64decode(result.image_base64))
        assert int(decoded_rgba[0, 0, 3]) == 0
        assert int(decoded_rgba[60, 60, 3]) == 255

    def test_quick_trace_generates_valid_svg(self) -> None:
        png_bytes = _make_opaque_white_bg_circle_png(size=120)
        result = quick_trace_image(png_bytes, colormode="color", filter_speckle=4)
        assert "<svg" in result.svg_content
        assert 'mm"' in result.svg_content
        assert result.svg_data_url.startswith("data:image/svg+xml;base64,")
        assert result.path_count >= 1

    def test_quick_trace_eliminates_gray_halo_on_antialiased_black_logo(self) -> None:
        # Simulate a rembg-output black logo with soft semi-transparent gray anti-aliasing fringe
        import re
        import cv2

        size = 240
        mask = np.zeros((size, size), dtype=np.uint8)
        pts = np.array([[120, 20], [200, 120], [120, 220], [40, 120]])
        cv2.fillPoly(mask, [pts], 255)
        soft_alpha = cv2.GaussianBlur(mask, (7, 7), 1.6)
        # Fringe pixels blended with white background (the exact rembg halo artifact)
        fringe_rgb = (255 - soft_alpha).astype(np.uint8)
        rgba = np.zeros((size, size, 4), dtype=np.uint8)
        rgba[:, :, 0] = fringe_rgb
        rgba[:, :, 1] = fringe_rgb
        rgba[:, :, 2] = fringe_rgb
        rgba[:, :, 3] = soft_alpha
        buf = BytesIO()
        Image.fromarray(rgba, mode="RGBA").save(buf, format="PNG")

        result = quick_trace_image(buf.getvalue(), colormode="color", trace_mode="quick")
        fills = set(re.findall(r'fill="([^"]+)"', result.svg_content))
        # Must collapse to 1 crisp pure-black vector path with ZERO gray halo fills!
        assert result.path_count == 1
        assert fills == {"#000000"}

    def test_quick_trace_preserves_solid_color_logo_without_halo(self) -> None:
        import re
        import cv2

        size = 200
        rgba = np.zeros((size, size, 4), dtype=np.uint8)
        cv2.circle(rgba, (100, 100), 65, (220, 38, 38, 255), thickness=-1)
        rgba[:, :, 3] = cv2.GaussianBlur(rgba[:, :, 3], (5, 5), 1.2)
        buf = BytesIO()
        Image.fromarray(rgba, mode="RGBA").save(buf, format="PNG")

        result = quick_trace_image(buf.getvalue(), colormode="color", trace_mode="high_quality")
        fills = set(re.findall(r'fill="([^"]+)"', result.svg_content))
        assert result.path_count == 1
        assert len(fills) == 1
        # Red channel stays dominant (not turned black or gray)
        hex_fill = next(iter(fills))
        assert int(hex_fill[1:3], 16) > 180
        assert int(hex_fill[3:5], 16) < 80

    def test_quick_trace_caps_oversized_photo_while_preserving_physical_mm(self) -> None:
        import re
        import cv2

        # Simulate a large 3000x2000 DSLR photo with two colored regions
        rgba = np.full((2000, 3000, 4), (240, 240, 240, 255), dtype=np.uint8)
        cv2.rectangle(rgba, (400, 300), (1400, 1700), (30, 90, 200, 255), thickness=-1)
        cv2.circle(rgba, (2100, 1000), 450, (210, 60, 40, 255), thickness=-1)
        buf = BytesIO()
        Image.fromarray(rgba, mode="RGBA").save(buf, format="PNG")

        result = quick_trace_image(buf.getvalue(), colormode="color", trace_mode="quick")
        assert result.width_px == 3000
        assert result.height_px == 2000
        assert result.width_mm == pytest.approx(254.0, abs=0.05)
        assert result.height_mm == pytest.approx(169.333, abs=0.05)
        vb = re.search(r'viewBox="0 0 (\d+) (\d+)"', result.svg_content)
        assert vb is not None
        assert int(vb.group(1)) <= 1600
        assert int(vb.group(2)) <= 1600


class TestPhase2ImageApiEndpoints:
    """Contract tests for /api/v1/image/* FastAPI routes."""

    def test_auto_trace_endpoint_returns_mm_paths(self) -> None:
        png_bytes = _make_transparent_square_png(size=200, start=50, end=150)
        response = client.post(
            "/api/v1/image/auto-trace",
            files={"file": ("sticker.png", png_bytes, "image/png")},
            data={
                "offset_mm": "2.0",
                "choke_mm": "-0.2",
                "target_width_mm": "50.0",
                "target_height_mm": "50.0",
            },
        )
        assert response.status_code == 200
        payload = response.json()
        assert payload["die_cut_layer_id"] == "die_cut"
        assert payload["white_ink_layer_id"] == "white_ink_mask"
        assert payload["die_cut_bounds_mm"]["min_x_mm"] == pytest.approx(10.5, abs=0.1)

    def test_quick_trace_endpoint(self) -> None:
        png_bytes = _make_opaque_white_bg_circle_png(size=100)
        response = client.post(
            "/api/v1/image/quick-trace",
            files={"file": ("logo.png", png_bytes, "image/png")},
            data={"colormode": "color", "filter_speckle": "4"},
        )
        assert response.status_code == 200
        payload = response.json()
        assert "<svg" in payload["svg_content"]
        assert payload["trace_mode"] == "quick"

    def test_high_quality_trace_endpoint_with_quality_and_sharpness(self) -> None:
        png_bytes = _make_opaque_white_bg_circle_png(size=120)
        response = client.post(
            "/api/v1/image/quick-trace",
            files={"file": ("logo.png", png_bytes, "image/png")},
            data={
                "colormode": "color",
                "trace_mode": "high_quality",
                "curve_mode": "polygon",
                "quality": "95",
                "sharpness": "90",
                "filter_speckle": "1",
            },
        )
        assert response.status_code == 200
        payload = response.json()
        assert "<svg" in payload["svg_content"]
        assert payload["trace_mode"] == "high_quality"

        bad = client.post(
            "/api/v1/image/quick-trace",
            files={"file": ("logo.png", png_bytes, "image/png")},
            data={"trace_mode": "high_quality", "quality": "150"},
        )
        assert bad.status_code == 400

    def test_remove_bg_endpoint_rejects_invalid_bytes(self) -> None:
        response = client.post(
            "/api/v1/image/remove-bg",
            files={"file": ("broken.png", b"not-an-image", "image/png")},
        )
        assert response.status_code == 400

    def test_endpoints_reject_raw_svg_input_with_clear_error(self) -> None:
        svg_bytes = b'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>'
        for endpoint in ("/api/v1/image/remove-bg", "/api/v1/image/auto-trace"):
            response = client.post(
                endpoint,
                files={"file": ("vector.svg", svg_bytes, "image/svg+xml")},
            )
            assert response.status_code == 400
            assert "SVG" in response.json()["detail"]

    def test_remove_bg_endpoint_succeeds_with_fallback_when_offline(self, monkeypatch: pytest.MonkeyPatch) -> None:
        import app.services.bg_remover as bg_mod

        def _offline_session() -> None:
            raise RuntimeError("Offline test environment")

        monkeypatch.setattr(bg_mod, "get_rembg_session", _offline_session)
        png_bytes = _make_opaque_white_bg_circle_png(size=80)
        response = client.post(
            "/api/v1/image/remove-bg",
            files={"file": ("card.png", png_bytes, "image/png")},
        )
        assert response.status_code == 200
        assert response.json()["data_url"].startswith("data:image/png;base64,")

    def test_auto_trace_keychain_mode_ear_and_inside_hole(self) -> None:
        png_bytes = _make_transparent_square_png(size=200, start=50, end=150)

        # 1) Ear lug style with default 3.0 mm hole at top_center
        ear_resp = client.post(
            "/api/v1/image/auto-trace",
            files={"file": ("keychain.png", png_bytes, "image/png")},
            data={
                "offset_mm": "2.0",
                "choke_mm": "-0.2",
                "target_width_mm": "50.0",
                "target_height_mm": "50.0",
                "die_cut_mode": "keychain",
                "hole_diameter_mm": "3.0",
                "hole_ear_border_mm": "2.5",
                "hole_style": "ear",
                "hole_position": "top_center",
            },
        )
        assert ear_resp.status_code == 200
        ear = ear_resp.json()
        assert ear["die_cut_mode"] == "keychain"
        assert ear["hole_center_mm"] is not None
        assert ear["hole_center_mm"]["x_mm"] == pytest.approx(25.0, abs=1.0)
        # Expect outer silhouette + 1 interior hole circle = 2 subpaths ('M ')
        assert ear["die_cut_svg_path_mm"].count("M ") == 2
        assert ear["standee_base"] is None

        # 2) Inside hole at custom coordinates
        inside_resp = client.post(
            "/api/v1/image/auto-trace",
            files={"file": ("keychain.png", png_bytes, "image/png")},
            data={
                "offset_mm": "2.0",
                "target_width_mm": "50.0",
                "target_height_mm": "50.0",
                "die_cut_mode": "keychain",
                "hole_diameter_mm": "4.0",
                "hole_style": "inside",
                "hole_position": "custom",
                "hole_x_mm": "20.0",
                "hole_y_mm": "22.0",
            },
        )
        assert inside_resp.status_code == 200
        inside = inside_resp.json()
        assert inside["hole_center_mm"] == {"x_mm": 20.0, "y_mm": 22.0}
        assert inside["die_cut_svg_path_mm"].count("M ") == 2

    def test_auto_trace_standee_mode_1_and_2_tabs_with_matching_base(self) -> None:
        png_bytes = _make_transparent_square_png(size=200, start=40, end=160)

        # 1 tab + oval base
        r1 = client.post(
            "/api/v1/image/auto-trace",
            files={"file": ("standee.png", png_bytes, "image/png")},
            data={
                "offset_mm": "2.0",
                "target_width_mm": "60.0",
                "target_height_mm": "80.0",
                "die_cut_mode": "standee",
                "standee_tab_count": "1",
                "standee_tab_width_mm": "18.0",
                "standee_tab_height_mm": "3.2",
                "standee_material_thickness_mm": "3.0",
                "standee_slot_tolerance_mm": "-0.1",
                "standee_tab_offset_x_mm": "4.0",
                "standee_base_shape": "oval",
            },
        )
        assert r1.status_code == 200
        d1 = r1.json()
        assert d1["die_cut_mode"] == "standee"
        base1 = d1["standee_base"]
        assert base1 is not None
        assert base1["tab_count"] == 1
        assert base1["base_shape"] == "oval"
        assert base1["slot_width_mm"] == pytest.approx(17.9, abs=0.01)
        assert base1["slot_height_mm"] == pytest.approx(2.9, abs=0.01)
        # Base has outer oval + 1 slot cutout = 2 subpaths
        assert base1["svg_path_local_mm"].count("M ") == 2
        # Tab extends below standard artwork bottom (64mm + 2mm offset + 3.2mm tab)
        assert d1["die_cut_bounds_mm"]["max_y_mm"] >= 69.0
        assert d1["standee_tab_centers_x_mm"][0] == pytest.approx(34.0, abs=0.5)

        # 2 tabs + circle / rounded_rect bases
        for shape in ("circle", "rounded_rect"):
            r2 = client.post(
                "/api/v1/image/auto-trace",
                files={"file": ("standee2.png", png_bytes, "image/png")},
                data={
                    "offset_mm": "2.0",
                    "target_width_mm": "80.0",
                    "target_height_mm": "100.0",
                    "die_cut_mode": "standee",
                    "standee_tab_count": "2",
                    "standee_tab_width_mm": "12.0",
                    "standee_tab_height_mm": "3.2",
                    "standee_material_thickness_mm": "3.0",
                    "standee_slot_tolerance_mm": "-0.1",
                    "standee_tab_spacing_mm": "14.0",
                    "standee_base_shape": shape,
                },
            )
            assert r2.status_code == 200
            d2 = r2.json()
            base2 = d2["standee_base"]
            assert base2 is not None
            assert base2["tab_count"] == 2
            assert base2["base_shape"] == shape
            # Base has outer shape + 2 slot cutouts = 3 subpaths
            assert base2["svg_path_local_mm"].count("M ") == 3
            assert len(d2["standee_tab_centers_x_mm"]) == 2
            if shape == "circle":
                assert base2["width_mm"] == pytest.approx(base2["height_mm"], abs=0.05)

    def test_concurrent_remove_bg_and_quick_trace_run_safely(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        from concurrent.futures import ThreadPoolExecutor
        import threading
        import time
        import app.services.bg_remover as bg_mod

        init_calls = 0
        init_lock = threading.Lock()
        barrier = threading.Barrier(2, timeout=5.0)

        def _slow_session() -> object:
            nonlocal init_calls
            time.sleep(0.05)
            with init_lock:
                init_calls += 1
            return object()

        monkeypatch.setattr(bg_mod, "_REMBG_SESSION", None)
        monkeypatch.setattr("rembg.new_session", _slow_session, raising=False)

        with ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(bg_mod.get_rembg_session)
            f2 = pool.submit(bg_mod.get_rembg_session)
            assert f1.result() is f2.result()
        assert init_calls == 1

        # Verify /remove-bg and /quick-trace both succeed concurrently without blocking/crashing
        png_bytes = _make_opaque_white_bg_circle_png(size=80)

        def _offline_session() -> None:
            barrier.wait()
            raise RuntimeError("Offline concurrent test")

        monkeypatch.setattr(bg_mod, "get_rembg_session", _offline_session)

        with ThreadPoolExecutor(max_workers=2) as pool:
            def _call_bg():
                return client.post(
                    "/api/v1/image/remove-bg",
                    files={"file": ("bg.png", png_bytes, "image/png")},
                )

            def _call_trace():
                barrier.wait()
                return client.post(
                    "/api/v1/image/quick-trace",
                    files={"file": ("tr.png", png_bytes, "image/png")},
                    data={"colormode": "color", "filter_speckle": "4"},
                )

            r_bg = pool.submit(_call_bg)
            r_tr = pool.submit(_call_trace)
            assert r_bg.result().status_code == 200
            assert r_tr.result().status_code == 200
