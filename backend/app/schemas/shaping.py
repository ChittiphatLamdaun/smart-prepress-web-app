"""Strict Pydantic v2 schemas for CorelDRAW-style Boolean Shape Operations."""

from typing import Literal

from pydantic import BaseModel, Field

BooleanShapeOp = Literal[
    "weld",
    "trim",
    "intersect",
    "simplify",
    "front_minus_back",
    "back_minus_front",
    "create_boundary",
]


class ShapeBooleanInput(BaseModel):
    """A single closed vector shape serialized in world millimeter coordinates."""

    id: str
    svg_path_mm: str = Field(..., min_length=1)


class ShapeBooleanRequest(BaseModel):
    """Request payload for POST /api/v1/shapes/boolean.

    `shapes` must be ordered back-to-front: index 0 is backmost, index -1 is frontmost.
    """

    operation: BooleanShapeOp
    shapes: list[ShapeBooleanInput] = Field(..., min_length=2, max_length=200)


class ShapeBooleanResultItem(BaseModel):
    """Normalized resulting shape in local millimeter coordinates (origin 0,0)."""

    source_id: str | None = None
    svg_path_local_mm: str
    x_mm: float
    y_mm: float
    width_mm: float = Field(..., gt=0)
    height_mm: float = Field(..., gt=0)
    outline_only: bool = False


class ShapeBooleanResponse(BaseModel):
    """Response payload instructing the frontend which shapes to remove and insert."""

    operation: BooleanShapeOp
    remove_source_ids: list[str]
    created_shapes: list[ShapeBooleanResultItem]
