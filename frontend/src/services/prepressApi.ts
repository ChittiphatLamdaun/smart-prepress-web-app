import type {
  ArtworkItem,
  AutoMarkConfig,
  AutoTraceApiResponse,
  DieCutMode,
  DuplicateLayoutApiResponse,
  DuplicateLayoutPayload,
  ExportFormat,
  KeychainHolePosition,
  KeychainHoleStyle,
  LayerMetadata,
  PaperConfig,
  PrepressExportPayload,
  ProductionSpecExportPayload,
  QuickTraceApiResponse,
  RemoveBgApiResponse,
  ShapeBooleanApiResponse,
  ShapeBooleanPayload,
  ShapeItem,
  StandeeBaseShape,
  TextItem,
  VectorPathItem,
} from '@/types/prepress';

const DEFAULT_API_BASE_URL = 'http://localhost:8000';

declare global {
  interface Window {
    pywebview?: {
      api?: {
        save_file_dialog?: (
          filename: string,
          base64Data: string
        ) => Promise<{ saved: boolean; path?: string; cancelled?: boolean; error?: string }>;
        open_project_dialog?: () => Promise<{
          opened: boolean;
          path?: string;
          name?: string;
          content?: string;
          cancelled?: boolean;
          error?: string;
        }>;
        write_text_file?: (
          path: string,
          content: string
        ) => Promise<{ saved: boolean; path?: string; error?: string }>;
        install_update?: (
          downloadUrl: string
        ) => Promise<{ started: boolean; path?: string; error?: string }>;
      };
    };
  }
}

export interface UpdateCheckResponse {
  current_version: string;
  latest_version: string | null;
  update_available: boolean;
  download_url: string | null;
  release_url: string;
  release_notes: string;
  checked_online: boolean;
  message: string;
}

export interface SystemHealthResponse {
  status: string;
  service?: string;
  version?: string;
  desktop_mode?: boolean;
  ai_bg_model_ready?: boolean;
}

export function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL;
  if (configured === 'same-origin') {
    return '';
  }
  if (configured && configured.trim().length > 0) {
    return configured.replace(/\/+$/, '');
  }
  // When served directly by the embedded Desktop FastAPI server (not Next.js dev port 3000)
  if (
    typeof window !== 'undefined' &&
    window.location.protocol.startsWith('http') &&
    window.location.port !== '3000'
  ) {
    return '';
  }
  return DEFAULT_API_BASE_URL;
}

export async function fetchSystemHealthApi(): Promise<SystemHealthResponse> {
  const response = await fetch(`${getApiBaseUrl()}/api/v1/health`, {
    method: 'GET',
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new Error('ไม่สามารถตรวจสอบสถานะ Backend ได้');
  }
  return (await response.json()) as SystemHealthResponse;
}

export async function checkAppUpdateApi(): Promise<UpdateCheckResponse> {
  const response = await fetch(`${getApiBaseUrl()}/api/v1/update/check`, {
    method: 'GET',
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new Error('ไม่สามารถตรวจสอบอัปเดตจาก GitHub Releases ได้');
  }
  return (await response.json()) as UpdateCheckResponse;
}

/**
 * Pure base64 / UTF-8 Data URL decoder returning a standard Blob.
 * Works identically in browsers and Node/Vitest without requiring fetch(dataUrl).
 */
export function dataUrlToBlob(dataUrl: string): Blob {
  const commaIndex = dataUrl.indexOf(',');
  if (!dataUrl.startsWith('data:') || commaIndex === -1) {
    throw new Error('รูปแบบ Data URL ของรูปภาพไม่ถูกต้อง');
  }

  const header = dataUrl.slice(5, commaIndex);
  const body = dataUrl.slice(commaIndex + 1);
  const isBase64 = header.includes(';base64');
  const mimeType = header.split(';')[0] || 'application/octet-stream';

  if (isBase64) {
    const binaryString = atob(body);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i += 1) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
  }

  const decodedText = decodeURIComponent(body);
  return new Blob([decodedText], { type: mimeType });
}

async function parseErrorDetail(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { detail?: unknown };
    if (typeof data.detail === 'string' && data.detail.trim().length > 0) {
      return data.detail;
    }
  } catch {
    // Fall back to HTTP status text
  }
  return `คำขอไปยัง Backend ล้มเหลว (HTTP ${response.status})`;
}

