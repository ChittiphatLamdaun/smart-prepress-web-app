import { create } from 'zustand';
import type {
  ActiveRotationHud,
  AlignDirection,
  ArrangeDirection,
  ArtworkItem,
  AutoMarkConfig,
  CanvasDocumentSnapshot,
  ColorMode,
  DieCutMode,
  DisplayUnit,
  DuplicateLayoutApiResponse,
  DuplicateSummary,
  LayerId,
  LiveTransformOverride,
  PageSpec,
  PaperConfig,
  PaperOrientation,
  PaperPreset,
  PointPx,
  ShapeBooleanApiResponse,
  ShapeDashStyle,
  ShapeGradient,
  ShapeItem,
  ShapeShadowPreset,
  ShapeType,
  StandeeBaseApiInfo,
  TextItem,
  ToolMode,
  VectorPathItem,
} from '@/types/prepress';
import {
  computeRotatedBoundsMm,
  normalizeAngleDeg,
  rotateTopLeftAroundCenterMm,
} from '@/utils/transformMath';
import { routeItemKindToLayerId } from '@/utils/layerRouter';
import { DEFAULT_AUTO_MARK_CONFIG } from '@/utils/registrationMarks';
import {
  DEFAULT_PAPER_PRESET,
  getPaperDimensionsMm,
  PAPER_SIZES_MM,
  roundMm,
} from '@/utils/units';

const MAX_HISTORY_ENTRIES = 50;
export const DEFAULT_DIE_CUT_OFFSET_MM = 2.0;

function createInitialPaper(): PaperConfig {
  const { widthMm, heightMm } = PAPER_SIZES_MM[DEFAULT_PAPER_PRESET];
  return {
    preset: DEFAULT_PAPER_PRESET,
    widthMm,
    heightMm,
  };
}

function createPagesFromCount(count: number): PageSpec[] {
  const safeCount = Math.min(50, Math.max(1, Math.round(count) || 1));
  return Array.from({ length: safeCount }, (_, i) => ({
    id: `page_${i + 1}`,
    name: `Page ${i + 1}`,
  }));
}

function createInitialPages(): PageSpec[] {
  return [{ id: 'page_1', name: 'Page 1' }];
}

function captureSnapshot(state: {
  paper: PaperConfig;
  autoMark: AutoMarkConfig;
  pages: PageSpec[];
  activePageId: string;
  artworkItems: ArtworkItem[];
  vectorItems: VectorPathItem[];
  shapeItems: ShapeItem[];
  textItems: TextItem[];
}): CanvasDocumentSnapshot {
  return {
    paper: { ...state.paper },
    autoMark: { ...state.autoMark },
    pages: state.pages.map((p) => ({ ...p })),
    activePageId: state.activePageId,
    artworkItems: state.artworkItems.map((item) => ({ ...item })),
    vectorItems: state.vectorItems.map((item) => ({ ...item })),
    shapeItems: state.shapeItems.map((item) => ({ ...item })),
    textItems: state.textItems.map((item) => ({ ...item })),
  };
}

function pushHistory(past: CanvasDocumentSnapshot[], snapshot: CanvasDocumentSnapshot) {
  const nextPast = [...past, snapshot];
  if (nextPast.length > MAX_HISTORY_ENTRIES) {
    return nextPast.slice(nextPast.length - MAX_HISTORY_ENTRIES);
  }
  return nextPast;
}

export interface AddArtworkInput {
  id?: string;
  name: string;
  layerId?: LayerId;
  pageId?: string;
  dataUrl: string;
  naturalWidthPx: number;
  naturalHeightPx: number;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotationDeg?: number;
}

export interface AddVectorPathInput {
  id?: string;
  kind: VectorPathItem['kind'];
  layerId?: LayerId;
  pageId?: string;
  name: string;
  svgPathData: string;
  xMm?: number;
  yMm?: number;
  strokeWidthMm?: number;
  closed?: boolean;
  sourceArtworkId?: string;
  baseWidthMm?: number;
  baseHeightMm?: number;
  scaleX?: number;
  scaleY?: number;
  rotationDeg?: number;
}

export interface AddShapeInput {
  id?: string;
  shapeType: ShapeType;
  layerId?: LayerId;
  pageId?: string;
  name?: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotationDeg?: number;
  fill?: string;
  fillGradient?: ShapeGradient | null;
  stroke?: string;
  strokeWidthMm?: number;
  dashStyle?: ShapeDashStyle;
  shadowPreset?: ShapeShadowPreset;
  opacity?: number;
  flipX?: boolean;
  flipY?: boolean;
  cornerRadiusMm?: number;
  sides?: number;
  x2Mm?: number;
  y2Mm?: number;
  svgPathData?: string;
  baseWidthMm?: number;
  baseHeightMm?: number;
}

export interface AddTextInput {
  id?: string;
  layerId?: LayerId;
  pageId?: string;
  name?: string;
  text: string;
  xMm: number;
  yMm: number;
  widthMm?: number;
  rotationDeg?: number;
  fontSizePt?: number;
  fontFamily?: string;
  fontStyle?: TextItem['fontStyle'];
  fill?: string;
  stroke?: string;
  strokeWidthMm?: number;
}

export interface ApplyAutoTraceInput {
  dieCutSvgPathMm: string;
  whiteInkSvgPathMm: string;
  offsetMm: number;
  chokeMm: number;
  dieCutMode?: DieCutMode;
  standeeBase?: StandeeBaseApiInfo | null;
  createStandeeBase?: boolean;
}

export interface CropArtworkPayload {
  dataUrl: string;
  naturalWidthPx: number;
  naturalHeightPx: number;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

const SHAPE_DEFAULT_NAMES: Record<ShapeType, string> = {
  rect: 'Rectangle',
  ellipse: 'Ellipse',
  polygon: 'Polygon',
  star: 'Star',
  arrow: 'Arrow',
  line: 'Line',
  path: 'Curve',
};

function reorderArrayItem<T extends { id: string }>(
  list: T[],
  id: string,
  direction: ArrangeDirection
): T[] {
  const idx = list.findIndex((item) => item.id === id);
  if (idx < 0) return list;
  const copy = [...list];
  const [target] = copy.splice(idx, 1);
  if (direction === 'front') {
    copy.push(target);
  } else if (direction === 'back') {
    copy.unshift(target);
  } else if (direction === 'forward') {
    copy.splice(Math.min(copy.length, idx + 1), 0, target);
  } else {
    copy.splice(Math.max(0, idx - 1), 0, target);
  }
  return copy;
}

interface CanvasStoreState {
  paper: PaperConfig;
  autoMark: AutoMarkConfig;
  dieCutOffsetMm: number;
  pages: PageSpec[];
  activePageId: string;
  artworkItems: ArtworkItem[];
  vectorItems: VectorPathItem[];
  shapeItems: ShapeItem[];
  textItems: TextItem[];
  /** Non-persisted live transform overrides for 60fps Konva vector path sync during active drag/transform. */
  liveTransformOverrides: Record<string, LiveTransformOverride>;
  /** Non-persisted live circular protractor HUD state while rotating an object on canvas. */
  activeRotationHud: ActiveRotationHud | null;
  lastDuplicateSummary: DuplicateSummary | null;
  selectedItemId: string | null;
  selectedItemIds: string[];

  zoomScale: number;
  panOffsetPx: PointPx;
  toolMode: ToolMode;
  showSafeZone: boolean;
  cursorPositionMm: PointPx | null;

  past: CanvasDocumentSnapshot[];
  future: CanvasDocumentSnapshot[];

  setPaperPreset: (preset: PaperPreset, orientation?: PaperOrientation) => void;
  setCustomPaperSizeMm: (widthMm: number, heightMm: number) => void;
  togglePaperOrientation: () => void;
  createNewSheet: (options: {
    preset: PaperPreset;
    widthMm: number;
    heightMm: number;
    clearItems?: boolean;
    displayUnit?: DisplayUnit;
    resolutionDpi?: number;
    colorMode?: ColorMode;
    autoMarkEnabled?: boolean;
    pageCount?: number;
  }) => void;
  loadDocumentState: (snapshot: {
    paper: PaperConfig;
    autoMark: AutoMarkConfig;
    dieCutOffsetMm: number;
    pages?: PageSpec[];
    activePageId?: string;
    artworkItems: ArtworkItem[];
    vectorItems: VectorPathItem[];
    shapeItems?: ShapeItem[];
    textItems?: TextItem[];
  }) => void;
  toggleAutoMark: () => void;
  updateAutoMark: (partial: Partial<AutoMarkConfig>) => void;
  setDieCutOffsetMm: (offsetMm: number) => void;

  addPage: () => PageSpec;
  setActivePageId: (pageId: string) => void;
  deletePage: (pageId: string) => boolean;
  setPageCount: (count: number) => void;

