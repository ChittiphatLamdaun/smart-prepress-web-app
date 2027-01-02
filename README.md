# Smart Prepress Studio

แอปพลิเคชันสำหรับเตรียมไฟล์ก่อนพิมพ์และตัดเลเซอร์ (Prepress & Cut Studio) หน่วยมิลลิเมตรจริง (**1:1 mm**) ใช้งานได้ทั้งรูปแบบ **Windows Desktop App** (`.exe` ติดตั้งในเครื่อง รองรับออนไลน์และออฟไลน์ พร้อมอัปเดตอัตโนมัติ) และ **Web App** (Next.js + FastAPI)

- **ดาวน์โหลดตัวติดตั้ง Windows ล่าสุด:** [GitHub Releases (Latest)](https://github.com/ChittiphatLamdaun/smart-prepress-web-app/releases/latest) — เลือกไฟล์ `SmartPrepress-Setup.exe` หรือ `SmartPrepress-Portable-Windows.zip`

## ฟีเจอร์หลัก

### Desktop App & ระบบอัปเดตอัตโนมัติ
- **Windows Desktop App (PyWebView + Embedded FastAPI):** รันแบบโปรแกรมตั้งโต๊ะจริง มีไอคอนบน Desktop ไม่ต้องเปิดเซิร์ฟเวอร์เอง และใช้หน้าต่าง Open / Save ของ Windows โดยตรง
- **รองรับทั้งออนไลน์และออฟไลน์:** แสดงสถานะการเชื่อมต่อชัดเจนบนแถบด้านบน งานหลักทั้งหมด (Auto Mark, Auto Die-Cut, Trace, Shaping, Nesting, Export) ทำงานได้ครบแบบออฟไลน์ ส่วน **AI Remove BG** จะใช้โมเดล `u2net.onnx` ที่แคชไว้ในเครื่อง (หรือสลับไปใช้ OpenCV fallback ชั่วคราวหากยังไม่เคยโหลดโมเดล)
- **In-App Auto-Updater (GitHub Releases):** ตรวจสอบและแจ้งเตือนเมื่อมีเวอร์ชันใหม่บน branch `main` กดอัปเดตครั้งเดียวโปรแกรมจะดาวน์โหลด ปิดตัวเอง อัปเดตทับ และเปิดใหม่ให้อัตโนมัติ **โดยไม่ลบงานเก่าหรือโมเดล AI** ที่เก็บแยกไว้ใน `%LOCALAPPDATA%\SmartPrepressData`

### การจัดการไฟล์และคีย์ลัด (`File ▾`)
- **Welcome Screen & Project Manager:** สร้างเอกสารใหม่, เทมเพลตด่วน, บันทึกอัตโนมัติลงเครื่อง (IndexedDB) และรองรับไฟล์โปรเจกต์ `.prepress.json`
- เมนู **`File ▾`** ครบชุดพร้อมคีย์ลัด:

| คำสั่ง | คีย์ลัด | รายละเอียด |
|---|---|---|
| **New...** | `Ctrl+N` | สร้างเอกสารใหม่ |
| **Open...** | `Ctrl+O` | เปิดไฟล์โปรเจกต์ `.prepress.json` / `.json` |
| **Save** | `Ctrl+S` | บันทึกลงเครื่อง และเขียนทับไฟล์เดิมบนดิสก์ (เมื่อเปิด/Save As บน Desktop) |
| **Save As...** | `Ctrl+Shift+S` | บันทึกเป็นไฟล์ `.prepress.json` ใหม่พร้อมเปลี่ยนชื่อแท็บและผูกกับไฟล์ใหม่ |
| **Import...** | `Ctrl+I` | นำเข้ารูปภาพ PNG / JPEG เข้าเลเยอร์ `print_artwork` |
| **Export...** | `Ctrl+E` | เปิดหน้าต่างส่งออกไฟล์ผลิต (`.ai`, `.pdf`, `.dxf`, `.svg`) |
| **Production Spec...** | — | เปิดหน้าต่างใบสั่งผลิต (`.pdf` / `.json`) |

### เครื่องมือ Prepress, ไดคัท และจัดเรียงชิ้นงาน
- **Precision Millimeter Canvas (Konva.js):** ขนาดกระดาษมาตรฐาน `A0`–`A5` และ `Custom`, ไม้บรรทัดมิลลิเมตรจริง, หลายหน้า (Multi-Page), Light / Dark Mode
- **Auto Mark 4 มุม (6 mm):** คำนวณพิกัดจุดมาร์กและ Safe Zone อัตโนมัติ (วัดจากขอบกระดาษถึงขอบนอกวงกลมมาร์ก)
- **Auto Layering & Layer Manager:** แยกเลเยอร์มาตรฐาน 6 ชั้น (`registration_mark`, `die_cut`, `kiss_cut`, `crease`, `print_artwork`, `white_ink_mask`) พร้อมสร้างเลเยอร์เพิ่มเองได้
- **AI Remove BG & Manual Brush Refine:** ลบพื้นหลังอัตโนมัติด้วย `rembg` พร้อมหน้าต่างพู่กันลบ/กู้คืนขอบภาพแบบละเอียด (ใช้เน็ตโหลดโมเดล `u2net.onnx` เฉพาะครั้งแรกครั้งเดียว รอบถัดไปทำงานออฟไลน์และโหลดล่วงหน้าเบื้องหลังอัตโนมัติตอนเปิด Desktop App)
- **ประมวลผลหลายรูปพร้อมกัน & ยกเลิกอัตโนมัติ (Per-Artwork Parallel Tasks):** แยกสถานะการทำงานรายรูป สามารถสั่ง Remove BG รูปหนึ่งพร้อมกับ Trace / Auto Die-Cut อีกรูปหนึ่งได้ทันที (Backend รันบน Threadpool ไม่บล็อกกัน) พร้อมปุ่มยกเลิกด้วยตนเองและยกเลิกคำขออัตโนมัติเมื่อลบรูปที่กำลังทำงานอยู่
- **Smart Vector Trace (VTracer + Anti-Halo):** แปลงภาพเป็นเวกเตอร์ SVG คมชัด (Supersample 3×–4×, ล้างคราบขอบสีเทา, Live Preview ก่อน–หลัง, Preset 4 แบบ) และระบบแคชพรีวิวเพื่อการซูมที่ลื่นไหล
- **ระบบไดคัทอะคริลิก 3 โหมด (Auto Die-Cut):**
  - **Standard:** เส้นไดคัทปกติ (`+offset mm` / White Ink Choke `-0.2 mm`)
  - **Keychain (พวงกุญแจ):** เลือกรูปแบบหูเจาะ/เจาะรูด้านใน กำหนดขนาดรูและตำแหน่งได้
  - **Standee (สแตนดี้พร้อมฐาน):** เลือกตัวล็อก 1–2 ขา พร้อมสร้างฐานที่มีร่องเสียบพอดีอัตโนมัติ
- **Shape Format, Protractor Rotation, Marquee & CorelDRAW Shaping (7 คำสั่ง):**
  - แทรก/ตกแต่งรูปทรงและข้อความ, หมุนแบบวงแหวนวัดองศา (`22.5°` / `1°` / `Shift 45°`), พลิก H/V, ลากคลุมหลายชิ้น, รวม/แยกกลุ่ม
  - คำสั่ง Boolean Shaping ด้วย Shapely: **Weld, Trim, Intersect, Simplify, Front minus Back, Back minus Front, Create Boundary**
- **Auto Duplicate & Nesting:** ปั๊มซ้ำแบบ Grid และ Shape Nesting เต็มพื้นที่ Safe Zone พร้อมตรวจจับชิ้นงานล้นกระดาษ

### ส่งออกไฟล์พร้อมผลิต (Print & Cut)
- **งานพิมพ์ UV (`.ai` / `.pdf`):** ค่าเริ่มต้นเลือกเฉพาะ `registration_mark`, `print_artwork`, `white_ink_mask`
  - **`.ai` (Native Adobe Illustrator 8.0):** เปิดใน Adobe Illustrator แล้วแยกเป็น **Top-Level Layers จริง** (ไม่รวมเป็น `Layer 1` เดียว), โหมดสี **CMYK**, ประกาศ **Spot Color Swatches** (`CutContour`, `KissCut`, `Crease`, `RDG_WHITE`), รองรับ Compound Path และ Clipping Mask สำหรับภาพ PNG พื้นหลังโปร่งใส
  - **`.pdf` (Layered PDF OCG):** ขนาดมิลลิเมตรเป๊ะ พร้อม Optional Content Groups
- **งานตัดเลเซอร์ / ไฮสปีดคัต (`.dxf`):** AutoCAD R12 (`AC1009`) หน่วย 1:1 mm แกน Y แบบ CAD มาตรฐาน ค่าเริ่มต้นเลือกเฉพาะ `registration_mark` และเส้นไดคัททั้งหมด
- **เวกเตอร์รวมทุกเลเยอร์ (`.svg`):** ขนาดจริง 1:1 mm เปิดแก้ไขต่อใน Illustrator / Inkscape ได้ทันที
- **Production Spec Sheet (`.pdf` / `.json`):** ใบสั่งผลิตสรุปสเปกงาน วัสดุ ความหนา จำนวน และหมายเหตุ (รองรับภาษาไทย)

## โครงสร้างโปรเจกต์

```text
.
├── .github/workflows/       # GitHub Actions CI/CD (ci.yml, release-desktop.yml)
├── backend/                 # Python 3.13 + FastAPI + OpenCV + Shapely + Pyclipper + VTracer + PyMuPDF
│   ├── app/
│   │   ├── api/v1/          # REST API (health, update/check, prepress, image, layout, export, shaping)
│   │   ├── core/            # Settings (APP_VERSION, GITHUB_REPO)
│   │   ├── schemas/         # Pydantic v2 schemas
│   │   └── services/        # Business logic, native AI8 exporter, die-cut modes & geometry engines
│   └── tests/               # pytest unit & API tests
├── desktop/                 # Windows Desktop packaging (PyWebView + PyInstaller + tkinter Setup Wizard)
│   ├── launcher.py          # Native window, embedded FastAPI, file dialog & updater bridge
│   ├── installer_gui.py     # HiDPI GUI Setup Wizard & unattended --update installer
│   ├── generate_icon.py     # Multi-resolution SP app icon (.ico & .png)
│   ├── sync_version.py      # CI/CD semver resolver & version sync helper
│   └── build_desktop.ps1    # Full Windows build script (zip + Setup.exe)
├── frontend/                # Next.js 15 + TypeScript + Tailwind CSS + Konva.js + Zustand
│   └── src/
│       ├── components/      # Canvas, Panels, TopToolbar (File menu), Modals, Welcome Screen
│       ├── hooks/           # Online/offline & desktop health hook
│       ├── services/        # API client, update checker & native file helpers
│       ├── store/           # Zustand stores (canvas, layers, projects, spec, theme)
│       └── utils/           # Unit conversions, geometry, storage & Vitest suites
└── docker-compose.yml
```

## การติดตั้งและใช้งาน

### A. สำหรับผู้ใช้ทั่วไป (Windows Desktop App)
1. ดาวน์โหลด `SmartPrepress-Setup.exe` จาก [GitHub Releases](https://github.com/ChittiphatLamdaun/smart-prepress-web-app/releases/latest)
2. ดับเบิลคลิกติดตั้ง (ไม่ต้องใช้สิทธิ์ Admin) — โปรแกรมจะสร้างไอคอน **Smart Prepress Studio** บนหน้า Desktop และ Start Menu
3. เมื่อมีเวอร์ชันใหม่บน branch `main` แอปจะแจ้งเตือนให้อัปเดตใน 1 คลิกเมื่อเชื่อมต่ออินเทอร์เน็ต

### B. บิลด์ตัวติดตั้ง Windows `.exe` ในเครื่องเอง

```powershell
# ติดตั้ง dependency ฝั่ง desktop เพิ่มเติมใน backend\.venv ครั้งแรก
backend\.venv\Scripts\pip.exe install -r desktop\requirements-desktop.txt

# บิลด์ไฟล์ SmartPrepress-Portable-Windows.zip และ SmartPrepress-Setup.exe
powershell -NoProfile -ExecutionPolicy Bypass -File desktop\build_desktop.ps1
```

ไฟล์ผลลัพธ์จะอยู่ที่ `desktop\dist\SmartPrepress-Setup.exe` และ `desktop\dist\SmartPrepress-Portable-Windows.zip`

### C. รันแบบ Local Development (Web App)

**1. Backend (FastAPI)**

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

**2. Frontend (Next.js)**

```powershell
cd frontend
pnpm install
pnpm dev
```

เปิดใช้งานได้ที่ `http://localhost:3000` (เชื่อมต่อ Backend ที่ `http://127.0.0.1:8000`)

## วิธีการอัปเดตโปรแกรม

### 1. สำหรับผู้ใช้ทั่วไป (ตั้งแต่ `v1.1.0` ขึ้นไป — อัปเดตในแอป 1 คลิก)
1. เปิดโปรแกรม **Smart Prepress Studio** ขณะเชื่อมต่ออินเทอร์เน็ต
2. ระบบจะตรวจสอบเวอร์ชันล่าสุดจาก branch `main` บน **GitHub Releases** อัตโนมัติ และเด้งหน้าต่างแจ้งเตือนเมื่อมีเวอร์ชันใหม่ (หรือคลิกปุ่มเวอร์ชัน **`vX.Y.Z`** / **`อัปเดต vX.Y.Z`** ที่มุมขวาบนเพื่อเช็กได้ตลอดเวลา)
3. กดปุ่ม **"ดาวน์โหลดและอัปเดตทันที"** — โปรแกรมจะดาวน์โหลดตัวติดตั้ง ปิดตัวเอง อัปเดตทับเวอร์ชันเดิม และเปิดใหม่ให้อัตโนมัติ

### 2. สำหรับผู้ใช้ `v1.0.0` หรืออัปเดตแบบติดตั้งทับเอง
1. ดาวน์โหลดไฟล์ `SmartPrepress-Setup.exe` ตัวล่าสุดจาก [GitHub Releases](https://github.com/ChittiphatLamdaun/smart-prepress-web-app/releases/latest)
2. ดับเบิลคลิกรันติดตั้งทับลงไปได้เลย **ไม่ต้องลบโปรแกรมเดิมออกก่อน** (ตัวติดตั้งจะปิดโปรแกรมเก่าและอัปเดตไฟล์ให้เอง)

> **ความปลอดภัยของข้อมูล:** งานโปรเจกต์ที่บันทึกไว้ (IndexedDB) และโมเดล AI ลบพื้นหลัง (`u2net.onnx`) ถูกเก็บแยกไว้ที่ `%LOCALAPPDATA%\SmartPrepressData` จึงไม่สูญหายระหว่างการอัปเดต

### 3. สำหรับผู้พัฒนา (ปล่อยอัปเดตผ่าน CI/CD)
1. พัฒนาและแก้ไขโค้ดใน branch `feature/*`
2. Merge เข้า branch **`dev`** เพื่อให้ GitHub Actions ทดสอบและออก **Pre-release** ให้ทีมลองเทสก่อน (ผู้ใช้ทั่วไปจะยังไม่ได้รับอัปเดตนี้)
3. เมื่อทดสอบผ่านแล้ว Merge **`dev` → `main`** และ Push ขึ้น `origin/main` — GitHub Actions จะบิลด์และปล่อย **Latest Release** ให้อัตโนมัติเพื่อให้แอปของผู้ใช้ทุกคนแจ้งเตือนอัปเดตทันที

## การทำงานร่วมกันด้วย Branch & CI/CD

| Branch | หน้าที่ | สิ่งที่ GitHub Actions ทำอัตโนมัติ |
|---|---|---|
| `feature/*` | พัฒนาฟีเจอร์ใหม่ / แก้บั๊ก | รันตรวจ `pytest`, `typecheck`, `vitest`, `next build` (`ci.yml`) |
| `dev` | รวมงานให้คนเทสก่อนปล่อยจริง | ตรวจเทสต์ผ่าน → บิลด์ Windows `.exe`/`.zip` → ออก **GitHub Pre-release** (`vX.Y.Z-dev.<run>`) โดยไม่กระทบผู้ใช้จริง |
| `main` | ปล่อยเวอร์ชันจริงให้ผู้ใช้ทุกคน | ตรวจเทสต์ผ่าน → บิลด์ Windows `.exe`/`.zip` → ออก **Latest Release** (`vX.Y.Z`) ให้แอป Desktop แจ้งเตือนอัปเดตอัตโนมัติ |

## คำสั่งตรวจสอบและทดสอบ

```powershell
# Backend unit & API tests
backend\.venv\Scripts\pytest.exe -v backend\tests

# Frontend typecheck, unit tests & production build
pnpm --dir frontend run typecheck
pnpm --dir frontend test
pnpm --dir frontend run build
```