/**
 * Resolve the raster PNG/JPEG Data URL to send to backend image endpoints.
 * Falls back to `item.rasterSourceDataUrl` after Quick Trace converts `dataUrl` to SVG.
 */
export function getRasterSourceDataUrl(item: ArtworkItem): string {
  const candidate = item.rasterSourceDataUrl ?? item.dataUrl;
  if (candidate.startsWith('data:image/svg+xml')) {
    throw new Error('ไม่สามารถประมวลผลภาพ SVG โดยตรงได้ ต้องใช้ไฟล์ PNG หรือ JPEG ต้นฉบับ');
  }
  return candidate;
}

function resolveUploadFilename(originalName: string, blob: Blob): string {
  if (blob.type === 'image/png' && !originalName.toLowerCase().endsWith('.png')) {
    const base = originalName.replace(/\.[^.]+$/, '');
    return `${base || 'artwork'}.png`;
  }
  return originalName;
}

export async function removeBackgroundApi(
  item: ArtworkItem,
  signal?: AbortSignal
): Promise<RemoveBgApiResponse> {
  const blob = dataUrlToBlob(getRasterSourceDataUrl(item));
  const formData = new FormData();
  formData.append('file', blob, resolveUploadFilename(item.name, blob));

  const response = await fetch(`${getApiBaseUrl()}/api/v1/image/remove-bg`, {
    method: 'POST',
    body: formData,
    signal,
  });

  if (!response.ok) {
    throw new Error(await parseErrorDetail(response));
  }
  return (await response.json()) as RemoveBgApiResponse;
}

export interface AutoTraceParams {
  offsetMm: number;
  chokeMm: number;
  dieCutMode?: DieCutMode;
  holeDiameterMm?: number;
  holeEarBorderMm?: number;
  holeStyle?: KeychainHoleStyle;
  holePosition?: KeychainHolePosition;
  holeXMm?: number | null;
  holeYMm?: number | null;
  standeeTabCount?: 1 | 2;
  standeeTabWidthMm?: number;
  standeeTabHeightMm?: number;
  standeeMaterialThicknessMm?: number;
  standeeSlotToleranceMm?: number;
  standeeTabOffsetXMm?: number;
  standeeTabSpacingMm?: number;
  standeeBaseShape?: StandeeBaseShape;
  standeeBaseWidthMm?: number | null;
  standeeBaseHeightMm?: number | null;
}

export async function autoTraceApi(
  item: ArtworkItem,
  params: AutoTraceParams,
  signal?: AbortSignal
): Promise<AutoTraceApiResponse> {
  const blob = dataUrlToBlob(getRasterSourceDataUrl(item));
  const formData = new FormData();
  formData.append('file', blob, resolveUploadFilename(item.name, blob));
  formData.append('offset_mm', String(params.offsetMm));
  formData.append('choke_mm', String(params.chokeMm));
  formData.append('target_width_mm', String(item.widthMm));
  formData.append('target_height_mm', String(item.heightMm));
  if (params.dieCutMode) {
    formData.append('die_cut_mode', params.dieCutMode);
  }
  if (params.holeDiameterMm !== undefined) {
    formData.append('hole_diameter_mm', String(params.holeDiameterMm));
  }
  if (params.holeEarBorderMm !== undefined) {
    formData.append('hole_ear_border_mm', String(params.holeEarBorderMm));
  }
  if (params.holeStyle) {
    formData.append('hole_style', params.holeStyle);
  }
  if (params.holePosition) {
    formData.append('hole_position', params.holePosition);
  }
  if (params.holeXMm !== undefined && params.holeXMm !== null) {
    formData.append('hole_x_mm', String(params.holeXMm));
  }
  if (params.holeYMm !== undefined && params.holeYMm !== null) {
    formData.append('hole_y_mm', String(params.holeYMm));
  }
  if (params.standeeTabCount !== undefined) {
    formData.append('standee_tab_count', String(params.standeeTabCount));
  }
  if (params.standeeTabWidthMm !== undefined) {
    formData.append('standee_tab_width_mm', String(params.standeeTabWidthMm));
  }
  if (params.standeeTabHeightMm !== undefined) {
    formData.append('standee_tab_height_mm', String(params.standeeTabHeightMm));
  }
  if (params.standeeMaterialThicknessMm !== undefined) {
    formData.append('standee_material_thickness_mm', String(params.standeeMaterialThicknessMm));
  }
  if (params.standeeSlotToleranceMm !== undefined) {
    formData.append('standee_slot_tolerance_mm', String(params.standeeSlotToleranceMm));
  }
  if (params.standeeTabOffsetXMm !== undefined) {
    formData.append('standee_tab_offset_x_mm', String(params.standeeTabOffsetXMm));
  }
  if (params.standeeTabSpacingMm !== undefined) {
    formData.append('standee_tab_spacing_mm', String(params.standeeTabSpacingMm));
  }
  if (params.standeeBaseShape) {
    formData.append('standee_base_shape', params.standeeBaseShape);
  }
  if (params.standeeBaseWidthMm !== undefined && params.standeeBaseWidthMm !== null) {
    formData.append('standee_base_width_mm', String(params.standeeBaseWidthMm));
  }
  if (params.standeeBaseHeightMm !== undefined && params.standeeBaseHeightMm !== null) {
    formData.append('standee_base_height_mm', String(params.standeeBaseHeightMm));
  }

  const response = await fetch(`${getApiBaseUrl()}/api/v1/image/auto-trace`, {
    method: 'POST',
    body: formData,
    signal,
  });

  if (!response.ok) {
    throw new Error(await parseErrorDetail(response));
  }
  return (await response.json()) as AutoTraceApiResponse;
}

