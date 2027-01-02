"""Unit tests for Phase 4 layered PDF/SVG prepress export and Production Spec Sheet."""

from __future__ import annotations

import base64
import json
import re
import xml.etree.ElementTree as ET
from io import BytesIO

import pymupdf as fitz
import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.main import app
from app.schemas.export import (
    ExportArtworkItem,
    ExportLayerState,
    ExportVectorItem,
    PrepressExportRequest,
    ProductionSpecRequest,
)
from app.schemas.prepress import PaperSpec
from app.services.exporter import (
    MM_TO_PT,
    export_prepress_ai,
    export_prepress_dxf,
    export_prepress_pdf,
    export_prepress_svg,
    export_production_spec_json,
    export_production_spec_pdf,
)

client = TestClient(app)


def _sample_png_data_url(width: int = 80, height: int = 80) -> str:
    arr = np.full((height, width, 4), [40, 140, 220, 255], dtype=np.uint8)
    buf = BytesIO()
    Image.fromarray(arr, mode="RGBA").save(buf, format="PNG")
    return f"data:image/png;base64,{base64.b64encode(buf.getvalue()).decode('ascii')}"


def _build_export_request(
    fmt: str = "pdf",
    preset: str = "A0",
    width_mm: float = 841.0,
    height_mm: float = 1189.0,
    rotation_deg: float = 0.0,
) -> PrepressExportRequest:
    png_url = _sample_png_data_url()
    return PrepressExportRequest(
        filename=f"test-{preset.lower()}",
        format=fmt,  # type: ignore[arg-type]
        paper=PaperSpec(preset=preset, width_mm=width_mm, height_mm=height_mm),  # type: ignore[arg-type]
        artwork_items=[
            ExportArtworkItem(
                id="art_1",
                name="keychain.png",
                data_url=png_url,
                x_mm=100.0,
                y_mm=120.0,
                width_mm=50.0,
                height_mm=50.0,
                rotation_deg=rotation_deg,
            )
        ],
        vector_items=[
            ExportVectorItem(
                id="vec_die",
                layer_id="die_cut",
                name="die_cut_1",
                svg_path_data="M -2 -2 L 52 -2 L 52 52 L -2 52 Z",
                x_mm=100.0,
                y_mm=120.0,
                rotation_deg=rotation_deg,
            ),
            ExportVectorItem(
                id="vec_white",
                layer_id="white_ink_mask",
                name="white_1",
                svg_path_data="M 0.2 0.2 L 49.8 0.2 L 49.8 49.8 L 0.2 49.8 Z",
                x_mm=100.0,
                y_mm=120.0,
                rotation_deg=rotation_deg,
            ),
        ],
    )


class TestLayeredSvgExport:
    """Validate 1:1 millimeter SVG export with 6 standard layers."""

    def test_a0_svg_contains_6_layers_and_4_registration_marks(self) -> None:
        svg_bytes = export_prepress_svg(_build_export_request(fmt="svg", preset="A0"))
        root = ET.fromstring(svg_bytes)
        ns = {"svg": "http://www.w3.org/2000/svg"}

        assert root.attrib["width"] == "841.000mm"
        assert root.attrib["height"] == "1189.000mm"
        assert root.attrib["viewBox"] == "0 0 841.000 1189.000"

        groups = root.findall("svg:g", ns)
        assert [g.attrib["id"] for g in groups] == [
            "white_ink_mask",
            "print_artwork",
            "crease",
            "kiss_cut",
            "die_cut",
            "registration_mark",
        ]

        mark_group = root.find("svg:g[@id='registration_mark']", ns)
        assert mark_group is not None
        circles = mark_group.findall("svg:circle", ns)
        assert len(circles) == 4
        coords = [(float(c.attrib["cx"]), float(c.attrib["cy"]), float(c.attrib["r"])) for c in circles]
        assert coords == [
            (8.0, 8.0, 3.0),
            (833.0, 8.0, 3.0),
            (8.0, 1181.0, 3.0),
            (833.0, 1181.0, 3.0),
        ]

        die_group = root.find("svg:g[@id='die_cut']", ns)
        assert die_group is not None
        assert die_group.attrib["data-spot-color"] == "CutContour"
        die_path = die_group.find("svg:path", ns)
        assert die_path is not None
        assert die_path.attrib["stroke"] == "#FF00FF"

        art_group = root.find("svg:g[@id='print_artwork']", ns)
        assert art_group is not None
        assert art_group.find("svg:image", ns) is not None