  addArtworkItem: (input: AddArtworkInput) => ArtworkItem;
  replaceArtworkImage: (
    id: string,
    payload: {
      dataUrl: string;
      naturalWidthPx?: number;
      naturalHeightPx?: number;
      hasTransparentBg?: boolean;
      isVectorized?: boolean;
    }
  ) => void;
  cropArtworkItem: (artworkId: string, payload: CropArtworkPayload) => void;
  updateArtworkItemMm: (
    id: string,
    partial: Partial<
      Pick<
        ArtworkItem,
        'xMm' | 'yMm' | 'widthMm' | 'heightMm' | 'rotationDeg' | 'flipX' | 'flipY' | 'opacity'
      >
    >,
    recordHistory?: boolean
  ) => void;
  addVectorPathItem: (input: AddVectorPathInput) => VectorPathItem;
  addShapeItem: (input: AddShapeInput) => ShapeItem;
  updateShapeItem: (
    id: string,
    partial: Partial<Omit<ShapeItem, 'id' | 'kind' | 'shapeType'>>,
    recordHistory?: boolean
  ) => void;
  addTextItem: (input: AddTextInput) => TextItem;
  updateTextItem: (
    id: string,
    partial: Partial<Omit<TextItem, 'id' | 'kind'>>,
    recordHistory?: boolean
  ) => void;
  applyFillColorToSelected: (color: string) => boolean;
  applyStrokeColorToSelected: (color: string) => boolean;
  rotateSelectedToDeg: (angleDeg: number) => boolean;
  rotateSelectedByDeg: (deltaDeg: number) => boolean;
  flipSelected: (axis: 'horizontal' | 'vertical') => boolean;
  arrangeSelected: (direction: ArrangeDirection) => boolean;
  alignSelected: (direction: AlignDirection) => boolean;
  setActiveRotationHud: (hud: ActiveRotationHud | null) => void;
  applyAutoTraceResult: (artworkId: string, payload: ApplyAutoTraceInput) => void;
  applyDuplicatePlacements: (
    sourceArtworkId: string,
    response: DuplicateLayoutApiResponse
  ) => void;
  clearDuplicateSummary: () => void;
  clearArtworkTraces: (artworkId: string) => void;
  setLiveTransformOverride: (artworkId: string, override: LiveTransformOverride) => void;
  clearLiveTransformOverride: (artworkId: string) => void;
  removeItemsOnLayer: (layerId: LayerId) => void;
  removeItem: (id: string) => void;
  removeSelectedItems: () => number;
  moveSelectedItemsByMm: (dxMm: number, dyMm: number, recordHistory?: boolean) => boolean;
  groupSelectedItems: () => string | null;
  ungroupSelectedItems: () => boolean;
  applyBooleanShapeResult: (response: ShapeBooleanApiResponse) => ShapeItem[];
  selectItem: (id: string | null) => void;
  toggleSelectItem: (id: string) => void;
  selectItems: (ids: string[]) => void;
  selectAllOnActivePage: (allowedLayerIds?: Set<string>) => void;

  setViewport: (zoomScale: number, panOffsetPx: PointPx) => void;
  setZoomScale: (zoomScale: number) => void;
  setPanOffsetPx: (panOffsetPx: PointPx) => void;
  setToolMode: (mode: ToolMode) => void;
  toggleSafeZone: () => void;
  setCursorPositionMm: (pos: PointPx | null) => void;

