import { create } from 'zustand';
import { useCanvasStore } from '@/store/useCanvasStore';
import { useLayerStore } from '@/store/useLayerStore';
import { DEFAULT_PRODUCTION_SPEC, useSpecStore } from '@/store/useSpecStore';
import type {
  ColorMode,
  DisplayUnit,
  PaperPreset,
  PrepressProjectRecord,
  PrepressProjectSummary,
  ProductType,
} from '@/types/prepress';
import {
  deleteSavedProject,
  estimateProjectSizeBytes,
  generateProjectThumbnailDataUrl,
  getSavedProject,
  listSavedProjects,
  parseProjectFile,
  saveProjectRecord,
  serializeProjectFile,
  toProjectSummary,
} from '@/utils/projectStorage';
import { DEFAULT_AUTO_MARK_CONFIG } from '@/utils/registrationMarks';
import { createStandardLayers } from '@/utils/layerRouter';

export type WorkspaceView = 'welcome' | 'editor';

export interface OpenDocumentTab {
  id: string;
  name: string;
  preset: PaperPreset;
  isDirty: boolean;
  diskFilePath?: string;
}

export interface CreateProjectOptions {
  name: string;
  preset: PaperPreset;
  widthMm: number;
  heightMm: number;
  displayUnit: DisplayUnit;
  resolutionDpi: number;
  colorMode: ColorMode;
  autoMarkEnabled?: boolean;
  pageCount?: number;
  productType?: ProductType;
  material?: string;
  materialThicknessMm?: number;
}

interface ProjectStoreState {
  activeView: WorkspaceView;
  activeProjectId: string | null;
  openTabs: OpenDocumentTab[];
  recentProjects: PrepressProjectSummary[];
  isHydrated: boolean;
  lastSavedAt: string | null;

  hydrateRecentProjects: () => Promise<void>;
  setActiveView: (view: WorkspaceView) => void;
  markActiveDirty: () => void;
  generateNextUntitledName: () => string;
  createAndOpenProject: (options: CreateProjectOptions) => Promise<PrepressProjectRecord>;
  openProjectById: (id: string) => Promise<boolean>;
  saveActiveProject: () => Promise<PrepressProjectRecord | null>;
  renameAndBindActiveProjectDiskPath: (options: {
    name?: string;
    diskFilePath?: string;
  }) => Promise<PrepressProjectRecord | null>;
  closeProjectTab: (id: string) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  importProjectFromJson: (
    jsonText: string,
    diskFilePath?: string
  ) => Promise<PrepressProjectRecord>;
  exportActiveProjectJson: () => { filename: string; jsonText: string } | null;
  resetProjectStoreForTests: () => void;
}

function generateProjectId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `proj_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `proj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function buildSnapshotRecord(id: string, name: string, createdAt: string): PrepressProjectRecord {
  const canvas = useCanvasStore.getState();
  const layers = useLayerStore.getState().layers;
  const specState = useSpecStore.getState();

  const record: PrepressProjectRecord = {
    id,
    name,
    createdAt,
    updatedAt: new Date().toISOString(),
    paper: { ...canvas.paper },
    autoMark: { ...canvas.autoMark },
    dieCutOffsetMm: canvas.dieCutOffsetMm,
    layers: layers.map((layer) => ({ ...layer })),
    pages: canvas.pages.map((p) => ({ ...p })),
    activePageId: canvas.activePageId,
    artworkItems: canvas.artworkItems.map((item) => ({ ...item })),
    vectorItems: canvas.vectorItems.map((item) => ({ ...item })),
    shapeItems: canvas.shapeItems.map((item) => ({ ...item })),
    textItems: canvas.textItems.map((item) => ({ ...item })),
    spec: {
      jobName: specState.jobName,
      customerName: specState.customerName,
      productType: specState.productType,
      material: specState.material,
      materialThicknessMm: specState.materialThicknessMm,
      quantity: specState.quantity,
      finishType: specState.finishType,
      notes: specState.notes,
    },
    thumbnailDataUrl: generateProjectThumbnailDataUrl({
      paper: canvas.paper,
      autoMark: canvas.autoMark,
      artworkItems: canvas.artworkItems,
      vectorItems: canvas.vectorItems,
      shapeItems: canvas.shapeItems,
      textItems: canvas.textItems,
    }),
    approxSizeBytes: 0,
  };
  record.approxSizeBytes = estimateProjectSizeBytes(record);
  return record;
}

