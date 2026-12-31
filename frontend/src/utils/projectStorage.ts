import type {
  ArtworkItem,
  AutoMarkConfig,
  PaperConfig,
  PrepressProjectRecord,
  PrepressProjectSummary,
  ShapeItem,
  TextItem,
  VectorPathItem,
} from '@/types/prepress';
import { calculateRegistrationMarks } from '@/utils/registrationMarks';

const IDB_NAME = 'smart-prepress-db';
const IDB_VERSION = 1;
const IDB_STORE = 'projects';

// Automatic in-memory fallback for Node/Vitest where indexedDB is unavailable.
const MEMORY_STORE = new Map<string, PrepressProjectRecord>();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openProjectDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IDB_NAME, IDB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        const store = db.createObjectStore(IDB_STORE, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('ไม่สามารถเปิด IndexedDB ได้'));
  });
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Generate a lightweight visual SVG thumbnail showing the sheet aspect ratio,
 * 4-corner registration marks, embedded artwork images, and die-cut outlines.
 */
export function generateProjectThumbnailDataUrl(input: {
  paper: PaperConfig;
  autoMark: AutoMarkConfig;
  artworkItems: ArtworkItem[];
  vectorItems: VectorPathItem[];
  shapeItems?: ShapeItem[];
  textItems?: TextItem[];
}): string {
  const { paper, autoMark, artworkItems, vectorItems, shapeItems = [], textItems = [] } = input;
  const thumbW = 240;
  const thumbH = 180;
  const pad = 16;

  const scale = Math.min(
    (thumbW - pad * 2) / Math.max(1, paper.widthMm),
    (thumbH - pad * 2) / Math.max(1, paper.heightMm)
  );
  const sheetW = paper.widthMm * scale;
  const sheetH = paper.heightMm * scale;
  const ox = (thumbW - sheetW) / 2;
  const oy = (thumbH - sheetH) / 2;

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${thumbW}" height="${thumbH}" viewBox="0 0 ${thumbW} ${thumbH}">`,
    `<rect width="${thumbW}" height="${thumbH}" fill="#e2e8f0"/>`,
    `<rect x="${(ox + 2).toFixed(2)}" y="${(oy + 3).toFixed(2)}" width="${sheetW.toFixed(2)}" height="${sheetH.toFixed(2)}" rx="2" fill="#0f172a" opacity="0.18"/>`,
    `<rect x="${ox.toFixed(2)}" y="${oy.toFixed(2)}" width="${sheetW.toFixed(2)}" height="${sheetH.toFixed(2)}" fill="#ffffff" stroke="#94a3b8" stroke-width="1"/>`,
    `<g transform="translate(${ox.toFixed(2)} ${oy.toFixed(2)}) scale(${scale.toFixed(5)})">`,
  ];

  // Artwork items (cap embedded images to 40 for snappy Welcome Screen rendering)
  const visibleArt = artworkItems.slice(0, 40);
  for (const art of visibleArt) {
    if (art.dataUrl && art.dataUrl.length <= 300_000) {
      parts.push(
        `<image href="${escapeXml(art.dataUrl)}" x="0" y="0" width="${art.widthMm.toFixed(2)}" height="${art.heightMm.toFixed(2)}" preserveAspectRatio="none" transform="translate(${art.xMm.toFixed(2)} ${art.yMm.toFixed(2)}) rotate(${art.rotationDeg.toFixed(2)})"/>`
      );
    } else {
      parts.push(
        `<rect x="0" y="0" width="${art.widthMm.toFixed(2)}" height="${art.heightMm.toFixed(2)}" fill="#bae6fd" stroke="#0284c7" stroke-width="${(1 / scale).toFixed(2)}" transform="translate(${art.xMm.toFixed(2)} ${art.yMm.toFixed(2)}) rotate(${art.rotationDeg.toFixed(2)})"/>`
      );
    }
  }

  // Basic vector shapes
  for (const shape of shapeItems.slice(0, 40)) {
    const sw = Math.max(shape.strokeWidthMm, 0.8 / scale);
    const fill = shape.fill === 'transparent' ? 'none' : escapeXml(shape.fill);
    const stroke = escapeXml(shape.stroke);
    if (shape.shapeType === 'rect') {
      parts.push(
        `<rect x="${shape.xMm.toFixed(2)}" y="${shape.yMm.toFixed(2)}" width="${shape.widthMm.toFixed(2)}" height="${shape.heightMm.toFixed(2)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw.toFixed(2)}"/>`
      );
    } else if (shape.shapeType === 'ellipse') {
      parts.push(
        `<ellipse cx="${(shape.xMm + shape.widthMm / 2).toFixed(2)}" cy="${(shape.yMm + shape.heightMm / 2).toFixed(2)}" rx="${(shape.widthMm / 2).toFixed(2)}" ry="${(shape.heightMm / 2).toFixed(2)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw.toFixed(2)}"/>`
      );
    } else if (shape.shapeType === 'path' && shape.svgPathData) {
      const sx = shape.baseWidthMm ? shape.widthMm / shape.baseWidthMm : 1;
      const sy = shape.baseHeightMm ? shape.heightMm / shape.baseHeightMm : 1;
      parts.push(
        `<path d="${escapeXml(shape.svgPathData)}" fill="${fill}" fill-rule="evenodd" stroke="${stroke}" stroke-width="${sw.toFixed(2)}" transform="translate(${shape.xMm.toFixed(2)} ${shape.yMm.toFixed(2)}) rotate(${shape.rotationDeg.toFixed(2)}) scale(${sx.toFixed(4)} ${sy.toFixed(4)})"/>`
      );
    } else if (shape.shapeType === 'line' || shape.shapeType === 'arrow') {
      parts.push(
        `<line x1="${shape.xMm.toFixed(2)}" y1="${shape.yMm.toFixed(2)}" x2="${(shape.xMm + (shape.x2Mm ?? shape.widthMm)).toFixed(2)}" y2="${(shape.yMm + (shape.y2Mm ?? shape.heightMm)).toFixed(2)}" stroke="${stroke}" stroke-width="${sw.toFixed(2)}"/>`
      );
    } else {
      parts.push(
        `<rect x="${shape.xMm.toFixed(2)}" y="${shape.yMm.toFixed(2)}" width="${shape.widthMm.toFixed(2)}" height="${shape.heightMm.toFixed(2)}" rx="${(shape.widthMm * 0.25).toFixed(2)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw.toFixed(2)}"/>`
      );
    }
  }

  // Text items
  for (const txt of textItems.slice(0, 30)) {
    const fontMm = Math.max((txt.fontSizePt * 25.4) / 72, 2.5 / scale);
    parts.push(
      `<text x="${txt.xMm.toFixed(2)}" y="${(txt.yMm + fontMm).toFixed(2)}" font-size="${fontMm.toFixed(2)}" fill="${escapeXml(txt.fill)}">${escapeXml(txt.text.slice(0, 24))}</text>`
    );
  }

  // Die-cut and kiss-cut vector outlines
  for (const vec of vectorItems.slice(0, 60)) {
    if (vec.layerId !== 'die_cut' && vec.layerId !== 'kiss_cut') continue;
    const stroke = vec.layerId === 'die_cut' ? '#ff00ff' : '#06b6d4';
    const sw = Math.max(vec.strokeWidthMm, 1.2 / scale);
    parts.push(
      `<path d="${escapeXml(vec.svgPathData)}" fill="none" stroke="${stroke}" stroke-width="${sw.toFixed(2)}" transform="translate(${vec.xMm.toFixed(2)} ${vec.yMm.toFixed(2)}) rotate(${(vec.rotationDeg ?? 0).toFixed(2)}) scale(${(vec.scaleX ?? 1).toFixed(4)} ${(vec.scaleY ?? 1).toFixed(4)})"/>`
    );
  }

  // 4-corner registration marks
  if (autoMark.enabled) {
    try {
      const res = calculateRegistrationMarks(paper.widthMm, paper.heightMm, autoMark);
      const minR = Math.max(autoMark.diameterMm / 2, 2.2 / scale);
      for (const mark of res.marks) {
        parts.push(
          `<circle cx="${mark.cxMm.toFixed(2)}" cy="${mark.cyMm.toFixed(2)}" r="${minR.toFixed(2)}" fill="${escapeXml(autoMark.color)}"/>`
        );
      }
    } catch {
      // Ignore invalid sheet dimensions during thumbnail generation
    }
  }

  parts.push('</g></svg>');
  return `data:image/svg+xml;base64,${utf8ToBase64(parts.join(''))}`;
}

