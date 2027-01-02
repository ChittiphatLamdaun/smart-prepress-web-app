"""Unit tests for desktop/sync_version.py CI/CD version resolution helper."""

from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

_SYNC_SCRIPT = Path(__file__).resolve().parents[2] / "desktop" / "sync_version.py"
_SPEC = importlib.util.spec_from_file_location("sync_version", _SYNC_SCRIPT)
assert _SPEC is not None and _SPEC.loader is not None
sync_version = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(sync_version)


def test_read_config_version_reads_repo_default() -> None:
    from app.core.config import settings

    assert sync_version.read_config_version() == settings.APP_VERSION


@pytest.mark.parametrize(
    ("base_version", "existing_tags", "expected"),
    [
        ("1.1.0", [], "1.1.0"),
        ("1.1.0", ["v1.1.0"], "1.1.1"),
        ("1.1.0", ["v1.1.0", "v1.1.1", "v1.1.2", "v1.1.3"], "1.1.4"),
        ("1.2.0", ["v1.1.0", "v1.1.1", "v1.1.2"], "1.2.0"),
        ("1.1.0", ["v1.1.0-dev.5"], "1.1.0"),
    ],
)
def test_resolve_main_version(base_version: str, existing_tags: list[str], expected: str) -> None:
    assert sync_version.resolve_main_version(base_version, existing_tags) == expected


def test_resolve_dev_version() -> None:
    assert sync_version.resolve_dev_version("1.1.0", 42) == "1.1.0-dev.42"
    with pytest.raises(ValueError):
        sync_version.resolve_dev_version("1.1.0", -1)


def test_apply_version_to_files_updates_both_targets(tmp_path: Path) -> None:
    cfg = tmp_path / "config.py"
    inst = tmp_path / "installer_gui.py"

    cfg.write_text('class Settings:\n    APP_VERSION: str = "1.1.0"\n', encoding="utf-8")
    inst.write_text('APP_NAME = "Smart Prepress Studio"\nVERSION_TEXT = "1.1.0"\n', encoding="utf-8")

    sync_version.apply_version_to_files("v1.2.3-dev.7", config_path=cfg, installer_path=inst)

    assert sync_version.read_config_version(cfg) == "1.2.3-dev.7"
    assert 'VERSION_TEXT = "1.2.3-dev.7"' in inst.read_text(encoding="utf-8")