class TestLayeredPdfExport:
    """Validate PyMuPDF OCG layered PDF generation and exact millimeter page sizes."""

    @pytest.mark.parametrize(
        ("preset", "width_mm", "height_mm", "rotation_deg"),
        [
            ("A0", 841.0, 1189.0, 0.0),
            ("A5", 148.0, 210.0, 90.0),
            ("Custom", 320.0, 450.0, 45.0),
        ],
    )
    def test_pdf_dimensions_ocg_layers_and_rotated_artwork(
        self, preset: str, width_mm: float, height_mm: float, rotation_deg: float
    ) -> None:
        pdf_bytes = export_prepress_pdf(
            _build_export_request(
                fmt="pdf",
                preset=preset,
                width_mm=width_mm,
                height_mm=height_mm,
                rotation_deg=rotation_deg,
            )
        )
        assert pdf_bytes.startswith(b"%PDF-")

        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
        try:
            page = doc[0]
            assert page.rect.width == pytest.approx(width_mm * MM_TO_PT, abs=0.2)
            assert page.rect.height == pytest.approx(height_mm * MM_TO_PT, abs=0.2)

            ocgs = doc.get_ocgs()
            ocg_names = {info["name"] for info in ocgs.values()}
            assert ocg_names == {
                "registration_mark",
                "die_cut",
                "kiss_cut",
                "crease",
                "print_artwork",
                "white_ink_mask",
            }
            assert len(page.get_images()) == 1
            assert len(page.get_drawings()) >= 3
        finally:
            doc.close()


class TestProductionSpecExport:
    """Validate JSON and A4 PDF Production Spec Sheet exports."""

    def test_spec_json_calculates_sheets_needed(self) -> None:
        req = ProductionSpecRequest(
            job_name="Acrylic Keychain Run",
            product_type="Keychain",
            material="Clear Acrylic",
            material_thickness_mm=3.0,
            quantity=250,
            items_per_sheet=100,
            paper=PaperSpec(preset="A0", width_mm=841.0, height_mm=1189.0),
            format="json",
        )
        data = json.loads(export_production_spec_json(req).decode("utf-8"))
        assert data["sheets_needed"] == 3
        assert data["product_type"] == "Keychain"
        assert data["material_thickness_mm"] == 3.0
        assert data["paper"]["preset"] == "A0"

    def test_spec_pdf_renders_key_fields_and_thai_notes(self) -> None:
        req = ProductionSpecRequest(
            job_name="พวงกุญแจอะคริลิกใส Batch 1",
            customer_name="Maker Studio",
            product_type="Keychain",
            material="Clear Acrylic",
            material_thickness_mm=3.0,
            quantity=250,
            items_per_sheet=100,
            notes="พิมพ์หมึกขาวรองพื้น Choke -0.2 mm พร้อมลอกฟิล์ม",
            paper=PaperSpec(preset="A0", width_mm=841.0, height_mm=1189.0),
            format="pdf",
        )
        pdf_bytes = export_production_spec_pdf(req)
        assert pdf_bytes.startswith(b"%PDF-")

        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
        try:
            text = re.sub(
                r"[\xad\u2010-\u2015\u2212]",
                "-",
                doc[0].get_text().replace("\xa0", " "),
            )
            assert "พวงกุญแจอะคริลิกใส Batch 1" in text
            assert "Keychain" in text
            assert "3.0 mm" in text
            assert "250" in text
            assert "A0" in text
            assert "Choke -0.2 mm" in text
        finally:
            doc.close()


