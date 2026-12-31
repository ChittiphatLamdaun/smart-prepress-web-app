# AI Context & Technical Specification: Smart Prepress Web App

> **Instruction for AI Agent (Antigravity IDE):**
> Read this entire document before generating code. This project is a specialized **Prepress Web Application** for makers (keychains, acrylic standees, die-cut stickers). Follow the exact tech stack, coordinate system rules, layer schema, and phased roadmap below.

---

## 1. Project Overview
A web-based prepress tool that automates print-and-cut file preparation. Unlike general design tools (Illustrator/CorelDRAW), this app automates:
1. **Auto Remove Background** & **Quick Trace** (low-res bitmap to clean vector).
2. **Auto Trace (Die-Cut)** with configurable offset/bleed paths around character silhouettes.
3. **Auto-Layering System** separating Marks, Die-Cut, Kiss-Cut, Crease, White Ink Mask (with choke), and Print Artwork.
4. **Auto Mark** placing 4-corner registration marks (default: 6mm black circles, 5mm inset) on large sheets (e.g., A0).
5. **Auto Duplicate & Smart Nesting** (e.g., duplicate 1 item into 100 items automatically fitted onto the sheet with overflow detection).
6. **Prepress Export** (layered PDF/SVG/AI) + optional Production Spec sheet (JSON/PDF).

---

## 2. Tech Stack

### Frontend (`/frontend`)
- **Framework:** Next.js 15+ (App Router, TypeScript strict mode)
- **Styling & UI:** Tailwind CSS + `shadcn/ui` + `lucide-react`
- **2D Canvas Engine:** `konva` & `react-konva` (chosen for native Layer separation & high-performance rendering of 100+ items)
- **State Management:** `zustand` (with undo/redo history middleware)
- **HTTP Client:** Native `fetch` or `axios`

### Backend (`/backend`)
- **Framework:** Python 3.11+ with **FastAPI** + **Pydantic v2** + **Uvicorn**
- **Image & AI Processing:**
  - `rembg` (ONNX Runtime) for automatic background removal
  - `opencv-python-headless` + `numpy` for contour detection & preprocessing
  - `vtracer` (or `potrace`) for Quick Trace (bitmap-to-SVG vectorization)
- **Geometry & Nesting:**
  - `pyclipper` (Clipper2) / `shapely` for Offset Paths (Die-cut/Bleed), Negative Offset (White Ink Choke), and 2D Nesting/Collision checks
- **Prepress Export:**
  - `reportlab` or `pymupdf` (`fitz`) for multi-layer PDF generation with Spot Colors & Overprint
  - `svgwrite` / `lxml` for SVG manipulation
  - *Optional (Phase 4):* Inkscape CLI (headless) for `.cdr` / `.ai` conversion
- **Async Tasks:** Start with FastAPI `BackgroundTasks` for MVP; upgrade to **Celery + Redis** for heavy A0 300-DPI exports.

### Database & Storage
- **Database:** PostgreSQL (via Supabase) — stores Users, Projects, Order Specs, and Canvas State (`JSONB`).
- **Object Storage:** Local `./storage` folder for MVP; Supabase Storage / Cloudflare R2 for production.

---

## 3. Monorepo Directory Structure

```text
smart-prepress-app/
├── frontend/
│   ├── src/
│   │   ├── app/                  # Next.js App Router pages
│   │   ├── components/
│   │   │   ├── canvas/           # Konva Stage, Layers, Rulers, Artboard
│   │   │   ├── panels/           # LayerPanel, PropertiesPanel, SpecForm
│   │   │   ├── toolbar/          # Tool buttons (AutoTrace, AutoMark, Duplicate)
│   │   │   └── ui/               # shadcn/ui components
│   │   ├── store/                # Zustand stores (canvasStore, layerStore, specStore)
│   │   ├── types/                # TypeScript interfaces (Unit, Layer, CanvasItem)
│   │   └── utils/                # mm-to-px converters, geometry helpers
│   └── package.json
├── backend/
│   ├── app/
│   │   ├── api/v1/               # FastAPI route handlers
│   │   ├── core/                 # Config, CORS, constants
│   │   ├── schemas/              # Pydantic request/response models
│   │   ├── services/
│   │   │   ├── bg_remover.py     # rembg integration
│   │   │   ├── tracer.py         # OpenCV + VTracer + Pyclipper offset
│   │   │   ├── nester.py         # Auto Duplicate (Grid & Polygon Nesting)
│   │   │   └── exporter.py       # Layered PDF/SVG generator + Registration Marks
│   │   └── main.py
│   ├── requirements.txt
│   └── Dockerfile
├── docker-compose.yml
└── AI_CONTEXT_SPEC.md
```

---

## 4. Critical Domain Rules (MUST FOLLOW)

### 4.1 Coordinate System & Units
- **Source of Truth:** All dimensions, positions (`x`, `y`), widths, heights, offsets, and mark sizes MUST be stored in **millimeters (mm)**.
- **DPI Conversion:**
  - Print Export: `300 DPI` $\rightarrow$ `px = mm * (300 / 25.4)`
  - Screen Preview: `96 DPI` base scale $\rightarrow$ `px = mm * (96 / 25.4) * zoomScale`
