"""Health check and GitHub Releases update-checker endpoints."""

from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request

from fastapi import APIRouter

from app.core.config import settings
from app.services.bg_remover import is_ai_bg_model_cached

router = APIRouter(tags=["health"])


def _parse_semver(version: str) -> tuple[int, ...]:
    """Parse a version tag like 'v1.2.3' or '1.2.3-beta.1' into a comparable numeric tuple."""
    cleaned = version.strip().lstrip("vV")
    core = cleaned.split("-", 1)[0].split("+", 1)[0]
    parts = [int(m) for m in re.findall(r"\d+", core)]
    while len(parts) < 3:
        parts.append(0)
    return tuple(parts[:3])


def _fetch_latest_github_release(repo: str, timeout_s: float = 5.0) -> dict:
    """Fetch the latest GitHub Release JSON for the configured repository."""
    url = f"https://api.github.com/repos/{repo}/releases/latest"
    req = urllib.request.Request(
        url,
        headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": f"SmartPrepress/{settings.APP_VERSION}",
        },
        method="GET",
    )
    with urllib.request.urlopen(req, timeout=timeout_s) as resp:
        return json.loads(resp.read().decode("utf-8"))


@router.get("/health")
def health_check() -> dict[str, str | bool]:
    """Service readiness & desktop offline-capability check."""
    return {
        "status": "ok",
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "desktop_mode": os.environ.get("SMART_PREPRESS_DESKTOP") == "1",
        "ai_bg_model_ready": is_ai_bg_model_cached(),
    }


@router.get("/update/check")
def check_for_updates() -> dict[str, object]:
    """Check GitHub Releases for a newer Smart Prepress Desktop version (offline-safe)."""
    current = settings.APP_VERSION
    repo = settings.GITHUB_REPO
    fallback_release_url = f"https://github.com/{repo}/releases"

    try:
        release = _fetch_latest_github_release(repo)
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            return {
                "current_version": current,
                "latest_version": current,
                "update_available": False,
                "download_url": None,
                "release_url": fallback_release_url,
                "release_notes": "",
                "checked_online": True,
                "message": "ยังไม่มีเวอร์ชันใหม่ที่เผยแพร่บน GitHub Releases",
            }
        return {
            "current_version": current,
            "latest_version": None,
            "update_available": False,
            "download_url": None,
            "release_url": fallback_release_url,
            "release_notes": "",
            "checked_online": False,
            "message": f"ไม่สามารถตรวจสอบอัปเดตได้ในขณะนี้ (HTTP {exc.code})",
        }
    except (urllib.error.URLError, TimeoutError, OSError, ValueError):
        return {
            "current_version": current,
            "latest_version": None,
            "update_available": False,
            "download_url": None,
            "release_url": fallback_release_url,
            "release_notes": "",
            "checked_online": False,
            "message": "ไม่สามารถเชื่อมต่ออินเทอร์เน็ตเพื่อตรวจสอบอัปเดตได้",
        }

    tag_name = str(release.get("tag_name") or "").strip()
    latest = tag_name.lstrip("vV") or current
    release_url = str(release.get("html_url") or fallback_release_url)
    release_notes = str(release.get("body") or "").strip()

    download_url: str | None = None
    assets = release.get("assets") or []
    for asset in assets:
        if not isinstance(asset, dict):
            continue
        name = str(asset.get("name") or "").lower()
        browser_url = str(asset.get("browser_download_url") or "").strip()
        if name.endswith(".exe") and "setup" in name and browser_url.startswith("https://"):
            download_url = browser_url
            break
    if download_url is None:
        for asset in assets:
            if not isinstance(asset, dict):
                continue
            name = str(asset.get("name") or "").lower()
            browser_url = str(asset.get("browser_download_url") or "").strip()
            if name.endswith(".exe") and browser_url.startswith("https://"):
                download_url = browser_url
                break

    update_available = _parse_semver(latest) > _parse_semver(current)
    message = (
        f"พบเวอร์ชันใหม่ v{latest} พร้อมให้อัปเดตแล้ว"
        if update_available
        else f"คุณกำลังใช้งานเวอร์ชันล่าสุดแล้ว (v{current})"
    )

    return {
        "current_version": current,
        "latest_version": latest,
        "update_available": update_available,
        "download_url": download_url,
        "release_url": release_url,
        "release_notes": release_notes,
        "checked_online": True,
        "message": message,
    }