class TestExportApiEndpoints:
    """Contract tests for /api/v1/export/* routes."""

    def test_prepress_export_endpoint_pdf_and_svg(self) -> None:
        for fmt, expected_ctype in (("pdf", "application/pdf"), ("svg", "image/svg+xml")):
            resp = client.post(
                "/api/v1/export/prepress",
                json=_build_export_request(fmt=fmt).model_dump(),
            )
            assert resp.status_code == 200
            assert expected_ctype in resp.headers["content-type"]
            assert resp.headers["x-layer-count"] == "6"
            assert "attachment;" in resp.headers["content-disposition"]

    def test_spec_export_endpoint_json_and_pdf(self) -> None:
        base_payload = ProductionSpecRequest(
            job_name="Sticker Pack",
            product_type="Sticker",
            material="PP Matte",
            material_thickness_mm=2.0,
            quantity=500,
            items_per_sheet=120,
            paper=PaperSpec(preset="A3", width_mm=297.0, height_mm=420.0),
        ).model_dump()

        for fmt, expected_ctype in (("json", "application/json"), ("pdf", "application/pdf")):
            resp = client.post("/api/v1/export/spec", json={**base_payload, "format": fmt})
            assert resp.status_code == 200
            assert expected_ctype in resp.headers["content-type"]
            assert "attachment;" in resp.headers["content-disposition"]

    def test_uv_print_pdf_and_ai_contain_only_mark_artwork_and_white_ink(self) -> None:
        uv_layers = [
            ExportLayerState(id="registration_mark", printable=True),
            ExportLayerState(id="die_cut", printable=False),
            ExportLayerState(id="kiss_cut", printable=False),
            ExportLayerState(id="crease", printable=False),
            ExportLayerState(id="print_artwork", printable=True),
            ExportLayerState(id="white_ink_mask", printable=True),
        ]

        # PDF still uses OCG layers
        pdf_req = _build_export_request(fmt="pdf").model_copy(update={"layers": uv_layers})
        pdf_raw = export_prepress_pdf(pdf_req)
        assert pdf_raw.startswith(b"%PDF-")
        doc = fitz.open(stream=pdf_raw, filetype="pdf")
        try:
            ocg_names = {info["name"] for info in doc.get_ocgs().values()}
            assert ocg_names == {"registration_mark", "print_artwork", "white_ink_mask"}
            assert "die_cut" not in ocg_names
        finally:
            doc.close()

        resp_pdf = client.post("/api/v1/export/prepress", json=pdf_req.model_dump())
        assert resp_pdf.status_code == 200
        assert "application/pdf" in resp_pdf.headers["content-type"]
        assert resp_pdf.headers["x-layer-count"] == "3"
        assert '.pdf"' in resp_pdf.headers["content-disposition"]

        # .AI uses native Adobe Illustrator 8.0 Top-Level Layers, CMYK & Spot Colors
        ai_req = _build_export_request(fmt="ai").model_copy(update={"layers": uv_layers})
        ai_raw = export_prepress_ai(ai_req)
        ai_text = ai_raw.decode("ascii")

        assert ai_text.startswith("%!PS-Adobe-3.0\n")
        assert "%%Creator: Adobe Illustrator(R) 8.0" in ai_text
        assert "%AI5_FileFormat 4.0" in ai_text
        assert "%%DocumentProcessColors: Cyan Magenta Yellow Black" in ai_text
        assert "%%DocumentCustomColors: (RDG_WHITE)" in ai_text
        assert "%%CMYKCustomColor: 0 0 0 0.2 (RDG_WHITE)" in ai_text
        assert ai_text.count("%AI5_BeginLayer") == 3
        assert ai_text.count("%AI5_EndLayer") == 3
        assert "(registration_mark) Ln" in ai_text
        assert "(print_artwork) Ln" in ai_text
        assert "(white_ink_mask) Ln" in ai_text
        assert "(die_cut) Ln" not in ai_text
        assert "%AI5_BeginRaster" in ai_text
        assert "%AI5_EndRaster" in ai_text

        # Verify exact DSC %%BeginData byte count matches payload up to %%EndData
        marker = "%%BeginData: "
        start_idx = ai_text.index(marker)
        line_end = ai_text.index("\n", start_idx)
        declared_bytes = int(ai_text[start_idx + len(marker) : line_end].strip())
        data_start = line_end + 1
        data_end = ai_text.index("%%EndData", data_start)
        actual_payload = ai_text[data_start:data_end]
        assert actual_payload.startswith("XI\n%")
        assert len(actual_payload.encode("ascii")) == declared_bytes

        resp_ai = client.post("/api/v1/export/prepress", json=ai_req.model_dump())
        assert resp_ai.status_code == 200
        assert "application/postscript" in resp_ai.headers["content-type"]
        assert resp_ai.headers["x-layer-count"] == "3"
        assert '.ai"' in resp_ai.headers["content-disposition"]

    def test_ai_4_layers_with_die_cut_spot_color_and_transparent_clip_group(self) -> None:
        # Build PNG with transparent border AND inner hole so AI exporter emits a compound clipping mask
        arr = np.zeros((60, 60, 4), dtype=np.uint8)
        arr[10:50, 10:50] = [20, 160, 230, 255]
        arr[22:38, 22:38] = [0, 0, 0, 0]
        buf = BytesIO()
        Image.fromarray(arr, mode="RGBA").save(buf, format="PNG")
        cutout_url = f"data:image/png;base64,{base64.b64encode(buf.getvalue()).decode('ascii')}"

        four_layers = [
            ExportLayerState(id="registration_mark", printable=True),
            ExportLayerState(id="die_cut", printable=True),
            ExportLayerState(id="kiss_cut", printable=False),
            ExportLayerState(id="crease", printable=False),
            ExportLayerState(id="print_artwork", printable=True),
            ExportLayerState(id="white_ink_mask", printable=True),
        ]
        req = _build_export_request(fmt="ai", preset="A4", width_mm=210.0, height_mm=297.0).model_copy(
            update={
                "layers": four_layers,
                "artwork_items": [
                    ExportArtworkItem(
                        id="art_cutout",
                        name="camera.png",
                        data_url=cutout_url,
                        x_mm=50.0,
                        y_mm=80.0,
                        width_mm=60.0,
                        height_mm=60.0,
                    )
                ],
            }
        )
        ai_text = export_prepress_ai(req).decode("ascii")

        assert ai_text.count("%AI5_BeginLayer") == 4
        assert "(registration_mark) Ln" in ai_text
        assert "(die_cut) Ln" in ai_text
        assert "(print_artwork) Ln" in ai_text
        assert "(white_ink_mask) Ln" in ai_text
        assert "(CutContour)" in ai_text
        assert "(RDG_WHITE)" in ai_text
        assert "0 1 0 0 (CutContour) 0 X" in ai_text
        assert "W n" in ai_text
        assert "\n*u\n" in ai_text
        assert "\n*U\n" in ai_text
        assert "*U\nW n" not in ai_text
        assert "W n\n*U" in ai_text
        assert "\nh\n" not in ai_text

    def test_laser_cut_dxf_exports_upright_mm_marks_and_cut_polylines(self) -> None:
        cut_layers = [
            ExportLayerState(id="registration_mark", printable=True),
            ExportLayerState(id="die_cut", printable=True),
            ExportLayerState(id="kiss_cut", printable=True),
            ExportLayerState(id="crease", printable=True),
            ExportLayerState(id="print_artwork", printable=False),
            ExportLayerState(id="white_ink_mask", printable=False),
        ]
        req = _build_export_request(
            fmt="dxf", preset="A0", width_mm=841.0, height_mm=1189.0
        ).model_copy(update={"layers": cut_layers})
        dxf_bytes = export_prepress_dxf(req)
        dxf_text = dxf_bytes.decode("utf-8")

        assert "AC1009" in dxf_text
        assert "$INSUNITS\n70\n4" in dxf_text
        assert "0\nLAYER\n2\nregistration_mark" in dxf_text
        assert "0\nLAYER\n2\ndie_cut" in dxf_text
        assert "0\nLAYER\n2\nprint_artwork" not in dxf_text
        assert "0\nLAYER\n2\nwhite_ink_mask" not in dxf_text

        # 4 registration marks as CIRCLE entities with upright CAD Y-axis (1189 - 8 = 1181.0)
        assert dxf_text.count("0\nCIRCLE\n") == 4
        assert "10\n8.000\n20\n1181.000\n30\n0.000\n40\n3.000" in dxf_text
        assert "10\n833.000\n20\n8.000\n30\n0.000\n40\n3.000" in dxf_text

        # Die-cut square emitted as closed POLYLINE (70=1) with 4 deduplicated VERTEX records
        assert "0\nPOLYLINE\n8\ndie_cut\n62\n6\n66\n1\n70\n1" in dxf_text
        assert dxf_text.count("0\nVERTEX\n") == 4
        assert "0\nSEQEND\n8\ndie_cut" in dxf_text

        # HTTP endpoint contract
        resp = client.post("/api/v1/export/prepress", json=req.model_dump())
        assert resp.status_code == 200
        assert "application/dxf" in resp.headers["content-type"]
        assert resp.headers["x-layer-count"] == "4"
        assert '.dxf"' in resp.headers["content-disposition"]