function upsertSummary(
  list: PrepressProjectSummary[],
  summary: PrepressProjectSummary
): PrepressProjectSummary[] {
  const filtered = list.filter((entry) => entry.id !== summary.id);
  return [summary, ...filtered].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export const useProjectStore = create<ProjectStoreState>((set, get) => ({
  activeView: 'welcome',
  activeProjectId: null,
  openTabs: [],
  recentProjects: [],
  isHydrated: false,
  lastSavedAt: null,

  hydrateRecentProjects: async () => {
    const projects = await listSavedProjects();
    set({ recentProjects: projects, isHydrated: true });
  },

  setActiveView: (activeView) => set({ activeView }),

  markActiveDirty: () =>
    set((state) => {
      if (!state.activeProjectId) return state;
      const activePaperPreset = useCanvasStore.getState().paper.preset;
      return {
        openTabs: state.openTabs.map((tab) =>
          tab.id === state.activeProjectId
            ? { ...tab, isDirty: true, preset: activePaperPreset }
            : tab
        ),
      };
    }),

  generateNextUntitledName: () => {
    const state = get();
    const existingNames = new Set([
      ...state.openTabs.map((t) => t.name),
      ...state.recentProjects.map((p) => p.name),
    ]);
    let index = 1;
    while (existingNames.has(`Untitled-${index}`)) {
      index += 1;
    }
    return `Untitled-${index}`;
  },

  createAndOpenProject: async (options) => {
    const currentActiveId = get().activeProjectId;
    if (currentActiveId) {
      await get().saveActiveProject();
    }

    const id = generateProjectId();
    const now = new Date().toISOString();
    const name = options.name.trim() || get().generateNextUntitledName();

    const paper = {
      preset: options.preset,
      widthMm: options.widthMm,
      heightMm: options.heightMm,
      displayUnit: options.displayUnit,
      resolutionDpi: options.resolutionDpi,
      colorMode: options.colorMode,
    };
    const autoMark = {
      ...DEFAULT_AUTO_MARK_CONFIG,
      enabled: options.autoMarkEnabled ?? true,
    };
    const safePageCount = Math.min(50, Math.max(1, Math.round(options.pageCount ?? 1) || 1));
    const pages = Array.from({ length: safePageCount }, (_, i) => ({
      id: `page_${i + 1}`,
      name: `Page ${i + 1}`,
    }));
    const layers = createStandardLayers();
    const spec = {
      ...DEFAULT_PRODUCTION_SPEC,
      jobName: name,
      productType: options.productType ?? DEFAULT_PRODUCTION_SPEC.productType,
      material: options.material ?? DEFAULT_PRODUCTION_SPEC.material,
      materialThicknessMm:
        options.materialThicknessMm ?? DEFAULT_PRODUCTION_SPEC.materialThicknessMm,
    };

    useCanvasStore.getState().loadDocumentState({
      paper,
      autoMark,
      dieCutOffsetMm: 2.0,
      pages,
      activePageId: pages[0].id,
      artworkItems: [],
      vectorItems: [],
      shapeItems: [],
      textItems: [],
    });
    useLayerStore.getState().setLayers(layers);
    useSpecStore.getState().updateSpec(spec);

    const record = buildSnapshotRecord(id, name, now);
    await saveProjectRecord(record);

    set((state) => ({
      activeView: 'editor',
      activeProjectId: id,
      openTabs: [
        ...state.openTabs,
        { id, name, preset: options.preset, isDirty: false },
      ],
      recentProjects: upsertSummary(state.recentProjects, toProjectSummary(record)),
      lastSavedAt: record.updatedAt,
    }));

    return record;
  },

  openProjectById: async (id) => {
    const state = get();
    if (state.activeProjectId === id && state.activeView === 'editor') {
      return true;
    }

    if (state.activeProjectId && state.activeProjectId !== id) {
      await get().saveActiveProject();
    }

    const record = await getSavedProject(id);
    if (!record) return false;

    useCanvasStore.getState().loadDocumentState({
      paper: record.paper,
      autoMark: record.autoMark,
      dieCutOffsetMm: record.dieCutOffsetMm,
      pages: record.pages,
      activePageId: record.activePageId,
      artworkItems: record.artworkItems,
      vectorItems: record.vectorItems,
      shapeItems: record.shapeItems,
      textItems: record.textItems,
    });
    useLayerStore.getState().setLayers(record.layers);
    useSpecStore.getState().updateSpec(record.spec);

    set((prev) => {
      const existsInTabs = prev.openTabs.some((t) => t.id === record.id);
      return {
        activeView: 'editor',
        activeProjectId: record.id,
        openTabs: existsInTabs
          ? prev.openTabs.map((t) =>
              t.id === record.id
                ? { ...t, name: record.name, preset: record.paper.preset, isDirty: false }
                : t
            )
          : [
              ...prev.openTabs,
              {
                id: record.id,
                name: record.name,
                preset: record.paper.preset,
                isDirty: false,
              },
            ],
        lastSavedAt: record.updatedAt,
      };
    });

    return true;
  },

  saveActiveProject: async () => {
    const state = get();
    const activeId = state.activeProjectId;
    if (!activeId) return null;

    const existingTab = state.openTabs.find((t) => t.id === activeId);
    const existingRecord = await getSavedProject(activeId);
    const name = existingTab?.name ?? existingRecord?.name ?? 'Untitled-1';
    const createdAt = existingRecord?.createdAt ?? new Date().toISOString();

    const record = buildSnapshotRecord(activeId, name, createdAt);
    await saveProjectRecord(record);

    set((prev) => ({
      openTabs: prev.openTabs.map((t) =>
        t.id === activeId
          ? { ...t, preset: record.paper.preset, isDirty: false }
          : t
      ),
      recentProjects: upsertSummary(prev.recentProjects, toProjectSummary(record)),
      lastSavedAt: record.updatedAt,
    }));

    return record;
  },

  renameAndBindActiveProjectDiskPath: async (options) => {
    const state = get();
    const activeId = state.activeProjectId;
    if (!activeId) return null;

    const existingTab = state.openTabs.find((t) => t.id === activeId);
    const existingRecord = await getSavedProject(activeId);
    const trimmedName = options.name?.trim();
    const nextName =
      trimmedName && trimmedName.length > 0
        ? trimmedName
        : (existingTab?.name ?? existingRecord?.name ?? 'Untitled-1');
    const createdAt = existingRecord?.createdAt ?? new Date().toISOString();

    const record = buildSnapshotRecord(activeId, nextName, createdAt);
    await saveProjectRecord(record);

    set((prev) => ({
      openTabs: prev.openTabs.map((t) =>
        t.id === activeId
          ? {
              ...t,
              name: nextName,
              preset: record.paper.preset,
              isDirty: false,
              diskFilePath: options.diskFilePath ?? t.diskFilePath,
            }
          : t
      ),
      recentProjects: upsertSummary(prev.recentProjects, toProjectSummary(record)),
      lastSavedAt: record.updatedAt,
    }));

    return record;
  },

  closeProjectTab: async (id) => {
    const state = get();
    const targetTab = state.openTabs.find((t) => t.id === id);
    if (state.activeProjectId === id && targetTab?.isDirty) {
      await get().saveActiveProject();
    }

    const nextTabs = state.openTabs.filter((t) => t.id !== id);
    if (state.activeProjectId !== id) {
      set({ openTabs: nextTabs });
      return;
    }

    if (nextTabs.length === 0) {
      set({ openTabs: [], activeProjectId: null, activeView: 'welcome' });
      return;
    }

    const closedIndex = state.openTabs.findIndex((t) => t.id === id);
    const fallbackTab = nextTabs[Math.min(closedIndex, nextTabs.length - 1)];
    set({ openTabs: nextTabs, activeProjectId: null });
    await get().openProjectById(fallbackTab.id);
  },

  deleteProject: async (id) => {
    await deleteSavedProject(id);
    const state = get();
    const nextRecent = state.recentProjects.filter((p) => p.id !== id);
    const nextTabs = state.openTabs.filter((t) => t.id !== id);

    if (state.activeProjectId !== id) {
      set({ recentProjects: nextRecent, openTabs: nextTabs });
      return;
    }

    if (nextTabs.length === 0) {
      set({
        recentProjects: nextRecent,
        openTabs: [],
        activeProjectId: null,
        activeView: 'welcome',
      });
      return;
    }

    set({ recentProjects: nextRecent, openTabs: nextTabs, activeProjectId: null });
    await get().openProjectById(nextTabs[nextTabs.length - 1].id);
  },

  importProjectFromJson: async (jsonText, diskFilePath) => {
    const parsed = parseProjectFile(jsonText);
    const currentActiveId = get().activeProjectId;
    if (currentActiveId && currentActiveId !== parsed.id) {
      await get().saveActiveProject();
    }

    await saveProjectRecord(parsed);
    set((prev) => ({
      recentProjects: upsertSummary(prev.recentProjects, toProjectSummary(parsed)),
    }));
    await get().openProjectById(parsed.id);
    if (diskFilePath) {
      set((prev) => ({
        openTabs: prev.openTabs.map((tab) =>
          tab.id === parsed.id ? { ...tab, diskFilePath } : tab
        ),
      }));
    }
    return parsed;
  },

  exportActiveProjectJson: () => {
    const state = get();
    if (!state.activeProjectId) return null;
    const tab = state.openTabs.find((t) => t.id === state.activeProjectId);
    const name = tab?.name ?? 'smart-prepress-project';
    const record = buildSnapshotRecord(
      state.activeProjectId,
      name,
      new Date().toISOString()
    );
    const safeName = name.replace(/[^A-Za-z0-9ก-๙._-]+/g, '-').replace(/^-+|-+$/g, '') || 'project';
    return {
      filename: `${safeName}.prepress.json`,
      jsonText: serializeProjectFile(record),
    };
  },

  resetProjectStoreForTests: () =>
    set({
      activeView: 'welcome',
      activeProjectId: null,
      openTabs: [],
      recentProjects: [],
      isHydrated: false,
      lastSavedAt: null,
    }),
}));