- **Standard Paper Sizes (mm):**
  - `A0`: 841 × 1189
  - `A1`: 594 × 841
  - `A2`: 420 × 594
  - `A3`: 297 × 420
  - `A4`: 210 × 297
  - `Custom`: user-defined `width_mm` × `height_mm`

### 4.2 Auto-Layering Schema (Strict Z-Index Order: Top to Bottom)
Every project MUST maintain these standardized layers in both Konva (Frontend) and PDF/SVG (Backend):
1. `registration_mark` — 4-corner black marks (default: `diameter = 6 mm`, `inset = 5 mm` from paper edges).
2. `die_cut` — Outer cut-through vector path (Spot color: `#FF00FF` / `CutContour`, Overprint Stroke).
3. `kiss_cut` — Half-cut vector path for sticker sheets (Spot color: `#00FFFF` / `KissCut`).
4. `crease` — Fold/score lines (Dashed line, Spot color: `#00FF00` / `Crease`).
5. `print_artwork` — Main raster/vector artwork.
6. `white_ink_mask` — Underbase white mask for clear acrylic/holographic materials (supports `choke_mm`, default `-0.2 mm` inward offset to prevent white edge bleed).

---

## 5. Backend API Contract (MVP)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/v1/image/remove-bg` | Upload image $\rightarrow$ returns transparent PNG URL/base64. |
| `POST` | `/api/v1/image/auto-trace` | Input: image + `offset_mm` (e.g. `2.0`), `choke_mm` (e.g. `-0.2`) $\rightarrow$ returns SVG paths for `die_cut` and `white_ink_mask` in mm. |
| `POST` | `/api/v1/image/quick-trace` | Input: low-res image $\rightarrow$ returns vectorized SVG string via VTracer. |
| `POST` | `/api/v1/layout/duplicate` | Input: item bounding box/polygon, `count`, `spacing_mm`, `paper_size_mm`, `mode` (`grid` \| `nest`) $\rightarrow$ returns array of `{x, y, rotation}` + `overflow_count`. |
| `POST` | `/api/v1/export/prepress` | Input: full Canvas JSON + Layers + `format` (`pdf` \| `svg`) $\rightarrow$ returns downloadable print-ready file with separate layers. |

---

## 6. Phased Implementation Roadmap (For AI Execution)

### Phase 1: Project Scaffolding & Interactive Canvas (Start Here)
1. Initialize `/frontend` (Next.js + TypeScript + Tailwind + shadcn/ui + `react-konva` + `zustand`) and `/backend` (FastAPI).
2. Build the Artboard Canvas with zoom/pan, paper size selector (A0–A4, Custom), and millimeter rulers.
3. Implement **Auto Mark** toggle (draws 4 corner 6mm black marks at 5mm inset on `registration_mark` layer, configurable in Properties Panel).
4. Implement **Layer Panel** with visibility toggle and lock/unlock for all 6 standard layers.
5. Support drag-and-drop image upload (`PNG`, `JPEG`) onto `print_artwork` layer.

### Phase 2: Backend Image & Vector Pipeline
1. Implement `/api/v1/image/remove-bg` using `rembg`.
2. Implement `/api/v1/image/auto-trace` using OpenCV (`findContours`) + Pyclipper (`PyclipperOffset`) to generate smooth Die-Cut & White Ink Choke SVG paths.
3. Connect Frontend buttons ("Remove BG", "Auto Trace") to render returned SVG paths directly onto `die_cut` and `white_ink_mask` Konva layers.
4. Implement `/api/v1/image/quick-trace` using `vtracer`.

### Phase 3: Auto Duplicate & Smart Nesting
1. Build "Duplicate / Auto-Fill" modal (input target count, e.g., 99 copies, spacing in mm).
2. Implement Grid Packing first (respecting paper margins and registration mark safe zones) + overflow warning toast/badge.
3. Upgrade to Polygon Nesting using `shapely`/`pyclipper` for irregular shapes.

### Phase 4: Prepress Export & Production Spec (Optional/Bonus)
1. Implement layered PDF export (`reportlab` / `pymupdf`) preserving exact millimeter dimensions and layer separation.
2. Add Production Spec Form (Product Type: Keychain/Standee/Sticker, Material Thickness: 2mm/3mm/5mm, Quantity) with JSON/PDF export.

---

## 7. Coding Guidelines for AI
- **Do not** hardcode pixel values for physical print dimensions; always compute via `mmToPx(mm, dpi)`.
- Keep Konva Canvas components modular (`Artboard.tsx`, `RegistrationMarksLayer.tsx`, `CutPathLayer.tsx`).
- Validate all FastAPI inputs/outputs with strict Pydantic models.
- Always handle CORS in FastAPI for `http://localhost:3000`.
- When asked to implement a feature, confirm which Phase it belongs to and write clean, production-ready code without placeholder `TODO`s in core logic.