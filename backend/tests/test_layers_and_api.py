"""Unit tests for the 6-layer auto-layering system and FastAPI v1 endpoints."""

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.layers import (
    get_konva_render_order_layers,
    get_standard_layers,
    route_item_to_layer,
)

client = TestClient(app)


class TestAutoLayeringService:
    """Validate strict 6-layer Z-index ordering and automatic item routing."""

    def test_standard_layers_strict_top_to_bottom_order(self) -> None:
        layers = get_standard_layers()
        assert [layer.id for layer in layers] == [
            "registration_mark",
            "die_cut",
            "kiss_cut",
            "crease",
            "print_artwork",
            "white_ink_mask",
        ]
        assert [layer.z_index for layer in layers] == [1, 2, 3, 4, 5, 6]

        by_id = {layer.id: layer for layer in layers}
        assert by_id["die_cut"].color == "#FF00FF"
        assert by_id["die_cut"].spot_color_name == "CutContour"
        assert by_id["kiss_cut"].color == "#00FFFF"
        assert by_id["crease"].dashed is True
        assert by_id["white_ink_mask"].choke_mm == pytest.approx(-0.2)

    def test_konva_render_order_is_bottom_to_top(self) -> None:
        render_order = get_konva_render_order_layers()
        assert render_order[0].id == "white_ink_mask"
        assert render_order[-1].id == "registration_mark"

    @pytest.mark.parametrize(
        ("item_kind", "expected_layer_id"),
        [
            ("registration_mark", "registration_mark"),
            ("die_cut_path", "die_cut"),
            ("kiss_cut_path", "kiss_cut"),
            ("crease_path", "crease"),
            ("raster_artwork", "print_artwork"),
            ("vector_artwork", "print_artwork"),
            ("white_ink_mask", "white_ink_mask"),
        ],
    )
    def test_route_item_to_layer(self, item_kind: str, expected_layer_id: str) -> None:
        layer = route_item_to_layer(item_kind)  # type: ignore[arg-type]
        assert layer.id == expected_layer_id


class TestPrepressApiEndpoints:
    """Smoke and contract tests for Phase 1 FastAPI routes."""

    def test_root_endpoint(self) -> None:
        response = client.get("/")
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "ok"
        assert data["docs"] == "/docs"

    def test_health_endpoint(self) -> None:
        response = client.get("/api/v1/health")
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "ok"
        assert "desktop_mode" in data
        assert isinstance(data["ai_bg_model_ready"], bool)

    def test_desktop_static_serving_when_env_configured(
        self, tmp_path, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        from app.main import create_app

        (tmp_path / "index.html").write_text("<html><body>Desktop Ready</body></html>", encoding="utf-8")
        (tmp_path / "hello.txt").write_text("static-ok", encoding="utf-8")
        monkeypatch.setenv("SMART_PREPRESS_STATIC_DIR", str(tmp_path))
        monkeypatch.setenv("SMART_PREPRESS_DESKTOP", "1")

        desktop_client = TestClient(create_app())
        r_index = desktop_client.get("/")
        assert r_index.status_code == 200
        assert "Desktop Ready" in r_index.text

        r_file = desktop_client.get("/hello.txt")
        assert r_file.status_code == 200
        assert r_file.text == "static-ok"

        r_health = desktop_client.get("/api/v1/health")
        assert r_health.status_code == 200
        assert r_health.json()["desktop_mode"] is True

    def test_presets_endpoint_and_cors_header(self) -> None:
        response = client.get(
            "/api/v1/prepress/presets",
            headers={"Origin": "http://localhost:3000"},
        )
        assert response.status_code == 200
        assert response.headers.get("access-control-allow-origin") == "http://localhost:3000"

        data = response.json()
        assert data["default_paper_preset"] == "A0"
        assert data["paper_sizes_mm"]["A0"]["width_mm"] == 841.0
        assert data["paper_sizes_mm"]["A0"]["height_mm"] == 1189.0
        assert data["paper_sizes_mm"]["A5"]["width_mm"] == 148.0
        assert data["paper_sizes_mm"]["A5"]["height_mm"] == 210.0
        assert data["default_mark_diameter_mm"] == 6.0
        assert data["default_mark_inset_mm"] == 5.0
        assert len(data["layers"]) == 6

    def test_calculate_marks_endpoint_a0_default(self) -> None:
        response = client.post(
            "/api/v1/prepress/calculate-marks",
            json={"preset": "A0", "diameter_mm": 6.0, "inset_mm": 5.0},
        )
        assert response.status_code == 200
        data = response.json()
        assert data["center_offset_mm"] == 8.0
        assert data["marks"][0]["cx_mm"] == 8.0
        assert data["marks"][0]["cy_mm"] == 8.0
        assert data["marks"][3]["cx_mm"] == 833.0
        assert data["marks"][3]["cy_mm"] == 1181.0

    def test_calculate_marks_endpoint_a5_and_custom(self) -> None:
        resp_a5 = client.post(
            "/api/v1/prepress/calculate-marks",
            json={"preset": "A5", "diameter_mm": 6.0, "inset_mm": 5.0},
        )
        assert resp_a5.status_code == 200
        a5_data = resp_a5.json()
        assert a5_data["marks"][3]["cx_mm"] == 140.0
        assert a5_data["marks"][3]["cy_mm"] == 202.0

        resp_custom = client.post(
            "/api/v1/prepress/calculate-marks",
            json={
                "preset": "Custom",
                "width_mm": 320.0,
                "height_mm": 450.0,
                "diameter_mm": 6.0,
                "inset_mm": 5.0,
            },
        )
        assert resp_custom.status_code == 200
        c_data = resp_custom.json()
        assert c_data["marks"][3]["cx_mm"] == 312.0
        assert c_data["marks"][3]["cy_mm"] == 442.0

    def test_calculate_marks_endpoint_rejects_too_small_custom_sheet(self) -> None:
        response = client.post(
            "/api/v1/prepress/calculate-marks",
            json={
                "preset": "Custom",
                "width_mm": 15.0,
                "height_mm": 15.0,
                "diameter_mm": 6.0,
                "inset_mm": 5.0,
            },
        )
        assert response.status_code == 400

    def test_route_layer_endpoint(self) -> None:
        response = client.post(
            "/api/v1/prepress/route-layer",
            json={"item_kind": "raster_artwork"},
        )
        assert response.status_code == 200
        assert response.json()["layer"]["id"] == "print_artwork"
