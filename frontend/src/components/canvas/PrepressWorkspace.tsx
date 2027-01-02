'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Loader2, X } from 'lucide-react';
import { BgRefineModal } from '@/components/modals/BgRefineModal';
import { DieCutModal } from '@/components/modals/DieCutModal';
import {
  DuplicateModal,
  type DuplicateModalSubmitOptions,
} from '@/components/modals/DuplicateModal';
import { ExportModal } from '@/components/modals/ExportModal';
import {
  NewSheetModal,
  type NewSheetSubmitOptions,
} from '@/components/modals/NewSheetModal';
import { TraceModal } from '@/components/modals/TraceModal';
import { UpdateModal } from '@/components/modals/UpdateModal';
import { RightDockPanel } from '@/components/panels/RightDockPanel';
import { SHAPING_OPERATIONS } from '@/components/panels/ShapingToolbar';
import { SpecForm } from '@/components/panels/SpecForm';
import { DocumentTabBar } from '@/components/toolbar/DocumentTabBar';
import { LeftToolbox } from '@/components/toolbar/LeftToolbox';
import { TopToolbar } from '@/components/toolbar/TopToolbar';
import { WelcomeScreen } from '@/components/welcome/WelcomeScreen';
import {
  autoTraceApi,
  booleanShapesApi,
  buildPrepressExportPayload,
  checkAppUpdateApi,
  duplicateLayoutApi,
  exportPrepressApi,
  exportProductionSpecApi,
  quickTraceApi,
  removeBackgroundApi,
  saveTextFileWithDialog,
  triggerBlobDownload,
  type UpdateCheckResponse,
} from '@/services/prepressApi';
import { useCanvasStore } from '@/store/useCanvasStore';
import { useLayerStore } from '@/store/useLayerStore';
import {
  type CreateProjectOptions,
  useProjectStore,
} from '@/store/useProjectStore';
import { useSpecStore } from '@/store/useSpecStore';
import { useThemeStore } from '@/store/useThemeStore';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import type {
  AutoTraceApiResponse,
  BooleanShapeOp,
  DieCutMode,
  DieCutRequestOptions,
  ExportFormat,
  ImagePipelineAction,
  QuickTraceApiResponse,
  SpecExportFormat,
  TraceRequestOptions,
} from '@/types/prepress';
import {
  findOrphanedTaskArtworkIds,
  IMAGE_PIPELINE_ACTION_LABELS,
  isAbortError,
} from '@/utils/artworkTaskManager';
import { loadArtworkFile } from '@/utils/imageUpload';
import { isClosedBooleanShape, shapeItemToWorldSvgPathMm } from '@/utils/shapeGeometry';

const ArtboardCanvas = dynamic(() => import('./ArtboardCanvas'), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center bg-slate-100 text-xs text-slate-500 dark:bg-slate-950 dark:text-slate-400">
      กำลังเตรียมกระดานพิมพ์...
    </div>
  ),
});

interface ToastState {
  message: string;
  tone: 'info' | 'warning' | 'error';
}