export async function quickTraceApi(
  item: ArtworkItem,
  params: {
    colormode?: 'color' | 'binary';
    filterSpeckle?: number;
    traceMode?: 'quick' | 'high_quality';
    curveMode?: 'spline' | 'polygon';
    quality?: number;
    sharpness?: number;
    removeBackground?: boolean;
    maxColors?: number | null;
  } = {},
  signal?: AbortSignal
): Promise<QuickTraceApiResponse> {
  const blob = dataUrlToBlob(getRasterSourceDataUrl(item));
  const formData = new FormData();
  formData.append('file', blob, resolveUploadFilename(item.name, blob));
  formData.append('colormode', params.colormode ?? 'color');
  formData.append('filter_speckle', String(params.filterSpeckle ?? 4));
  formData.append('trace_mode', params.traceMode ?? 'quick');
  formData.append('curve_mode', params.curveMode ?? 'spline');
  formData.append('remove_background', String(params.removeBackground ?? true));
  if (params.quality !== undefined) {
    formData.append('quality', String(params.quality));
  }
  if (params.sharpness !== undefined) {
    formData.append('sharpness', String(params.sharpness));
  }
  if (params.maxColors !== undefined && params.maxColors !== null) {
    formData.append('max_colors', String(params.maxColors));
  }

  const response = await fetch(`${getApiBaseUrl()}/api/v1/image/quick-trace`, {
    method: 'POST',
    body: formData,
    signal,
  });

  if (!response.ok) {
    throw new Error(await parseErrorDetail(response));
  }
  return (await response.json()) as QuickTraceApiResponse;
}

