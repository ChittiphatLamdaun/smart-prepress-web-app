"""FastAPI entrypoint for Smart Prepress Backend (and embedded Desktop server)."""

import os
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.api.v1.router import api_v1_router
from app.core.config import settings

_RESERVED_PREFIXES = ("api/", "docs", "openapi.json", "redoc")


def create_app() -> FastAPI:
    """Create and configure the FastAPI application instance."""
    application = FastAPI(
        title=settings.APP_NAME,
        version=settings.APP_VERSION,
        description="Smart Prepress Web & Desktop Studio API",
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    application.include_router(api_v1_router, prefix=settings.API_V1_PREFIX)

    static_dir_env = os.environ.get("SMART_PREPRESS_STATIC_DIR", "").strip()
    static_root = Path(static_dir_env).resolve() if static_dir_env else None
    index_file = static_root / "index.html" if static_root else None

    if static_root is not None and index_file is not None and index_file.is_file():
        next_assets = static_root / "_next"
        if next_assets.is_dir():
            application.mount("/_next", StaticFiles(directory=str(next_assets)), name="next_assets")

        @application.get("/", include_in_schema=False)
        def desktop_index() -> FileResponse:
            return FileResponse(str(index_file))

        @application.get("/{file_path:path}", include_in_schema=False)
        def desktop_static(file_path: str) -> FileResponse:
            if file_path.startswith(_RESERVED_PREFIXES):
                raise HTTPException(status_code=404, detail="Not found")
            candidate = (static_root / file_path).resolve()
            try:
                candidate.relative_to(static_root)
            except ValueError as exc:
                raise HTTPException(status_code=403, detail="Forbidden") from exc
            if candidate.is_file():
                return FileResponse(str(candidate))
            return FileResponse(str(index_file))
    else:

        @application.get("/", tags=["root"])
        def root() -> dict[str, str]:
            return {
                "service": settings.APP_NAME,
                "version": settings.APP_VERSION,
                "status": "ok",
                "docs": "/docs",
                "health": f"{settings.API_V1_PREFIX}/health",
                "frontend": "http://localhost:3000",
            }

    return application


app = create_app()