export function estimateProjectSizeBytes(record: PrepressProjectRecord): number {
  const json = JSON.stringify({ ...record, approxSizeBytes: 0 });
  return new TextEncoder().encode(json).length;
}

export function toProjectSummary(record: PrepressProjectRecord): PrepressProjectSummary {
  return {
    id: record.id,
    name: record.name,
    updatedAt: record.updatedAt,
    paper: { ...record.paper },
    artworkCount: record.artworkItems.length,
    vectorCount: record.vectorItems.length,
    thumbnailDataUrl: record.thumbnailDataUrl,
    approxSizeBytes: record.approxSizeBytes,
  };
}

export async function listSavedProjects(): Promise<PrepressProjectSummary[]> {
  let records: PrepressProjectRecord[];

  if (!hasIndexedDb()) {
    records = Array.from(MEMORY_STORE.values());
  } else {
    try {
      const db = await openProjectDb();
      records = await new Promise<PrepressProjectRecord[]>((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const req = store.getAll();
        req.onsuccess = () => resolve((req.result as PrepressProjectRecord[]) ?? []);
        req.onerror = () => reject(req.error ?? new Error('อ่านรายการโปรเจกต์ไม่สำเร็จ'));
      });
      db.close();
    } catch {
      records = Array.from(MEMORY_STORE.values());
    }
  }

  return records
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .map(toProjectSummary);
}

