"""Self-contained Windows GUI Setup Wizard (tkinter) for SmartPrepress-Setup.exe."""

from __future__ import annotations

import ctypes
import os
from pathlib import Path
import subprocess
import sys
import threading
import time
import tkinter as tk
from tkinter import filedialog, messagebox, ttk
import zipfile

APP_NAME = "Smart Prepress Studio"
EXE_NAME = "SmartPrepress.exe"
ICON_REL_PATH = r"_internal\assets\smart-prepress.ico"
ZIP_PAYLOAD_NAME = "SmartPrepress-Portable-Windows.zip"
VERSION_TEXT = "1.1.1"


def _get_payload_zip() -> Path:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS) / ZIP_PAYLOAD_NAME  # type: ignore[attr-defined]
    return Path(__file__).resolve().parent / "dist" / ZIP_PAYLOAD_NAME


def _get_window_icon() -> Path | None:
    candidates: list[Path] = []
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        candidates.append(Path(sys._MEIPASS) / "smart-prepress.ico")  # type: ignore[attr-defined]
    candidates.append(Path(__file__).resolve().parent / "assets" / "smart-prepress.ico")
    for cand in candidates:
        if cand.is_file():
            return cand
    return None


def _enable_dpi_awareness() -> None:
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(1)
    except Exception:
        try:
            ctypes.windll.user32.SetProcessDPIAware()
        except Exception:
            pass


def _default_install_dir() -> str:
    local_app_data = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
    return str(Path(local_app_data) / "SmartPrepress")


def _ps_quote(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def _create_windows_shortcut(
    lnk_path: Path,
    target_exe: Path,
    working_dir: Path,
    icon_path: Path,
) -> None:
    lnk_path.parent.mkdir(parents=True, exist_ok=True)
    icon_loc = f"{icon_path},0" if icon_path.is_file() else f"{target_exe},0"
    script = (
        "$ws = New-Object -ComObject WScript.Shell; "
        f"$s = $ws.CreateShortcut({_ps_quote(str(lnk_path))}); "
        f"$s.TargetPath = {_ps_quote(str(target_exe))}; "
        f"$s.WorkingDirectory = {_ps_quote(str(working_dir))}; "
        f"$s.IconLocation = {_ps_quote(icon_loc)}; "
        "$s.Description = 'Smart Prepress Studio'; "
        "$s.Save()"
    )
    subprocess.run(
        ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script],
        check=True,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )


def _write_uninstaller(install_dir: Path, desktop_lnk: Path, start_menu_lnk: Path) -> None:
    bat_path = install_dir / "Uninstall-SmartPrepress.bat"
    content = "\r\n".join(
        [
            "@echo off",
            "chcp 65001 >nul",
            "echo กำลังถอนการติดตั้ง Smart Prepress Studio...",
            f'if exist "{desktop_lnk}" del /f /q "{desktop_lnk}"',
            f'if exist "{start_menu_lnk}" del /f /q "{start_menu_lnk}"',
            "taskkill /IM SmartPrepress.exe /F >nul 2>&1",
            "timeout /t 1 /nobreak >nul",
            f'cd /d "%TEMP%" && rmdir /s /q "{install_dir}"',
            "echo ถอนการติดตั้งเรียบร้อยแล้ว",
            "pause",
        ]
    )
    bat_path.write_text(content, encoding="utf-8")


