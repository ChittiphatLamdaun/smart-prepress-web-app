"""Version synchronization helper for local builds and GitHub Actions CI/CD."""

from __future__ import annotations

import argparse
from pathlib import Path
import re
import subprocess
import sys

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG_PATH = REPO_ROOT / "backend" / "app" / "core" / "config.py"
DEFAULT_INSTALLER_PATH = REPO_ROOT / "desktop" / "installer_gui.py"

_CONFIG_VERSION_RE = re.compile(r'(APP_VERSION\s*:\s*str\s*=\s*")([^"]+)(")')
_INSTALLER_VERSION_RE = re.compile(r'(VERSION_TEXT\s*=\s*")([^"]+)(")')
_SEMVER_CORE_RE = re.compile(r"^v?(\d+)\.(\d+)\.(\d+)$")


def read_config_version(config_path: Path = DEFAULT_CONFIG_PATH) -> str:
    """Read APP_VERSION from backend/app/core/config.py."""
    text = config_path.read_text(encoding="utf-8")
    match = _CONFIG_VERSION_RE.search(text)
    if not match:
        raise ValueError(f"APP_VERSION not found in {config_path}")
    return match.group(2).strip()


def list_git_tags(repo_root: Path = REPO_ROOT) -> list[str]:
    """Return existing git tags in the repository."""
    try:
        res = subprocess.run(
            ["git", "tag", "-l"],
            cwd=str(repo_root),
            capture_output=True,
            text=True,
            check=True,
        )
        return [line.strip() for line in res.stdout.splitlines() if line.strip()]
    except (subprocess.SubprocessError, OSError):
        return []


def resolve_main_version(base_version: str, existing_tags: list[str]) -> str:
    """Resolve the next strictly-newer production X.Y.Z version for the main branch."""
    core_match = _SEMVER_CORE_RE.match(base_version.strip())
    if not core_match:
        raise ValueError(f"Base version must be X.Y.Z, got: {base_version!r}")

    major, minor, patch = (int(core_match.group(1)), int(core_match.group(2)), int(core_match.group(3)))
    candidate_tag = f"v{major}.{minor}.{patch}"
    normalized_tags = {t.strip() for t in existing_tags if t.strip()}
    if candidate_tag not in normalized_tags:
        return f"{major}.{minor}.{patch}"

    highest_patch = patch
    prefix = f"v{major}.{minor}."
    for tag in normalized_tags:
        if not tag.startswith(prefix):
            continue
        m = _SEMVER_CORE_RE.match(tag)
        if m and int(m.group(1)) == major and int(m.group(2)) == minor:
            highest_patch = max(highest_patch, int(m.group(3)))
    return f"{major}.{minor}.{highest_patch + 1}"


def resolve_dev_version(base_version: str, run_number: int) -> str:
    """Resolve a QA pre-release version tag for the dev branch."""
    core_match = _SEMVER_CORE_RE.match(base_version.strip())
    if not core_match:
        raise ValueError(f"Base version must be X.Y.Z, got: {base_version!r}")
    if run_number < 0:
        raise ValueError("run_number must be non-negative")
    return f"{core_match.group(1)}.{core_match.group(2)}.{core_match.group(3)}-dev.{run_number}"


def apply_version_to_files(
    version: str,
    config_path: Path = DEFAULT_CONFIG_PATH,
    installer_path: Path = DEFAULT_INSTALLER_PATH,
) -> None:
    """Write the given version string into both config.py and installer_gui.py."""
    cleaned = version.strip().lstrip("vV")
    if not cleaned:
        raise ValueError("Version string must not be empty")

    cfg_text = config_path.read_text(encoding="utf-8")
    new_cfg, cfg_count = _CONFIG_VERSION_RE.subn(rf"\g<1>{cleaned}\g<3>", cfg_text, count=1)
    if cfg_count != 1:
        raise ValueError(f"Could not update APP_VERSION in {config_path}")
    config_path.write_text(new_cfg, encoding="utf-8")

    inst_text = installer_path.read_text(encoding="utf-8")
    new_inst, inst_count = _INSTALLER_VERSION_RE.subn(rf"\g<1>{cleaned}\g<3>", inst_text, count=1)
    if inst_count != 1:
        raise ValueError(f"Could not update VERSION_TEXT in {installer_path}")
    installer_path.write_text(new_inst, encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Manage Smart Prepress version numbers.")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--read", action="store_true", help="Print APP_VERSION from config.py")
    group.add_argument("--resolve-main", action="store_true", help="Resolve next main release X.Y.Z")
    group.add_argument("--resolve-dev", type=int, metavar="RUN", help="Resolve dev pre-release version")
    group.add_argument("--apply", type=str, metavar="VER", help="Apply version to config.py and installer_gui.py")

    parser.add_argument("--config-path", type=Path, default=DEFAULT_CONFIG_PATH)
    parser.add_argument("--installer-path", type=Path, default=DEFAULT_INSTALLER_PATH)
    parser.add_argument("--existing-tags", type=str, default=None, help="Comma-separated tag list override")
    args = parser.parse_args(argv)

    if args.read:
        print(read_config_version(args.config_path))
        return 0

    if args.resolve_main:
        base = read_config_version(args.config_path)
        tags = (
            [t.strip() for t in args.existing_tags.split(",") if t.strip()]
            if args.existing_tags is not None
            else list_git_tags(REPO_ROOT)
        )
        print(resolve_main_version(base, tags))
        return 0

    if args.resolve_dev is not None:
        base = read_config_version(args.config_path)
        print(resolve_dev_version(base, args.resolve_dev))
        return 0

    if args.apply:
        apply_version_to_files(args.apply, args.config_path, args.installer_path)
        print(f"Applied version {args.apply.strip().lstrip('vV')}")
        return 0

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
