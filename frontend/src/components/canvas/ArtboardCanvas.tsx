'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type Konva from 'konva';
import { Ellipse, Layer, Line, Rect, RegularPolygon, Stage, Transformer } from 'react-konva';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Group as GroupIcon,
  Maximize2,
  Plus,
  Trash2,
  Ungroup,
  UploadCloud,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useCanvasStore } from '@/store/useCanvasStore';
import { useLayerStore } from '@/store/useLayerStore';
import type { BooleanShapeOp, ShapeType, TextItem, ToolMode } from '@/types/prepress';
import { cropArtworkDataUrl, type CropRectMm } from '@/utils/imageCrop';
import { loadArtworkFile } from '@/utils/imageUpload';
import { getKonvaRenderOrder } from '@/utils/layerRouter';
import { calculateRegistrationMarks } from '@/utils/registrationMarks';
import { isClosedBooleanShape } from '@/utils/shapeGeometry';
import { computeRotatedBoundsMm, type RectBoundsMm } from '@/utils/transformMath';
import { mmToPx, pxToMm, roundMm, SCREEN_DPI } from '@/utils/units';
import { ShapingToolbar } from '@/components/panels/ShapingToolbar';
import { ArtworkLayer } from './ArtworkLayer';
import { MillimeterRulers, RULER_THICKNESS_PX } from './MillimeterRulers';
import {
  type MarqueeRectMm,
  MultiSelectionOverlayLayer,
} from './MultiSelectionOverlayLayer';
import { PaperSheetLayer } from './PaperSheetLayer';
import { RegistrationMarksLayer } from './RegistrationMarksLayer';
import {
  getProtractorOuterRadiusPx,
  RotationProtractorLayer,
} from './RotationProtractorLayer';
import { ShapesAndTextLayer } from './ShapesAndTextLayer';
import { VectorPathLayer } from './VectorPathLayer';

const PAGE_BAR_HEIGHT_PX = 30;
const PT_TO_MM = 25.4 / 72;

interface ArtboardCanvasProps {
  fitSignal: number;
  onStatusToast?: (message: string, tone: 'info' | 'error') => void;
  onBooleanShapes?: (op: BooleanShapeOp) => void;
  shapingOp?: BooleanShapeOp | null;
}

interface DraftShapeMm {
  shapeType: ShapeType;
  startXMm: number;
  startYMm: number;
  currXMm: number;
  currYMm: number;
  shiftKey: boolean;
}

type DrawableShapeTool = 'rect' | 'ellipse' | 'polygon' | 'line';

function isShapeTool(mode: ToolMode): mode is DrawableShapeTool {
  return mode === 'rect' || mode === 'ellipse' || mode === 'polygon' || mode === 'line';
}

function computeDraftBounds(draft: DraftShapeMm): {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  x2Mm: number;
  y2Mm: number;
} {
  let dx = draft.currXMm - draft.startXMm;
  let dy = draft.currYMm - draft.startYMm;

  if (draft.shiftKey) {
    if (draft.shapeType === 'line') {
      const len = Math.hypot(dx, dy);
      const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
      dx = Math.cos(angle) * len;
      dy = Math.sin(angle) * len;
    } else {
      const side = Math.max(Math.abs(dx), Math.abs(dy));
      dx = dx >= 0 ? side : -side;
      dy = dy >= 0 ? side : -side;
    }
  }

  if (draft.shapeType === 'line') {
    return {
      xMm: draft.startXMm,
      yMm: draft.startYMm,
      widthMm: dx,
      heightMm: dy,
      x2Mm: dx,
      y2Mm: dy,
    };
  }

  return {
    xMm: Math.min(draft.startXMm, draft.startXMm + dx),
    yMm: Math.min(draft.startYMm, draft.startYMm + dy),
    widthMm: Math.abs(dx),
    heightMm: Math.abs(dy),
    x2Mm: dx,
    y2Mm: dy,
  };
}

const KEY_TO_TOOL: Record<string, ToolMode> = {
  v: 'select',
  h: 'pan',
  z: 'zoom',
  c: 'crop',
  r: 'rect',
  e: 'ellipse',
  p: 'polygon',
  l: 'line',
  t: 'text',
};