export async function duplicateLayoutApi(
  payload: DuplicateLayoutPayload
): Promise<DuplicateLayoutApiResponse> {
  const response = await fetch(`${getApiBaseUrl()}/api/v1/layout/duplicate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(await parseErrorDetail(response));
  }
  return (await response.json()) as DuplicateLayoutApiResponse;
}

export async function booleanShapesApi(
  payload: ShapeBooleanPayload
): Promise<ShapeBooleanApiResponse> {
  const response = await fetch(`${getApiBaseUrl()}/api/v1/shapes/boolean`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(await parseErrorDetail(response));
  }
  return (await response.json()) as ShapeBooleanApiResponse;
}

function parseContentDispositionFilename(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const match = header.match(/filename="?([^";]+)"?/i);
  return match && match[1] ? match[1] : fallback;
}

function shapeItemToSvgPathMm(shape: ShapeItem): {
  d: string;
  closed: boolean;
  scaleX: number;
  scaleY: number;
} {
  const w = shape.widthMm;
  const h = shape.heightMm;

  if (shape.shapeType === 'path' && shape.svgPathData) {
    const baseW = shape.baseWidthMm && shape.baseWidthMm > 0 ? shape.baseWidthMm : w;
    const baseH = shape.baseHeightMm && shape.baseHeightMm > 0 ? shape.baseHeightMm : h;
    return {
      d: shape.svgPathData,
      closed: true,
      scaleX: w / baseW,
      scaleY: h / baseH,
    };
  }

  if (shape.shapeType === 'line' || shape.shapeType === 'arrow') {
    const x2 = shape.x2Mm ?? w;
    const y2 = shape.y2Mm ?? h;
    return {
      d: `M 0 0 L ${x2.toFixed(3)} ${y2.toFixed(3)}`,
      closed: false,
      scaleX: 1,
      scaleY: 1,
    };
  }

  if (shape.shapeType === 'star') {
    const points = Math.min(12, Math.max(3, Math.round(shape.sides ?? 5)));
    const cx = w / 2;
    const cy = h / 2;
    const outerR = Math.max(0.2, Math.min(w, h) / 2);
    const innerR = outerR * 0.44;
    const pts: string[] = [];
    for (let i = 0; i < points * 2; i += 1) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = -Math.PI / 2 + (Math.PI * i) / points;
      const px = cx + r * Math.cos(angle);
      const py = cy + r * Math.sin(angle);
      pts.push(`${i === 0 ? 'M' : 'L'} ${px.toFixed(3)} ${py.toFixed(3)}`);
    }
    return { d: `${pts.join(' ')} Z`, closed: true, scaleX: 1, scaleY: 1 };
  }

  if (shape.shapeType === 'ellipse') {
    const cx = w / 2;
    const cy = h / 2;
    const rx = Math.max(0.1, w / 2);
    const ry = Math.max(0.1, h / 2);
    const segments = 32;
    const pts: string[] = [];
    for (let i = 0; i < segments; i += 1) {
      const angle = (Math.PI * 2 * i) / segments;
      const px = cx + rx * Math.cos(angle);
      const py = cy + ry * Math.sin(angle);
      pts.push(`${i === 0 ? 'M' : 'L'} ${px.toFixed(3)} ${py.toFixed(3)}`);
    }
    return { d: `${pts.join(' ')} Z`, closed: true, scaleX: 1, scaleY: 1 };
  }

  if (shape.shapeType === 'polygon') {
    const sides = Math.min(24, Math.max(3, Math.round(shape.sides ?? 6)));
    const cx = w / 2;
    const cy = h / 2;
    const rx = Math.max(0.1, w / 2);
    const ry = Math.max(0.1, h / 2);
    const pts: string[] = [];
    for (let i = 0; i < sides; i += 1) {
      const angle = -Math.PI / 2 + (Math.PI * 2 * i) / sides;
      const px = cx + rx * Math.cos(angle);
      const py = cy + ry * Math.sin(angle);
      pts.push(`${i === 0 ? 'M' : 'L'} ${px.toFixed(3)} ${py.toFixed(3)}`);
    }
    return { d: `${pts.join(' ')} Z`, closed: true, scaleX: 1, scaleY: 1 };
  }

  return {
    d: `M 0 0 L ${w.toFixed(3)} 0 L ${w.toFixed(3)} ${h.toFixed(3)} L 0 ${h.toFixed(3)} Z`,
    closed: true,
    scaleX: 1,
    scaleY: 1,
  };
}

export function buildPrepressExportPayload(input: {
  filename: string;
  format: ExportFormat;
  paper: PaperConfig;
  autoMark: AutoMarkConfig;
  layers: LayerMetadata[];
  artworkItems: ArtworkItem[];
  vectorItems: VectorPathItem[];
  shapeItems?: ShapeItem[];
  textItems?: TextItem[];
  selectedLayerIds?: string[];
}): PrepressExportPayload {
  const allowedSet = input.selectedLayerIds ? new Set(input.selectedLayerIds) : null;
  const isLayerIncluded = (layerId: string) =>
    allowedSet === null ? true : allowedSet.has(layerId);

  const shapeVectors = (input.shapeItems ?? [])
    .filter((shape) => isLayerIncluded(shape.layerId))
    .map((shape) => {
      const { d, closed, scaleX, scaleY } = shapeItemToSvgPathMm(shape);
      return {
        id: shape.id,
        layer_id: shape.layerId,
        name: shape.name,
        svg_path_data: d,
        x_mm: shape.xMm,
        y_mm: shape.yMm,
        stroke_width_mm: Math.max(0.1, shape.strokeWidthMm),
        closed,
        scale_x: scaleX,
        scale_y: scaleY,
        rotation_deg: shape.rotationDeg,
        fill: shape.fill,
        stroke: shape.stroke,
      };
    });

  const filteredArtworks = input.artworkItems.filter((art) => isLayerIncluded(art.layerId));
  const filteredVectors = input.vectorItems.filter((vec) => isLayerIncluded(vec.layerId));
  const filteredTexts = (input.textItems ?? []).filter((txt) => isLayerIncluded(txt.layerId));

  return {
    filename: input.filename,
    format: input.format,
    paper: {
      preset: input.paper.preset,
      width_mm: input.paper.widthMm,
      height_mm: input.paper.heightMm,
    },
    auto_mark: {
      enabled: input.autoMark.enabled && isLayerIncluded('registration_mark'),
      diameter_mm: input.autoMark.diameterMm,
      inset_mm: input.autoMark.insetMm,
      color: input.autoMark.color,
    },
    layers: input.layers.map((layer) => ({
      id: layer.id,
      name: layer.name,
      color: layer.color,
      visible: layer.visible,
      locked: layer.locked,
      printable:
        allowedSet !== null
          ? allowedSet.has(layer.id)
          : (layer.printable ?? true),
      choke_mm: layer.chokeMm,
    })),
    artwork_items: filteredArtworks.map((art) => ({
      id: art.id,
      name: art.name,
      data_url: art.dataUrl,
      raster_source_data_url: art.rasterSourceDataUrl,
      x_mm: art.xMm,
      y_mm: art.yMm,
      width_mm: art.widthMm,
      height_mm: art.heightMm,
      rotation_deg: art.rotationDeg,
    })),
    vector_items: [
      ...filteredVectors.map((vec) => ({
        id: vec.id,
        layer_id: vec.layerId,
        name: vec.name,
        svg_path_data: vec.svgPathData,
        x_mm: vec.xMm,
        y_mm: vec.yMm,
        stroke_width_mm: vec.strokeWidthMm,
        closed: vec.closed,
        scale_x: vec.scaleX ?? 1,
        scale_y: vec.scaleY ?? 1,
        rotation_deg: vec.rotationDeg ?? 0,
      })),
      ...shapeVectors,
    ],
    text_items: filteredTexts.map((txt) => ({
      id: txt.id,
      layer_id: txt.layerId,
      name: txt.name,
      text: txt.text,
      x_mm: txt.xMm,
      y_mm: txt.yMm,
      font_size_pt: txt.fontSizePt,
      fill: txt.fill,
      rotation_deg: txt.rotationDeg,
    })),
  };
}

export async function exportPrepressApi(
  payload: PrepressExportPayload
): Promise<{ blob: Blob; filename: string }> {
  const response = await fetch(`${getApiBaseUrl()}/api/v1/export/prepress`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(await parseErrorDetail(response));
  }

  const blob = await response.blob();
  const fallback = `${payload.filename}.${payload.format}`;
  const filename = parseContentDispositionFilename(
    response.headers.get('Content-Disposition'),
    fallback
  );
  return { blob, filename };
}

export async function exportProductionSpecApi(
  payload: ProductionSpecExportPayload
): Promise<{ blob: Blob; filename: string }> {
  const response = await fetch(`${getApiBaseUrl()}/api/v1/export/spec`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(await parseErrorDetail(response));
  }

  const blob = await response.blob();
  const fallback = `${payload.job_name}-spec.${payload.format}`;
  const filename = parseContentDispositionFilename(
    response.headers.get('Content-Disposition'),
    fallback
  );
  return { blob, filename };
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma === -1 ? result : result.slice(comma + 1));
    };
    reader.onerror = () => reject(new Error('ไม่สามารถอ่านข้อมูลไฟล์เพื่อบันทึกได้'));
    reader.readAsDataURL(blob);
  });
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function saveTextFileWithDialog(
  filename: string,
  content: string
): Promise<{
  saved: boolean;
  path?: string;
  cancelled?: boolean;
  error?: string;
  method: 'desktop' | 'browser';
}> {
  const saveDialog =
    typeof window !== 'undefined' ? window.pywebview?.api?.save_file_dialog : undefined;
  if (typeof saveDialog === 'function') {
    const res = await saveDialog(filename, utf8ToBase64(content));
    return { ...res, method: 'desktop' };
  }

  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { saved: true, method: 'browser' };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const saveDialog =
    typeof window !== 'undefined' ? window.pywebview?.api?.save_file_dialog : undefined;
  if (typeof saveDialog === 'function') {
    void blobToBase64(blob)
      .then((b64) => saveDialog(filename, b64))
      .catch(() => {
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
    return;
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