def _stop_running_app() -> None:
    """Close any running SmartPrepress.exe so upgrade-in-place can overwrite files cleanly."""
    try:
        subprocess.run(
            ["taskkill", "/IM", EXE_NAME, "/F"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=False,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        time.sleep(0.8)
    except OSError:
        pass


class InstallerApp(tk.Tk):
    def __init__(self, auto_update_dir: str | None = None) -> None:
        super().__init__()
        self._auto_update_dir = auto_update_dir
        self.title(
            f"อัปเดต {APP_NAME} เป็น v{VERSION_TEXT}"
            if auto_update_dir
            else f"ติดตั้ง {APP_NAME} v{VERSION_TEXT}"
        )
        ico = _get_window_icon()
        if ico is not None:
            try:
                self.iconbitmap(str(ico))
            except Exception:
                pass
        self.configure(bg="#f8fafc")

        self.install_dir_var = tk.StringVar(value=auto_update_dir or _default_install_dir())
        self.desktop_shortcut_var = tk.BooleanVar(value=True)
        self.start_menu_var = tk.BooleanVar(value=True)
        self.launch_after_var = tk.BooleanVar(value=True)
        self.status_var = tk.StringVar(
            value=(
                "กำลังเตรียมอัปเดตโปรแกรมอัตโนมัติ (ข้อมูลงานและโมเดล AI จะไม่ถูกลบ)"
                if auto_update_dir
                else "พร้อมติดตั้งโปรแกรมลงในเครื่องของคุณ (ไม่ต้องใช้สิทธิ์ Admin)"
            )
        )
        self._installed_exe: Path | None = None
        self._installing = False

        self._build_ui()
        self.update_idletasks()
        w = max(540, self.winfo_reqwidth() + 24)
        h = max(390, self.winfo_reqheight() + 12)
        x = max(0, (self.winfo_screenwidth() - w) // 2)
        y = max(0, (self.winfo_screenheight() - h) // 2)
        self.geometry(f"{w}x{h}+{x}+{y}")
        self.minsize(w, h)
        self.resizable(False, False)

        if self._auto_update_dir:
            self.after(400, self._start_install)

    def _build_ui(self) -> None:
        header = tk.Frame(self, bg="#0284c7", padx=20, pady=12)
        header.pack(side="top", fill="x")

        tk.Label(
            header,
            text=f"ติดตั้ง {APP_NAME}",
            bg="#0284c7",
            fg="#ffffff",
            font=("Segoe UI", 14, "bold"),
        ).pack(anchor="w")
        tk.Label(
            header,
            text=f"เวอร์ชัน {VERSION_TEXT} · ทำงานบนเครื่องผู้ใช้ รองรับทั้งออนไลน์และออฟไลน์",
            bg="#0284c7",
            fg="#e0f2fe",
            font=("Segoe UI", 9),
        ).pack(anchor="w", pady=(2, 0))

        # Pack footer BEFORE body so buttons are never clipped at high Windows DPI scaling
        footer = tk.Frame(self, bg="#f1f5f9")
        footer.pack(side="bottom", fill="x")

        tk.Frame(footer, bg="#e2e8f0", height=1).pack(side="top", fill="x")

        self.install_btn = ttk.Button(
            footer,
            text="ติดตั้งโปรแกรม",
            command=self._start_install,
        )
        self.install_btn.pack(side="right", padx=(8, 18), pady=12)

        self.cancel_btn = ttk.Button(footer, text="ยกเลิก", command=self.destroy)
        self.cancel_btn.pack(side="right", pady=12)

        body = tk.Frame(self, bg="#f8fafc", padx=20, pady=16)
        body.pack(side="top", fill="both", expand=True)

        tk.Label(
            body,
            text="โฟลเดอร์สำหรับติดตั้งโปรแกรม:",
            bg="#f8fafc",
            fg="#1e293b",
            font=("Segoe UI", 9, "bold"),
        ).pack(anchor="w")

        dir_row = tk.Frame(body, bg="#f8fafc")
        dir_row.pack(fill="x", pady=(4, 12))
        self.dir_entry = ttk.Entry(dir_row, textvariable=self.install_dir_var)
        self.dir_entry.pack(side="left", fill="x", expand=True, ipady=2)
        self.browse_btn = ttk.Button(dir_row, text="เลือก...", command=self._browse_dir)
        self.browse_btn.pack(side="left", padx=(8, 0))

        self.chk_desktop = tk.Checkbutton(
            body,
            text="สร้างไอคอน Smart Prepress บนหน้าจอ Desktop",
            variable=self.desktop_shortcut_var,
            bg="#f8fafc",
            fg="#0f172a",
            activebackground="#f8fafc",
            font=("Segoe UI", 9),
        )
        self.chk_desktop.pack(anchor="w", pady=2)

        self.chk_start = tk.Checkbutton(
            body,
            text="สร้างชอร์ตคัตใน Start Menu",
            variable=self.start_menu_var,
            bg="#f8fafc",
            fg="#0f172a",
            activebackground="#f8fafc",
            font=("Segoe UI", 9),
        )
        self.chk_start.pack(anchor="w", pady=2)

        self.chk_launch = tk.Checkbutton(
            body,
            text="เปิดใช้งาน Smart Prepress ทันทีหลังติดตั้งเสร็จ",
            variable=self.launch_after_var,
            bg="#f8fafc",
            fg="#0f172a",
            activebackground="#f8fafc",
            font=("Segoe UI", 9),
        )
        self.chk_launch.pack(anchor="w", pady=(2, 12))

        self.progress = ttk.Progressbar(body, mode="determinate", maximum=100)
        self.progress.pack(fill="x")

        tk.Label(
            body,
            textvariable=self.status_var,
            bg="#f8fafc",
            fg="#475569",
            font=("Segoe UI", 8),
        ).pack(anchor="w", pady=(6, 0))

    def _browse_dir(self) -> None:
        chosen = filedialog.askdirectory(initialdir=self.install_dir_var.get())
        if chosen:
            self.install_dir_var.set(chosen)

    def _set_status(self, text: str, pct: float | None = None) -> None:
        def _update() -> None:
            self.status_var.set(text)
            if pct is not None:
                self.progress["value"] = pct

        self.after(0, _update)

    def _start_install(self) -> None:
        if self._installing:
            return
        if self._installed_exe is not None:
            if self.launch_after_var.get() and self._installed_exe.is_file():
                subprocess.Popen([str(self._installed_exe)], cwd=str(self._installed_exe.parent))
            self.destroy()
            return

        payload = _get_payload_zip()
        if not payload.is_file():
            messagebox.showerror("ไม่พบไฟล์ติดตั้ง", f"ไม่พบไฟล์ข้อมูลโปรแกรม:\n{payload}")
            return

        target_dir = Path(self.install_dir_var.get().strip())
        if not str(target_dir):
            messagebox.showwarning("แจ้งเตือน", "กรุณาระบุโฟลเดอร์สำหรับติดตั้ง")
            return

        self._installing = True
        self.install_btn.configure(state="disabled")
        self.cancel_btn.configure(state="disabled")
        self.dir_entry.configure(state="disabled")
        self.browse_btn.configure(state="disabled")

        threading.Thread(target=self._run_extract, args=(payload, target_dir), daemon=True).start()

    def _run_extract(self, payload: Path, target_dir: Path) -> None:
        try:
            self._set_status("กำลังปิดโปรแกรมเดิมและเตรียมโฟลเดอร์ติดตั้ง...", 3)
            # Never touch %LOCALAPPDATA%\SmartPrepressData so projects & AI models survive upgrades
            _stop_running_app()
            target_dir.mkdir(parents=True, exist_ok=True)

            with zipfile.ZipFile(payload, "r") as zf:
                members = zf.infolist()
                total = max(1, len(members))
                for idx, info in enumerate(members, start=1):
                    # Normalize away any leading "SmartPrepress/" folder inside zip
                    rel_parts = Path(info.filename).parts
                    if rel_parts and rel_parts[0].lower() == "smartprepress":
                        rel_parts = rel_parts[1:]
                    if not rel_parts:
                        continue
                    dest = target_dir.joinpath(*rel_parts)
                    if info.is_dir():
                        dest.mkdir(parents=True, exist_ok=True)
                    else:
                        dest.parent.mkdir(parents=True, exist_ok=True)
                        with zf.open(info, "r") as src, open(dest, "wb") as dst:
                            while True:
                                chunk = src.read(1024 * 1024)
                                if not chunk:
                                    break
                                dst.write(chunk)
                    if idx % 20 == 0 or idx == total:
                        pct = 5 + (idx / total) * 85
                        self._set_status(f"กำลังแตกไฟล์โปรแกรม... ({idx}/{total})", pct)

            exe_path = target_dir / EXE_NAME
            icon_path = target_dir / ICON_REL_PATH
            desktop_lnk = Path.home() / "Desktop" / f"{APP_NAME}.lnk"
            start_menu_lnk = (
                Path(os.environ.get("APPDATA") or (Path.home() / "AppData" / "Roaming"))
                / "Microsoft"
                / "Windows"
                / "Start Menu"
                / "Programs"
                / f"{APP_NAME}.lnk"
            )

            self._set_status("กำลังสร้างไอคอนชอร์ตคัต...", 93)
            if self.desktop_shortcut_var.get():
                _create_windows_shortcut(desktop_lnk, exe_path, target_dir, icon_path)
            if self.start_menu_var.get():
                _create_windows_shortcut(start_menu_lnk, exe_path, target_dir, icon_path)

            _write_uninstaller(target_dir, desktop_lnk, start_menu_lnk)
            self._installed_exe = exe_path

            def _done() -> None:
                self._installing = False
                self.progress["value"] = 100
                self.status_var.set("ติดตั้งเสร็จสมบูรณ์! พร้อมใช้งานจากไอคอนหน้า Desktop ได้เลย")
                self.install_btn.configure(text="เสร็จสิ้น", state="normal")
                self.cancel_btn.configure(text="ปิด", state="normal")
                if self._auto_update_dir and self._installed_exe and self._installed_exe.is_file():
                    self.status_var.set(f"อัปเดตเป็น v{VERSION_TEXT} สำเร็จ! กำลังเปิดโปรแกรม...")
                    subprocess.Popen([str(self._installed_exe)], cwd=str(self._installed_exe.parent))
                    self.after(900, self.destroy)

            self.after(0, _done)
        except Exception as exc:
            def _failed() -> None:
                self._installing = False
                self.status_var.set(f"เกิดข้อผิดพลาด: {exc}")
                self.install_btn.configure(state="normal")
                self.cancel_btn.configure(state="normal")
                self.dir_entry.configure(state="normal")
                self.browse_btn.configure(state="normal")
                messagebox.showerror("ติดตั้งไม่สำเร็จ", str(exc))

            self.after(0, _failed)


def _parse_update_arg(argv: list[str]) -> str | None:
    for idx, arg in enumerate(argv):
        if arg == "--update" and idx + 1 < len(argv):
            candidate = argv[idx + 1].strip()
            if candidate:
                return candidate
    return None


if __name__ == "__main__":
    _enable_dpi_awareness()
    update_target = _parse_update_arg(sys.argv[1:])
    app = InstallerApp(auto_update_dir=update_target)
    app.mainloop()
