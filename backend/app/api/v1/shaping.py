"""Boolean Shape Operations endpoint (Weld, Trim, Intersect, Simplify, Front/Back Minus, Boundary)."""

from fastapi import APIRouter, HTTPException, status

from app.schemas.shaping import ShapeBooleanRequest, ShapeBooleanResponse
from app.services.shaping import execute_boolean_operation

router = APIRouter(prefix="/shapes", tags=["shaping"])


@router.post("/boolean", response_model=ShapeBooleanResponse)
def post_boolean_shapes(payload: ShapeBooleanRequest) -> ShapeBooleanResponse:
    """Execute exact millimeter boolean shaping on 2+ selected closed vector shapes."""
    try:
        return execute_boolean_operation(
            operation=payload.operation,
            shapes=payload.shapes,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