export default function ArtboardCanvas({
  fitSignal,
  onStatusToast,
  onBooleanShapes,
  shapingOp = null,
}: ArtboardCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<Konva.Stage | null>(null);
  const cropRectRef = useRef<Konva.Rect | null>(null);
  const cropTrRef = useRef<Konva.Transformer | null>(null);
  const textEditorRef = useRef<HTMLTextAreaElement | null>(null);
  const panDragRef = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null);

  const [canvasSize, setCanvasSize] = useState({ width: 900, height: 640 });
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const [isShiftPressed, setIsShiftPressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [draftShape, setDraftShape] = useState<DraftShapeMm | null>(null);
  const [marqueeDraft, setMarqueeDraft] = useState<{
    startXMm: number;
    startYMm: number;
    currXMm: number;
    currYMm: number;
    shiftKey: boolean;
  } | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [editingTextValue, setEditingTextValue] = useState('');
  const [cropRectMm, setCropRectMm] = useState<CropRectMm | null>(null);
  const [isApplyingCrop, setIsApplyingCrop] = useState(false);

  const paper = useCanvasStore((s) => s.paper);
  const autoMark = useCanvasStore((s) => s.autoMark);
  const pages = useCanvasStore((s) => s.pages);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const artworkItems = useCanvasStore((s) => s.artworkItems);
  const vectorItems = useCanvasStore((s) => s.vectorItems);
  const shapeItems = useCanvasStore((s) => s.shapeItems);
  const textItems = useCanvasStore((s) => s.textItems);
  const liveTransformOverrides = useCanvasStore((s) => s.liveTransformOverrides);
  const activeRotationHud = useCanvasStore((s) => s.activeRotationHud);
  const selectedItemId = useCanvasStore((s) => s.selectedItemId);
  const selectedItemIds = useCanvasStore((s) => s.selectedItemIds);
  const zoomScale = useCanvasStore((s) => s.zoomScale);
  const panOffsetPx = useCanvasStore((s) => s.panOffsetPx);
  const toolMode = useCanvasStore((s) => s.toolMode);
  const showSafeZone = useCanvasStore((s) => s.showSafeZone);
  const cursorPositionMm = useCanvasStore((s) => s.cursorPositionMm);

  const setViewport = useCanvasStore((s) => s.setViewport);
  const setZoomScale = useCanvasStore((s) => s.setZoomScale);
  const setPanOffsetPx = useCanvasStore((s) => s.setPanOffsetPx);
  const setToolMode = useCanvasStore((s) => s.setToolMode);
  const setCursorPositionMm = useCanvasStore((s) => s.setCursorPositionMm);
  const selectItem = useCanvasStore((s) => s.selectItem);
  const toggleSelectItem = useCanvasStore((s) => s.toggleSelectItem);
  const selectItems = useCanvasStore((s) => s.selectItems);
  const selectAllOnActivePage = useCanvasStore((s) => s.selectAllOnActivePage);
  const moveSelectedItemsByMm = useCanvasStore((s) => s.moveSelectedItemsByMm);
  const removeSelectedItems = useCanvasStore((s) => s.removeSelectedItems);
  const groupSelectedItems = useCanvasStore((s) => s.groupSelectedItems);
  const ungroupSelectedItems = useCanvasStore((s) => s.ungroupSelectedItems);
  const addArtworkItem = useCanvasStore((s) => s.addArtworkItem);
  const updateArtworkItemMm = useCanvasStore((s) => s.updateArtworkItemMm);
  const cropArtworkItem = useCanvasStore((s) => s.cropArtworkItem);
  const addShapeItem = useCanvasStore((s) => s.addShapeItem);
  const updateShapeItem = useCanvasStore((s) => s.updateShapeItem);
  const addTextItem = useCanvasStore((s) => s.addTextItem);
  const updateTextItem = useCanvasStore((s) => s.updateTextItem);
  const setLiveTransformOverride = useCanvasStore((s) => s.setLiveTransformOverride);
  const setActiveRotationHud = useCanvasStore((s) => s.setActiveRotationHud);
  const addPage = useCanvasStore((s) => s.addPage);
  const setActivePageId = useCanvasStore((s) => s.setActivePageId);
  const deletePage = useCanvasStore((s) => s.deletePage);

  const layers = useLayerStore((s) => s.layers);
  const activeLayerId = useLayerStore((s) => s.activeLayerId);

  // Strict bottom-to-top Konva painting order (N -> 1)
  const renderOrderLayers = useMemo(() => getKonvaRenderOrder(layers), [layers]);

  const layerById = useMemo(() => {
    const map = new Map<string, (typeof layers)[number]>();
    for (const l of layers) map.set(l.id, l);
    return map;
  }, [layers]);

  const isVisibleOnActivePage = useCallback(
    (item: { layerId: string; pageId?: string }) => {
      const layer = layerById.get(item.layerId);
      if (layer?.isMaster) return true;
      return !item.pageId || item.pageId === activePageId;
    },
    [activePageId, layerById]
  );

  const pageArtworkItems = useMemo(
    () => artworkItems.filter(isVisibleOnActivePage),
    [artworkItems, isVisibleOnActivePage]
  );
  const pageVectorItems = useMemo(
    () => vectorItems.filter(isVisibleOnActivePage),
    [vectorItems, isVisibleOnActivePage]
  );
  const pageShapeItems = useMemo(
    () => shapeItems.filter(isVisibleOnActivePage),
    [shapeItems, isVisibleOnActivePage]
  );
  const pageTextItems = useMemo(
    () => textItems.filter(isVisibleOnActivePage),
    [textItems, isVisibleOnActivePage]
  );

  const resolveDrawTargetLayerId = useCallback(() => {
    const candidate = layerById.get(activeLayerId);
    if (candidate && candidate.id !== 'registration_mark' && !candidate.locked) {
      return candidate.id;
    }
    return 'print_artwork';
  }, [activeLayerId, layerById]);

  const marksComputation = useMemo(() => {
    try {
      return {
        result: calculateRegistrationMarks(paper.widthMm, paper.heightMm, autoMark),
        error: null as string | null,
      };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : 'ไม่สามารถคำนวณจุดมาร์กได้',
      };
    }
  }, [paper.widthMm, paper.heightMm, autoMark]);

  const fitSheetToViewport = useCallback(
    (widthPx: number, heightPx: number) => {
      if (widthPx <= 0 || heightPx <= 0) return;
      const sheetWPx = mmToPx(paper.widthMm, SCREEN_DPI);
      const sheetHPx = mmToPx(paper.heightMm, SCREEN_DPI);
      const paddingPx = 48;
      const scaleX = (widthPx - paddingPx * 2) / sheetWPx;
      const scaleY = (heightPx - paddingPx * 2) / sheetHPx;
      const nextZoom = Math.min(2, Math.max(0.05, Math.min(scaleX, scaleY)));
      const nextPanX = (widthPx - sheetWPx * nextZoom) / 2;
      const nextPanY = (heightPx - sheetHPx * nextZoom) / 2;
      setViewport(nextZoom, { x: nextPanX, y: nextPanY });
    },
    [paper.widthMm, paper.heightMm, setViewport]
  );

  // Resolve target artwork for Crop tool
  const cropTargetArtwork = useMemo(() => {
    if (toolMode !== 'crop') return null;
    const selected = pageArtworkItems.find((a) => a.id === selectedItemId);
    if (selected) return selected;
    return pageArtworkItems[0] ?? null;
  }, [toolMode, pageArtworkItems, selectedItemId]);

  useEffect(() => {
    if (toolMode === 'crop' && cropTargetArtwork) {
      if (selectedItemId !== cropTargetArtwork.id) {
        selectItem(cropTargetArtwork.id);
      }
      setCropRectMm({
        xMm: roundMm(cropTargetArtwork.xMm + cropTargetArtwork.widthMm * 0.08, 2),
        yMm: roundMm(cropTargetArtwork.yMm + cropTargetArtwork.heightMm * 0.08, 2),
        widthMm: roundMm(cropTargetArtwork.widthMm * 0.84, 2),
        heightMm: roundMm(cropTargetArtwork.heightMm * 0.84, 2),
      });
    } else if (toolMode !== 'crop') {
      setCropRectMm(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolMode, cropTargetArtwork?.id]);

  useEffect(() => {
    if (toolMode === 'crop' && cropRectMm && cropTrRef.current && cropRectRef.current) {
      cropTrRef.current.nodes([cropRectRef.current]);
      cropTrRef.current.getLayer()?.batchDraw();
    }
  }, [toolMode, cropRectMm]);

  useEffect(() => {
    if (editingTextId && textEditorRef.current) {
      textEditorRef.current.focus();
      textEditorRef.current.select();
    }
  }, [editingTextId]);

  // Observe container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const nextW = Math.max(200, el.clientWidth - RULER_THICKNESS_PX);
      const nextH = Math.max(200, el.clientHeight - RULER_THICKNESS_PX - PAGE_BAR_HEIGHT_PX);
      setCanvasSize({ width: nextW, height: nextH });
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Auto-fit when paper dimensions change or Fit Sheet button is clicked
  const hasInitialFitRef = useRef(false);
  useEffect(() => {
    if (canvasSize.width > 0 && canvasSize.height > 0 && !hasInitialFitRef.current) {
      hasInitialFitRef.current = true;
      fitSheetToViewport(canvasSize.width, canvasSize.height);
    }
  }, [canvasSize.width, canvasSize.height, fitSheetToViewport]);

  useEffect(() => {
    if (hasInitialFitRef.current) {
      fitSheetToViewport(canvasSize.width, canvasSize.height);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitSignal, paper.widthMm, paper.heightMm]);

  // Keyboard shortcuts: V/H/Z/C/R/E/P/L/T/Escape, Spacebar pan, Shift 45° snap, Delete
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') {
        setIsShiftPressed(true);
      }
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsSpacePressed(true);
        return;
      }

      if (e.key === 'Escape') {
        setDraftShape(null);
        setMarqueeDraft(null);
        setCropRectMm(null);
        setEditingTextId(null);
        setToolMode('select');
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        const allowed = new Set(
          useLayerStore
            .getState()
            .layers.filter((l) => l.visible && !l.locked && l.id !== 'registration_mark')
            .map((l) => l.id)
        );
        selectAllOnActivePage(allowed);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        if (e.shiftKey) {
          if (ungroupSelectedItems()) {
            onStatusToast?.('แยกกลุ่มวัตถุเรียบร้อยแล้ว', 'info');
          }
        } else {
          const gid = groupSelectedItems();
          if (gid) {
            onStatusToast?.('รวมกลุ่มวัตถุที่เลือกเรียบร้อยแล้ว', 'info');
          }
        }
        return;
      }

      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        (selectedItemIds.length > 0 || selectedItemId)
      ) {
        e.preventDefault();
        const count = removeSelectedItems();
        if (count > 1) {
          onStatusToast?.(`ลบวัตถุที่เลือกทั้งหมด ${count} รายการแล้ว`, 'info');
        }
        return;
      }

      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const mapped = KEY_TO_TOOL[e.key.toLowerCase()];
        if (mapped) {
          e.preventDefault();
          setToolMode(mapped);
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') {
        setIsShiftPressed(false);
      }
      if (e.code === 'Space') {
        setIsSpacePressed(false);
        setIsPanning(false);
        panDragRef.current = null;
      }
    };

    const handleBlur = () => {
      setIsShiftPressed(false);
      setIsSpacePressed(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, [
    selectedItemId,
    selectedItemIds.length,
    setToolMode,
    selectAllOnActivePage,
    groupSelectedItems,
    ungroupSelectedItems,
    removeSelectedItems,
    onStatusToast,
  ]);

  const getWorldMmFromPointer = () => {
    const stage = stageRef.current;
    const pointer = stage?.getPointerPosition();
    if (!pointer) return null;
    const worldXPx = (pointer.x - panOffsetPx.x) / zoomScale;
    const worldYPx = (pointer.y - panOffsetPx.y) / zoomScale;
    return {
      x: roundMm(pxToMm(worldXPx, SCREEN_DPI), 2),
      y: roundMm(pxToMm(worldYPx, SCREEN_DPI), 2),
      pointer,
    };
  };

  const handleWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;
    const pointer = stage.getPointerPosition();
    if (!pointer) return;

    const scaleBy = 1.1;
    const oldScale = zoomScale;
    const mousePointTo = {
      x: (pointer.x - panOffsetPx.x) / oldScale,
      y: (pointer.y - panOffsetPx.y) / oldScale,
    };

    const direction = e.evt.deltaY > 0 ? -1 : 1;
    const nextScale = Math.min(
      8,
      Math.max(0.05, direction > 0 ? oldScale * scaleBy : oldScale / scaleBy)
    );
    const nextPan = {
      x: pointer.x - mousePointTo.x * nextScale,
      y: pointer.y - mousePointTo.y * nextScale,
    };
    setViewport(nextScale, nextPan);
  };

  const canPanNow = toolMode === 'pan' || isSpacePressed;

  const commitInlineText = () => {
    if (!editingTextId) return;
    const trimmed = editingTextValue.trim();
    if (trimmed.length === 0) {
      useCanvasStore.getState().removeItem(editingTextId);
    } else {
      updateTextItem(editingTextId, { text: editingTextValue }, true);
    }
    setEditingTextId(null);
  };

  const startEditingText = (item: TextItem) => {
    selectItem(item.id);
    setEditingTextId(item.id);
    setEditingTextValue(item.text);
  };

  const handleApplyCrop = async () => {
    if (!cropTargetArtwork || !cropRectMm) return;
    setIsApplyingCrop(true);
    try {
      const result = await cropArtworkDataUrl(cropTargetArtwork, cropRectMm);
      cropArtworkItem(cropTargetArtwork.id, result);
      setCropRectMm(null);
      setToolMode('select');
      onStatusToast?.(
        `ครอบตัดภาพสำเร็จ (${result.widthMm} × ${result.heightMm} มม.)`,
        'info'
      );
    } catch (err) {
      onStatusToast?.(
        err instanceof Error ? err.message : 'ไม่สามารถครอบตัดภาพได้',
        'error'
      );
    } finally {
      setIsApplyingCrop(false);
    }
  };

  const handleStageMouseDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (editingTextId) {
      commitInlineText();
    }

    if (canPanNow || e.evt.button === 1) {
      e.evt.preventDefault();
      setIsPanning(true);
      panDragRef.current = {
        startX: e.evt.clientX,
        startY: e.evt.clientY,
        originX: panOffsetPx.x,
        originY: panOffsetPx.y,
      };
      return;
    }

    if (toolMode === 'zoom') {
      const pos = getWorldMmFromPointer();
      if (!pos) return;
      const factor = e.evt.altKey ? 0.8 : 1.25;
      const oldScale = zoomScale;
      const nextScale = Math.min(8, Math.max(0.05, oldScale * factor));
      const mousePointTo = {
        x: (pos.pointer.x - panOffsetPx.x) / oldScale,
        y: (pos.pointer.y - panOffsetPx.y) / oldScale,
      };
      setViewport(nextScale, {
        x: pos.pointer.x - mousePointTo.x * nextScale,
        y: pos.pointer.y - mousePointTo.y * nextScale,
      });
      return;
    }

    if (isShapeTool(toolMode)) {
      const pos = getWorldMmFromPointer();
      if (!pos) return;
      setDraftShape({
        shapeType: toolMode,
        startXMm: pos.x,
        startYMm: pos.y,
        currXMm: pos.x,
        currYMm: pos.y,
        shiftKey: e.evt.shiftKey,
      });
      return;
    }

    if (toolMode === 'text') {
      const pos = getWorldMmFromPointer();
      if (!pos) return;
      const created = addTextItem({
        layerId: resolveDrawTargetLayerId(),
        text: 'ข้อความใหม่',
        xMm: pos.x,
        yMm: pos.y,
        fontSizePt: 24,
        fill: '#0f172a',
      });
      setEditingTextId(created.id);
      setEditingTextValue(created.text);
      setToolMode('select');
      return;
    }

    // Start Marquee drag-selection when pressing on blank canvas in select mode
    if (toolMode === 'select' && e.target === e.target.getStage()) {
      const pos = getWorldMmFromPointer();
      if (pos) {
        setMarqueeDraft({
          startXMm: pos.x,
          startYMm: pos.y,
          currXMm: pos.x,
          currYMm: pos.y,
          shiftKey: e.evt.shiftKey,
        });
      } else {
        selectItem(null);
      }
    }
  };

  const handleStageMouseMove = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (panDragRef.current) {
      const dx = e.evt.clientX - panDragRef.current.startX;
      const dy = e.evt.clientY - panDragRef.current.startY;
      setPanOffsetPx({
        x: panDragRef.current.originX + dx,
        y: panDragRef.current.originY + dy,
      });
    }

    const pos = getWorldMmFromPointer();
    if (pos) {
      setCursorPositionMm({
        x: roundMm(pos.x, 1),
        y: roundMm(pos.y, 1),
      });
      if (marqueeDraft) {
        setMarqueeDraft((prev) =>
          prev
            ? {
                ...prev,
                currXMm: pos.x,
                currYMm: pos.y,
              }
            : null
        );
      }
      if (draftShape) {
        setDraftShape((prev) =>
          prev
            ? {
                ...prev,
                currXMm: pos.x,
                currYMm: pos.y,
                shiftKey: e.evt.shiftKey,
              }
            : null
        );
      }
    }
  };

  const handleStageMouseUp = () => {
    if (marqueeDraft) {
      const x0 = Math.min(marqueeDraft.startXMm, marqueeDraft.currXMm);
      const y0 = Math.min(marqueeDraft.startYMm, marqueeDraft.currYMm);
      const x1 = Math.max(marqueeDraft.startXMm, marqueeDraft.currXMm);
      const y1 = Math.max(marqueeDraft.startYMm, marqueeDraft.currYMm);
      const draggedEnough = x1 - x0 > 1.5 || y1 - y0 > 1.5;

      if (!draggedEnough) {
        if (!marqueeDraft.shiftKey) {
          selectItem(null);
        }
      } else {
        const intersects = (b: RectBoundsMm) =>
          b.maxXMm >= x0 && b.minXMm <= x1 && b.maxYMm >= y0 && b.minYMm <= y1;
        const isLayerSelectable = (layerId: string) => {
          const l = layerById.get(layerId);
          return Boolean(l && l.visible && !l.locked && l.id !== 'registration_mark');
        };

        const hitIds: string[] = [];
        for (const art of pageArtworkItems) {
          if (!isLayerSelectable(art.layerId)) continue;
          const b = computeRotatedBoundsMm(art.xMm, art.yMm, art.widthMm, art.heightMm, art.rotationDeg);
          if (intersects(b)) hitIds.push(art.id);
        }
        for (const shp of pageShapeItems) {
          if (!isLayerSelectable(shp.layerId)) continue;
          const isCentered =
            shp.shapeType === 'ellipse' || shp.shapeType === 'polygon' || shp.shapeType === 'star';
          const b = computeRotatedBoundsMm(
            shp.xMm,
            shp.yMm,
            shp.widthMm,
            shp.heightMm,
            isCentered ? 0 : shp.rotationDeg
          );
          if (intersects(b)) hitIds.push(shp.id);
        }
        for (const txt of pageTextItems) {
          if (!isLayerSelectable(txt.layerId)) continue;
          const approxW = txt.widthMm ?? Math.max(10, txt.text.length * txt.fontSizePt * 0.22);
          const approxH = txt.fontSizePt * PT_TO_MM;
          const b = computeRotatedBoundsMm(txt.xMm, txt.yMm, approxW, approxH, 0);
          if (intersects(b)) hitIds.push(txt.id);
        }

        if (marqueeDraft.shiftKey) {
          selectItems(Array.from(new Set([...selectedItemIds, ...hitIds])));
        } else {
          selectItems(hitIds);
        }
      }
      setMarqueeDraft(null);
    }

    if (draftShape) {
      const bounds = computeDraftBounds(draftShape);
      const targetLayerId = resolveDrawTargetLayerId();
      const isLine = draftShape.shapeType === 'line';
      const created = isLine
        ? addShapeItem({
            shapeType: 'line',
            layerId: targetLayerId,
            xMm: bounds.xMm,
            yMm: bounds.yMm,
            widthMm: Math.hypot(bounds.x2Mm, bounds.y2Mm) < 2 ? 40 : bounds.x2Mm,
            heightMm: Math.hypot(bounds.x2Mm, bounds.y2Mm) < 2 ? 0 : bounds.y2Mm,
            x2Mm: Math.hypot(bounds.x2Mm, bounds.y2Mm) < 2 ? 40 : bounds.x2Mm,
            y2Mm: Math.hypot(bounds.x2Mm, bounds.y2Mm) < 2 ? 0 : bounds.y2Mm,
            stroke: '#0f172a',
            strokeWidthMm: 0.6,
          })
        : addShapeItem({
            shapeType: draftShape.shapeType,
            layerId: targetLayerId,
            xMm: bounds.xMm,
            yMm: bounds.yMm,
            widthMm: bounds.widthMm < 2 ? 40 : bounds.widthMm,
            heightMm: bounds.heightMm < 2 ? 40 : bounds.heightMm,
            fill: '#e0f2fe',
            stroke: '#0f172a',
            strokeWidthMm: 0.5,
          });
      setDraftShape(null);
      setToolMode('select');
      onStatusToast?.(`สร้าง ${created.name} บนเลเยอร์ ${targetLayerId}`, 'info');
    }

    setIsPanning(false);
    panDragRef.current = null;
  };

  const handleDropFiles = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);

    const files = Array.from(e.dataTransfer.files);
    if (files.length === 0) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const dropScreenX = e.clientX - rect.left;
    const dropScreenY = e.clientY - rect.top;
    const dropWorldXPx = (dropScreenX - panOffsetPx.x) / zoomScale;
    const dropWorldYPx = (dropScreenY - panOffsetPx.y) / zoomScale;
    const dropCenterXMm = pxToMm(dropWorldXPx, SCREEN_DPI);
    const dropCenterYMm = pxToMm(dropWorldYPx, SCREEN_DPI);

    const maxW = Math.max(50, paper.widthMm - 40);
    const maxH = Math.max(50, paper.heightMm - 40);

    for (const file of files) {
      try {
        const meta = await loadArtworkFile(file, maxW, maxH);
        const clampedX = Math.max(
          0,
          Math.min(paper.widthMm - meta.widthMm, dropCenterXMm - meta.widthMm / 2)
        );
        const clampedY = Math.max(
          0,
          Math.min(paper.heightMm - meta.heightMm, dropCenterYMm - meta.heightMm / 2)
        );

        const created = addArtworkItem({
          name: meta.name,
          layerId: 'print_artwork',
          dataUrl: meta.dataUrl,
          naturalWidthPx: meta.naturalWidthPx,
          naturalHeightPx: meta.naturalHeightPx,
          xMm: clampedX,
          yMm: clampedY,
          widthMm: meta.widthMm,
          heightMm: meta.heightMm,
        });
        onStatusToast?.(
          `วางไฟล์ "${created.name}" (${created.widthMm} × ${created.heightMm} มม.) ในเลเยอร์ print_artwork อัตโนมัติ`,
          'info'
        );
      } catch (err) {
        onStatusToast?.(
          err instanceof Error ? err.message : 'ไม่สามารถวางไฟล์รูปภาพได้',
          'error'
        );
      }
    }
  };

  const editingTextItem = editingTextId
    ? pageTextItems.find((t) => t.id === editingTextId) ?? null
    : null;

  const viewportCursor = isPanning
    ? 'grabbing'
    : canPanNow
      ? 'grab'
      : toolMode === 'zoom'
        ? 'zoom-in'
        : isShapeTool(toolMode) || toolMode === 'crop'
          ? 'crosshair'
          : toolMode === 'text'
            ? 'text'
            : 'default';

  const activePageIndex = Math.max(
    0,
    pages.findIndex((p) => p.id === activePageId)
  );

  const draftPreview = draftShape ? computeDraftBounds(draftShape) : null;

  const marqueeRectMm: MarqueeRectMm | null = marqueeDraft
    ? {
        xMm: Math.min(marqueeDraft.startXMm, marqueeDraft.currXMm),
        yMm: Math.min(marqueeDraft.startYMm, marqueeDraft.currYMm),
        widthMm: Math.abs(marqueeDraft.currXMm - marqueeDraft.startXMm),
        heightMm: Math.abs(marqueeDraft.currYMm - marqueeDraft.startYMm),
      }
    : null;

  const isMultiSelected = selectedItemIds.length >= 2;

  const multiSelectionMeta = useMemo(() => {
    if (selectedItemIds.length < 2) {
      return {
        boundsList: [] as RectBoundsMm[],
        combined: null as RectBoundsMm | null,
        isGrouped: false,
        booleanShapeCount: 0,
      };
    }
    const idSet = new Set(selectedItemIds);
    const boundsList: RectBoundsMm[] = [];
    const groupIds = new Set<string>();
    let totalMatched = 0;
    let groupedMatched = 0;
    let booleanShapeCount = 0;

    for (const art of pageArtworkItems) {
      if (!idSet.has(art.id)) continue;
      totalMatched += 1;
      if (art.groupId) {
        groupedMatched += 1;
        groupIds.add(art.groupId);
      }
      boundsList.push(
        computeRotatedBoundsMm(art.xMm, art.yMm, art.widthMm, art.heightMm, art.rotationDeg)
      );
    }
    for (const shp of pageShapeItems) {
      if (!idSet.has(shp.id)) continue;
      totalMatched += 1;
      if (isClosedBooleanShape(shp)) {
        booleanShapeCount += 1;
      }
      if (shp.groupId) {
        groupedMatched += 1;
        groupIds.add(shp.groupId);
      }
      const isCentered =
        shp.shapeType === 'ellipse' || shp.shapeType === 'polygon' || shp.shapeType === 'star';
      boundsList.push(
        computeRotatedBoundsMm(
          shp.xMm,
          shp.yMm,
          shp.widthMm,
          shp.heightMm,
          isCentered ? 0 : shp.rotationDeg
        )
      );
    }
    for (const txt of pageTextItems) {
      if (!idSet.has(txt.id)) continue;
      totalMatched += 1;
      if (txt.groupId) {
        groupedMatched += 1;
        groupIds.add(txt.groupId);
      }
      const approxW = txt.widthMm ?? Math.max(10, txt.text.length * txt.fontSizePt * 0.22);
      const approxH = txt.fontSizePt * PT_TO_MM;
      boundsList.push(computeRotatedBoundsMm(txt.xMm, txt.yMm, approxW, approxH, 0));
    }

    if (boundsList.length < 2) {
      return {
        boundsList: [] as RectBoundsMm[],
        combined: null as RectBoundsMm | null,
        isGrouped: false,
        booleanShapeCount: 0,
      };
    }

    const combined: RectBoundsMm = {
      minXMm: Math.min(...boundsList.map((b) => b.minXMm)),
      minYMm: Math.min(...boundsList.map((b) => b.minYMm)),
      maxXMm: Math.max(...boundsList.map((b) => b.maxXMm)),
      maxYMm: Math.max(...boundsList.map((b) => b.maxYMm)),
    };
    return {
      boundsList,
      combined,
      isGrouped: totalMatched > 0 && groupedMatched === totalMatched && groupIds.size === 1,
      booleanShapeCount,
    };
  }, [selectedItemIds, pageArtworkItems, pageShapeItems, pageTextItems]);

  const handleSelectWithModifier = useCallback(
    (id: string, shiftKey?: boolean) => {
      if (shiftKey) {
        toggleSelectItem(id);
      } else {
        selectItem(id);
      }
    },
    [selectItem, toggleSelectItem]
  );

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden bg-slate-100 dark:bg-slate-950"
    >
      <MillimeterRulers
        viewportWidthPx={canvasSize.width}
        viewportHeightPx={canvasSize.height}
        panOffsetPx={panOffsetPx}
        zoomScale={zoomScale}
        cursorPositionMm={cursorPositionMm}
      />

      {/* Interactive Konva Viewport */}
      <div
        className="absolute right-0 overflow-hidden"
        style={{
          left: RULER_THICKNESS_PX,
          top: RULER_THICKNESS_PX,
          bottom: PAGE_BAR_HEIGHT_PX,
          cursor: viewportCursor,
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDraggingFile) setIsDraggingFile(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          setIsDraggingFile(false);
        }}
        onDrop={handleDropFiles}
        onMouseLeave={() => {
          setCursorPositionMm(null);
          handleStageMouseUp();
        }}
      >
        <Stage
          ref={stageRef}
          width={canvasSize.width}
          height={canvasSize.height}
          x={panOffsetPx.x}
          y={panOffsetPx.y}
          scaleX={zoomScale}
          scaleY={zoomScale}
          onWheel={handleWheel}
          onMouseDown={handleStageMouseDown}
          onMouseMove={handleStageMouseMove}
          onMouseUp={handleStageMouseUp}
        >
          {/* Base Artboard Sheet + Safe Zone */}
          <PaperSheetLayer
            paper={paper}
            safeZoneMm={marksComputation.result?.safeZoneMm ?? null}
            showSafeZone={showSafeZone}
            zoomScale={zoomScale}
          />

          {/* Standardized & Custom Layers painted Bottom-to-Top (zIndex N -> 1) */}
          {renderOrderLayers.map((layer) => {
            if (layer.id === 'registration_mark') {
              return (
                <RegistrationMarksLayer
                  key={layer.id}
                  marks={marksComputation.result?.marks ?? []}
                  config={autoMark}
                  visible={layer.visible}
                  zoomScale={zoomScale}
                />
              );
            }

            const layerArtworks = pageArtworkItems.filter((item) => item.layerId === layer.id);
            const layerVectors = pageVectorItems.filter((item) => item.layerId === layer.id);
            const layerShapes = pageShapeItems.filter((item) => item.layerId === layer.id);
            const layerTexts = pageTextItems.filter((item) => item.layerId === layer.id);

            return [
              layerVectors.length > 0 ? (
                <VectorPathLayer
                  key={`${layer.id}_vec`}
                  layer={layer}
                  items={layerVectors}
                  zoomScale={zoomScale}
                  liveTransformOverrides={liveTransformOverrides}
                />
              ) : null,
              layerArtworks.length > 0 ? (
                <ArtworkLayer
                  key={`${layer.id}_art`}
                  layer={layer}
                  items={layerArtworks}
                  selectedItemId={
                    !isMultiSelected && (toolMode === 'select' || toolMode === 'crop')
                      ? selectedItemId
                      : null
                  }
                  shiftKeyPressed={isShiftPressed}
                  onSelectItem={handleSelectWithModifier}
                  onLiveTransformMm={setLiveTransformOverride}
                  onRotationHudChange={setActiveRotationHud}
                  onUpdateItemMm={(id, next) => updateArtworkItemMm(id, next, true)}
                />
              ) : null,
              layerShapes.length > 0 || layerTexts.length > 0 ? (
                <ShapesAndTextLayer
                  key={`${layer.id}_st`}
                  layer={layer}
                  shapeItems={layerShapes}
                  textItems={layerTexts}
                  selectedItemId={!isMultiSelected && toolMode === 'select' ? selectedItemId : null}
                  editingTextId={editingTextId}
                  zoomScale={zoomScale}
                  shiftKeyPressed={isShiftPressed}
                  allowSelection={toolMode === 'select'}
                  onSelectItem={handleSelectWithModifier}
                  onStartEditText={startEditingText}
                  onRotationHudChange={setActiveRotationHud}
                  onUpdateShape={(id, partial) => updateShapeItem(id, partial, true)}
                  onUpdateText={(id, partial) => updateTextItem(id, partial, true)}
                />
              ) : null,
            ];
          })}

          {/* Draft rubber-band shape preview */}
          {draftPreview && draftShape && (
            <Layer listening={false}>
              {draftShape.shapeType === 'rect' && (
                <Rect
                  x={mmToPx(draftPreview.xMm, SCREEN_DPI)}
                  y={mmToPx(draftPreview.yMm, SCREEN_DPI)}
                  width={mmToPx(draftPreview.widthMm, SCREEN_DPI)}
                  height={mmToPx(draftPreview.heightMm, SCREEN_DPI)}
                  fill="rgba(14, 165, 233, 0.14)"
                  stroke="#0284c7"
                  strokeWidth={1.5 / zoomScale}
                  dash={[5 / zoomScale, 4 / zoomScale]}
                />
              )}
              {draftShape.shapeType === 'ellipse' && (
                <Ellipse
                  x={mmToPx(draftPreview.xMm + draftPreview.widthMm / 2, SCREEN_DPI)}
                  y={mmToPx(draftPreview.yMm + draftPreview.heightMm / 2, SCREEN_DPI)}
                  radiusX={Math.max(1, mmToPx(draftPreview.widthMm / 2, SCREEN_DPI))}
                  radiusY={Math.max(1, mmToPx(draftPreview.heightMm / 2, SCREEN_DPI))}
                  fill="rgba(14, 165, 233, 0.14)"
                  stroke="#0284c7"
                  strokeWidth={1.5 / zoomScale}
                  dash={[5 / zoomScale, 4 / zoomScale]}
                />
              )}
              {draftShape.shapeType === 'polygon' && (
                <RegularPolygon
                  x={mmToPx(draftPreview.xMm + draftPreview.widthMm / 2, SCREEN_DPI)}
                  y={mmToPx(draftPreview.yMm + draftPreview.heightMm / 2, SCREEN_DPI)}
                  sides={6}
                  radius={Math.max(1, mmToPx(Math.min(draftPreview.widthMm, draftPreview.heightMm) / 2, SCREEN_DPI))}
                  fill="rgba(14, 165, 233, 0.14)"
                  stroke="#0284c7"
                  strokeWidth={1.5 / zoomScale}
                  dash={[5 / zoomScale, 4 / zoomScale]}
                />
              )}
              {draftShape.shapeType === 'line' && (
                <Line
                  x={mmToPx(draftPreview.xMm, SCREEN_DPI)}
                  y={mmToPx(draftPreview.yMm, SCREEN_DPI)}
                  points={[
                    0,
                    0,
                    mmToPx(draftPreview.x2Mm, SCREEN_DPI),
                    mmToPx(draftPreview.y2Mm, SCREEN_DPI),
                  ]}
                  stroke="#0284c7"
                  strokeWidth={1.5 / zoomScale}
                  dash={[5 / zoomScale, 4 / zoomScale]}
                />
              )}
            </Layer>
          )}

          {/* Marquee Box Selection + Multi-Select Draggable Frame */}
          <MultiSelectionOverlayLayer
            marqueeRectMm={marqueeRectMm}
            selectedBoundsMm={multiSelectionMeta.boundsList}
            combinedBoundsMm={multiSelectionMeta.combined}
            isGrouped={multiSelectionMeta.isGrouped}
            zoomScale={zoomScale}
            onMoveSelectionByMm={(dxMm, dyMm) => {
              moveSelectedItemsByMm(dxMm, dyMm, true);
            }}
          />

          {/* Tinkercad-style Circular Protractor HUD while rotating */}
          <RotationProtractorLayer hud={activeRotationHud} zoomScale={zoomScale} />

          {/* Interactive Crop Overlay */}
          {toolMode === 'crop' && cropTargetArtwork && cropRectMm && (
            <Layer>
              <Rect
                ref={cropRectRef}
                x={mmToPx(cropRectMm.xMm, SCREEN_DPI)}
                y={mmToPx(cropRectMm.yMm, SCREEN_DPI)}
                width={mmToPx(cropRectMm.widthMm, SCREEN_DPI)}
                height={mmToPx(cropRectMm.heightMm, SCREEN_DPI)}
                fill="rgba(14, 165, 233, 0.12)"
                stroke="#0284c7"
                strokeWidth={2 / zoomScale}
                dash={[6 / zoomScale, 4 / zoomScale]}
                draggable
                onDragEnd={(e) => {
                  setCropRectMm({
                    ...cropRectMm,
                    xMm: roundMm(pxToMm(e.target.x(), SCREEN_DPI), 2),
                    yMm: roundMm(pxToMm(e.target.y(), SCREEN_DPI), 2),
                  });
                }}
                onTransformEnd={() => {
                  const node = cropRectRef.current;
                  if (!node) return;
                  const sx = node.scaleX();
                  const sy = node.scaleY();
                  node.scaleX(1);
                  node.scaleY(1);
                  setCropRectMm({
                    xMm: roundMm(pxToMm(node.x(), SCREEN_DPI), 2),
                    yMm: roundMm(pxToMm(node.y(), SCREEN_DPI), 2),
                    widthMm: Math.max(1, roundMm(pxToMm(node.width() * sx, SCREEN_DPI), 2)),
                    heightMm: Math.max(1, roundMm(pxToMm(node.height() * sy, SCREEN_DPI), 2)),
                  });
                }}
              />
              <Transformer
                ref={cropTrRef}
                rotateEnabled={false}
                keepRatio={false}
                boundBoxFunc={(oldBox, newBox) => {
                  if (newBox.width < 12 || newBox.height < 12) return oldBox;
                  return newBox;
                }}
              />
            </Layer>
          )}
        </Stage>

        {/* Inline Text Editor Overlay */}
        {editingTextItem && (
          <textarea
            ref={textEditorRef}
            value={editingTextValue}
            onChange={(e) => setEditingTextValue(e.target.value)}
            onBlur={commitInlineText}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setEditingTextId(null);
              } else if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                commitInlineText();
              }
            }}
            style={{
              position: 'absolute',
              left: panOffsetPx.x + mmToPx(editingTextItem.xMm, SCREEN_DPI) * zoomScale,
              top: panOffsetPx.y + mmToPx(editingTextItem.yMm, SCREEN_DPI) * zoomScale,
              fontSize: Math.max(
                12,
                mmToPx(editingTextItem.fontSizePt * PT_TO_MM, SCREEN_DPI) * zoomScale
              ),
              color: editingTextItem.fill,
              fontFamily: editingTextItem.fontFamily,
              minWidth: 140,
              minHeight: 36,
            }}
            className="z-30 resize rounded border border-sky-500 bg-white/95 px-1.5 py-0.5 leading-tight shadow-lg outline-none dark:bg-slate-900/95"
          />
        )}

        {/* Tinkercad-style Rotation Hint Pill + Live Angle Readout Badge */}
        {activeRotationHud && (() => {
          const outerScreenR =
            getProtractorOuterRadiusPx(activeRotationHud.radiusMm, zoomScale) * zoomScale;
          const activeRad = (activeRotationHud.activeRayAngleDeg * Math.PI) / 180;
          const badgeDist = outerScreenR + 28;
          const centerScreenX =
            panOffsetPx.x + mmToPx(activeRotationHud.centerXMm, SCREEN_DPI) * zoomScale;
          const centerScreenY =
            panOffsetPx.y + mmToPx(activeRotationHud.centerYMm, SCREEN_DPI) * zoomScale;
          const badgeX = Math.min(
            Math.max(40, centerScreenX + Math.cos(activeRad) * badgeDist),
            Math.max(60, canvasSize.width - 40)
          );
          const badgeY = Math.min(
            Math.max(44, centerScreenY + Math.sin(activeRad) * badgeDist),
            Math.max(60, canvasSize.height - 32)
          );

          return (
            <>
              <div className="pointer-events-none absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-slate-200 bg-white/95 px-3 py-1 text-[11px] text-slate-600 shadow-md backdrop-blur dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-300">
                <span
                  className={
                    activeRotationHud.isInsideRing && !isShiftPressed
                      ? 'font-semibold text-sky-700 dark:text-sky-300'
                      : 'text-slate-400'
                  }
                >
                  ในวง: ทีละ 22.5°
                </span>
                <span className="text-slate-300 dark:text-slate-600">|</span>
                <span
                  className={
                    !activeRotationHud.isInsideRing && !isShiftPressed
                      ? 'font-semibold text-orange-600 dark:text-orange-400'
                      : 'text-slate-400'
                  }
                >
                  นอกวง: ทีละ 1°
                </span>
                <span className="text-slate-300 dark:text-slate-600">|</span>
                <span className="inline-flex items-center gap-1">
                  <kbd
                    className={`rounded border px-1.5 py-0.5 font-sans text-[10px] font-semibold ${
                      isShiftPressed
                        ? 'border-sky-500 bg-sky-500 text-white'
                        : 'border-sky-300 bg-sky-50 text-sky-700 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-300'
                    }`}
                  >
                    Shift
                  </kbd>
                  <span>45°</span>
                </span>
              </div>

              <div
                className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-1/2 rounded-md border border-orange-300 bg-white/95 px-2 py-0.5 font-mono text-xs font-semibold text-slate-900 shadow-md dark:border-orange-500/60 dark:bg-slate-900/95 dark:text-slate-100"
                style={{ left: badgeX, top: badgeY }}
              >
                {activeRotationHud.currentAngleDeg}°
              </div>
            </>
          );
        })()}

        {/* Floating Multi-Selection Quick Bar (Shaping / Group / Ungroup / Delete All) */}
        {isMultiSelected && multiSelectionMeta.combined && !activeRotationHud && (
          <div className="absolute left-1/2 top-3 z-30 flex max-w-[95%] -translate-x-1/2 flex-wrap items-center justify-center gap-1.5 rounded-lg border border-sky-300 bg-white/95 px-2.5 py-1 text-xs shadow-lg backdrop-blur dark:border-sky-700 dark:bg-slate-900/95">
            <span className="font-medium text-slate-700 dark:text-slate-200">
              {multiSelectionMeta.isGrouped ? 'กลุ่ม' : 'เลือกอยู่'}{' '}
              <strong className="font-mono text-sky-700 dark:text-sky-300">
                {selectedItemIds.length}
              </strong>{' '}
              รายการ
            </span>
            {onBooleanShapes && multiSelectionMeta.booleanShapeCount >= 2 && (
              <>
                <span className="mx-0.5 h-4 w-px bg-slate-200 dark:bg-slate-700" />
                <ShapingToolbar
                  variant="inline"
                  onApply={onBooleanShapes}
                  activeOp={shapingOp}
                />
              </>
            )}
            <span className="mx-0.5 h-4 w-px bg-slate-200 dark:bg-slate-700" />
            {multiSelectionMeta.isGrouped ? (
              <button
                type="button"
                onClick={() => {
                  if (ungroupSelectedItems()) {
                    onStatusToast?.('แยกกลุ่มเรียบร้อยแล้ว', 'info');
                  }
                }}
                className="inline-flex items-center gap-1 rounded border border-indigo-300 bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200"
              >
                <Ungroup className="h-3.5 w-3.5" />
                <span>แยกกลุ่ม</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (groupSelectedItems()) {
                    onStatusToast?.(`รวมกลุ่ม ${selectedItemIds.length} รายการเรียบร้อยแล้ว`, 'info');
                  }
                }}
                className="inline-flex items-center gap-1 rounded border border-sky-300 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700 hover:bg-sky-100 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-200"
              >
                <GroupIcon className="h-3.5 w-3.5" />
                <span>รวมกลุ่ม</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const n = removeSelectedItems();
                if (n > 0) onStatusToast?.(`ลบวัตถุทั้งหมด ${n} รายการเรียบร้อยแล้ว`, 'info');
              }}
              className="inline-flex items-center gap-1 rounded bg-rose-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-rose-700"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>ลบทั้งหมด</span>
            </button>
          </div>
        )}

        {/* Crop Confirm / Cancel Floating Bar */}
        {toolMode === 'crop' && (
          <div className="absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-sky-300 bg-white/95 px-3 py-1.5 text-xs shadow-lg backdrop-blur dark:border-sky-700 dark:bg-slate-900/95">
            {cropTargetArtwork && cropRectMm ? (
              <>
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  ครอบตัด: {cropRectMm.widthMm.toFixed(1)} × {cropRectMm.heightMm.toFixed(1)} มม.
                </span>
                <button
                  type="button"
                  disabled={isApplyingCrop}
                  onClick={handleApplyCrop}
                  className="inline-flex items-center gap-1 rounded bg-sky-600 px-2.5 py-1 font-medium text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  {isApplyingCrop ? 'กำลังตัด...' : 'ยืนยัน'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCropRectMm(null);
                    setToolMode('select');
                  }}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                  ยกเลิก
                </button>
              </>
            ) : (
              <>
                <span className="text-amber-700 dark:text-amber-300">
                  กรุณาวางหรือเลือกรูปภาพก่อนใช้เครื่องมือ Crop
                </span>
                <button
                  type="button"
                  onClick={() => setToolMode('select')}
                  className="rounded border border-slate-300 px-2 py-0.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
                >
                  ปิด
                </button>
              </>
            )}
          </div>
        )}

        {/* Dropzone Overlay */}
        {isDraggingFile && (
          <div className="pointer-events-none absolute inset-3 flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-sky-500 bg-sky-50/80 backdrop-blur-[2px] dark:border-sky-400 dark:bg-sky-950/60">
            <UploadCloud className="mb-2 h-10 w-10 text-sky-600 dark:text-sky-300" />
            <p className="text-sm font-semibold text-sky-900 dark:text-sky-100">
              วางไฟล์ PNG หรือ JPEG ลงบนกระดาษ {paper.preset}
            </p>
            <p className="mt-1 text-xs text-sky-700 dark:text-sky-300">
              ระบบจะจัดเข้าเลเยอร์ print_artwork พร้อมแปลงขนาดเป็น mm (300 DPI) อัตโนมัติ
            </p>
          </div>
        )}

        {/* Bottom-left live coordinates HUD */}
        <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-3 rounded-md border border-slate-300/90 bg-white/90 px-2.5 py-1 font-mono text-[11px] text-slate-700 shadow-sm backdrop-blur dark:border-slate-700/80 dark:bg-slate-900/90 dark:text-slate-300">
          <span>
            {cursorPositionMm
              ? `X: ${cursorPositionMm.x.toFixed(1)} mm  |  Y: ${cursorPositionMm.y.toFixed(1)} mm`
              : `X: — mm  |  Y: — mm`}
          </span>
          <span className="text-slate-300 dark:text-slate-600">|</span>
          <span className="text-sky-700 dark:text-sky-300">
            {paper.preset}: {paper.widthMm} × {paper.heightMm} mm
          </span>
        </div>

        {/* Marks warning if paper too small */}
        {marksComputation.error && autoMark.enabled && (
          <div className="pointer-events-none absolute right-3 top-3 max-w-xs rounded-md border border-amber-400 bg-amber-50/95 px-3 py-2 text-xs text-amber-800 shadow-md dark:border-amber-500/40 dark:bg-amber-950/85 dark:text-amber-200">
            {marksComputation.error}
          </div>
        )}
      </div>

      {/* Bottom CorelDRAW-style Page Bar + Zoom Controls */}
      <div
        className="absolute bottom-0 left-0 right-0 flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-2 text-xs dark:border-slate-800 dark:bg-slate-900"
        style={{ height: PAGE_BAR_HEIGHT_PX }}
      >
        <div className="flex min-w-0 items-center gap-1">
          <div className="flex shrink-0 items-center gap-0.5 text-slate-500 dark:text-slate-400">
            <button
              type="button"
              disabled={activePageIndex <= 0}
              onClick={() => setActivePageId(pages[Math.max(0, activePageIndex - 1)].id)}
              className="rounded p-0.5 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-800"
              title="หน้าก่อนหน้า"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-[44px] text-center font-mono text-[11px] text-slate-600 dark:text-slate-300">
              {activePageIndex + 1} of {pages.length}
            </span>
            <button
              type="button"
              disabled={activePageIndex >= pages.length - 1}
              onClick={() =>
                setActivePageId(pages[Math.min(pages.length - 1, activePageIndex + 1)].id)
              }
              className="rounded p-0.5 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-800"
              title="หน้าถัดไป"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mx-1 h-4 w-px shrink-0 bg-slate-300 dark:bg-slate-700" />

          <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto">
            {pages.map((page) => {
              const active = page.id === activePageId;
              return (
                <div
                  key={page.id}
                  className={`group flex h-[22px] shrink-0 items-center gap-1 rounded-t border border-b-0 px-2.5 text-[11px] transition-colors ${
                    active
                      ? 'border-slate-300 bg-white font-semibold text-slate-900 shadow-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                      : 'border-transparent bg-slate-200/70 text-slate-600 hover:bg-slate-200 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <button type="button" onClick={() => setActivePageId(page.id)}>
                    {page.name}
                  </button>
                  {pages.length > 1 && (
                    <button
                      type="button"
                      onClick={() => deletePage(page.id)}
                      className="hidden rounded p-0.5 text-slate-400 hover:bg-rose-100 hover:text-rose-600 group-hover:inline-flex dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                      title={`ลบ ${page.name}`}
                      aria-label={`ลบ ${page.name}`}
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  )}
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => addPage()}
              className="flex h-[22px] w-6 shrink-0 items-center justify-center rounded border border-transparent text-slate-600 hover:border-slate-300 hover:bg-white hover:text-slate-900 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              title="เพิ่มหน้าใหม่"
              aria-label="เพิ่มหน้าใหม่"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Right: Zoom Controls */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setZoomScale(zoomScale / 1.2)}
            title="ซูมออก"
            aria-label="Zoom out"
            className="flex h-6 w-6 items-center justify-center rounded text-slate-600 hover:bg-slate-200 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[42px] text-center font-mono text-[11px] font-medium text-slate-700 dark:text-slate-200">
            {Math.round(zoomScale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoomScale(zoomScale * 1.2)}
            title="ซูมเข้า"
            aria-label="Zoom in"
            className="flex h-6 w-6 items-center justify-center rounded text-slate-600 hover:bg-slate-200 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => fitSheetToViewport(canvasSize.width, canvasSize.height)}
            title="ปรับมุมมองให้พอดีหน้ากระดาษ"
            className="inline-flex h-[22px] items-center gap-1 rounded border border-slate-300 bg-white px-2 text-[10px] font-medium text-slate-700 transition-colors hover:border-sky-400 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-sky-500"
          >
            <Maximize2 className="h-3 w-3" />
            <span>พอดีจอ</span>
          </button>
        </div>
      </div>
    </div>
  );
}
