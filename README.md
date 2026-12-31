# Smart Prepress Web App

เว็บแอปพลิเคชันสำหรับเตรียมไฟล์ก่อนพิมพ์ (Prepress Studio) หน่วยมิลลิเมตรจริง (1:1 mm) รองรับการวางอาร์ตเวิร์ก, จุดมาร์ก 4 มุมอัตโนมัติ, แยกเลเยอร์งานพิมพ์/ไดคัท, ลบพื้นหลัง, แปลงภาพเป็นเวกเตอร์ SVG, จัดเรียงชิ้นงานอัตโนมัติ (Grid & Nesting), เครื่องมือ Shaping 7 คำสั่งแบบ CorelDRAW และส่งออกไฟล์พร้อมพิมพ์ (Layered PDF / SVG + Production Spec Sheet)

## ฟีเจอร์หลัก

- **Welcome Screen & Project Manager:** สร้างเอกสารใหม่, เทมเพลตด่วน, บันทึกอัตโนมัติลงเบราว์เซอร์ (IndexedDB) และนำเข้า/ส่งออกไฟล์ `.prepress.json`
- **Precision Millimeter Canvas (Konva.js):** รองรับขนาดกระดาษมาตรฐาน `A0`–`A5` และ `Custom`, ไม้บรรทัดมิลลิเมตรจริง, หลายหน้า (Multi-Page), Light / Dark Mode
- **Auto Mark 4 มุม (6 mm):** คำนวณพิกัดจุดมาร์กและ Safe Zone อัตโนมัติ (วัดจากขอบกระดาษถึงขอบนอกวงกลมมาร์ก)
- **Auto Layering & Layer Manager:** แยกเลเยอร์มาตรฐาน 6 ชั้น (`registration_mark`, `die_cut`, `kiss_cut`, `crease`, `print_artwork`, `white_ink_mask`) พร้อมสร้างเลเยอร์เองได้
- **AI Remove BG & Manual Brush Refine:** ลบพื้นหลังอัตโนมัติด้วย `rembg` พร้อมหน้าต่างพู่กันลบ/กู้คืนขอบภาพแบบละเอียด
- **Smart Vector Trace (VTracer + Anti-Halo):** แปลงภาพเป็นเวกเตอร์ SVG คมชัด (Supersample 3×–4×, ล้างคราบขอบสีเทา, Live Preview ก่อน-หลัง และ Preset 4 แบบ) พร้อม **Auto Die-Cut** (`+offset mm` / White Ink Choke `-0.2 mm`)
- **Shape Format, Protractor Rotation, Marquee & CorelDRAW Shaping (7 Ops):**
  - แทรก/ตกแต่งรูปทรงและข้อความ, หมุนแบบวงแหวนวัดองศา (`22.5°` / `1°` / `Shift 45°`), พลิก H/V, ลากคลุมหลายชิ้น, รวม/แยกกลุ่ม
  - รวมและตัดเจาะรูปทรงครบ 7 คำสั่งด้วย Shapely: **Weld, Trim, Intersect, Simplify, Front minus Back, Back minus Front, Create Boundary**
- **Auto Duplicate & Nesting:** ปั๊มซ้ำแบบ Grid และ Shape Nesting เต็มพื้นที่ Safe Zone พร้อมตรวจจับชิ้นงานล้นกระดาษ
- **Print-Ready Export:** ส่งออก **Layered PDF (OCGs)**, **Layered SVG (1:1 mm)** และ **Production Spec Sheet (PDF / JSON)**

## โครงสร้างโปรเจกต์

```text
.
├── backend/                 # Python 3.13 + FastAPI + OpenCV + Shapely + Pyclipper + VTracer + PyMuPDF
│   ├── app/
│   │   ├── api/v1/          # REST API endpoints (prepress, image, layout, export, shaping)
│   │   ├── schemas/         # Pydantic v2 schemas
│   │   └── services/        # Business logic & geometry engines
│   └── tests/               # pytest unit & API tests
├── frontend/                # Next.js 15 + TypeScript + Tailwind CSS + Konva.js + Zustand
│   └── src/
│       ├── components/      # Canvas, Panels, Toolbar, Modals, Welcome Screen
│       ├── services/        # API client & export payload builders
│       ├── store/           # Zustand stores (canvas, layers, projects, spec, theme)
│       └── utils/           # Unit conversions, geometry, storage & Vitest suites
└── docker-compose.yml
```

## การติดตั้งและรันใช้งาน (Local Development)

### 1. Backend (FastAPI)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

### 2. Frontend (Next.js)

```powershell
cd frontend
pnpm install
pnpm dev
```

เปิดใช้งานได้ที่ `http://localhost:3000` (เชื่อมต่อ Backend ที่ `http://127.0.0.1:8000`)

## คำสั่งตรวจสอบและทดสอบ

```powershell
# Backend unit & API tests
backend\.venv\Scripts\pytest.exe -v backend\tests

# Frontend typecheck, unit tests & production build
pnpm --dir frontend run typecheck
pnpm --dir frontend test
pnpm --dir frontend run build
```
