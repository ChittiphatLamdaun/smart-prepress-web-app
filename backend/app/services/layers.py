"""Auto-layering schema and item routing service."""

from app.core.constants import STANDARD_LAYERS_DATA
from app.schemas.prepress import ItemKind, LayerId, LayerSpec

ITEM_KIND_TO_LAYER_ID: dict[ItemKind, LayerId] = {
    "registration_mark": "registration_mark",
    "die_cut_path": "die_cut",
    "kiss_cut_path": "kiss_cut",
    "crease_path": "crease",
    "raster_artwork": "print_artwork",
    "vector_artwork": "print_artwork",
    "white_ink_mask": "white_ink_mask",
}


def get_standard_layers() -> list[LayerSpec]:
    """Return the 6 standard layers ordered top-to-bottom (z_index 1..6)."""
    layers = [LayerSpec(**data) for data in STANDARD_LAYERS_DATA]
    return sorted(layers, key=lambda layer: layer.z_index)


def get_konva_render_order_layers() -> list[LayerSpec]:
    """Return the 6 standard layers ordered bottom-to-top for rendering (z_index 6..1)."""
    return sorted(get_standard_layers(), key=lambda layer: layer.z_index, reverse=True)


def route_item_to_layer(item_kind: ItemKind) -> LayerSpec:
    """Automatically resolve the designated standard layer for a given item kind."""
    if item_kind not in ITEM_KIND_TO_LAYER_ID:
        raise ValueError(f"Unsupported item kind: {item_kind}")

    target_layer_id = ITEM_KIND_TO_LAYER_ID[item_kind]
    for layer in get_standard_layers():
        if layer.id == target_layer_id:
            return layer

    raise ValueError(f"Standard layer not found for id: {target_layer_id}")