export function PrepressWorkspace() {
  const [fitSignal, setFitSignal] = useState(0);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [processingByArtworkId, setProcessingByArtworkId] = useState<
    Record<string, ImagePipelineAction>
  >({});
  const taskControllersRef = useRef<Map<string, AbortController>>(new Map());
  const [modalArtworkId, setModalArtworkId] = useState<string | null>(null);
  const [isDuplicateModalOpen, setIsDuplicateModalOpen] = useState(false);
  const [isDuplicating, setIsDuplicating] = useState(false);
  const [sheetModalMode, setSheetModalMode] = useState<'create' | 'resize' | null>(null);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isSpecModalOpen, setIsSpecModalOpen] = useState(false);
  const [specExportingFormat, setSpecExportingFormat] = useState<SpecExportFormat | null>(null);
  const [isBgRefineModalOpen, setIsBgRefineModalOpen] = useState(false);
  const [isTraceModalOpen, setIsTraceModalOpen] = useState(false);
  const [dieCutModalMode, setDieCutModalMode] = useState<DieCutMode | null>(null);
  const [shapingOp, setShapingOp] = useState<BooleanShapeOp | null>(null);
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResponse | null>(null);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [isInstallingUpdate, setIsInstallingUpdate] = useState(false);
  const [openSignal, setOpenSignal] = useState(0);
  const [importSignal, setImportSignal] = useState(0);

  const paper = useCanvasStore((s) => s.paper);
  const autoMark = useCanvasStore((s) => s.autoMark);
  const pages = useCanvasStore((s) => s.pages);
  const artworkItems = useCanvasStore((s) => s.artworkItems);
  const vectorItems = useCanvasStore((s) => s.vectorItems);
  const shapeItems = useCanvasStore((s) => s.shapeItems);
  const textItems = useCanvasStore((s) => s.textItems);
  const selectedItemId = useCanvasStore((s) => s.selectedItemId);
  const lastDuplicateSummary = useCanvasStore((s) => s.lastDuplicateSummary);
  const dieCutOffsetMm = useCanvasStore((s) => s.dieCutOffsetMm);
  const addArtworkItem = useCanvasStore((s) => s.addArtworkItem);
  const clearDuplicateSummary = useCanvasStore((s) => s.clearDuplicateSummary);
  const layers = useLayerStore((s) => s.layers);

  const activeView = useProjectStore((s) => s.activeView);
  const activeProjectId = useProjectStore((s) => s.activeProjectId);
  const hydrateRecentProjects = useProjectStore((s) => s.hydrateRecentProjects);
  const createAndOpenProject = useProjectStore((s) => s.createAndOpenProject);
  const saveActiveProject = useProjectStore((s) => s.saveActiveProject);
  const renameAndBindActiveProjectDiskPath = useProjectStore(
    (s) => s.renameAndBindActiveProjectDiskPath
  );
  const importProjectFromJson = useProjectStore((s) => s.importProjectFromJson);
  const exportActiveProjectJson = useProjectStore((s) => s.exportActiveProjectJson);
  const generateNextUntitledName = useProjectStore((s) => s.generateNextUntitledName);
  const hydrateTheme = useThemeStore((s) => s.hydrateTheme);

  const isEditorActive = activeView === 'editor';
  const { isOnline, appVersion, aiBgModelReady, refreshHealth } = useNetworkStatus();
  const prevOnlineRef = useRef<boolean>(true);

  const showToast = useCallback((message: string, tone: 'info' | 'warning' | 'error') => {
    setToast({ message, tone });
  }, []);

  const startArtworkTask = useCallback(
    (artworkId: string, action: ImagePipelineAction): AbortController => {
      const existing = taskControllersRef.current.get(artworkId);
      if (existing) {
        existing.abort();
      }
      const controller = new AbortController();
      taskControllersRef.current.set(artworkId, controller);
      setProcessingByArtworkId((prev) => ({ ...prev, [artworkId]: action }));
      return controller;
    },
    []
  );

  const finishArtworkTask = useCallback((artworkId: string, controller: AbortController) => {
    if (taskControllersRef.current.get(artworkId) !== controller) {
      return;
    }
    taskControllersRef.current.delete(artworkId);
    setProcessingByArtworkId((prev) => {
      if (!(artworkId in prev)) return prev;
      const next = { ...prev };
      delete next[artworkId];
      return next;
    });
  }, []);

  const cancelArtworkTask = useCallback(
    (artworkId: string, silent = false) => {
      const controller = taskControllersRef.current.get(artworkId);
      if (controller) {
        controller.abort();
        taskControllersRef.current.delete(artworkId);
      }
      setProcessingByArtworkId((prev) => {
        if (!(artworkId in prev)) return prev;
        const next = { ...prev };
        delete next[artworkId];
        return next;
      });
      if (!silent) {
        showToast('ยกเลิกงานที่กำลังทำอยู่เรียบร้อยแล้ว', 'info');
      }
    },
    [showToast]
  );

  // Auto-cancel in-flight background tasks immediately when their artwork is deleted
  useEffect(() => {
    const orphaned = findOrphanedTaskArtworkIds(
      taskControllersRef.current.keys(),
      artworkItems.map((item) => item.id)
    );
    if (orphaned.length === 0) return;

    for (const id of orphaned) {
      cancelArtworkTask(id, true);
    }
    showToast('ยกเลิกการทำงานของรูปที่ถูกลบแล้ว', 'info');
  }, [artworkItems, cancelArtworkTask, showToast]);

  // Abort all running requests on unmount
  useEffect(() => {
    const controllers = taskControllersRef.current;
    return () => {
      for (const ctrl of controllers.values()) {
        ctrl.abort();
      }
      controllers.clear();
    };
  }, []);

  const runUpdateCheck = useCallback(async (openModal: boolean) => {
    if (openModal) {
      setIsUpdateModalOpen(true);
    }
    setIsCheckingUpdate(true);
    try {
      const info = await checkAppUpdateApi();
      setUpdateInfo(info);
      if (!openModal && info.update_available && info.latest_version) {
        const storageKey = 'sp_prompted_update_version';
        const lastPrompted =
          typeof window !== 'undefined' ? window.sessionStorage.getItem(storageKey) : null;
        if (lastPrompted !== info.latest_version) {
          if (typeof window !== 'undefined') {
            window.sessionStorage.setItem(storageKey, info.latest_version);
          }
          showToast(`พบเวอร์ชันใหม่ v${info.latest_version} พร้อมให้อัปเดตแล้ว`, 'info');
          setIsUpdateModalOpen(true);
        }
      }
    } catch {
      if (openModal) {
        setUpdateInfo({
          current_version: appVersion,
          latest_version: null,
          update_available: false,
          download_url: null,
          release_url: 'https://github.com/ChittiphatLamdaun/smart-prepress-web-app/releases',
          release_notes: '',
          checked_online: false,
          message: 'ไม่สามารถเชื่อมต่อเพื่อตรวจสอบอัปเดตได้',
        });
      }
    } finally {
      setIsCheckingUpdate(false);
    }
  }, [appVersion, showToast]);

  const handleInstallUpdate = useCallback(async () => {
    if (!updateInfo) return;
    const desktopInstall = window.pywebview?.api?.install_update;
    if (typeof desktopInstall === 'function' && updateInfo.download_url) {
      setIsInstallingUpdate(true);
      try {
        const res = await desktopInstall(updateInfo.download_url);
        if (!res.started) {
          showToast(res.error || 'ดาวน์โหลดไฟล์อัปเดตไม่สำเร็จ', 'error');
        } else {
          showToast('ดาวน์โหลดอัปเดตสำเร็จ โปรแกรมกำลังปิดเพื่อติดตั้งเวอร์ชันใหม่...', 'info');
        }
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'ไม่สามารถติดตั้งอัปเดตได้',
          'error'
        );
      } finally {
        setIsInstallingUpdate(false);
      }
      return;
    }

    const fallbackUrl = updateInfo.download_url || updateInfo.release_url;
    if (fallbackUrl) {
      window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
    }
  }, [updateInfo, showToast]);

  // Silent background check once on startup when online
  useEffect(() => {
    if (!isOnline) return;
    void runUpdateCheck(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Notify clearly when switching between Online and Offline
  useEffect(() => {
    if (prevOnlineRef.current === isOnline) return;
    prevOnlineRef.current = isOnline;
    if (!isOnline) {
      showToast(
        aiBgModelReady
          ? 'ไม่มีสัญญาณอินเทอร์เน็ต — ใช้งานโหมดออฟไลน์ได้เต็มรูปแบบ (มีโมเดล AI ในเครื่องแล้ว)'
          : 'ไม่มีสัญญาณอินเทอร์เน็ต — เครื่องมือหลักใช้แบบออฟไลน์ได้ทั้งหมด (Remove BG จะใช้โหมด OpenCV แทนชั่วคราว)',
        'warning'
      );
    } else {
      showToast('กลับมาออนไลน์แล้ว — พร้อมใช้งานทุกฟีเจอร์เต็มรูปแบบ', 'info');
    }
  }, [isOnline, aiBgModelReady, showToast]);

  // Hydrate theme (default Light) and load saved recent documents from IndexedDB on initial mount
  useEffect(() => {
    hydrateTheme();
    void hydrateRecentProjects();
  }, [hydrateTheme, hydrateRecentProjects]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const handleOpenProjectDialog = useCallback(async (): Promise<boolean> => {
    const nativeOpen =
      typeof window !== 'undefined' ? window.pywebview?.api?.open_project_dialog : undefined;
    if (typeof nativeOpen !== 'function') {
      return false;
    }

    try {
      const res = await nativeOpen();
      if (res.cancelled) return true;
      if (!res.opened || !res.content) {
        showToast(res.error || 'ไม่สามารถเปิดไฟล์โปรเจกต์ได้', 'error');
        return true;
      }
      const imported = await importProjectFromJson(res.content, res.path);
      setFitSignal((count) => count + 1);
      showToast(`เปิดไฟล์ "${res.name || imported.name}" เรียบร้อยแล้ว`, 'info');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'ไม่สามารถเปิดไฟล์โปรเจกต์ได้',
        'error'
      );
    }
    return true;
  }, [importProjectFromJson, showToast]);

  const handleManualSave = useCallback(async () => {
    const projState = useProjectStore.getState();
    const activeTab = projState.openTabs.find((tab) => tab.id === projState.activeProjectId);
    const saved = await saveActiveProject();
    if (!saved) return;

    const boundPath = activeTab?.diskFilePath;
    const writeDirect =
      typeof window !== 'undefined' ? window.pywebview?.api?.write_text_file : undefined;
    if (boundPath && typeof writeDirect === 'function') {
      const exported = useProjectStore.getState().exportActiveProjectJson();
      if (exported) {
        const writeRes = await writeDirect(boundPath, exported.jsonText);
        if (writeRes.saved) {
          const basename = boundPath.split(/[\\/]/).pop() || exported.filename;
          showToast(`บันทึกไฟล์ "${basename}" เรียบร้อยแล้ว`, 'info');
          return;
        }
        showToast(
          writeRes.error || 'บันทึกลงไฟล์เดิมไม่สำเร็จ (บันทึกในเครื่องเรียบร้อยแล้ว)',
          'warning'
        );
        return;
      }
    }

    showToast(`บันทึกเอกสาร "${saved.name}" เรียบร้อยแล้ว`, 'info');
  }, [saveActiveProject, showToast]);

  const handleSaveAsDocument = useCallback(async () => {
    const exported = exportActiveProjectJson();
    if (!exported) return;

    try {
      const res = await saveTextFileWithDialog(exported.filename, exported.jsonText);
      if (res.cancelled) return;
      if (!res.saved) {
        showToast(res.error || 'ไม่สามารถบันทึกไฟล์ได้', 'error');
        return;
      }
      if (res.method === 'desktop' && res.path) {
        const basename = res.path.split(/[\\/]/).pop() || exported.filename;
        const cleanName = basename.replace(/\.prepress\.json$/i, '').replace(/\.json$/i, '');
        await renameAndBindActiveProjectDiskPath({
          name: cleanName || undefined,
          diskFilePath: res.path,
        });
        showToast(`บันทึกเป็น "${basename}" เรียบร้อยแล้ว`, 'info');
      } else {
        showToast(`ดาวน์โหลด "${exported.filename}" เรียบร้อยแล้ว`, 'info');
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'ไม่สามารถบันทึกไฟล์ได้',
        'error'
      );
    }
  }, [exportActiveProjectJson, renameAndBindActiveProjectDiskPath, showToast]);

  // Global File menu keyboard shortcuts (Ctrl+N, Ctrl+O, Ctrl+S, Ctrl+Shift+S, Ctrl+I, Ctrl+E)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      const target = e.target as HTMLElement | null;
      const isTyping =
        target !== null &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (key === 's') {
        e.preventDefault();
        if (useProjectStore.getState().activeProjectId) {
          if (e.shiftKey) {
            void handleSaveAsDocument();
          } else {
            void handleManualSave();
          }
        }
        return;
      }

      if (isTyping || e.altKey) return;

      if (key === 'n') {
        e.preventDefault();
        setSheetModalMode('create');
      } else if (key === 'o') {
        e.preventDefault();
        setOpenSignal((count) => count + 1);
      } else if (key === 'e' && useProjectStore.getState().activeView === 'editor') {
        e.preventDefault();
        setIsExportModalOpen(true);
      } else if (key === 'i' && useProjectStore.getState().activeView === 'editor') {
        e.preventDefault();
        setImportSignal((count) => count + 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleManualSave, handleSaveAsDocument]);

  // Debounced auto-save to IndexedDB whenever document contents change
  const lastAutoSaveKeyRef = useRef<string>('');
  useEffect(() => {
    if (!activeProjectId || activeView !== 'editor') return;

    const fingerprint = JSON.stringify({
      id: activeProjectId,
      p: paper,
      m: autoMark,
      d: dieCutOffsetMm,
      pg: pages.map((pg) => pg.id),
      l: layers.map((l) => [l.id, l.name, l.visible, l.locked, l.printable ?? true, l.chokeMm]),
      a: artworkItems.map((a) => [a.id, a.pageId, a.xMm, a.yMm, a.widthMm, a.heightMm, a.rotationDeg, a.dataUrl.length]),
      v: vectorItems.map((v) => [v.id, v.pageId, v.xMm, v.yMm, v.scaleX, v.scaleY, v.rotationDeg]),
      s: shapeItems.map((s) => [s.id, s.pageId, s.xMm, s.yMm, s.widthMm, s.heightMm, s.fill, s.stroke]),
      t: textItems.map((t) => [t.id, t.pageId, t.xMm, t.yMm, t.text, t.fontSizePt, t.fill]),
    });

    if (lastAutoSaveKeyRef.current === fingerprint) return;
    const timer = window.setTimeout(() => {
      lastAutoSaveKeyRef.current = fingerprint;
      void useProjectStore.getState().saveActiveProject();
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [
    activeProjectId,
    activeView,
    paper,
    autoMark,
    dieCutOffsetMm,
    pages,
    layers,
    artworkItems,
    vectorItems,
    shapeItems,
    textItems,
  ]);

  const selectedArtwork = useMemo(
    () => artworkItems.find((item) => item.id === selectedItemId) ?? null,
    [artworkItems, selectedItemId]
  );

  const modalArtwork = useMemo(() => {
    if (modalArtworkId) {
      const match = artworkItems.find((item) => item.id === modalArtworkId);
      if (match) return match;
    }
    return selectedArtwork;
  }, [artworkItems, modalArtworkId, selectedArtwork]);

  const activeBackgroundTasks = useMemo(() => {
    const entries = Object.entries(processingByArtworkId);
    if (entries.length === 0) return [];
    const byId = new Map(artworkItems.map((item) => [item.id, item]));
    return entries.map(([artworkId, action]) => ({
      artworkId,
      action,
      artworkName: byId.get(artworkId)?.name ?? artworkId,
    }));
  }, [artworkItems, processingByArtworkId]);

  const selectedDieCutPath = useMemo(() => {
    if (!selectedArtwork) return undefined;
    return vectorItems.find(
      (item) => item.sourceArtworkId === selectedArtwork.id && item.layerId === 'die_cut'
    )?.svgPathData;
  }, [selectedArtwork, vectorItems]);

  const getSelectedArtwork = useCallback(() => {
    const state = useCanvasStore.getState();
    return state.artworkItems.find((item) => item.id === state.selectedItemId) ?? null;
  }, []);

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;

    const maxW = Math.max(50, paper.widthMm - 40);
    const maxH = Math.max(50, paper.heightMm - 40);

    for (const file of Array.from(files)) {
      try {
        const meta = await loadArtworkFile(file, maxW, maxH);
        const created = addArtworkItem({
          name: meta.name,
          layerId: 'print_artwork',
          dataUrl: meta.dataUrl,
          naturalWidthPx: meta.naturalWidthPx,
          naturalHeightPx: meta.naturalHeightPx,
          xMm: (paper.widthMm - meta.widthMm) / 2,
          yMm: (paper.heightMm - meta.heightMm) / 2,
          widthMm: meta.widthMm,
          heightMm: meta.heightMm,
        });
        useProjectStore.getState().markActiveDirty();
        showToast(
          `เพิ่ม "${created.name}" (${created.widthMm} × ${created.heightMm} มม.) ในเลเยอร์ print_artwork`,
          'info'
        );
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'ไม่สามารถอัปโหลดรูปภาพได้',
          'error'
        );
      }
    }
  };

  const handleRemoveBg = async () => {
    const artwork = getSelectedArtwork();
    if (!artwork) {
      showToast('กรุณาเลือกรูปภาพบนกระดานก่อนลบพื้นหลัง', 'error');
      return;
    }
    if (processingByArtworkId[artwork.id]) {
      return;
    }

    if (aiBgModelReady === false && isOnline) {
      showToast(
        'กำลังดาวน์โหลดโมเดล AI ลบพื้นหลังครั้งแรก (~176 MB) — ครั้งถัดไปจะเร็วขึ้นและใช้แบบออฟไลน์ได้ทันที',
        'info'
      );
    }

    const targetId = artwork.id;
    const targetName = artwork.name;
    const controller = startArtworkTask(targetId, 'remove-bg');
    try {
      const result = await removeBackgroundApi(artwork, controller.signal);
      const stillExists = useCanvasStore
        .getState()
        .artworkItems.some((item) => item.id === targetId);
      if (controller.signal.aborted || !stillExists) {
        return;
      }
      useCanvasStore.getState().replaceArtworkImage(targetId, {
        dataUrl: result.data_url,
        naturalWidthPx: result.width_px,
        naturalHeightPx: result.height_px,
        hasTransparentBg: true,
      });
      useProjectStore.getState().markActiveDirty();
      const engineLabel =
        result.engine === 'rembg' ? 'rembg (ONNX)' : 'OpenCV offline fallback';
      if (result.engine === 'opencv_fallback') {
        showToast(
          `ลบพื้นหลัง "${targetName}" ด้วยโหมดออฟไลน์ OpenCV แทนชั่วคราว (หากต้องการความแม่นยำสูงขึ้น กรุณาต่ออินเทอร์เน็ตเพื่อโหลดโมเดลครั้งแรก)`,
          'warning'
        );
      } else {
        showToast(`ลบพื้นหลัง "${targetName}" สำเร็จด้วย ${engineLabel}`, 'info');
        void refreshHealth();
      }
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) {
        return;
      }
      showToast(
        err instanceof Error ? err.message : 'เชื่อมต่อ API ลบพื้นหลังไม่สำเร็จ',
        'error'
      );
    } finally {
      finishArtworkTask(targetId, controller);
    }
  };

  const handleOpenDieCut = (initialMode: DieCutMode = 'standard') => {
    const artwork = getSelectedArtwork();
    if (!artwork) {
      showToast('กรุณาเลือกรูปภาพบนกระดานก่อนสั่ง Auto Die-Cut', 'error');
      return;
    }
    setModalArtworkId(artwork.id);
    setDieCutModalMode(initialMode);
  };

  const handleConfirmDieCut = async (
    options: DieCutRequestOptions,
    precomputed?: AutoTraceApiResponse
  ) => {
    const artwork =
      (modalArtworkId
        ? useCanvasStore.getState().artworkItems.find((item) => item.id === modalArtworkId)
        : null) ?? getSelectedArtwork();
    if (!artwork) {
      showToast('กรุณาเลือกรูปภาพบนกระดานก่อนสั่ง Auto Die-Cut', 'error');
      return;
    }
    if (processingByArtworkId[artwork.id]) {
      return;
    }

    const targetId = artwork.id;
    const targetName = artwork.name;
    // Close modal immediately so the user can select & process other images in parallel
    setDieCutModalMode(null);
    const controller = startArtworkTask(targetId, 'auto-trace');
    try {
      const result = precomputed ?? (await autoTraceApi(artwork, options, controller.signal));
      const stillExists = useCanvasStore
        .getState()
        .artworkItems.some((item) => item.id === targetId);
      if (controller.signal.aborted || !stillExists) {
        return;
      }
      useCanvasStore.getState().setDieCutOffsetMm(options.offsetMm);
      useCanvasStore.getState().applyAutoTraceResult(targetId, {
        dieCutSvgPathMm: result.die_cut_svg_path_mm,
        whiteInkSvgPathMm: result.white_ink_svg_path_mm,
        offsetMm: result.offset_mm,
        chokeMm: result.choke_mm,
        dieCutMode: options.dieCutMode,
        standeeBase: result.standee_base ?? null,
        createStandeeBase: options.createStandeeBase,
      });
      useProjectStore.getState().markActiveDirty();

      if (options.dieCutMode === 'keychain') {
        showToast(
          `สร้างเส้น Die-Cut พวงกุญแจ "${targetName}" (รู Ø${options.holeDiameterMm.toFixed(1)} mm · Offset +${result.offset_mm} mm) สำเร็จ`,
          'info'
        );
      } else if (options.dieCutMode === 'standee') {
        const baseText =
          result.standee_base && options.createStandeeBase
            ? ` + ฐาน ${result.standee_base.width_mm} × ${result.standee_base.height_mm} mm`
            : '';
        showToast(
          `สร้างเส้น Die-Cut สแตนดี้ "${targetName}" ${options.standeeTabCount} ขา${baseText} สำเร็จ`,
          'info'
        );
      } else {
        showToast(
          `สร้างเส้น Auto Die-Cut "${targetName}" (+${result.offset_mm} mm) และ white_ink_mask (${result.choke_mm} mm) สำเร็จ`,
          'info'
        );
      }
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) {
        return;
      }
      showToast(
        err instanceof Error ? err.message : 'เชื่อมต่อ API Auto Die-Cut ไม่สำเร็จ',
        'error'
      );
    } finally {
      finishArtworkTask(targetId, controller);
    }
  };

  const handleOpenBgRefine = () => {
    const artwork = getSelectedArtwork();
    if (!artwork) {
      showToast('กรุณาเลือกรูปภาพบนกระดานก่อนแก้ไขพื้นหลัง', 'error');
      return;
    }
    setModalArtworkId(artwork.id);
    setIsBgRefineModalOpen(true);
  };

  const handleApplyBgRefine = (result: {
    dataUrl: string;
    naturalWidthPx: number;
    naturalHeightPx: number;
    hasTransparentBg: boolean;
  }) => {
    const artwork =
      (modalArtworkId
        ? useCanvasStore.getState().artworkItems.find((item) => item.id === modalArtworkId)
        : null) ?? getSelectedArtwork();
    if (!artwork) return;
    useCanvasStore.getState().replaceArtworkImage(artwork.id, {
      dataUrl: result.dataUrl,
      naturalWidthPx: result.naturalWidthPx,
      naturalHeightPx: result.naturalHeightPx,
      hasTransparentBg: result.hasTransparentBg,
    });
    useProjectStore.getState().markActiveDirty();
    setIsBgRefineModalOpen(false);
    showToast('บันทึกการแก้ไขพื้นหลัง (เพิ่ม/ลดด้วยแปรง) เรียบร้อยแล้ว', 'info');
  };

  const handleOpenTrace = () => {
    const artwork = getSelectedArtwork();
    if (!artwork) {
      showToast('กรุณาเลือกรูปภาพบนกระดานก่อนสั่ง Trace', 'error');
      return;
    }
    setModalArtworkId(artwork.id);
    setIsTraceModalOpen(true);
  };

  const handleConfirmTrace = async (
    options: TraceRequestOptions,
    precomputedResult?: QuickTraceApiResponse
  ) => {
    const artwork =
      (modalArtworkId
        ? useCanvasStore.getState().artworkItems.find((item) => item.id === modalArtworkId)
        : null) ?? getSelectedArtwork();
    if (!artwork) {
      showToast('กรุณาเลือกรูปภาพบนกระดานก่อนสั่ง Trace', 'error');
      return;
    }
    if (processingByArtworkId[artwork.id]) {
      return;
    }

    const targetId = artwork.id;
    const targetName = artwork.name;
    // Close modal immediately so the user can keep working on other images simultaneously
    setIsTraceModalOpen(false);
    const controller = startArtworkTask(targetId, 'quick-trace');
    try {
      const result =
        precomputedResult ??
        (await quickTraceApi(
          artwork,
          {
            colormode: options.colormode,
            filterSpeckle: options.filterSpeckle,
            traceMode: options.traceMode,
            curveMode: options.curveMode,
            quality: options.traceMode === 'high_quality' ? options.quality : undefined,
            sharpness: options.traceMode === 'high_quality' ? options.sharpness : undefined,
            removeBackground: options.removeBackground,
            maxColors: options.maxColors,
          },
          controller.signal
        ));
      const stillExists = useCanvasStore
        .getState()
        .artworkItems.some((item) => item.id === targetId);
      if (controller.signal.aborted || !stillExists) {
        return;
      }
      useCanvasStore.getState().replaceArtworkImage(targetId, {
        dataUrl: result.svg_data_url,
        naturalWidthPx: result.width_px,
        naturalHeightPx: result.height_px,
        isVectorized: true,
      });
      useProjectStore.getState().markActiveDirty();
      const modeText =
        options.traceMode === 'high_quality'
          ? `Trace คุณภาพสูง (คุณภาพ ${options.quality}% · ความคม ${options.sharpness}%)`
          : 'Quick Trace';
      const pathText =
        typeof result.path_count === 'number' && result.path_count > 0
          ? ` · ${result.path_count} path`
          : '';
      showToast(
        `แปลงภาพ "${targetName}" เป็น Vector SVG ด้วย ${modeText} สำเร็จ (${result.width_mm} × ${result.height_mm} mm${pathText})`,
        'info'
      );
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) {
        return;
      }
      showToast(
        err instanceof Error ? err.message : 'เชื่อมต่อ API Trace ไม่สำเร็จ',
        'error'
      );
    } finally {
      finishArtworkTask(targetId, controller);
    }
  };

  const handleOpenDuplicate = () => {
    const artwork = getSelectedArtwork();
    if (!artwork) {
      showToast('กรุณาเลือกรูปภาพบนกระดานก่อนสั่งปั๊มซ้ำ', 'error');
      return;
    }
    setIsDuplicateModalOpen(true);
  };

  const handleConfirmDuplicate = async (options: DuplicateModalSubmitOptions) => {
    const artwork = getSelectedArtwork();
    if (!artwork) return;

    const dieCutPath = useCanvasStore
      .getState()
      .vectorItems.find(
        (item) => item.sourceArtworkId === artwork.id && item.layerId === 'die_cut'
      )?.svgPathData;

    setIsDuplicating(true);
    try {
      const result = await duplicateLayoutApi({
        item_width_mm: artwork.widthMm,
        item_height_mm: artwork.heightMm,
        count: options.count,
        spacing_mm: options.spacingMm,
        paper_width_mm: paper.widthMm,
        paper_height_mm: paper.heightMm,
        mark_enabled: autoMark.enabled,
        mark_diameter_mm: autoMark.diameterMm,
        mark_inset_mm: autoMark.insetMm,
        mode: options.mode,
        allow_rotation: options.allowRotation,
        auto_fill: options.autoFill,
        die_cut_svg_path_mm: dieCutPath,
      });

      useCanvasStore.getState().applyDuplicatePlacements(artwork.id, result);
      useProjectStore.getState().markActiveDirty();
      setIsDuplicateModalOpen(false);

      const modeLabel = result.mode === 'nest' ? 'Smart Nesting' : 'Grid Packing';
      if (result.overflow_count > 0) {
        showToast(
          `ล้นกระดาษ ${result.overflow_count} ชิ้น! (${modeLabel} วางได้ ${result.placed_count}/${result.requested_count} ชิ้น, พื้นที่ใช้จริง ${result.sheet_utilization_pct}%)`,
          'warning'
        );
      } else {
        showToast(
          `จัดเรียงสำเร็จด้วย ${modeLabel}: ${result.placed_count} ชิ้น (พื้นที่ใช้จริง ${result.sheet_utilization_pct}%)`,
          'info'
        );
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'เชื่อมต่อ API จัดเรียงชิ้นงานไม่สำเร็จ',
        'error'
      );
    } finally {
      setIsDuplicating(false);
    }
  };

  const handleBooleanShapes = useCallback(
    async (op: BooleanShapeOp) => {
      const store = useCanvasStore.getState();
      const selectedSet = new Set(store.selectedItemIds);
      // Preserve back-to-front stacking order from shapeItems (0 = backmost, last = frontmost)
      const targetShapes = store.shapeItems.filter(
        (s) => selectedSet.has(s.id) && isClosedBooleanShape(s)
      );

      if (targetShapes.length < 2) {
        showToast('กรุณาเลือกรูปทรงปิดอย่างน้อย 2 ชิ้นขึ้นไปเพื่อใช้คำสั่ง Shaping', 'error');
        return;
      }

      const serialized = targetShapes
        .map((s) => ({
          id: s.id,
          svg_path_mm: shapeItemToWorldSvgPathMm(s),
        }))
        .filter((entry) => entry.svg_path_mm.trim().length > 0);

      if (serialized.length < 2) {
        showToast('ไม่สามารถแปลงพิกัดรูปทรงที่เลือกได้ กรุณาลองใหม่', 'error');
        return;
      }

      setShapingOp(op);
      try {
        const result = await booleanShapesApi({
          operation: op,
          shapes: serialized,
        });
        const created = useCanvasStore.getState().applyBooleanShapeResult(result);
        useProjectStore.getState().markActiveDirty();
        const opMeta = SHAPING_OPERATIONS.find((item) => item.op === op);
        const label = opMeta ? opMeta.label : op;
        showToast(
          created.length > 0
            ? `${label} สำเร็จ (${created.length} รูปทรงใหม่ — กด Ctrl+Z เพื่อย้อนกลับได้)`
            : `${label} เรียบร้อยแล้ว`,
          'info'
        );
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'ไม่สามารถรวมหรือตัดรูปทรงได้',
          'error'
        );
      } finally {
        setShapingOp(null);
      }
    },
    [showToast]
  );

  const handleConfirmSheetModal = async (options: NewSheetSubmitOptions) => {
    const currentMode = sheetModalMode;
    setSheetModalMode(null);

    if (currentMode === 'create') {
      const created = await createAndOpenProject({
        name: options.name,
        preset: options.preset,
        widthMm: options.widthMm,
        heightMm: options.heightMm,
        displayUnit: options.displayUnit,
        resolutionDpi: options.resolutionDpi,
        colorMode: options.colorMode,
        autoMarkEnabled: true,
        pageCount: options.pageCount,
      });
      setFitSignal((count) => count + 1);
      showToast(
        `สร้างเอกสาร "${created.name}" (${options.preset} ${options.widthMm} × ${options.heightMm} mm · ${options.pageCount} หน้า) เรียบร้อยแล้ว`,
        'info'
      );
      return;
    }

    useCanvasStore.getState().createNewSheet({
      preset: options.preset,
      widthMm: options.widthMm,
      heightMm: options.heightMm,
      displayUnit: options.displayUnit,
      resolutionDpi: options.resolutionDpi,
      colorMode: options.colorMode,
      pageCount: options.pageCount,
      clearItems: options.clearItems,
    });
    useProjectStore.getState().markActiveDirty();
    setFitSignal((count) => count + 1);
    showToast(
      `ตั้งค่าหน้ากระดาษ ${options.preset} (${options.widthMm} × ${options.heightMm} mm · ${options.pageCount} หน้า)`,
      'info'
    );
  };

  const handleCreateFromTemplate = async (options: CreateProjectOptions) => {
    const created = await createAndOpenProject(options);
    setFitSignal((count) => count + 1);
    showToast(
      `เปิดเทมเพลต "${created.name}" (${options.preset} · ${options.widthMm} × ${options.heightMm} mm) พร้อมใช้งาน`,
      'info'
    );
  };

  const handleImportProjectFile = async (file: File) => {
    try {
      const text = await file.text();
      const imported = await importProjectFromJson(text);
      setFitSignal((count) => count + 1);
      showToast(`เปิดไฟล์โปรเจกต์ "${imported.name}" เรียบร้อยแล้ว`, 'info');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'ไม่สามารถเปิดไฟล์โปรเจกต์ได้',
        'error'
      );
    }
  };

  const handleConfirmExport = async (options: {
    filename: string;
    format: ExportFormat;
    selectedLayerIds?: string[];
  }) => {
    setIsExporting(true);
    try {
      const payload = buildPrepressExportPayload({
        filename: options.filename,
        format: options.format,
        paper,
        autoMark,
        layers,
        artworkItems,
        vectorItems,
        shapeItems,
        textItems,
        selectedLayerIds: options.selectedLayerIds,
      });
      const { blob, filename } = await exportPrepressApi(payload);
      triggerBlobDownload(blob, filename);
      setIsExportModalOpen(false);
      const countText = options.selectedLayerIds
        ? ` (${options.selectedLayerIds.length} เลเยอร์)`
        : '';
      showToast(`ส่งออกไฟล์ "${filename}"${countText} เรียบร้อยแล้ว`, 'info');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'ส่งออกไฟล์ Prepress ไม่สำเร็จ',
        'error'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportSpec = async (format: SpecExportFormat) => {
    const spec = useSpecStore.getState();
    const whiteInkLayer = layers.find((layer) => layer.id === 'white_ink_mask');

    setSpecExportingFormat(format);
    try {
      const { blob, filename } = await exportProductionSpecApi({
        job_name: spec.jobName,
        customer_name: spec.customerName,
        product_type: spec.productType,
        material: spec.material,
        material_thickness_mm: spec.materialThicknessMm,
        quantity: spec.quantity,
        finish_type: spec.finishType,
        white_ink_enabled: Boolean(whiteInkLayer?.visible),
        white_ink_choke_mm: whiteInkLayer?.chokeMm ?? -0.2,
        die_cut_offset_mm: dieCutOffsetMm,
        notes: spec.notes,
        paper: {
          preset: paper.preset,
          width_mm: paper.widthMm,
          height_mm: paper.heightMm,
        },
        auto_mark: {
          enabled: autoMark.enabled,
          diameter_mm: autoMark.diameterMm,
          inset_mm: autoMark.insetMm,
          color: autoMark.color,
        },
        items_per_sheet: Math.max(1, artworkItems.length),
        active_layers: layers.filter((l) => l.visible).map((l) => l.id),
        format,
      });
      triggerBlobDownload(blob, filename);
      showToast(`ส่งออกใบสั่งผลิต "${filename}" สำเร็จ`, 'info');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'ส่งออกใบสั่งผลิตไม่สำเร็จ',
        'error'
      );
    } finally {
      setSpecExportingFormat(null);
    }
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <TopToolbar
        isEditorActive={isEditorActive}
        isOnline={isOnline}
        aiBgModelReady={aiBgModelReady}
        appVersion={appVersion}
        updateAvailableVersion={
          updateInfo?.update_available ? updateInfo.latest_version : null
        }
        openSignal={openSignal}
        importSignal={importSignal}
        onCheckUpdate={() => void runUpdateCheck(true)}
        onNewDocument={() => setSheetModalMode('create')}
        onOpenDocument={handleOpenProjectDialog}
        onImportProjectFile={(file) => void handleImportProjectFile(file)}
        onSaveDocument={() => void handleManualSave()}
        onSaveAsDocument={() => void handleSaveAsDocument()}
        onUploadFiles={handleUploadFiles}
        onOpenExport={() => setIsExportModalOpen(true)}
        onOpenSpec={() => setIsSpecModalOpen(true)}
      />

      <DocumentTabBar
        onOpenNewDocument={() => setSheetModalMode('create')}
        onSaveProject={() => void handleManualSave()}
        onSaveProjectFile={() => void handleSaveAsDocument()}
      />

      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {activeView === 'welcome' ? (
          <WelcomeScreen
            onOpenNewDocument={() => setSheetModalMode('create')}
            onCreateFromTemplate={(opts) => void handleCreateFromTemplate(opts)}
            onImportProjectFile={(file) => void handleImportProjectFile(file)}
            onNotify={showToast}
          />
        ) : (
          <>
            <LeftToolbox />

            <section className="relative min-w-0 flex-1">
              <ArtboardCanvas
                fitSignal={fitSignal}
                onStatusToast={showToast}
                onBooleanShapes={(op) => void handleBooleanShapes(op)}
                shapingOp={shapingOp}
              />

              {/* Active per-artwork background task indicators */}
              {activeBackgroundTasks.length > 0 && (
                <div className="absolute left-10 top-10 z-30 flex flex-col gap-1.5">
                  {activeBackgroundTasks.map((task) => (
                    <div
                      key={task.artworkId}
                      role="status"
                      className="flex max-w-[300px] items-center gap-2 rounded-md border border-sky-300 bg-white/95 px-2.5 py-1 text-[11px] font-medium text-sky-900 shadow-md dark:border-sky-600/60 dark:bg-slate-900/95 dark:text-sky-100"
                    >
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-sky-600 dark:text-sky-400" />
                      <span className="truncate">
                        {IMAGE_PIPELINE_ACTION_LABELS[task.action]} · {task.artworkName}
                      </span>
                      <button
                        type="button"
                        onClick={() => cancelArtworkTask(task.artworkId)}
                        title={`ยกเลิกงาน ${task.artworkName}`}
                        aria-label={`ยกเลิกงาน ${task.artworkName}`}
                        className="ml-auto rounded p-0.5 text-slate-400 hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-950 dark:hover:text-rose-300"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Persistent Overflow Warning Badge */}
              {lastDuplicateSummary && lastDuplicateSummary.overflowCount > 0 && (
                <div
                  role="alert"
                  className={`absolute left-10 z-30 flex items-center gap-2 rounded-md border border-amber-400 bg-amber-50/95 px-3 py-1.5 text-xs font-medium text-amber-900 shadow-lg dark:border-amber-500/60 dark:bg-amber-950/95 dark:text-amber-100 ${
                    activeBackgroundTasks.length > 0 ? 'bottom-12' : 'top-10'
                  }`}
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
                  <span>
                    ล้นกระดาษ {lastDuplicateSummary.overflowCount} ชิ้น (วางได้{' '}
                    {lastDuplicateSummary.placedCount}/{lastDuplicateSummary.requestedCount} ชิ้น ·{' '}
                    {lastDuplicateSummary.mode === 'nest' ? 'Nest' : 'Grid'})
                  </span>
                  <button
                    type="button"
                    onClick={clearDuplicateSummary}
                    aria-label="ซ่อนคำเตือนล้นกระดาษ"
                    className="ml-1 rounded p-0.5 text-amber-700 hover:bg-amber-200 dark:text-amber-300 dark:hover:bg-amber-900"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </section>

            <RightDockPanel
              onOpenNewSheet={() => setSheetModalMode('resize')}
              onRemoveBg={handleRemoveBg}
              onOpenBgRefine={handleOpenBgRefine}
              onAutoTrace={handleOpenDieCut}
              onOpenTrace={handleOpenTrace}
              onOpenDuplicate={handleOpenDuplicate}
              onBooleanShapes={(op) => void handleBooleanShapes(op)}
              shapingOp={shapingOp}
              processingByArtworkId={processingByArtworkId}
              onCancelArtworkTask={(id) => cancelArtworkTask(id)}
              onNotifyColor={(msg) => showToast(msg, 'info')}
            />
          </>
        )}

        {toast && (
          <div
            role="status"
            className={`absolute right-4 top-4 z-40 max-w-md rounded-md border px-3 py-2 text-xs shadow-lg ${
              toast.tone === 'error'
                ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/90 dark:text-rose-100'
                : toast.tone === 'warning'
                  ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/50 dark:bg-amber-950/95 dark:text-amber-100'
                  : 'border-sky-300 bg-white/95 text-sky-900 dark:border-sky-500/40 dark:bg-slate-900/95 dark:text-sky-100'
            }`}
          >
            {toast.message}
          </div>
        )}
      </main>

      {selectedArtwork && (
        <DuplicateModal
          key={`${selectedArtwork.id}_${selectedDieCutPath ? 'die' : 'rect'}`}
          open={isDuplicateModalOpen}
          onClose={() => setIsDuplicateModalOpen(false)}
          artwork={selectedArtwork}
          paper={paper}
          autoMark={autoMark}
          hasDieCutPath={Boolean(selectedDieCutPath)}
          isSubmitting={isDuplicating}
          onConfirm={handleConfirmDuplicate}
        />
      )}

      {modalArtwork && (
        <BgRefineModal
          key={`bg_refine_${modalArtwork.id}_${isBgRefineModalOpen}`}
          open={isBgRefineModalOpen}
          artwork={modalArtwork}
          onClose={() => setIsBgRefineModalOpen(false)}
          onApply={handleApplyBgRefine}
          onNotify={(msg, tone) => showToast(msg, tone)}
        />
      )}

      {modalArtwork && dieCutModalMode !== null && (
        <DieCutModal
          key={`diecut_${modalArtwork.id}_${dieCutModalMode}`}
          open={true}
          artwork={modalArtwork}
          initialMode={dieCutModalMode}
          initialOffsetMm={dieCutOffsetMm}
          chokeMm={layers.find((layer) => layer.id === 'white_ink_mask')?.chokeMm ?? -0.2}
          isSubmitting={processingByArtworkId[modalArtwork.id] === 'auto-trace'}
          onClose={() => setDieCutModalMode(null)}
          onConfirm={(opts, precomputed) => void handleConfirmDieCut(opts, precomputed)}
        />
      )}

      {modalArtwork && (
        <TraceModal
          key={`trace_${modalArtwork.id}_${isTraceModalOpen}`}
          open={isTraceModalOpen}
          artwork={modalArtwork}
          isSubmitting={processingByArtworkId[modalArtwork.id] === 'quick-trace'}
          onClose={() => setIsTraceModalOpen(false)}
          onConfirm={(opts, precomputed) => void handleConfirmTrace(opts, precomputed)}
        />
      )}

      <NewSheetModal
        key={`${sheetModalMode ?? 'closed'}_${paper.preset}_${paper.widthMm}x${paper.heightMm}_${pages.length}`}
        open={sheetModalMode !== null}
        mode={sheetModalMode ?? 'create'}
        initialName={
          sheetModalMode === 'create' ? generateNextUntitledName() : paper.preset
        }
        initialPageCount={sheetModalMode === 'resize' ? pages.length : 1}
        onClose={() => setSheetModalMode(null)}
        currentPaper={paper}
        onConfirm={(opts) => void handleConfirmSheetModal(opts)}
      />

      <ExportModal
        key={`export_${isExportModalOpen}_${paper.preset}`}
        open={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        paper={paper}
        autoMark={autoMark}
        layers={layers}
        artworkItems={artworkItems}
        vectorItems={vectorItems}
        shapeItems={shapeItems}
        textItems={textItems}
        isExporting={isExporting}
        onConfirm={handleConfirmExport}
      />

      <SpecForm
        open={isSpecModalOpen}
        onClose={() => setIsSpecModalOpen(false)}
        paper={paper}
        itemsPerSheet={Math.max(1, artworkItems.length)}
        exportingFormat={specExportingFormat}
        onExportSpec={handleExportSpec}
      />

      <UpdateModal
        open={isUpdateModalOpen}
        appVersion={appVersion}
        updateInfo={updateInfo}
        isChecking={isCheckingUpdate}
        isInstalling={isInstallingUpdate}
        onClose={() => setIsUpdateModalOpen(false)}
        onRecheck={() => void runUpdateCheck(true)}
        onInstall={() => void handleInstallUpdate()}
      />
    </div>
  );
}