  undo: () => void;
  redo: () => void;
  resetDocument: () => void;
}

function generateItemId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function expandIdsWithGroups(
  state: {
    artworkItems: ArtworkItem[];
    shapeItems: ShapeItem[];
    textItems: TextItem[];
  },
  rawIds: string[]
): string[] {
  const idSet = new Set(rawIds);
  const groupIds = new Set<string>();

  for (const a of state.artworkItems) {
    if (idSet.has(a.id) && a.groupId) groupIds.add(a.groupId);
  }
  for (const s of state.shapeItems) {
    if (idSet.has(s.id) && s.groupId) groupIds.add(s.groupId);
  }
  for (const t of state.textItems) {
    if (idSet.has(t.id) && t.groupId) groupIds.add(t.groupId);
  }

  if (groupIds.size > 0) {
    for (const a of state.artworkItems) {
      if (a.groupId && groupIds.has(a.groupId)) idSet.add(a.id);
    }
    for (const s of state.shapeItems) {
      if (s.groupId && groupIds.has(s.groupId)) idSet.add(s.id);
    }
    for (const t of state.textItems) {
      if (t.groupId && groupIds.has(t.groupId)) idSet.add(t.id);
    }
  }

  return Array.from(idSet);
}

export const useCanvasStore = create<CanvasStoreState>((set, get) => ({
  paper: createInitialPaper(),
  autoMark: { ...DEFAULT_AUTO_MARK_CONFIG },
  dieCutOffsetMm: DEFAULT_DIE_CUT_OFFSET_MM,
  pages: createInitialPages(),
  activePageId: 'page_1',
  artworkItems: [],
  vectorItems: [],
  shapeItems: [],
  textItems: [],
  liveTransformOverrides: {},
  activeRotationHud: null,
  lastDuplicateSummary: null,
  selectedItemId: null,
  selectedItemIds: [],

  zoomScale: 0.25,
  panOffsetPx: { x: 40, y: 24 },
  toolMode: 'select',
  showSafeZone: true,
  cursorPositionMm: null,

  past: [],
  future: [],

  setPaperPreset: (preset, orientation = 'portrait') =>
    set((state) => {
      if (preset === 'Custom') {
        return {
          past: pushHistory(state.past, captureSnapshot(state)),
          future: [],
          paper: { ...state.paper, preset: 'Custom' },
        };
      }
      const dims = getPaperDimensionsMm(preset, orientation);
      return {
        past: pushHistory(state.past, captureSnapshot(state)),
        future: [],
        paper: {
          ...state.paper,
          preset,
          widthMm: dims.widthMm,
          heightMm: dims.heightMm,
        },
        lastDuplicateSummary: null,
      };
    }),

  setCustomPaperSizeMm: (widthMm, heightMm) =>
    set((state) => {
      if (!Number.isFinite(widthMm) || !Number.isFinite(heightMm) || widthMm <= 0 || heightMm <= 0) {
        return state;
      }
      return {
        past: pushHistory(state.past, captureSnapshot(state)),
        future: [],
        paper: {
          ...state.paper,
          preset: 'Custom',
          widthMm: roundMm(widthMm, 2),
          heightMm: roundMm(heightMm, 2),
        },
        lastDuplicateSummary: null,
      };
    }),

  togglePaperOrientation: () =>
    set((state) => ({
      past: pushHistory(state.past, captureSnapshot(state)),
      future: [],
      paper: {
        ...state.paper,
        widthMm: state.paper.heightMm,
        heightMm: state.paper.widthMm,
      },
      lastDuplicateSummary: null,
    })),

  createNewSheet: ({
    preset,
    widthMm,
    heightMm,
    clearItems = false,
    displayUnit,
    resolutionDpi,
    colorMode,
    autoMarkEnabled,
    pageCount,
  }) =>
    set((state) => {
      if (!Number.isFinite(widthMm) || !Number.isFinite(heightMm) || widthMm <= 0 || heightMm <= 0) {
        return state;
      }
      const nextPages =
        pageCount !== undefined
          ? createPagesFromCount(pageCount)
          : clearItems
            ? createInitialPages()
            : state.pages;
      const nextActivePageId = nextPages.some((p) => p.id === state.activePageId)
        ? state.activePageId
        : nextPages[0].id;
      return {
        past: pushHistory(state.past, captureSnapshot(state)),
        future: [],
        paper: {
          preset,
          widthMm: roundMm(widthMm, 2),
          heightMm: roundMm(heightMm, 2),
          displayUnit: displayUnit ?? state.paper.displayUnit ?? 'mm',
          resolutionDpi: resolutionDpi ?? state.paper.resolutionDpi ?? 300,
          colorMode: colorMode ?? state.paper.colorMode ?? 'CMYK',
        },
        autoMark:
          autoMarkEnabled !== undefined
            ? { ...state.autoMark, enabled: autoMarkEnabled }
            : state.autoMark,
        pages: nextPages,
        activePageId: nextActivePageId,
        artworkItems: clearItems ? [] : state.artworkItems,
        vectorItems: clearItems ? [] : state.vectorItems,
        shapeItems: clearItems ? [] : state.shapeItems,
        textItems: clearItems ? [] : state.textItems,
        selectedItemId: clearItems ? null : state.selectedItemId,
        selectedItemIds: clearItems ? [] : state.selectedItemIds,
        liveTransformOverrides: {},
        lastDuplicateSummary: null,
      };
    }),

  loadDocumentState: (snapshot) => {
    const pages =
      snapshot.pages && snapshot.pages.length > 0
        ? snapshot.pages.map((p) => ({ ...p }))
        : createInitialPages();
    const activePageId =
      snapshot.activePageId && pages.some((p) => p.id === snapshot.activePageId)
        ? snapshot.activePageId
        : pages[0].id;
    const deduplicateById = <T extends { id: string }>(items: T[]): T[] => {
      const seen = new Set<string>();
      const out: T[] = [];
      for (const item of items) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          out.push({ ...item });
        }
      }
      return out;
    };

    set({
      paper: { ...snapshot.paper },
      autoMark: { ...snapshot.autoMark },
      dieCutOffsetMm: snapshot.dieCutOffsetMm,
      pages,
      activePageId,
      artworkItems: deduplicateById(snapshot.artworkItems),
      vectorItems: deduplicateById(snapshot.vectorItems),
      shapeItems: deduplicateById(snapshot.shapeItems ?? []),
      textItems: deduplicateById(snapshot.textItems ?? []),
      selectedItemId: null,
      selectedItemIds: [],
      liveTransformOverrides: {},
      lastDuplicateSummary: null,
      past: [],
      future: [],
    });
  },

  toggleAutoMark: () =>
    set((state) => ({
      past: pushHistory(state.past, captureSnapshot(state)),
      future: [],
      autoMark: { ...state.autoMark, enabled: !state.autoMark.enabled },
    })),

  updateAutoMark: (partial) =>
    set((state) => ({
      past: pushHistory(state.past, captureSnapshot(state)),
      future: [],
      autoMark: { ...state.autoMark, ...partial },
    })),

  setDieCutOffsetMm: (offsetMm) => {
    if (!Number.isFinite(offsetMm) || offsetMm < 0) return;
    set({ dieCutOffsetMm: roundMm(offsetMm, 2) });
  },

  addPage: () => {
    const state = get();
    const existingNums = state.pages
      .map((p) => {
        const match = /^Page (\d+)$/.exec(p.name);
        return match ? Number(match[1]) : 0;
      })
      .filter((n) => n > 0);
    const nextNum = existingNums.length > 0 ? Math.max(...existingNums) + 1 : state.pages.length + 1;
    const newPage: PageSpec = {
      id: generateItemId('page'),
      name: `Page ${nextNum}`,
    };
    set((prev) => ({
      past: pushHistory(prev.past, captureSnapshot(prev)),
      future: [],
      pages: [...prev.pages, newPage],
      activePageId: newPage.id,
      selectedItemId: null,
      selectedItemIds: [],
    }));
    return newPage;
  },

  setActivePageId: (pageId) =>
    set((state) => {
      if (!state.pages.some((p) => p.id === pageId)) return state;
      return {
        activePageId: pageId,
        selectedItemId: null,
        selectedItemIds: [],
      };
    }),

  deletePage: (pageId) => {
    const state = get();
    if (state.pages.length <= 1) return false;
    const idx = state.pages.findIndex((p) => p.id === pageId);
    if (idx < 0) return false;
    const nextPages = state.pages.filter((p) => p.id !== pageId);
    const fallbackPage = nextPages[Math.min(idx, nextPages.length - 1)];
    set((prev) => ({
      past: pushHistory(prev.past, captureSnapshot(prev)),
      future: [],
      pages: nextPages,
      activePageId:
        prev.activePageId === pageId ? fallbackPage.id : prev.activePageId,
      artworkItems: prev.artworkItems.filter((item) => item.pageId !== pageId),
      vectorItems: prev.vectorItems.filter((item) => item.pageId !== pageId),
      shapeItems: prev.shapeItems.filter((item) => item.pageId !== pageId),
      textItems: prev.textItems.filter((item) => item.pageId !== pageId),
      selectedItemId: null,
      selectedItemIds: [],
    }));
    return true;
  },

  setPageCount: (count) =>
    set((state) => {
      const target = Math.min(50, Math.max(1, Math.round(count) || 1));
      if (target === state.pages.length) return state;

      if (target > state.pages.length) {
        const additions: PageSpec[] = [];
        for (let i = state.pages.length + 1; i <= target; i += 1) {
          additions.push({ id: `page_${i}_${generateItemId('p').slice(-4)}`, name: `Page ${i}` });
        }
        return {
          past: pushHistory(state.past, captureSnapshot(state)),
          future: [],
          pages: [...state.pages, ...additions],
        };
      }

      const nextPages = state.pages.slice(0, target);
      const keptIds = new Set(nextPages.map((p) => p.id));
      return {
        past: pushHistory(state.past, captureSnapshot(state)),
        future: [],
        pages: nextPages,
        activePageId: keptIds.has(state.activePageId)
          ? state.activePageId
          : nextPages[nextPages.length - 1].id,
        artworkItems: state.artworkItems.filter((item) => !item.pageId || keptIds.has(item.pageId)),
        vectorItems: state.vectorItems.filter((item) => !item.pageId || keptIds.has(item.pageId)),
        shapeItems: state.shapeItems.filter((item) => !item.pageId || keptIds.has(item.pageId)),
        textItems: state.textItems.filter((item) => !item.pageId || keptIds.has(item.pageId)),
        selectedItemId: null,
        selectedItemIds: [],
      };
    }),

  addArtworkItem: (input) => {
    const activePageId = get().activePageId;
    const newItem: ArtworkItem = {
      id: input.id ?? generateItemId('art'),
      kind: 'raster_artwork',
      layerId: input.layerId ?? routeItemKindToLayerId('raster_artwork'),
      pageId: input.pageId ?? activePageId,
      name: input.name,
      dataUrl: input.dataUrl,
      rasterSourceDataUrl: input.dataUrl.startsWith('data:image/svg+xml')
        ? undefined
        : input.dataUrl,
      originalRasterDataUrl: input.dataUrl.startsWith('data:image/svg+xml')
        ? undefined
        : input.dataUrl,
      naturalWidthPx: input.naturalWidthPx,
      naturalHeightPx: input.naturalHeightPx,
      xMm: roundMm(input.xMm, 2),
      yMm: roundMm(input.yMm, 2),
      widthMm: roundMm(input.widthMm, 2),
      heightMm: roundMm(input.heightMm, 2),
      rotationDeg: roundMm(input.rotationDeg ?? 0, 2),
    };

    set((state) => ({
      past: pushHistory(state.past, captureSnapshot(state)),
      future: [],
      artworkItems: [...state.artworkItems, newItem],
      selectedItemId: newItem.id,
      selectedItemIds: [newItem.id],
    }));

    return newItem;
  },

  replaceArtworkImage: (id, payload) =>
    set((state) => {
      const exists = state.artworkItems.some((item) => item.id === id);
      if (!exists) return state;

      const isSvgReplacement = payload.dataUrl.startsWith('data:image/svg+xml');
      return {
        past: pushHistory(state.past, captureSnapshot(state)),
        future: [],
        artworkItems: state.artworkItems.map((item) => {
          if (item.id !== id) return item;
          const preservedRaster =
            item.rasterSourceDataUrl ??
            (item.dataUrl.startsWith('data:image/svg+xml') ? undefined : item.dataUrl);
          const preservedOriginal =
            item.originalRasterDataUrl ??
            preservedRaster ??
            (isSvgReplacement ? undefined : payload.dataUrl);
          return {
            ...item,
            dataUrl: payload.dataUrl,
            rasterSourceDataUrl: isSvgReplacement ? preservedRaster : payload.dataUrl,
            originalRasterDataUrl: preservedOriginal,
            naturalWidthPx: payload.naturalWidthPx ?? item.naturalWidthPx,
            naturalHeightPx: payload.naturalHeightPx ?? item.naturalHeightPx,
            hasTransparentBg: payload.hasTransparentBg ?? item.hasTransparentBg,
            isVectorized: isSvgReplacement
              ? (payload.isVectorized ?? true)
              : (payload.isVectorized ?? false),
          };
        }),
      };
    }),

  cropArtworkItem: (artworkId, payload) =>
    set((state) => {
      const exists = state.artworkItems.some((item) => item.id === artworkId);
      if (!exists) return state;

      const nextOverrides = { ...state.liveTransformOverrides };
      delete nextOverrides[artworkId];

      return {
        past: pushHistory(state.past, captureSnapshot(state)),
        future: [],
        artworkItems: state.artworkItems.map((item) =>
          item.id === artworkId
            ? {
                ...item,
                dataUrl: payload.dataUrl,
                rasterSourceDataUrl: payload.dataUrl.startsWith('data:image/svg+xml')
                  ? item.rasterSourceDataUrl
                  : payload.dataUrl,
                originalRasterDataUrl: payload.dataUrl.startsWith('data:image/svg+xml')
                  ? item.originalRasterDataUrl
                  : payload.dataUrl,
                naturalWidthPx: Math.max(1, Math.round(payload.naturalWidthPx)),
                naturalHeightPx: Math.max(1, Math.round(payload.naturalHeightPx)),
                xMm: roundMm(payload.xMm, 2),
                yMm: roundMm(payload.yMm, 2),
                widthMm: Math.max(1, roundMm(payload.widthMm, 2)),
                heightMm: Math.max(1, roundMm(payload.heightMm, 2)),
                isVectorized: false,
              }
            : item
        ),
        // Drop stale die-cut/white-ink traces tied to the uncropped image
        vectorItems: state.vectorItems.filter((vec) => vec.sourceArtworkId !== artworkId),
        liveTransformOverrides: nextOverrides,
      };
    }),

  updateArtworkItemMm: (id, partial, recordHistory = true) =>
    set((state) => {
      let updatedArtwork: ArtworkItem | null = null;
      const updatedArtworks = state.artworkItems.map((item) => {
        if (item.id !== id) return item;
        const next: ArtworkItem = {
          ...item,
          xMm: partial.xMm !== undefined ? roundMm(partial.xMm, 2) : item.xMm,
          yMm: partial.yMm !== undefined ? roundMm(partial.yMm, 2) : item.yMm,
          widthMm:
            partial.widthMm !== undefined
              ? Math.max(1, roundMm(partial.widthMm, 2))
              : item.widthMm,
          heightMm:
            partial.heightMm !== undefined
              ? Math.max(1, roundMm(partial.heightMm, 2))
              : item.heightMm,
          rotationDeg:
            partial.rotationDeg !== undefined
              ? normalizeAngleDeg(partial.rotationDeg)
              : item.rotationDeg,
          flipX: partial.flipX !== undefined ? partial.flipX : item.flipX,
          flipY: partial.flipY !== undefined ? partial.flipY : item.flipY,
          opacity:
            partial.opacity !== undefined
              ? Math.min(1, Math.max(0.05, partial.opacity))
              : item.opacity,
        };
        updatedArtwork = next;
        return next;
      });

      const targetArtwork = updatedArtwork as ArtworkItem | null;
      const updatedVectors = targetArtwork
        ? state.vectorItems.map((vec) => {
            if (vec.sourceArtworkId !== id) return vec;
            const baseW = vec.baseWidthMm && vec.baseWidthMm > 0 ? vec.baseWidthMm : targetArtwork.widthMm;
            const baseH = vec.baseHeightMm && vec.baseHeightMm > 0 ? vec.baseHeightMm : targetArtwork.heightMm;
            return {
              ...vec,
              xMm: targetArtwork.xMm,
              yMm: targetArtwork.yMm,
              rotationDeg: targetArtwork.rotationDeg,
              scaleX: targetArtwork.widthMm / baseW,
              scaleY: targetArtwork.heightMm / baseH,
            };
          })
        : state.vectorItems;

      const nextOverrides = { ...state.liveTransformOverrides };
      delete nextOverrides[id];

      return {
        past: recordHistory
          ? pushHistory(state.past, captureSnapshot(state))
          : state.past,
        future: recordHistory ? [] : state.future,
        artworkItems: updatedArtworks,
        vectorItems: updatedVectors,
        liveTransformOverrides: nextOverrides,
      };
    }),

  addVectorPathItem: (input) => {
    const activePageId = get().activePageId;
    const newItem: VectorPathItem = {
      id: input.id ?? generateItemId('vec'),
      kind: input.kind,
      layerId: input.layerId ?? routeItemKindToLayerId(input.kind),
      pageId: input.pageId ?? activePageId,
      name: input.name,
      svgPathData: input.svgPathData,
      xMm: roundMm(input.xMm ?? 0, 2),
      yMm: roundMm(input.yMm ?? 0, 2),
      strokeWidthMm: input.strokeWidthMm ?? 0.25,
      closed: input.closed ?? true,
      sourceArtworkId: input.sourceArtworkId,
      baseWidthMm: input.baseWidthMm,
      baseHeightMm: input.baseHeightMm,
      scaleX: input.scaleX ?? 1,
      scaleY: input.scaleY ?? 1,
      rotationDeg: input.rotationDeg ?? 0,
    };

    set((state) => ({
      past: pushHistory(state.past, captureSnapshot(state)),
      future: [],
      vectorItems: [...state.vectorItems, newItem],
    }));

    return newItem;
  },

  addShapeItem: (input) => {
    const state = get();
    const countOfType = state.shapeItems.filter((s) => s.shapeType === input.shapeType).length;
    const defaultName =
      countOfType === 0
        ? SHAPE_DEFAULT_NAMES[input.shapeType]
        : `${SHAPE_DEFAULT_NAMES[input.shapeType]} ${countOfType + 1}`;
    const newItem: ShapeItem = {
      id: input.id ?? generateItemId('shp'),
      kind: 'shape',
      shapeType: input.shapeType,
      layerId: input.layerId ?? 'print_artwork',
      pageId: input.pageId ?? state.activePageId,
      name: input.name?.trim() || defaultName,
      xMm: roundMm(input.xMm, 2),
      yMm: roundMm(input.yMm, 2),
      widthMm: input.shapeType === 'line' ? roundMm(input.widthMm, 2) : Math.max(1, roundMm(input.widthMm, 2)),
      heightMm: input.shapeType === 'line' ? roundMm(input.heightMm, 2) : Math.max(1, roundMm(input.heightMm, 2)),
      rotationDeg: roundMm(input.rotationDeg ?? 0, 2),
      fill: input.fill ?? (input.shapeType === 'line' ? 'transparent' : '#e0f2fe'),
      fillGradient: input.fillGradient ?? null,
      stroke: input.stroke ?? '#0f172a',
      strokeWidthMm: Math.max(0, roundMm(input.strokeWidthMm ?? 0.5, 2)),
      dashStyle: input.dashStyle ?? 'solid',
      shadowPreset: input.shadowPreset ?? 'none',
      opacity: input.opacity ?? 1,
      flipX: input.flipX ?? false,
      flipY: input.flipY ?? false,
      cornerRadiusMm: input.cornerRadiusMm ?? 0,
      sides: input.sides ?? (input.shapeType === 'polygon' ? 6 : input.shapeType === 'star' ? 5 : undefined),
      x2Mm: input.x2Mm !== undefined ? roundMm(input.x2Mm, 2) : undefined,
      y2Mm: input.y2Mm !== undefined ? roundMm(input.y2Mm, 2) : undefined,
      svgPathData: input.svgPathData,
      baseWidthMm: input.baseWidthMm,
      baseHeightMm: input.baseHeightMm,
    };

    set((prev) => ({
      past: pushHistory(prev.past, captureSnapshot(prev)),
      future: [],
      shapeItems: [...prev.shapeItems, newItem],
      selectedItemId: newItem.id,
      selectedItemIds: [newItem.id],
    }));

    return newItem;
  },

  updateShapeItem: (id, partial, recordHistory = true) =>
    set((state) => ({
      past: recordHistory ? pushHistory(state.past, captureSnapshot(state)) : state.past,
      future: recordHistory ? [] : state.future,
      shapeItems: state.shapeItems.map((item) => {
        if (item.id !== id) return item;
        return {
          ...item,
          ...partial,
          xMm: partial.xMm !== undefined ? roundMm(partial.xMm, 2) : item.xMm,
          yMm: partial.yMm !== undefined ? roundMm(partial.yMm, 2) : item.yMm,
          widthMm:
            partial.widthMm !== undefined
              ? item.shapeType === 'line'
                ? roundMm(partial.widthMm, 2)
                : Math.max(1, roundMm(partial.widthMm, 2))
              : item.widthMm,
          heightMm:
            partial.heightMm !== undefined
              ? item.shapeType === 'line'
                ? roundMm(partial.heightMm, 2)
                : Math.max(1, roundMm(partial.heightMm, 2))
              : item.heightMm,
          rotationDeg:
            partial.rotationDeg !== undefined ? roundMm(partial.rotationDeg, 2) : item.rotationDeg,
          strokeWidthMm:
            partial.strokeWidthMm !== undefined
              ? Math.max(0, roundMm(partial.strokeWidthMm, 2))
              : item.strokeWidthMm,
          cornerRadiusMm:
            partial.cornerRadiusMm !== undefined
              ? Math.max(0, roundMm(partial.cornerRadiusMm, 2))
              : item.cornerRadiusMm,
          sides:
            partial.sides !== undefined
              ? Math.min(24, Math.max(3, Math.round(partial.sides)))
              : item.sides,
        };
      }),
    })),

  addTextItem: (input) => {
    const state = get();
    const count = state.textItems.length;
    const newItem: TextItem = {
      id: input.id ?? generateItemId('txt'),
      kind: 'text',
      layerId: input.layerId ?? 'print_artwork',
      pageId: input.pageId ?? state.activePageId,
      name: input.name?.trim() || (input.text.trim().slice(0, 18) || `Text ${count + 1}`),
      text: input.text,
      xMm: roundMm(input.xMm, 2),
      yMm: roundMm(input.yMm, 2),
      widthMm: input.widthMm !== undefined ? Math.max(5, roundMm(input.widthMm, 2)) : undefined,
      rotationDeg: roundMm(input.rotationDeg ?? 0, 2),
      fontSizePt: Math.max(4, roundMm(input.fontSizePt ?? 24, 1)),
      fontFamily: input.fontFamily ?? 'Tahoma, "Noto Sans Thai", sans-serif',
      fontStyle: input.fontStyle ?? 'normal',
      fill: input.fill ?? '#0f172a',
      stroke: input.stroke,
      strokeWidthMm: input.strokeWidthMm,
    };

    set((prev) => ({
      past: pushHistory(prev.past, captureSnapshot(prev)),
      future: [],
      textItems: [...prev.textItems, newItem],
      selectedItemId: newItem.id,
      selectedItemIds: [newItem.id],
    }));

    return newItem;
  },

  updateTextItem: (id, partial, recordHistory = true) =>
    set((state) => ({
      past: recordHistory ? pushHistory(state.past, captureSnapshot(state)) : state.past,
      future: recordHistory ? [] : state.future,
      textItems: state.textItems.map((item) => {
        if (item.id !== id) return item;
        const nextText = partial.text !== undefined ? partial.text : item.text;
        return {
          ...item,
          ...partial,
          text: nextText,
          name:
            partial.name !== undefined
              ? partial.name
              : partial.text !== undefined
                ? nextText.trim().slice(0, 18) || item.name
                : item.name,
          xMm: partial.xMm !== undefined ? roundMm(partial.xMm, 2) : item.xMm,
          yMm: partial.yMm !== undefined ? roundMm(partial.yMm, 2) : item.yMm,
          fontSizePt:
            partial.fontSizePt !== undefined
              ? Math.max(4, roundMm(partial.fontSizePt, 1))
              : item.fontSizePt,
          rotationDeg:
            partial.rotationDeg !== undefined ? roundMm(partial.rotationDeg, 2) : item.rotationDeg,
        };
      }),
    })),

  applyFillColorToSelected: (color) => {
    const state = get();
    const id = state.selectedItemId;
    if (!id) return false;
    if (state.shapeItems.some((s) => s.id === id)) {
      get().updateShapeItem(id, { fill: color }, true);
      return true;
    }
    if (state.textItems.some((t) => t.id === id)) {
      get().updateTextItem(id, { fill: color }, true);
      return true;
    }
    return false;
  },

  applyStrokeColorToSelected: (color) => {
    const state = get();
    const id = state.selectedItemId;
    if (!id) return false;
    if (state.shapeItems.some((s) => s.id === id)) {
      get().updateShapeItem(id, { stroke: color }, true);
      return true;
    }
    if (state.textItems.some((t) => t.id === id)) {
      get().updateTextItem(id, { stroke: color, strokeWidthMm: 0.25 }, true);
      return true;
    }
    return false;
  },

  rotateSelectedToDeg: (angleDeg) => {
    const state = get();
    const id = state.selectedItemId;
    if (!id || !Number.isFinite(angleDeg)) return false;

    const art = state.artworkItems.find((a) => a.id === id);
    if (art) {
      const next = rotateTopLeftAroundCenterMm(
        art.xMm,
        art.yMm,
        art.widthMm,
        art.heightMm,
        art.rotationDeg,
        angleDeg
      );
      get().updateArtworkItemMm(id, next, true);
      return true;
    }

    const shp = state.shapeItems.find((s) => s.id === id);
    if (shp) {
      if (shp.shapeType === 'ellipse' || shp.shapeType === 'polygon' || shp.shapeType === 'star') {
        get().updateShapeItem(id, { rotationDeg: normalizeAngleDeg(angleDeg) }, true);
      } else {
        const next = rotateTopLeftAroundCenterMm(
          shp.xMm,
          shp.yMm,
          shp.widthMm,
          shp.heightMm,
          shp.rotationDeg,
          angleDeg
        );
        get().updateShapeItem(id, next, true);
      }
      return true;
    }

    const txt = state.textItems.find((t) => t.id === id);
    if (txt) {
      get().updateTextItem(id, { rotationDeg: normalizeAngleDeg(angleDeg) }, true);
      return true;
    }
    return false;
  },

  rotateSelectedByDeg: (deltaDeg) => {
    const state = get();
    const id = state.selectedItemId;
    if (!id) return false;
    const current =
      state.artworkItems.find((a) => a.id === id)?.rotationDeg ??
      state.shapeItems.find((s) => s.id === id)?.rotationDeg ??
      state.textItems.find((t) => t.id === id)?.rotationDeg;
    if (current === undefined) return false;
    return get().rotateSelectedToDeg(current + deltaDeg);
  },

  flipSelected: (axis) => {
    const state = get();
    const id = state.selectedItemId;
    if (!id) return false;

    const art = state.artworkItems.find((a) => a.id === id);
    if (art) {
      const mirrored = rotateTopLeftAroundCenterMm(
        art.xMm,
        art.yMm,
        art.widthMm,
        art.heightMm,
        art.rotationDeg,
        -art.rotationDeg
      );
      get().updateArtworkItemMm(
        id,
        {
          ...mirrored,
          ...(axis === 'horizontal' ? { flipX: !art.flipX } : { flipY: !art.flipY }),
        },
        true
      );
      return true;
    }

    const shp = state.shapeItems.find((s) => s.id === id);
    if (shp) {
      const isCentered =
        shp.shapeType === 'ellipse' || shp.shapeType === 'polygon' || shp.shapeType === 'star';
      if (shp.shapeType === 'line' || shp.shapeType === 'arrow') {
        const dx = shp.x2Mm ?? shp.widthMm;
        const dy = shp.y2Mm ?? shp.heightMm;
        const nextRot = normalizeAngleDeg(-shp.rotationDeg);
        if (axis === 'horizontal') {
          get().updateShapeItem(
            id,
            {
              xMm: roundMm(shp.xMm + dx, 2),
              widthMm: roundMm(-dx, 2),
              x2Mm: roundMm(-dx, 2),
              rotationDeg: nextRot,
            },
            true
          );
        } else {
          get().updateShapeItem(
            id,
            {
              yMm: roundMm(shp.yMm + dy, 2),
              heightMm: roundMm(-dy, 2),
              y2Mm: roundMm(-dy, 2),
              rotationDeg: nextRot,
            },
            true
          );
        }
        return true;
      }

      if (isCentered) {
        get().updateShapeItem(
          id,
          {
            rotationDeg: normalizeAngleDeg(-shp.rotationDeg),
            ...(axis === 'horizontal' ? { flipX: !shp.flipX } : { flipY: !shp.flipY }),
          },
          true
        );
        return true;
      }

      const mirrored = rotateTopLeftAroundCenterMm(
        shp.xMm,
        shp.yMm,
        shp.widthMm,
        shp.heightMm,
        shp.rotationDeg,
        -shp.rotationDeg
      );
      const nextGradient = shp.fillGradient
        ? {
            ...shp.fillGradient,
            angleDeg:
              axis === 'horizontal'
                ? normalizeAngleDeg(180 - shp.fillGradient.angleDeg)
                : normalizeAngleDeg(-shp.fillGradient.angleDeg),
          }
        : shp.fillGradient;
      const isPathShape = shp.shapeType === 'path';
      get().updateShapeItem(
        id,
        {
          ...mirrored,
          fillGradient: nextGradient,
          flipX: isPathShape
            ? axis === 'horizontal'
              ? !shp.flipX
              : Boolean(shp.flipX)
            : false,
          flipY: isPathShape
            ? axis === 'vertical'
              ? !shp.flipY
              : Boolean(shp.flipY)
            : false,
        },
        true
      );
      return true;
    }

    const txt = state.textItems.find((t) => t.id === id);
    if (txt) {
      get().updateTextItem(
        id,
        {
          rotationDeg: normalizeAngleDeg(-txt.rotationDeg),
          ...(axis === 'horizontal' ? { flipX: !txt.flipX } : { flipY: !txt.flipY }),
        },
        true
      );
      return true;
    }
    return false;
  },

  arrangeSelected: (direction) => {
    const state = get();
    const id = state.selectedItemId;
    if (!id) return false;

    if (state.artworkItems.some((a) => a.id === id)) {
      set((prev) => ({
        past: pushHistory(prev.past, captureSnapshot(prev)),
        future: [],
        artworkItems: reorderArrayItem(prev.artworkItems, id, direction),
      }));
      return true;
    }
    if (state.shapeItems.some((s) => s.id === id)) {
      set((prev) => ({
        past: pushHistory(prev.past, captureSnapshot(prev)),
        future: [],
        shapeItems: reorderArrayItem(prev.shapeItems, id, direction),
      }));
      return true;
    }
    if (state.textItems.some((t) => t.id === id)) {
      set((prev) => ({
        past: pushHistory(prev.past, captureSnapshot(prev)),
        future: [],
        textItems: reorderArrayItem(prev.textItems, id, direction),
      }));
      return true;
    }
    return false;
  },

  alignSelected: (direction) => {
    const state = get();
    const ids =
      state.selectedItemIds.length > 0
        ? state.selectedItemIds
        : state.selectedItemId
          ? [state.selectedItemId]
          : [];
    if (ids.length === 0) return false;
    const sheetW = state.paper.widthMm;
    const sheetH = state.paper.heightMm;

    if (ids.length > 1) {
      const idSet = new Set(ids);
      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;

      for (const art of state.artworkItems) {
        if (!idSet.has(art.id)) continue;
        const b = computeRotatedBoundsMm(art.xMm, art.yMm, art.widthMm, art.heightMm, art.rotationDeg);
        minX = Math.min(minX, b.minXMm);
        minY = Math.min(minY, b.minYMm);
        maxX = Math.max(maxX, b.maxXMm);
        maxY = Math.max(maxY, b.maxYMm);
      }
      for (const shp of state.shapeItems) {
        if (!idSet.has(shp.id)) continue;
        const isCentered =
          shp.shapeType === 'ellipse' || shp.shapeType === 'polygon' || shp.shapeType === 'star';
        const b = computeRotatedBoundsMm(
          shp.xMm,
          shp.yMm,
          shp.widthMm,
          shp.heightMm,
          isCentered ? 0 : shp.rotationDeg
        );
        minX = Math.min(minX, b.minXMm);
        minY = Math.min(minY, b.minYMm);
        maxX = Math.max(maxX, b.maxXMm);
        maxY = Math.max(maxY, b.maxYMm);
      }
      for (const txt of state.textItems) {
        if (!idSet.has(txt.id)) continue;
        const approxW = txt.widthMm ?? Math.max(10, txt.text.length * txt.fontSizePt * 0.22);
        const approxH = txt.fontSizePt * (25.4 / 72);
        const b = computeRotatedBoundsMm(txt.xMm, txt.yMm, approxW, approxH, 0);
        minX = Math.min(minX, b.minXMm);
        minY = Math.min(minY, b.minYMm);
        maxX = Math.max(maxX, b.maxXMm);
        maxY = Math.max(maxY, b.maxYMm);
      }
      if (!Number.isFinite(minX)) return false;

      const bw = maxX - minX;
      const bh = maxY - minY;
      let dx = 0;
      let dy = 0;
      if (direction === 'left') dx = -minX;
      else if (direction === 'center-h') dx = (sheetW - bw) / 2 - minX;
      else if (direction === 'right') dx = sheetW - maxX;
      else if (direction === 'top') dy = -minY;
      else if (direction === 'center-v') dy = (sheetH - bh) / 2 - minY;
      else if (direction === 'bottom') dy = sheetH - maxY;

      return get().moveSelectedItemsByMm(dx, dy, true);
    }

    const id = ids[0];
    const computeShift = (
      xMm: number,
      yMm: number,
      wMm: number,
      hMm: number,
      rotDeg: number
    ) => {
      const b = computeRotatedBoundsMm(xMm, yMm, wMm, hMm, rotDeg);
      const bw = b.maxXMm - b.minXMm;
      const bh = b.maxYMm - b.minYMm;
      let dx = 0;
      let dy = 0;
      if (direction === 'left') dx = -b.minXMm;
      else if (direction === 'center-h') dx = (sheetW - bw) / 2 - b.minXMm;
      else if (direction === 'right') dx = sheetW - b.maxXMm;
      else if (direction === 'top') dy = -b.minYMm;
      else if (direction === 'center-v') dy = (sheetH - bh) / 2 - b.minYMm;
      else if (direction === 'bottom') dy = sheetH - b.maxYMm;
      return { xMm: roundMm(xMm + dx, 2), yMm: roundMm(yMm + dy, 2) };
    };

    const art = state.artworkItems.find((a) => a.id === id);
    if (art) {
      const pos = computeShift(art.xMm, art.yMm, art.widthMm, art.heightMm, art.rotationDeg);
      get().updateArtworkItemMm(id, pos, true);
      return true;
    }
    const shp = state.shapeItems.find((s) => s.id === id);
    if (shp) {
      const isCentered =
        shp.shapeType === 'ellipse' || shp.shapeType === 'polygon' || shp.shapeType === 'star';
      const pos = isCentered
        ? computeShift(shp.xMm, shp.yMm, shp.widthMm, shp.heightMm, 0)
        : computeShift(shp.xMm, shp.yMm, shp.widthMm, shp.heightMm, shp.rotationDeg);
      get().updateShapeItem(id, pos, true);
      return true;
    }
    const txt = state.textItems.find((t) => t.id === id);
    if (txt) {
      const approxW = txt.widthMm ?? Math.max(10, txt.text.length * txt.fontSizePt * 0.22);
      const approxH = txt.fontSizePt * (25.4 / 72);
      const pos = computeShift(txt.xMm, txt.yMm, approxW, approxH, 0);
      get().updateTextItem(id, pos, true);
      return true;
    }
    return false;
  },

  setActiveRotationHud: (activeRotationHud) => set({ activeRotationHud }),

  applyAutoTraceResult: (artworkId, payload) =>
    set((state) => {
      const artwork = state.artworkItems.find((item) => item.id === artworkId);
      if (!artwork) return state;

      // Remove stale die_cut / white_ink_mask paths linked to this artwork before inserting fresh traces
      const retainedVectors = state.vectorItems.filter(
        (vec) =>
          !(
            vec.sourceArtworkId === artworkId &&
            (vec.kind === 'die_cut_path' || vec.kind === 'white_ink_mask')
          )
      );

      const newVectors: VectorPathItem[] = [];
      const inheritedPageId = artwork.pageId ?? state.activePageId;
      const modeLabel =
        payload.dieCutMode === 'keychain'
          ? `Die-Cut พวงกุญแจ +${payload.offsetMm}mm`
          : payload.dieCutMode === 'standee'
            ? `Die-Cut สแตนดี้ +${payload.offsetMm}mm`
            : `Die-Cut +${payload.offsetMm}mm`;

      if (payload.dieCutSvgPathMm.trim().length > 0) {
        newVectors.push({
          id: generateItemId('die'),
          kind: 'die_cut_path',
          layerId: routeItemKindToLayerId('die_cut_path'),
          pageId: inheritedPageId,
          name: `${artwork.name} (${modeLabel})`,
          svgPathData: payload.dieCutSvgPathMm,
          xMm: artwork.xMm,
          yMm: artwork.yMm,
          strokeWidthMm: 0.25,
          closed: true,
          sourceArtworkId: artwork.id,
          baseWidthMm: artwork.widthMm,
          baseHeightMm: artwork.heightMm,
          scaleX: 1,
          scaleY: 1,
          rotationDeg: artwork.rotationDeg,
        });
      }

      if (payload.whiteInkSvgPathMm.trim().length > 0) {
        newVectors.push({
          id: generateItemId('wht'),
          kind: 'white_ink_mask',
          layerId: routeItemKindToLayerId('white_ink_mask'),
          pageId: inheritedPageId,
          name: `${artwork.name} (White Ink ${payload.chokeMm}mm)`,
          svgPathData: payload.whiteInkSvgPathMm,
          xMm: artwork.xMm,
          yMm: artwork.yMm,
          strokeWidthMm: 0.15,
          closed: true,
          sourceArtworkId: artwork.id,
          baseWidthMm: artwork.widthMm,
          baseHeightMm: artwork.heightMm,
          scaleX: 1,
          scaleY: 1,
          rotationDeg: artwork.rotationDeg,
        });
      }

      // Replace any previous standee base linked to this artwork
      const retainedShapes = state.shapeItems.filter(
        (shp) => shp.sourceArtworkId !== artworkId
      );
      const createdShapes: ShapeItem[] = [];
      if (payload.standeeBase && payload.createStandeeBase !== false) {
        const base = payload.standeeBase;
        const baseX = roundMm(
          Math.max(4, artwork.xMm + artwork.widthMm / 2 - base.width_mm / 2),
          2
        );
        const baseY = roundMm(
          Math.min(
            Math.max(4, state.paper.heightMm - base.height_mm - 4),
            artwork.yMm + artwork.heightMm + payload.offsetMm + 12
          ),
          2
        );
        createdShapes.push({
          id: generateItemId('base'),
          kind: 'shape',
          shapeType: 'path',
          layerId: 'die_cut',
          pageId: inheritedPageId,
          sourceArtworkId: artwork.id,
          name: `${artwork.name} (ฐานสแตนดี้ ${base.tab_count} ขา)`,
          svgPathData: base.svg_path_local_mm,
          baseWidthMm: base.width_mm,
          baseHeightMm: base.height_mm,
          xMm: baseX,
          yMm: baseY,
          widthMm: base.width_mm,
          heightMm: base.height_mm,
          rotationDeg: 0,
          fill: 'transparent',
          stroke: '#FF00FF',
          strokeWidthMm: 0.35,
          opacity: 1,
        });
      }

      return {
        past: pushHistory(state.past, captureSnapshot(state)),
        future: [],
        vectorItems: [...retainedVectors, ...newVectors],
        shapeItems: [...retainedShapes, ...createdShapes],
      };
    }),

  applyDuplicatePlacements: (sourceArtworkId, response) =>
    set((state) => {
      const summary: DuplicateSummary = {
        mode: response.mode,
        requestedCount: response.requested_count,
        placedCount: response.placed_count,
        overflowCount: response.overflow_count,
        maxCapacity: response.max_capacity,
        spacingMm: response.spacing_mm,
        sheetUtilizationPct: response.sheet_utilization_pct,
      };

      const sourceArtwork = state.artworkItems.find((item) => item.id === sourceArtworkId);
      if (!sourceArtwork || response.placements.length === 0) {
        return { lastDuplicateSummary: summary };
      }

      const sourceVectors = state.vectorItems.filter(
        (vec) => vec.sourceArtworkId === sourceArtworkId
      );

      // Replace the entire previous duplicate group for this source artwork so re-running
      // Duplicate never produces duplicate React keys (e.g. art_xxx_dup_1 colliding twice).
      const baseGroupId = sourceArtwork.id.replace(/_dup_\d+$/, '');
      const belongsToGroup = (id: string) =>
        id === baseGroupId || id.startsWith(`${baseGroupId}_dup_`);

      const removedGroupIds = new Set(
        state.artworkItems.filter((item) => belongsToGroup(item.id)).map((item) => item.id)
      );
      removedGroupIds.add(sourceArtworkId);

      const otherArtworks = state.artworkItems.filter((item) => !removedGroupIds.has(item.id));
      const otherVectors = state.vectorItems.filter(
        (vec) => !vec.sourceArtworkId || !removedGroupIds.has(vec.sourceArtworkId)
      );

      const newArtworks: ArtworkItem[] = [];
      const newVectors: VectorPathItem[] = [];

      response.placements.forEach((placement, idx) => {
        const artworkId = idx === 0 ? baseGroupId : `${baseGroupId}_dup_${idx}`;
        newArtworks.push({
          ...sourceArtwork,
          id: artworkId,
          xMm: roundMm(placement.x, 3),
          yMm: roundMm(placement.y, 3),
          rotationDeg: roundMm(placement.rotation, 3),
        });

        sourceVectors.forEach((vec, vIdx) => {
          const baseVecId = vec.id.replace(/_dup_\d+_\d+$/, '');
          const vectorId = idx === 0 ? baseVecId : `${baseVecId}_dup_${idx}_${vIdx}`;
          newVectors.push({
            ...vec,
            id: vectorId,
            sourceArtworkId: artworkId,
            xMm: roundMm(placement.x, 3),
            yMm: roundMm(placement.y, 3),
            rotationDeg: roundMm(placement.rotation, 3),
          });
        });
      });

      const nextOverrides = { ...state.liveTransformOverrides };
      removedGroupIds.forEach((id) => delete nextOverrides[id]);

      return {
        past: pushHistory(state.past, captureSnapshot(state)),
        future: [],
        artworkItems: [...otherArtworks, ...newArtworks],
        vectorItems: [...otherVectors, ...newVectors],
        liveTransformOverrides: nextOverrides,
        lastDuplicateSummary: summary,
        selectedItemId: baseGroupId,
        selectedItemIds: [baseGroupId],
      };
    }),

  clearDuplicateSummary: () => set({ lastDuplicateSummary: null }),

  clearArtworkTraces: (artworkId) =>
    set((state) => ({
      past: pushHistory(state.past, captureSnapshot(state)),
      future: [],
      vectorItems: state.vectorItems.filter((vec) => vec.sourceArtworkId !== artworkId),
      shapeItems: state.shapeItems.filter((shp) => shp.sourceArtworkId !== artworkId),
    })),

  setLiveTransformOverride: (artworkId, override) =>
    set((state) => ({
      liveTransformOverrides: {
        ...state.liveTransformOverrides,
        [artworkId]: override,
      },
    })),

  clearLiveTransformOverride: (artworkId) =>
    set((state) => {
      if (!(artworkId in state.liveTransformOverrides)) return state;
      const nextOverrides = { ...state.liveTransformOverrides };
      delete nextOverrides[artworkId];
      return { liveTransformOverrides: nextOverrides };
    }),

  removeItemsOnLayer: (layerId) =>
    set((state) => {
      const removedArtworkIds = new Set(
        state.artworkItems.filter((item) => item.layerId === layerId).map((item) => item.id)
      );
      const nextOverrides = { ...state.liveTransformOverrides };
      removedArtworkIds.forEach((id) => delete nextOverrides[id]);
      const nextArtwork = state.artworkItems.filter((item) => item.layerId !== layerId);
      const nextVectors = state.vectorItems.filter(
        (item) =>
          item.layerId !== layerId &&
          (!item.sourceArtworkId || !removedArtworkIds.has(item.sourceArtworkId))
      );
      const nextShapes = state.shapeItems.filter((item) => item.layerId !== layerId);
      const nextTexts = state.textItems.filter((item) => item.layerId !== layerId);
      const remainingValidIds = new Set([
        ...nextArtwork.map((i) => i.id),
        ...nextVectors.map((i) => i.id),
        ...nextShapes.map((i) => i.id),
        ...nextTexts.map((i) => i.id),
      ]);
      const nextSelectedIds = state.selectedItemIds.filter((sid) => remainingValidIds.has(sid));
      return {
        past: pushHistory(state.past, captureSnapshot(state)),
        future: [],
        artworkItems: nextArtwork,
        vectorItems: nextVectors,
        shapeItems: nextShapes,
        textItems: nextTexts,
        liveTransformOverrides: nextOverrides,
        selectedItemId: nextSelectedIds[0] ?? null,
        selectedItemIds: nextSelectedIds,
      };
    }),

  removeItem: (id) =>
    set((state) => {
      const removingArtwork = state.artworkItems.some((item) => item.id === id);
      const nextOverrides = { ...state.liveTransformOverrides };
      delete nextOverrides[id];
      const nextSelectedIds = state.selectedItemIds.filter((sid) => sid !== id);
      return {
        past: pushHistory(state.past, captureSnapshot(state)),
        future: [],
        artworkItems: state.artworkItems.filter((item) => item.id !== id),
        vectorItems: state.vectorItems.filter(
          (item) => item.id !== id && !(removingArtwork && item.sourceArtworkId === id)
        ),
        shapeItems: state.shapeItems.filter((item) => item.id !== id),
        textItems: state.textItems.filter((item) => item.id !== id),
        liveTransformOverrides: nextOverrides,
        selectedItemId: nextSelectedIds[0] ?? null,
        selectedItemIds: nextSelectedIds,
      };
    }),

  removeSelectedItems: () => {
    const state = get();
    const ids =
      state.selectedItemIds.length > 0
        ? state.selectedItemIds
        : state.selectedItemId
          ? [state.selectedItemId]
          : [];
    if (ids.length === 0) return 0;

    const idSet = new Set(ids);
    const nextOverrides = { ...state.liveTransformOverrides };
    ids.forEach((id) => delete nextOverrides[id]);

    set((prev) => ({
      past: pushHistory(prev.past, captureSnapshot(prev)),
      future: [],
      artworkItems: prev.artworkItems.filter((item) => !idSet.has(item.id)),
      vectorItems: prev.vectorItems.filter(
        (vec) => !idSet.has(vec.id) && (!vec.sourceArtworkId || !idSet.has(vec.sourceArtworkId))
      ),
      shapeItems: prev.shapeItems.filter((item) => !idSet.has(item.id)),
      textItems: prev.textItems.filter((item) => !idSet.has(item.id)),
      liveTransformOverrides: nextOverrides,
      selectedItemId: null,
      selectedItemIds: [],
    }));
    return ids.length;
  },

  moveSelectedItemsByMm: (dxMm, dyMm, recordHistory = true) => {
    const state = get();
    const ids =
      state.selectedItemIds.length > 0
        ? state.selectedItemIds
        : state.selectedItemId
          ? [state.selectedItemId]
          : [];
    if (ids.length === 0 || (!Number.isFinite(dxMm) || !Number.isFinite(dyMm))) return false;
    if (Math.abs(dxMm) < 1e-4 && Math.abs(dyMm) < 1e-4) return false;

    const idSet = new Set(ids);
    set((prev) => {
      const nextOverrides = { ...prev.liveTransformOverrides };
      ids.forEach((id) => delete nextOverrides[id]);

      return {
        past: recordHistory ? pushHistory(prev.past, captureSnapshot(prev)) : prev.past,
        future: recordHistory ? [] : prev.future,
        artworkItems: prev.artworkItems.map((item) =>
          idSet.has(item.id)
            ? {
                ...item,
                xMm: roundMm(item.xMm + dxMm, 2),
                yMm: roundMm(item.yMm + dyMm, 2),
              }
            : item
        ),
        vectorItems: prev.vectorItems.map((vec) =>
          vec.sourceArtworkId && idSet.has(vec.sourceArtworkId)
            ? {
                ...vec,
                xMm: roundMm(vec.xMm + dxMm, 2),
                yMm: roundMm(vec.yMm + dyMm, 2),
              }
            : vec
        ),
        shapeItems: prev.shapeItems.map((item) =>
          idSet.has(item.id)
            ? {
                ...item,
                xMm: roundMm(item.xMm + dxMm, 2),
                yMm: roundMm(item.yMm + dyMm, 2),
              }
            : item
        ),
        textItems: prev.textItems.map((item) =>
          idSet.has(item.id)
            ? {
                ...item,
                xMm: roundMm(item.xMm + dxMm, 2),
                yMm: roundMm(item.yMm + dyMm, 2),
              }
            : item
        ),
        liveTransformOverrides: nextOverrides,
      };
    });
    return true;
  },

  groupSelectedItems: () => {
    const state = get();
    const ids = state.selectedItemIds;
    if (ids.length < 2) return null;
    const idSet = new Set(ids);
    const groupId = generateItemId('grp');

    set((prev) => ({
      past: pushHistory(prev.past, captureSnapshot(prev)),
      future: [],
      artworkItems: prev.artworkItems.map((item) =>
        idSet.has(item.id) ? { ...item, groupId } : item
      ),
      shapeItems: prev.shapeItems.map((item) =>
        idSet.has(item.id) ? { ...item, groupId } : item
      ),
      textItems: prev.textItems.map((item) =>
        idSet.has(item.id) ? { ...item, groupId } : item
      ),
    }));
    return groupId;
  },

  ungroupSelectedItems: () => {
    const state = get();
    const ids =
      state.selectedItemIds.length > 0
        ? state.selectedItemIds
        : state.selectedItemId
          ? [state.selectedItemId]
          : [];
    if (ids.length === 0) return false;
    const idSet = new Set(ids);
    const hasGrouped =
      state.artworkItems.some((a) => idSet.has(a.id) && a.groupId) ||
      state.shapeItems.some((s) => idSet.has(s.id) && s.groupId) ||
      state.textItems.some((t) => idSet.has(t.id) && t.groupId);
    if (!hasGrouped) return false;

    set((prev) => ({
      past: pushHistory(prev.past, captureSnapshot(prev)),
      future: [],
      artworkItems: prev.artworkItems.map((item) =>
        idSet.has(item.id) ? { ...item, groupId: undefined } : item
      ),
      shapeItems: prev.shapeItems.map((item) =>
        idSet.has(item.id) ? { ...item, groupId: undefined } : item
      ),
      textItems: prev.textItems.map((item) =>
        idSet.has(item.id) ? { ...item, groupId: undefined } : item
      ),
    }));
    return true;
  },

  applyBooleanShapeResult: (response) => {
    const state = get();
    const removeSet = new Set(response.remove_source_ids);
    const sourceById = new Map(state.shapeItems.map((s) => [s.id, s]));
    const fallbackTemplate =
      state.shapeItems.find((s) => state.selectedItemIds.includes(s.id)) ??
      state.shapeItems[0];

    const opLabelMap: Record<ShapeBooleanApiResponse['operation'], string> = {
      weld: 'Welded',
      trim: 'Trimmed',
      intersect: 'Intersect',
      simplify: 'Simplified',
      front_minus_back: 'Front-Back',
      back_minus_front: 'Back-Front',
      create_boundary: 'Boundary',
    };
    const labelPrefix = opLabelMap[response.operation] ?? 'Curve';

    const createdItems: ShapeItem[] = response.created_shapes.map((res, idx) => {
      const tpl = (res.source_id ? sourceById.get(res.source_id) : undefined) ?? fallbackTemplate;
      return {
        id: generateItemId('crv'),
        kind: 'shape',
        shapeType: 'path',
        layerId: tpl?.layerId ?? 'print_artwork',
        pageId: tpl?.pageId ?? state.activePageId,
        name:
          response.created_shapes.length > 1
            ? `${labelPrefix} ${idx + 1}`
            : labelPrefix,
        xMm: roundMm(res.x_mm, 2),
        yMm: roundMm(res.y_mm, 2),
        widthMm: Math.max(1, roundMm(res.width_mm, 2)),
        heightMm: Math.max(1, roundMm(res.height_mm, 2)),
        rotationDeg: 0,
        fill: res.outline_only ? 'transparent' : (tpl?.fill ?? '#e0f2fe'),
        fillGradient: res.outline_only ? null : (tpl?.fillGradient ?? null),
        stroke: res.outline_only
          ? (tpl?.stroke && tpl.stroke !== 'transparent' ? tpl.stroke : '#0f172a')
          : (tpl?.stroke ?? '#0f172a'),
        strokeWidthMm: res.outline_only
          ? Math.max(0.5, tpl?.strokeWidthMm ?? 0.6)
          : (tpl?.strokeWidthMm ?? 0.5),
        dashStyle: tpl?.dashStyle ?? 'solid',
        shadowPreset: res.outline_only ? 'none' : (tpl?.shadowPreset ?? 'none'),
        opacity: tpl?.opacity ?? 1,
        flipX: false,
        flipY: false,
        svgPathData: res.svg_path_local_mm,
        baseWidthMm: res.width_mm,
        baseHeightMm: res.height_mm,
      };
    });

    const retainedShapes = state.shapeItems.filter((s) => !removeSet.has(s.id));
    // Insert created shapes cleanly: keep trimmed items behind untouched top items when trimming/simplifying
    let nextShapes: ShapeItem[];
    if (response.operation === 'trim' || response.operation === 'simplify') {
      const insertIdx = state.shapeItems.findIndex((s) => removeSet.has(s.id));
      if (insertIdx >= 0) {
        const beforeCount = state.shapeItems
          .slice(0, insertIdx)
          .filter((s) => !removeSet.has(s.id)).length;
        nextShapes = [
          ...retainedShapes.slice(0, beforeCount),
          ...createdItems,
          ...retainedShapes.slice(beforeCount),
        ];
      } else {
        nextShapes = [...retainedShapes, ...createdItems];
      }
    } else {
      nextShapes = [...retainedShapes, ...createdItems];
    }

    const nextSelectedIds = createdItems.map((c) => c.id);
    set((prev) => ({
      past: pushHistory(prev.past, captureSnapshot(prev)),
      future: [],
      shapeItems: nextShapes,
      selectedItemId: nextSelectedIds[0] ?? null,
      selectedItemIds: nextSelectedIds,
    }));
    return createdItems;
  },

  selectItem: (id) =>
    set((state) => {
      if (!id) return { selectedItemId: null, selectedItemIds: [] };
      const expanded = expandIdsWithGroups(state, [id]);
      return {
        selectedItemId: expanded[0] ?? null,
        selectedItemIds: expanded,
      };
    }),

  toggleSelectItem: (id) =>
    set((state) => {
      const targetIds = expandIdsWithGroups(state, [id]);
      const currentSet = new Set(state.selectedItemIds);
      const allPresent = targetIds.every((tid) => currentSet.has(tid));
      if (allPresent) {
        targetIds.forEach((tid) => currentSet.delete(tid));
      } else {
        targetIds.forEach((tid) => currentSet.add(tid));
      }
      const next = Array.from(currentSet);
      return {
        selectedItemId: next[0] ?? null,
        selectedItemIds: next,
      };
    }),

  selectItems: (ids) =>
    set((state) => {
      if (ids.length === 0) return { selectedItemId: null, selectedItemIds: [] };
      const expanded = expandIdsWithGroups(state, ids);
      return {
        selectedItemId: expanded[0] ?? null,
        selectedItemIds: expanded,
      };
    }),

  selectAllOnActivePage: (allowedLayerIds) =>
    set((state) => {
      const match = (item: { pageId?: string; layerId: string }) =>
        (!item.pageId || item.pageId === state.activePageId) &&
        (!allowedLayerIds || allowedLayerIds.has(item.layerId));
      const allIds = [
        ...state.artworkItems.filter(match).map((a) => a.id),
        ...state.shapeItems.filter(match).map((s) => s.id),
        ...state.textItems.filter(match).map((t) => t.id),
      ];
      return {
        selectedItemId: allIds[0] ?? null,
        selectedItemIds: allIds,
      };
    }),

  setViewport: (zoomScale, panOffsetPx) =>
    set({
      zoomScale: Math.min(8, Math.max(0.05, zoomScale)),
      panOffsetPx,
    }),

  setZoomScale: (zoomScale) =>
    set({ zoomScale: Math.min(8, Math.max(0.05, zoomScale)) }),

  setPanOffsetPx: (panOffsetPx) => set({ panOffsetPx }),

  setToolMode: (toolMode) => set({ toolMode }),

  toggleSafeZone: () => set((state) => ({ showSafeZone: !state.showSafeZone })),

  setCursorPositionMm: (cursorPositionMm) => set({ cursorPositionMm }),

  undo: () =>
    set((state) => {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      const nextPast = state.past.slice(0, -1);
      const currentSnapshot = captureSnapshot(state);
      return {
        paper: previous.paper,
        autoMark: previous.autoMark,
        pages: previous.pages ?? state.pages,
        activePageId: previous.activePageId ?? state.activePageId,
        artworkItems: previous.artworkItems,
        vectorItems: previous.vectorItems,
        shapeItems: previous.shapeItems ?? [],
        textItems: previous.textItems ?? [],
        liveTransformOverrides: {},
        selectedItemId: null,
        selectedItemIds: [],
        past: nextPast,
        future: [currentSnapshot, ...state.future],
      };
    }),

  redo: () =>
    set((state) => {
      if (state.future.length === 0) return state;
      const next = state.future[0];
      const nextFuture = state.future.slice(1);
      const currentSnapshot = captureSnapshot(state);
      return {
        paper: next.paper,
        autoMark: next.autoMark,
        pages: next.pages ?? state.pages,
        activePageId: next.activePageId ?? state.activePageId,
        artworkItems: next.artworkItems,
        vectorItems: next.vectorItems,
        shapeItems: next.shapeItems ?? [],
        textItems: next.textItems ?? [],
        liveTransformOverrides: {},
        selectedItemId: null,
        selectedItemIds: [],
        past: pushHistory(state.past, currentSnapshot),
        future: nextFuture,
      };
    }),

  resetDocument: () =>
    set({
      paper: createInitialPaper(),
      autoMark: { ...DEFAULT_AUTO_MARK_CONFIG },
      dieCutOffsetMm: DEFAULT_DIE_CUT_OFFSET_MM,
      pages: createInitialPages(),
      activePageId: 'page_1',
      artworkItems: [],
      vectorItems: [],
      shapeItems: [],
      textItems: [],
      liveTransformOverrides: {},
      lastDuplicateSummary: null,
      selectedItemId: null,
      selectedItemIds: [],
      past: [],
      future: [],
    }),
}));
