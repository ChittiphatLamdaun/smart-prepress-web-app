"""Native Windows Desktop launcher for Smart Prepress (PyWebView + embedded FastAPI)."""

from __future__ import annotations

import base64
import ctypes
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

PREFERRED_PORT = 18420
APP_TITLE = "Smart Prepress Studio"


def _ensure_std_streams() -> None:
    """Guard against None stdout/stderr in PyInstaller --noconsole mode so uvicorn never crashes."""
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")


def _get_bundle_root() -> Path:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS)  # type: ignore[attr-defined]
    return Path(__file__).resolve().parent.parent


def _get_exe_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent.parent


def _configure_environment() -> tuple[Path, Path]:
    bundle_root = _get_bundle_root()
    exe_dir = _get_exe_dir()

    # Persistent per-user storage so projects & AI model survive updates
    local_app_data = Path(os.environ.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local"))
    user_data_dir = local_app_data / "SmartPrepressData"
    models_dir = user_data_dir / "models"
    webview_storage = user_data_dir / "webview_storage"
    models_dir.mkdir(parents=True, exist_ok=True)
    webview_storage.mkdir(parents=True, exist_ok=True)

    # If a pre-bundled u2net.onnx was dropped beside the exe or inside bundle, copy once for offline AI
    bundled_model_candidates = [
        exe_dir / "models" / "u2net.onnx",
        bundle_root / "models" / "u2net.onnx",
    ]
    target_model = models_dir / "u2net.onnx"
    if not target_model.is_file():
        for cand in bundled_model_candidates:
            if cand.is_file():
                try:
                    shutil.copy2(cand, target_model)
                except OSError:
                    pass
                break

    os.environ["U2NET_HOME"] = str(models_dir)
    os.environ["SMART_PREPRESS_DESKTOP"] = "1"

    static_candidates = [
        bundle_root / "frontend_dist",
        exe_dir / "frontend_dist",
        bundle_root / "frontend" / "out",
    ]
    static_dir = next((p for p in static_candidates if (p / "index.html").is_file()), None)
    if static_dir is not None:
        os.environ["SMART_PREPRESS_STATIC_DIR"] = str(static_dir)

    # Add backend package path when running unfrozen during development
    if not getattr(sys, "frozen", False):
        backend_dir = str(bundle_root / "backend")
        if backend_dir not in sys.path:
            sys.path.insert(0, backend_dir)

    return user_data_dir, webview_storage


def _pick_loopback_port(preferred: int = PREFERRED_PORT) -> int:
    """Prefer a stable loopback port so WebView2 IndexedDB projects persist across restarts."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind(("127.0.0.1", preferred))
            return preferred
        except OSError:
            pass
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _wait_for_server(url: str, timeout_s: float = 25.0) -> bool:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.0) as resp:
                if resp.status == 200:
                    return True
        except (urllib.error.URLError, OSError, TimeoutError):
            time.sleep(0.15)
    return False


class DesktopBridge:
    """Python bridge exposed as window.pywebview.api inside the Desktop UI."""

    def __init__(self) -> None:
        self._window = None

    def attach_window(self, window) -> None:
        self._window = window

    def save_file_dialog(self, filename: str, base64_data: str) -> dict:
        import webview

        if self._window is None:
            return {"saved": False, "error": "Desktop window is not attached."}

        ext = Path(filename).suffix.lower()
        lower_name = filename.lower()
        file_types_map = {
            ".pdf": ("PDF Files (*.pdf)",),
            ".ai": ("Adobe Illustrator Files (*.ai)",),
            ".dxf": ("AutoCAD DXF Files (*.dxf)",),
            ".svg": ("SVG Vector Files (*.svg)",),
            ".json": ("Smart Prepress Project (*.prepress.json;*.json)",),
        }
        if lower_name.endswith(".prepress.json"):
            file_types = ("Smart Prepress Project (*.prepress.json;*.json)", "All Files (*.*)")
        else:
            file_types = file_types_map.get(ext, ("All Files (*.*)",)) + ("All Files (*.*)",)

        try:
            result = self._window.create_file_dialog(
                webview.FileDialog.SAVE,
                save_filename=filename,
                file_types=file_types,
            )
            if not result:
                return {"saved": False, "cancelled": True}

            target = result[0] if isinstance(result, (list, tuple)) else str(result)
            raw = base64.b64decode(base64_data)
            Path(target).write_bytes(raw)
            return {"saved": True, "path": target}
        except Exception as exc:
            return {"saved": False, "error": str(exc)}

    def open_project_dialog(self) -> dict:
        """Open a native file dialog to load a .prepress.json / .json project file."""
        import webview

        if self._window is None:
            return {"opened": False, "error": "Desktop window is not attached."}

        try:
            result = self._window.create_file_dialog(
                webview.FileDialog.OPEN,
                allow_multiple=False,
                file_types=(
                    "Smart Prepress Project (*.prepress.json;*.json)",
                    "All Files (*.*)",
                ),
            )
            if not result:
                return {"opened": False, "cancelled": True}

            target = result[0] if isinstance(result, (list, tuple)) else str(result)
            target_path = Path(target)
            content = target_path.read_text(encoding="utf-8")
            return {
                "opened": True,
                "path": str(target_path),
                "name": target_path.name,
                "content": content,
            }
        except Exception as exc:
            return {"opened": False, "error": str(exc)}

    def write_text_file(self, path: str, content: str) -> dict:
        """Write UTF-8 text directly to a bound .json / .prepress.json project file."""
        try:
            target = Path(path.strip())
            if not target.name.lower().endswith(".json"):
                return {
                    "saved": False,
                    "error": "อนุญาตให้บันทึกทับได้เฉพาะไฟล์ .json / .prepress.json เท่านั้น",
                }
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(content, encoding="utf-8")
            return {"saved": True, "path": str(target)}
        except Exception as exc:
            return {"saved": False, "error": str(exc)}

    def install_update(self, download_url: str) -> dict:
        """Download a verified GitHub Release Setup.exe and launch unattended upgrade-in-place."""
        try:
            parsed = urllib.parse.urlparse(download_url.strip())
            host = (parsed.hostname or "").lower()
            allowed_host = (
                host == "github.com"
                or host.endswith(".github.com")
                or host == "githubusercontent.com"
                or host.endswith(".githubusercontent.com")
            )
            if parsed.scheme != "https" or not allowed_host:
                return {
                    "started": False,
                    "error": "ลิงก์ดาวน์โหลดอัปเดตต้องมาจาก GitHub (HTTPS) เท่านั้น",
                }

            temp_dir = Path(tempfile.gettempdir())
            updater_path = temp_dir / "SmartPrepress-Setup-Update.exe"
            req = urllib.request.Request(
                download_url,
                headers={"User-Agent": "SmartPrepress-Updater"},
                method="GET",
            )
            with urllib.request.urlopen(req, timeout=180) as resp, open(updater_path, "wb") as out:
                while True:
                    chunk = resp.read(1024 * 1024)
                    if not chunk:
                        break
                    out.write(chunk)

            target_dir = str(_get_exe_dir())
            creationflags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(
                subprocess, "CREATE_NEW_PROCESS_GROUP", 0
            )
            subprocess.Popen(
                [str(updater_path), "--update", target_dir],
                close_fds=True,
                creationflags=creationflags,
            )

            # Close current window shortly so the updater can replace SmartPrepress.exe cleanly
            if self._window is not None:
                def _close_later() -> None:
                    time.sleep(0.4)
                    try:
                        self._window.destroy()
                    except Exception:
                        pass

                threading.Thread(target=_close_later, daemon=True).start()

            return {"started": True, "path": str(updater_path)}
        except Exception as exc:
            return {"started": False, "error": str(exc)}


def _show_error_box(message: str) -> None:
    try:
        ctypes.windll.user32.MessageBoxW(0, message, APP_TITLE, 0x10)
    except Exception:
        pass


def main() -> int:
    _ensure_std_streams()
    _, webview_storage = _configure_environment()

    try:
        import uvicorn
        import webview
        from app.main import create_app
    except Exception as exc:
        _show_error_box(f"ไม่สามารถเริ่มต้นโปรแกรมได้:\n{exc}")
        return 1

    static_dir = os.environ.get("SMART_PREPRESS_STATIC_DIR", "")
    if not static_dir or not (Path(static_dir) / "index.html").is_file():
        _show_error_box(
            "ไม่พบไฟล์หน้าเว็บสำหรับ Desktop App (frontend_dist/index.html)\n"
            "กรุณาบิลด์ด้วย desktop/build_desktop.ps1 ก่อนเปิดใช้งาน"
        )
        return 1

    port = _pick_loopback_port()
    app = create_app()
    config = uvicorn.Config(
        app,
        host="127.0.0.1",
        port=port,
        log_level="warning",
        log_config=None,
        access_log=False,
    )
    server = uvicorn.Server(config)
    server_thread = threading.Thread(target=server.run, daemon=True)
    server_thread.start()

    health_url = f"http://127.0.0.1:{port}/api/v1/health"
    if not _wait_for_server(health_url, timeout_s=25.0):
        server.should_exit = True
        _show_error_box("เซิร์ฟเวอร์ภายในเครื่องเริ่มต้นไม่สำเร็จภายในเวลาที่กำหนด")
        return 1

    # Warm up the cached AI Remove-BG session silently in the background (never downloads when uncached)
    def _warmup_rembg_if_cached() -> None:
        try:
            from app.services.bg_remover import get_rembg_session, is_ai_bg_model_cached

            if is_ai_bg_model_cached():
                get_rembg_session()
        except Exception:
            pass

    threading.Thread(target=_warmup_rembg_if_cached, daemon=True).start()

    bridge = DesktopBridge()
    window = webview.create_window(
        title=APP_TITLE,
        url=f"http://127.0.0.1:{port}",
        width=1420,
        height=880,
        min_size=(1024, 680),
        js_api=bridge,
    )
    bridge.attach_window(window)

    try:
        webview.start(gui="edgechromium", storage_path=str(webview_storage))
    except Exception:
        # Fallback if explicit gui selection fails on older Windows builds
        webview.start(storage_path=str(webview_storage))
    finally:
        server.should_exit = True
        server_thread.join(timeout=3.0)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
