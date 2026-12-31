"""Domain constants: paper sizes (mm), Auto Mark defaults, and 6-layer schema."""

from typing import Literal

PaperPresetKey = Literal["A0", "A1", "A2", "A3", "A4", "A5"]
LayerIdKey = Literal[
    "registration_mark",
    "die_cut",
    "kiss_cut",
    "crease",
    "print_artwork",
    "white_ink_mask",
]

DEFAULT_PAPER_PRESET: PaperPresetKey = "A0"

# Standard paper dimensions stored strictly in millimeters (width_mm, height_mm)
PAPER_SIZES_MM: dict[PaperPresetKey, tuple[float, float]] = {
    "A0": (841.0, 1189.0),
    "A1": (594.0, 841.0),
    "A2": (420.0, 594.0),
    "A3": (297.0, 420.0),
    "A4": (210.0, 297.0),
    "A5": (148.0, 210.0),
}

# Registration mark defaults: 6mm black circle, 5mm inset from paper edge to outer circle edge
DEFAULT_MARK_DIAMETER_MM: float = 6.0
DEFAULT_MARK_INSET_MM: float = 5.0
DEFAULT_MARK_COLOR: str = "#000000"

# White ink underbase inward offset default
DEFAULT_WHITE_CHOKE_MM: float = -0.2

# Strict Z-index order: Top (1) to Bottom (6)
STANDARD_LAYERS_DATA: list[dict[str, object]] = [
    {
        "id": "registration_mark",
        "name": "Registration Marks",
        "thai_description": "จุดมาร์ก 4 มุม (6 มม. ระยะร่น 5 มม.)",
        "z_index": 1,
        "color": "#000000",
        "spot_color_name": "Registration",
        "overprint_stroke": False,
        "dashed": False,
        "choke_mm": None,
        "visible": True,
        "locked": True,
    },
    {
        "id": "die_cut",
        "name": "Die-Cut",
        "thai_description": "เส้นตัดทะลุ",
        "z_index": 2,
        "color": "#FF00FF",
        "spot_color_name": "CutContour",
        "overprint_stroke": True,
        "dashed": False,
        "choke_mm": None,
        "visible": True,
        "locked": False,
    },
    {
        "id": "kiss_cut",
        "name": "Kiss-Cut",
        "thai_description": "เส้นตัดครึ่งแผ่น (สติกเกอร์)",
        "z_index": 3,
        "color": "#00FFFF",
        "spot_color_name": "KissCut",
        "overprint_stroke": True,
        "dashed": False,
        "choke_mm": None,
        "visible": True,
        "locked": False,
    },
    {
        "id": "crease",
        "name": "Crease",
        "thai_description": "เส้นพับ / เส้นกรีด (เส้นประ)",
        "z_index": 4,
        "color": "#00FF00",
        "spot_color_name": "Crease",
        "overprint_stroke": True,
        "dashed": True,
        "choke_mm": None,
        "visible": True,
        "locked": False,
    },
    {
        "id": "print_artwork",
        "name": "Print Artwork",
        "thai_description": "ภาพพิมพ์หลัก (PNG / JPEG / Vector)",
        "z_index": 5,
        "color": "#3B82F6",
        "spot_color_name": "CMYK",
        "overprint_stroke": False,
        "dashed": False,
        "choke_mm": None,
        "visible": True,
        "locked": False,
    },
    {
        "id": "white_ink_mask",
        "name": "White Ink Mask",
        "thai_description": "หมึกขาวรองพื้น (Choke -0.2 มม.)",
        "z_index": 6,
        "color": "#94A3B8",
        "spot_color_name": "RDG_WHITE",
        "overprint_stroke": False,
        "dashed": False,
        "choke_mm": DEFAULT_WHITE_CHOKE_MM,
        "visible": True,
        "locked": False,
    },
]
