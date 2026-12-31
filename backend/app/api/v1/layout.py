"""Phase 3 layout endpoints: Auto Duplicate & Smart Polygon Nesting."""

from fastapi import APIRouter, HTTPException, status

from app.schemas.layout import DuplicateLayoutRequest, DuplicateLayoutResponse
from app.services.nester import compute_duplicate_layout

router = APIRouter(prefix="/layout", tags=["layout"])


@router.post("/duplicate", response_model=DuplicateLayoutResponse)
def post_duplicate_layout(payload: DuplicateLayoutRequest) -> DuplicateLayoutResponse:
    """Duplicate an item into a grid or polygon-nested layout inside the sheet safe zone."""
    try:
        return compute_duplicate_layout(payload)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