export async function getSavedProject(id: string): Promise<PrepressProjectRecord | null> {
  if (!hasIndexedDb()) {
    return MEMORY_STORE.get(id) ?? null;
  }
  try {
    const db = await openProjectDb();
    const record = await new Promise<PrepressProjectRecord | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(id);
      req.onsuccess = () => resolve((req.result as PrepressProjectRecord | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('โหลดโปรเจกต์ไม่สำเร็จ'));
    });
    db.close();
    return record;
  } catch {
    return MEMORY_STORE.get(id) ?? null;
  }
}

export async function saveProjectRecord(record: PrepressProjectRecord): Promise<void> {
  if (!hasIndexedDb()) {
    MEMORY_STORE.set(record.id, record);
    return;
  }
  try {
    const db = await openProjectDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = store.put(record);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('บันทึกโปรเจกต์ไม่สำเร็จ'));
    });
    db.close();
  } catch {
    MEMORY_STORE.set(record.id, record);
  }
}

export async function deleteSavedProject(id: string): Promise<void> {
  if (!hasIndexedDb()) {
    MEMORY_STORE.delete(id);
    return;
  }
  try {
    const db = await openProjectDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('ลบโปรเจกต์ไม่สำเร็จ'));
    });
    db.close();
  } catch {
    MEMORY_STORE.delete(id);
  }
}

export function clearInMemoryProjectsForTests(): void {
  MEMORY_STORE.clear();
}

export function serializeProjectFile(record: PrepressProjectRecord): string {
  return JSON.stringify(
    {
      format: 'smart-prepress-project',
      schemaVersion: 1,
      project: record,
    },
    null,
    2
  );
}

export function parseProjectFile(jsonText: string): PrepressProjectRecord {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('ไฟล์โปรเจกต์ไม่ถูกต้อง (ไม่ใช่ JSON)');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('โครงสร้างไฟล์โปรเจกต์ไม่ถูกต้อง');
  }

  const envelope = parsed as { format?: string; project?: unknown };
  const candidate = (envelope.project ?? parsed) as Partial<PrepressProjectRecord>;

  if (
    !candidate.paper ||
    typeof candidate.paper.widthMm !== 'number' ||
    typeof candidate.paper.heightMm !== 'number' ||
    !Array.isArray(candidate.artworkItems) ||
    !Array.isArray(candidate.vectorItems)
  ) {
    throw new Error('ไฟล์นี้ไม่มีข้อมูลหน้ากระดาษหรือเลเยอร์ของ Smart Prepress');
  }

  const now = new Date().toISOString();
  const normalized: PrepressProjectRecord = {
    id:
      typeof candidate.id === 'string' && candidate.id.trim().length > 0
        ? candidate.id
        : `proj_${Date.now()}`,
    name:
      typeof candidate.name === 'string' && candidate.name.trim().length > 0
        ? candidate.name
        : 'Imported Document',
    createdAt: candidate.createdAt ?? now,
    updatedAt: now,
    paper: candidate.paper,
    autoMark: candidate.autoMark ?? {
      enabled: true,
      diameterMm: 6,
      insetMm: 5,
      color: '#000000',
    },
    dieCutOffsetMm:
      typeof candidate.dieCutOffsetMm === 'number' ? candidate.dieCutOffsetMm : 2.0,
    layers: Array.isArray(candidate.layers) ? candidate.layers : [],
    pages: Array.isArray(candidate.pages) ? candidate.pages : undefined,
    activePageId: typeof candidate.activePageId === 'string' ? candidate.activePageId : undefined,
    artworkItems: candidate.artworkItems,
    vectorItems: candidate.vectorItems,
    shapeItems: Array.isArray(candidate.shapeItems) ? candidate.shapeItems : [],
    textItems: Array.isArray(candidate.textItems) ? candidate.textItems : [],
    spec: candidate.spec ?? {
      jobName: candidate.name ?? 'Imported Document',
      customerName: '',
      productType: 'Keychain',
      material: 'Clear Acrylic',
      materialThicknessMm: 3,
      quantity: 100,
      finishType: 'Gloss',
      notes: '',
    },
    thumbnailDataUrl: candidate.thumbnailDataUrl ?? '',
    approxSizeBytes: 0,
  };

  if (!normalized.thumbnailDataUrl) {
    normalized.thumbnailDataUrl = generateProjectThumbnailDataUrl(normalized);
  }
  normalized.approxSizeBytes = estimateProjectSizeBytes(normalized);
  return normalized;
}
