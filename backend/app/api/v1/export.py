"""Phase 4 export endpoints: layered PDF/SVG prepress export & Production Spec Sheet."""

from fastapi import APIRouter, HTTPException, Response, status

from app.schemas.export import PrepressExportRequest, ProductionSpecRequest
from app.services.exporter import (
    export_prepress_ai,
    export_prepress_dxf,
    export_prepress_pdf,
    export_prepress_svg,
    export_production_spec_json,
    export_production_spec_pdf,
    sanitize_filename,
)

router = APIRouter(prefix="/export", tags=["export"])


@router.post("/prepress")
def post_export_prepress(payload: PrepressExportRequest) -> Response:
    """Export print-ready layered PDF/AI (UV Print), DXF (Laser/Cutter), or layered SVG."""
    try:
        if payload.format == "svg":
            content = export_prepress_svg(payload)
            media_type = "image/svg+xml"
            filename = sanitize_filename(payload.filename, "svg")
        elif payload.format == "dxf":
            content = export_prepress_dxf(payload)
            media_type = "application/dxf"
            filename = sanitize_filename(payload.filename, "dxf")
        elif payload.format == "ai":
            content = export_prepress_ai(payload)
            media_type = "application/postscript"
            filename = sanitize_filename(payload.filename, "ai")
        else:
            content = export_prepress_pdf(payload)
            media_type = "application/pdf"
            filename = sanitize_filename(payload.filename, "pdf")
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    printable_count = (
        sum(1 for layer in payload.layers if layer.printable)
        if payload.layers
        else 6
    )

    return Response(
        content=content,
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Layer-Count": str(printable_count),
        },
    )


@router.post("/spec")
def post_export_production_spec(payload: ProductionSpecRequest) -> Response:
    """Export Production Spec Sheet as JSON or A4 PDF."""
    try:
        if payload.format == "json":
            content = export_production_spec_json(payload)
            media_type = "application/json"
            filename = sanitize_filename(f"{payload.job_name}-spec", "json")
        else:
            content = export_production_spec_pdf(payload)
            media_type = "application/pdf"
            filename = sanitize_filename(f"{payload.job_name}-spec", "pdf")
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    return Response(
        content=content,
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )
