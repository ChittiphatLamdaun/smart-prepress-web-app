'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpToLine,
  Bold,
  BringToFront,
  ChevronDown,
  Circle,
  Crosshair,
  Eraser,
  FilePlus2,
  FileText,
  FlipHorizontal2,
  FlipVertical2,
  Group,
  Hexagon,
  Image as ImageIcon,
  Italic,
  Layers,
  LayoutGrid,
  Loader2,
  Minus,
  PaintBucket,
  Paintbrush,
  PenTool,
  RotateCcw,
  RotateCw,
  Scissors,
  SendToBack,
  Shapes,
  Sliders,
  Sparkles,
  Square,
  Star,
  Trash2,
  Triangle,
  Type,
  Ungroup,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Switch';
import { useCanvasStore } from '@/store/useCanvasStore';
import { useLayerStore } from '@/store/useLayerStore';
import type {
  AlignDirection,
  BooleanShapeOp,
  DieCutMode,
  ImagePipelineAction,
  PaperPreset,
  ShapeShadowPreset,
} from '@/types/prepress';
import { calculateRegistrationMarks } from '@/utils/registrationMarks';
import { IMAGE_PIPELINE_ACTION_LABELS } from '@/utils/artworkTaskManager';
import { isClosedBooleanShape } from '@/utils/shapeGeometry';
import { mmToPx, PRINT_DPI } from '@/utils/units';
import { ColorPalettePopover } from './ColorPalettePopover';
import { ShapingToolbar } from './ShapingToolbar';

const PAPER_PRESETS: PaperPreset[] = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'Custom'];

interface PropertiesPanelProps {
  onOpenNewSheet: () => void;
  onRemoveBg: () => void;
  onOpenBgRefine: () => void;
  onAutoTrace: (initialMode?: DieCutMode) => void;
  onOpenTrace: () => void;
  onOpenDuplicate: () => void;
  onBooleanShapes?: (op: BooleanShapeOp) => void;
  shapingOp?: BooleanShapeOp | null;
  onOpenSelectionPane?: () => void;
  processingByArtworkId: Record<string, ImagePipelineAction>;
  onCancelArtworkTask?: (artworkId: string) => void;
}

const INPUT_CLASS =
  'w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';

const CARD_CLASS =
  'space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/80 p-2.5 dark:border-slate-800 dark:bg-slate-950/60';

const MINI_BTN =
  'inline-flex items-center justify-center gap-1 rounded border border-slate-200 bg-white px-1.5 py-1 text-[10px] font-medium text-slate-700 transition-colors hover:border-sky-400 hover:bg-sky-50 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-sky-500 dark:hover:bg-sky-500/15';

export function PropertiesPanel({
  onOpenNewSheet,
  onRemoveBg,
  onOpenBgRefine,
  onAutoTrace,
  onOpenTrace,
  onOpenDuplicate,
  onBooleanShapes,
  shapingOp = null,
  onOpenSelectionPane,
  processingByArtworkId,
  onCancelArtworkTask,
}: PropertiesPanelProps) {
  const [openStyleDrawer, setOpenStyleDrawer] = useState<'fill' | 'outline' | 'effects' | null>(null);

  const paper = useCanvasStore((s) => s.paper);
  const autoMark = useCanvasStore((s) => s.autoMark);
  const dieCutOffsetMm = useCanvasStore((s) => s.dieCutOffsetMm);
  const showSafeZone = useCanvasStore((s) => s.showSafeZone);
  const artworkItems = useCanvasStore((s) => s.artworkItems);
  const vectorItems = useCanvasStore((s) => s.vectorItems);
  const shapeItems = useCanvasStore((s) => s.shapeItems);
  const textItems = useCanvasStore((s) => s.textItems);
  const selectedItemId = useCanvasStore((s) => s.selectedItemId);
  const selectedItemIds = useCanvasStore((s) => s.selectedItemIds);

  const setPaperPreset = useCanvasStore((s) => s.setPaperPreset);
  const setCustomPaperSizeMm = useCanvasStore((s) => s.setCustomPaperSizeMm);
  const togglePaperOrientation = useCanvasStore((s) => s.togglePaperOrientation);
  const updateAutoMark = useCanvasStore((s) => s.updateAutoMark);
  const setDieCutOffsetMm = useCanvasStore((s) => s.setDieCutOffsetMm);
  const toggleSafeZone = useCanvasStore((s) => s.toggleSafeZone);
  const updateArtworkItemMm = useCanvasStore((s) => s.updateArtworkItemMm);
  const addShapeItem = useCanvasStore((s) => s.addShapeItem);
  const updateShapeItem = useCanvasStore((s) => s.updateShapeItem);
  const addTextItem = useCanvasStore((s) => s.addTextItem);
  const updateTextItem = useCanvasStore((s) => s.updateTextItem);
  const rotateSelectedToDeg = useCanvasStore((s) => s.rotateSelectedToDeg);
  const rotateSelectedByDeg = useCanvasStore((s) => s.rotateSelectedByDeg);
  const flipSelected = useCanvasStore((s) => s.flipSelected);
  const arrangeSelected = useCanvasStore((s) => s.arrangeSelected);
  const alignSelected = useCanvasStore((s) => s.alignSelected);
  const groupSelectedItems = useCanvasStore((s) => s.groupSelectedItems);
  const ungroupSelectedItems = useCanvasStore((s) => s.ungroupSelectedItems);
  const removeSelectedItems = useCanvasStore((s) => s.removeSelectedItems);
  const clearArtworkTraces = useCanvasStore((s) => s.clearArtworkTraces);
  const removeItem = useCanvasStore((s) => s.removeItem);

  const activeLayerId = useLayerStore((s) => s.activeLayerId);
  const layers = useLayerStore((s) => s.layers);
  const whiteInkLayer = useLayerStore((s) =>
    s.layers.find((layer) => layer.id === 'white_ink_mask')
  );
  const setWhiteInkChokeMm = useLayerStore((s) => s.setWhiteInkChokeMm);

  const isMultiSelected = selectedItemIds.length >= 2;
  const multiSelectionInfo = useMemo(() => {
    if (!isMultiSelected) return null;
    const idSet = new Set(selectedItemIds);
    const arts = artworkItems.filter((a) => idSet.has(a.id));
    const shps = shapeItems.filter((s) => idSet.has(s.id));
    const txts = textItems.filter((t) => idSet.has(t.id));
    const all = [...arts, ...shps, ...txts];
    const booleanShapeCount = shps.filter((s) => isClosedBooleanShape(s)).length;
    const groupIds = new Set(all.map((i) => i.groupId).filter(Boolean));
    const isGrouped = all.length > 0 && all.every((i) => Boolean(i.groupId)) && groupIds.size === 1;
    const hasAnyGrouped = groupIds.size > 0;
    return {
      total: all.length,
      artworkCount: arts.length,
      shapeCount: shps.length,
      booleanShapeCount,
      textCount: txts.length,
      isGrouped,
      hasAnyGrouped,
    };
  }, [isMultiSelected, selectedItemIds, artworkItems, shapeItems, textItems]);

  const selectedArtwork = useMemo(
    () => (!isMultiSelected ? artworkItems.find((item) => item.id === selectedItemId) ?? null : null),
    [isMultiSelected, artworkItems, selectedItemId]
  );
  const processingAction: ImagePipelineAction | null = selectedArtwork
    ? (processingByArtworkId[selectedArtwork.id] ?? null)
    : null;
  const selectedShape = useMemo(
    () => (!isMultiSelected ? shapeItems.find((item) => item.id === selectedItemId) ?? null : null),
    [isMultiSelected, shapeItems, selectedItemId]
  );
  const selectedText = useMemo(
    () => (!isMultiSelected ? textItems.find((item) => item.id === selectedItemId) ?? null : null),
    [isMultiSelected, textItems, selectedItemId]
  );

  const hasAnySelection = Boolean(isMultiSelected || selectedArtwork || selectedShape || selectedText);
  const selectedRotationDeg =
    selectedArtwork?.rotationDeg ??
    selectedShape?.rotationDeg ??
    selectedText?.rotationDeg ??
    0;

  const linkedTraces = useMemo(() => {
    if (!selectedArtwork) {
      return { hasDieCut: false, hasWhiteMask: false, isOffsetScaled: false, total: 0 };
    }
    const matched = vectorItems.filter((item) => item.sourceArtworkId === selectedArtwork.id);
    return {
      hasDieCut: matched.some((item) => item.layerId === 'die_cut'),
      hasWhiteMask: matched.some((item) => item.layerId === 'white_ink_mask'),
      isOffsetScaled: matched.some(
        (item) => Math.abs((item.scaleX ?? 1) - 1) > 0.02 || Math.abs((item.scaleY ?? 1) - 1) > 0.02
      ),
      total: matched.length,
    };
  }, [selectedArtwork, vectorItems]);

  const marksPreview = useMemo(() => {
    try {
      return {
        data: calculateRegistrationMarks(paper.widthMm, paper.heightMm, autoMark),
        error: null as string | null,
      };
    } catch (err) {
      return {
        data: null,
        error: err instanceof Error ? err.message : 'ค่าจุดมาร์กไม่ถูกต้อง',
      };
    }
  }, [paper.widthMm, paper.heightMm, autoMark]);

  const [paperWidthDraft, setPaperWidthDraft] = useState<string>(String(paper.widthMm));
  const [paperHeightDraft, setPaperHeightDraft] = useState<string>(String(paper.heightMm));

  useEffect(() => {
    setPaperWidthDraft(String(paper.widthMm));
    setPaperHeightDraft(String(paper.heightMm));
  }, [paper.widthMm, paper.heightMm]);

  const commitCustomPaperDraft = (nextWStr: string, nextHStr: string) => {
    const w = Number(nextWStr);
    const h = Number(nextHStr);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      setCustomPaperSizeMm(w, h);
    } else {
      setPaperWidthDraft(String(paper.widthMm));
      setPaperHeightDraft(String(paper.heightMm));
    }
  };

  const resolveTargetLayerId = () => {
    const layer = layers.find((l) => l.id === activeLayerId);
    if (layer && layer.id !== 'registration_mark' && !layer.locked) return layer.id;
    return 'print_artwork';
  };

  const insertQuickShape = (
    kind: 'rect' | 'rounded-rect' | 'ellipse' | 'triangle' | 'polygon' | 'star' | 'arrow' | 'line' | 'text'
  ) => {
    const targetLayerId = resolveTargetLayerId();
    const size = Math.max(30, Math.min(100, Math.round(Math.min(paper.widthMm, paper.heightMm) * 0.14)));
    const cx = Math.max(15, paper.widthMm / 2 - size / 2);
    const cy = Math.max(15, paper.heightMm / 2 - size / 2);

    if (kind === 'text') {
      addTextItem({
        layerId: targetLayerId,
        text: 'ข้อความใหม่',
        xMm: cx,
        yMm: cy,
        fontSizePt: 28,
        fill: '#0f172a',
      });
      return;
    }

    if (kind === 'line' || kind === 'arrow') {
      addShapeItem({
        shapeType: kind,
        layerId: targetLayerId,
        xMm: cx,
        yMm: cy + size / 2,
        widthMm: size,
        heightMm: 0,
        x2Mm: size,
        y2Mm: 0,
        stroke: '#0f172a',
        strokeWidthMm: 1,
      });
      return;
    }

    addShapeItem({
      shapeType: kind === 'rounded-rect' ? 'rect' : kind === 'triangle' ? 'polygon' : kind,
      layerId: targetLayerId,
      name:
        kind === 'rounded-rect'
          ? 'Rounded Rectangle'
          : kind === 'triangle'
            ? 'Triangle'
            : undefined,
      xMm: cx,
      yMm: cy,
      widthMm: size,
      heightMm: kind === 'rect' || kind === 'rounded-rect' ? Math.round(size * 0.72) : size,
      cornerRadiusMm: kind === 'rounded-rect' ? Math.round(size * 0.14) : 0,
      sides: kind === 'triangle' ? 3 : kind === 'polygon' ? 6 : kind === 'star' ? 5 : undefined,
      fill: '#0f766e',
      stroke: '#0f172a',
      strokeWidthMm: 0.6,
    });
  };

  const widthPx300 = Math.round(mmToPx(paper.widthMm, PRINT_DPI));
  const heightPx300 = Math.round(mmToPx(paper.heightMm, PRINT_DPI));
  const currentChokeMm = whiteInkLayer?.chokeMm ?? -0.2;

  const isBold = Boolean(selectedText?.fontStyle.includes('bold'));
  const isItalic = Boolean(selectedText?.fontStyle.includes('italic'));
  const toggleTextStyle = (part: 'bold' | 'italic') => {
    if (!selectedText) return;
    const nextBold = part === 'bold' ? !isBold : isBold;
    const nextItalic = part === 'italic' ? !isItalic : isItalic;
    const fontStyle =
      nextBold && nextItalic
        ? 'bold italic'
        : nextBold
          ? 'bold'
          : nextItalic
            ? 'italic'
            : 'normal';
    updateTextItem(selectedText.id, { fontStyle }, true);
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-white dark:bg-slate-900">
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-2.5 py-2 dark:border-slate-800">
        <div className="flex items-center gap-1.5">
          <Sliders className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
          <h2 className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">
            Properties
          </h2>
        </div>
        <Badge variant="accent" className="font-mono text-[9px]">
          mm / deg
        </Badge>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-2.5">
        {/* Insert Shapes (Word Shape Format style) */}
        <section className={CARD_CLASS}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800 dark:text-slate-200">
              <Shapes className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span>Insert Shapes</span>
            </div>
            <span className="text-[9px] text-slate-400">คลิกเพื่อแทรกทันที</span>
          </div>
          <div className="grid grid-cols-5 gap-1">
            <button type="button" title="สี่เหลี่ยม" onClick={() => insertQuickShape('rect')} className={MINI_BTN}>
              <Square className="h-3.5 w-3.5" />
            </button>
            <button type="button" title="สี่เหลี่ยมมุมมน" onClick={() => insertQuickShape('rounded-rect')} className={MINI_BTN}>
              <Square className="h-3.5 w-3.5 rounded" />
            </button>
            <button type="button" title="วงกลม / วงรี" onClick={() => insertQuickShape('ellipse')} className={MINI_BTN}>
              <Circle className="h-3.5 w-3.5" />
            </button>
            <button type="button" title="สามเหลี่ยม" onClick={() => insertQuickShape('triangle')} className={MINI_BTN}>
              <Triangle className="h-3.5 w-3.5" />
            </button>
            <button type="button" title="หกเหลี่ยม" onClick={() => insertQuickShape('polygon')} className={MINI_BTN}>
              <Hexagon className="h-3.5 w-3.5" />
            </button>
            <button type="button" title="ดาว" onClick={() => insertQuickShape('star')} className={MINI_BTN}>
              <Star className="h-3.5 w-3.5" />
            </button>
            <button type="button" title="ลูกศร" onClick={() => insertQuickShape('arrow')} className={MINI_BTN}>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button type="button" title="เส้นตรง" onClick={() => insertQuickShape('line')} className={MINI_BTN}>
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button type="button" title="ข้อความ" onClick={() => insertQuickShape('text')} className={`${MINI_BTN} col-span-2`}>
              <Type className="h-3.5 w-3.5" />
              <span>Text</span>
            </button>
          </div>
        </section>

        {/* Multi-Selection / Group Control Card */}
        {isMultiSelected && multiSelectionInfo && (
          <section className={CARD_CLASS}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                <Group className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>
                  {multiSelectionInfo.isGrouped ? 'กลุ่มที่เลือก' : 'เลือกหลายรายการ'}
                </span>
              </div>
              <Badge variant="accent" className="font-mono">
                {multiSelectionInfo.total} ชิ้น
              </Badge>
            </div>

            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              รูปภาพ {multiSelectionInfo.artworkCount} · รูปทรง {multiSelectionInfo.shapeCount} · ข้อความ{' '}
              {multiSelectionInfo.textCount} — ลากกรอบสีฟ้าบนกระดานเพื่อขยับพร้อมกันทั้งหมด
            </p>

            <div className="grid grid-cols-2 gap-1.5">
              <Button
                size="sm"
                variant={multiSelectionInfo.isGrouped ? 'outline' : 'default'}
                className="w-full"
                onClick={() => groupSelectedItems()}
              >
                <Group className="h-3.5 w-3.5" />
                <span>รวมกลุ่ม</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="w-full"
                disabled={!multiSelectionInfo.hasAnyGrouped}
                onClick={() => ungroupSelectedItems()}
              >
                <Ungroup className="h-3.5 w-3.5" />
                <span>แยกกลุ่ม</span>
              </Button>
            </div>

            {onBooleanShapes && multiSelectionInfo.booleanShapeCount >= 2 && (
              <div className="space-y-1.5 border-t border-slate-200 pt-2 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    Shaping (รวม / ตัดรูปทรง)
                  </span>
                  <span className="font-mono text-[9px] text-sky-600 dark:text-sky-400">
                    {multiSelectionInfo.booleanShapeCount} รูปทรง
                  </span>
                </div>
                <ShapingToolbar
                  variant="grid"
                  onApply={onBooleanShapes}
                  activeOp={shapingOp}
                />
              </div>
            )}

            <Button
              size="sm"
              variant="danger"
              className="w-full"
              onClick={() => removeSelectedItems()}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>ลบทั้งหมด ({multiSelectionInfo.total} รายการ)</span>
            </Button>
          </section>
        )}

        {/* Shape Fill / Shape Outline / Shape Effects (for Selected Shape) */}
        {selectedShape && (
          <section className={CARD_CLASS}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <Shapes className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>{selectedShape.name}</span>
              </div>
              <Badge variant="accent" className="font-mono text-[9px]">
                {selectedShape.layerId}
              </Badge>
            </div>

            {/* 3 Word-style expandable buttons: Shape Fill / Shape Outline / Shape Effects */}
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => setOpenStyleDrawer((d) => (d === 'fill' ? null : 'fill'))}
                className={`flex w-full items-center justify-between rounded border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                  openStyleDrawer === 'fill'
                    ? 'border-sky-500 bg-sky-50 text-sky-800 dark:bg-sky-500/20 dark:text-sky-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                }`}
              >
                <span className="flex items-center gap-2">
                  <PaintBucket className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                  <span>Shape Fill</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    className="h-3.5 w-5 rounded border border-slate-300 dark:border-slate-600"
                    style={
                      selectedShape.fillGradient
                        ? {
                            background: `linear-gradient(${selectedShape.fillGradient.angleDeg}deg, ${selectedShape.fillGradient.from}, ${selectedShape.fillGradient.to})`,
                          }
                        : {
                            backgroundColor:
                              selectedShape.fill === 'transparent' ? '#ffffff' : selectedShape.fill,
                          }
                    }
                  />
                  <ChevronDown className="h-3 w-3 opacity-60" />
                </span>
              </button>

              {openStyleDrawer === 'fill' && (
                <ColorPalettePopover
                  mode="fill"
                  currentColor={selectedShape.fill}
                  currentGradient={selectedShape.fillGradient}
                  onSelectColor={(fill) => updateShapeItem(selectedShape.id, { fill, fillGradient: null })}
                  onSelectGradient={(fillGradient) => updateShapeItem(selectedShape.id, { fillGradient })}
                />
              )}

              <button
                type="button"
                onClick={() => setOpenStyleDrawer((d) => (d === 'outline' ? null : 'outline'))}
                className={`flex w-full items-center justify-between rounded border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                  openStyleDrawer === 'outline'
                    ? 'border-sky-500 bg-sky-50 text-sky-800 dark:bg-sky-500/20 dark:text-sky-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                }`}
              >
                <span className="flex items-center gap-2">
                  <PenTool className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>Shape Outline</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px] text-slate-500">
                    {selectedShape.strokeWidthMm}mm
                  </span>
                  <span
                    className="h-3.5 w-5 rounded border border-slate-300 dark:border-slate-600"
                    style={{
                      backgroundColor:
                        selectedShape.stroke === 'transparent' ? '#ffffff' : selectedShape.stroke,
                    }}
                  />
                  <ChevronDown className="h-3 w-3 opacity-60" />
                </span>
              </button>

              {openStyleDrawer === 'outline' && (
                <ColorPalettePopover
                  mode="outline"
                  currentColor={selectedShape.stroke}
                  currentWeightMm={selectedShape.strokeWidthMm}
                  currentDashStyle={selectedShape.dashStyle ?? 'solid'}
                  onSelectColor={(stroke) => updateShapeItem(selectedShape.id, { stroke })}
                  onSelectWeightMm={(strokeWidthMm) =>
                    updateShapeItem(selectedShape.id, { strokeWidthMm })
                  }
                  onSelectDashStyle={(dashStyle) => updateShapeItem(selectedShape.id, { dashStyle })}
                />
              )}

              <button
                type="button"
                onClick={() => setOpenStyleDrawer((d) => (d === 'effects' ? null : 'effects'))}
                className={`flex w-full items-center justify-between rounded border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                  openStyleDrawer === 'effects'
                    ? 'border-sky-500 bg-sky-50 text-sky-800 dark:bg-sky-500/20 dark:text-sky-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                  <span>Shape Effects</span>
                </span>
                <ChevronDown className="h-3 w-3 opacity-60" />
              </button>

              {openStyleDrawer === 'effects' && (
                <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-900">
                  <div className="space-y-1">
                    <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                      Shadow (เงา)
                    </span>
                    <div className="grid grid-cols-4 gap-1">
                      {(
                        [
                          { id: 'none', label: 'ไม่มี' },
                          { id: 'soft', label: 'นุ่ม' },
                          { id: 'medium', label: 'กลาง' },
                          { id: 'hard', label: 'คม' },
                        ] as Array<{ id: ShapeShadowPreset; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateShapeItem(selectedShape.id, { shadowPreset: opt.id })}
                          className={`rounded border py-1 text-[10px] font-medium ${
                            (selectedShape.shadowPreset ?? 'none') === opt.id
                              ? 'border-sky-500 bg-sky-50 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200'
                              : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="block space-y-1">
                    <div className="flex justify-between text-[10px]">
                      <span className="text-slate-600 dark:text-slate-300">ความทึบแสง (Opacity)</span>
                      <span className="font-mono text-slate-700 dark:text-slate-200">
                        {Math.round((selectedShape.opacity ?? 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      step={5}
                      value={Math.round((selectedShape.opacity ?? 1) * 100)}
                      onChange={(e) =>
                        updateShapeItem(selectedShape.id, { opacity: Number(e.target.value) / 100 })
                      }
                      className="w-full accent-sky-600"
                    />
                  </label>

                  {selectedShape.shapeType === 'rect' && (
                    <label className="flex items-center justify-between gap-2">
                      <span className="text-[10px] text-slate-600 dark:text-slate-300">มุมโค้ง (mm)</span>
                      <input
                        type="number"
                        min={0}
                        step={0.5}
                        value={selectedShape.cornerRadiusMm ?? 0}
                        onChange={(e) =>
                          updateShapeItem(selectedShape.id, { cornerRadiusMm: Number(e.target.value) })
                        }
                        className="w-20 rounded border border-slate-300 bg-white px-2 py-0.5 text-right font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </label>
                  )}

                  {(selectedShape.shapeType === 'polygon' || selectedShape.shapeType === 'star') && (
                    <label className="flex items-center justify-between gap-2">
                      <span className="text-[10px] text-slate-600 dark:text-slate-300">
                        {selectedShape.shapeType === 'star' ? 'จำนวนแฉก' : 'จำนวนเหลี่ยม'}
                      </span>
                      <input
                        type="number"
                        min={3}
                        max={24}
                        step={1}
                        value={selectedShape.sides ?? (selectedShape.shapeType === 'star' ? 5 : 6)}
                        onChange={(e) =>
                          updateShapeItem(selectedShape.id, { sides: Number(e.target.value) })
                        }
                        className="w-20 rounded border border-slate-300 bg-white px-2 py-0.5 text-right font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </label>
                  )}
                </div>
              )}
            </div>

            {/* Size & Position */}
            <div className="grid grid-cols-2 gap-1.5 border-t border-slate-200 pt-2 dark:border-slate-800">
              <label className="space-y-0.5">
                <span className="text-[10px] text-slate-500 dark:text-slate-400">กว้าง (mm)</span>
                <input
                  type="number"
                  step={0.5}
                  value={selectedShape.widthMm}
                  onChange={(e) =>
                    updateShapeItem(selectedShape.id, {
                      widthMm: Number(e.target.value),
                      x2Mm:
                        selectedShape.shapeType === 'line' || selectedShape.shapeType === 'arrow'
                          ? Number(e.target.value)
                          : undefined,
                    })
                  }
                  className={INPUT_CLASS}
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] text-slate-500 dark:text-slate-400">สูง (mm)</span>
                <input
                  type="number"
                  step={0.5}
                  value={selectedShape.heightMm}
                  onChange={(e) =>
                    updateShapeItem(selectedShape.id, {
                      heightMm: Number(e.target.value),
                      y2Mm:
                        selectedShape.shapeType === 'line' || selectedShape.shapeType === 'arrow'
                          ? Number(e.target.value)
                          : undefined,
                    })
                  }
                  className={INPUT_CLASS}
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] text-slate-500 dark:text-slate-400">X (mm)</span>
                <input
                  type="number"
                  step={0.5}
                  value={selectedShape.xMm}
                  onChange={(e) => updateShapeItem(selectedShape.id, { xMm: Number(e.target.value) })}
                  className={INPUT_CLASS}
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] text-slate-500 dark:text-slate-400">Y (mm)</span>
                <input
                  type="number"
                  step={0.5}
                  value={selectedShape.yMm}
                  onChange={(e) => updateShapeItem(selectedShape.id, { yMm: Number(e.target.value) })}
                  className={INPUT_CLASS}
                />
              </label>
            </div>

            <Button
              variant="danger"
              size="sm"
              className="w-full"
              onClick={() => removeItem(selectedShape.id)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>ลบรูปทรงนี้</span>
            </Button>
          </section>
        )}

        {/* Selected Text Inspector */}
        {selectedText && (
          <section className={CARD_CLASS}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <Type className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>ข้อความ</span>
              </div>
              <Badge variant="accent" className="font-mono text-[9px]">
                {selectedText.layerId}
              </Badge>
            </div>

            <label className="block space-y-0.5">
              <span className="text-[10px] text-slate-500 dark:text-slate-400">เนื้อหา</span>
              <textarea
                rows={2}
                value={selectedText.text}
                onChange={(e) => updateTextItem(selectedText.id, { text: e.target.value })}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </label>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="space-y-0.5">
                <span className="text-[10px] text-slate-500 dark:text-slate-400">X (mm)</span>
                <input
                  type="number"
                  step={0.5}
                  value={selectedText.xMm}
                  onChange={(e) => updateTextItem(selectedText.id, { xMm: Number(e.target.value) })}
                  className={INPUT_CLASS}
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] text-slate-500 dark:text-slate-400">Y (mm)</span>
                <input
                  type="number"
                  step={0.5}
                  value={selectedText.yMm}
                  onChange={(e) => updateTextItem(selectedText.id, { yMm: Number(e.target.value) })}
                  className={INPUT_CLASS}
                />
              </label>
            </div>

            <div className="flex items-end gap-1.5">
              <label className="flex-1 space-y-0.5">
                <span className="text-[10px] text-slate-500 dark:text-slate-400">ขนาด (pt)</span>
                <input
                  type="number"
                  min={4}
                  step={1}
                  value={selectedText.fontSizePt}
                  onChange={(e) =>
                    updateTextItem(selectedText.id, { fontSizePt: Number(e.target.value) })
                  }
                  className={INPUT_CLASS}
                />
              </label>
              <button
                type="button"
                onClick={() => toggleTextStyle('bold')}
                aria-label="ตัวหนา"
                className={`flex h-7 w-7 items-center justify-center rounded border ${
                  isBold
                    ? 'border-sky-500 bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300'
                    : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                }`}
              >
                <Bold className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => toggleTextStyle('italic')}
                aria-label="ตัวเอียง"
                className={`flex h-7 w-7 items-center justify-center rounded border ${
                  isItalic
                    ? 'border-sky-500 bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300'
                    : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                }`}
              >
                <Italic className="h-3.5 w-3.5" />
              </button>
              <input
                type="color"
                value={selectedText.fill || '#0f172a'}
                onChange={(e) => updateTextItem(selectedText.id, { fill: e.target.value })}
                aria-label="สีข้อความ"
                className="h-7 w-9 cursor-pointer rounded border border-slate-300 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
              />
            </div>

            <Button
              variant="danger"
              size="sm"
              className="w-full"
              onClick={() => removeItem(selectedText.id)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>ลบข้อความนี้</span>
            </Button>
          </section>
        )}

        {/* Selected Artwork Inspector & Prepress AI Pipeline */}
        {selectedArtwork && (
          <section className={CARD_CLASS}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <ImageIcon className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                <span className="truncate">{selectedArtwork.name}</span>
              </div>
              <Badge variant="accent" className="font-mono text-[9px]">
                {selectedArtwork.layerId}
              </Badge>
            </div>

            <div className="flex flex-wrap gap-1">
              {selectedArtwork.hasTransparentBg && <Badge variant="accent">BG Removed</Badge>}
              {selectedArtwork.isVectorized && <Badge variant="accent">Vector SVG</Badge>}
              {linkedTraces.hasDieCut && (
                <Badge className="border-fuchsia-300 bg-fuchsia-50 text-fuchsia-700 dark:border-fuchsia-500/40 dark:bg-fuchsia-500/15 dark:text-fuchsia-200">
                  CutContour
                </Badge>
              )}
              {linkedTraces.hasWhiteMask && <Badge variant="muted">RDG_WHITE</Badge>}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="space-y-0.5">
                <span className="text-[10px] text-slate-500 dark:text-slate-400">กว้าง (mm)</span>
                <input
                  type="number"
                  min={1}
                  step={0.5}
                  value={selectedArtwork.widthMm}
                  onChange={(e) =>
                    updateArtworkItemMm(selectedArtwork.id, { widthMm: Number(e.target.value) })
                  }
                  className={INPUT_CLASS}
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] text-slate-500 dark:text-slate-400">สูง (mm)</span>
                <input
                  type="number"
                  min={1}
                  step={0.5}
                  value={selectedArtwork.heightMm}
                  onChange={(e) =>
                    updateArtworkItemMm(selectedArtwork.id, { heightMm: Number(e.target.value) })
                  }
                  className={INPUT_CLASS}
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] text-slate-500 dark:text-slate-400">X (mm)</span>
                <input
                  type="number"
                  step={0.5}
                  value={selectedArtwork.xMm}
                  onChange={(e) =>
                    updateArtworkItemMm(selectedArtwork.id, { xMm: Number(e.target.value) })
                  }
                  className={INPUT_CLASS}
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-[10px] text-slate-500 dark:text-slate-400">Y (mm)</span>
                <input
                  type="number"
                  step={0.5}
                  value={selectedArtwork.yMm}
                  onChange={(e) =>
                    updateArtworkItemMm(selectedArtwork.id, { yMm: Number(e.target.value) })
                  }
                  className={INPUT_CLASS}
                />
              </label>
            </div>

            <div className="space-y-2 border-t border-slate-200 pt-2 dark:border-slate-800">
              {processingAction !== null && onCancelArtworkTask && (
                <div className="flex items-center justify-between gap-2 rounded-md border border-sky-200 bg-sky-50 px-2 py-1.5 text-[10px] text-sky-800 dark:border-sky-800/70 dark:bg-sky-950/50 dark:text-sky-200">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    กำลังทำงาน: {IMAGE_PIPELINE_ACTION_LABELS[processingAction]}
                  </span>
                  <button
                    type="button"
                    onClick={() => onCancelArtworkTask(selectedArtwork.id)}
                    className="rounded border border-sky-300 bg-white px-1.5 py-0.5 text-[10px] font-medium text-sky-700 hover:bg-rose-50 hover:border-rose-300 hover:text-rose-700 dark:border-sky-700 dark:bg-slate-900 dark:text-sky-200 dark:hover:bg-rose-950 dark:hover:text-rose-300"
                  >
                    ยกเลิก
                  </button>
                </div>
              )}

              {/* Auto Die-Cut paired directly with Die-Cut Offset (mm) */}
              <div className="space-y-1.5 rounded-md border border-sky-200/80 bg-white p-2 dark:border-sky-800/60 dark:bg-slate-900/70">
                <label className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-medium text-slate-600 dark:text-slate-300">
                    Die-Cut Offset (mm)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={25}
                    step={0.25}
                    value={dieCutOffsetMm}
                    onChange={(e) => setDieCutOffsetMm(Number(e.target.value))}
                    className="w-20 rounded border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>

                <Button
                  variant="default"
                  size="sm"
                  className="w-full"
                  disabled={processingAction !== null}
                  onClick={() => onAutoTrace('standard')}
                >
                  {processingAction === 'auto-trace' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Scissors className="h-3.5 w-3.5" />
                  )}
                  <span>Auto Die-Cut</span>
                </Button>

                <div className="grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    disabled={processingAction !== null}
                    onClick={() => onAutoTrace('standard')}
                    className={MINI_BTN}
                    title="ไดคัดธรรมดารอบชิ้นงาน"
                  >
                    ธรรมดา
                  </button>
                  <button
                    type="button"
                    disabled={processingAction !== null}
                    onClick={() => onAutoTrace('keychain')}
                    className={MINI_BTN}
                    title="ไดคัดพวงกุญแจพร้อมรูใส่ห่วง"
                  >
                    พวงกุญแจ
                  </button>
                  <button
                    type="button"
                    disabled={processingAction !== null}
                    onClick={() => onAutoTrace('standee')}
                    className={MINI_BTN}
                    title="ไดคัดสแตนดี้พร้อมฐานและตัวล็อก"
                  >
                    สแตนดี้+ฐาน
                  </button>
                </div>
              </div>

              {/* Remove BG: Auto + Manual Brush (Erase / Restore) */}
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full px-1.5"
                  disabled={processingAction !== null}
                  onClick={onRemoveBg}
                  title="ลบพื้นหลังอัตโนมัติ (AI)"
                >
                  {processingAction === 'remove-bg' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Eraser className="h-3.5 w-3.5 text-sky-600 dark:text-sky-300" />
                  )}
                  <span>Remove BG</span>
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  className="w-full px-1.5"
                  disabled={processingAction !== null}
                  onClick={onOpenBgRefine}
                  title="ลบ / กู้คืนพื้นหลังด้วยแปรงเองเหมือน Canva"
                >
                  <Paintbrush className="h-3.5 w-3.5 text-rose-500 dark:text-rose-400" />
                  <span>เพิ่ม/ลดพื้นหลัง</span>
                </Button>
              </div>

              {/* Trace (Quick Trace & High Quality Trace modal) */}
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                disabled={processingAction !== null}
                onClick={onOpenTrace}
              >
                {processingAction === 'quick-trace' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                )}
                <span>Trace (แปลงเป็นเวกเตอร์)</span>
              </Button>

              <Button
                variant="secondary"
                size="sm"
                className="w-full"
                disabled={processingAction !== null}
                onClick={onOpenDuplicate}
              >
                <LayoutGrid className="h-3.5 w-3.5 text-amber-600 dark:text-amber-300" />
                <span>ปั๊มซ้ำ / Auto-Fill (Grid &amp; Nest)</span>
              </Button>

              {linkedTraces.isOffsetScaled && (
                <div className="space-y-1.5 rounded-md border border-amber-300 bg-amber-50 p-2 text-[10px] text-amber-800 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200">
                  <div className="flex items-start gap-1.5">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                    <p>รูปนี้ถูกปรับขนาดหลัง Trace แนะนำคำนวณเส้นตัดใหม่</p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full border-amber-400 text-amber-800 dark:border-amber-500/40 dark:text-amber-100"
                    disabled={processingAction !== null}
                    onClick={() => onAutoTrace('standard')}
                  >
                    คำนวณเส้นตัดใหม่ ({dieCutOffsetMm} mm)
                  </Button>
                </div>
              )}

              {linkedTraces.total > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full text-slate-500 hover:text-amber-600 dark:text-slate-400 dark:hover:text-amber-300"
                  onClick={() => clearArtworkTraces(selectedArtwork.id)}
                >
                  ล้างเส้นตัดของรูปนี้ ({linkedTraces.total})
                </Button>
              )}
            </div>

            <Button
              variant="danger"
              size="sm"
              className="w-full"
              onClick={() => removeItem(selectedArtwork.id)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>ลบวัตถุนี้</span>
            </Button>
          </section>
        )}

        {/* Arrange, Align & Rotate (Word Shape Format Arrange section + Angle/Flip controls) */}
        {hasAnySelection && (
          <section className={CARD_CLASS}>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                Arrange &amp; Rotate
              </span>
              <span className="font-mono text-[10px] text-sky-700 dark:text-sky-300">
                {selectedRotationDeg}°
              </span>
            </div>

            {/* Order: Bring Forward / Send Backward / Front / Back / Selection Pane */}
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => arrangeSelected('forward')}
                className={MINI_BTN}
                title="Bring Forward (ย้ายขึ้น 1 ชั้น)"
              >
                <BringToFront className="h-3 w-3 text-amber-500" />
                <span>Bring Forward</span>
              </button>
              <button
                type="button"
                onClick={() => arrangeSelected('backward')}
                className={MINI_BTN}
                title="Send Backward (ย้ายลง 1 ชั้น)"
              >
                <SendToBack className="h-3 w-3 text-slate-500" />
                <span>Send Backward</span>
              </button>
              <button
                type="button"
                onClick={() => arrangeSelected('front')}
                className={MINI_BTN}
                title="Bring to Front (บนสุด)"
              >
                <ArrowUpToLine className="h-3 w-3" />
                <span>บนสุด</span>
              </button>
              <button
                type="button"
                onClick={() => arrangeSelected('back')}
                className={MINI_BTN}
                title="Send to Back (ล่างสุด)"
              >
                <ArrowDownToLine className="h-3 w-3" />
                <span>ล่างสุด</span>
              </button>
            </div>

            {onOpenSelectionPane && (
              <button
                type="button"
                onClick={onOpenSelectionPane}
                className={`${MINI_BTN} w-full`}
              >
                <Layers className="h-3 w-3 text-sky-600 dark:text-sky-400" />
                <span>Selection Pane (ดูเลเยอร์ทั้งหมด)</span>
              </button>
            )}

            {/* Align to Paper */}
            <div className="space-y-1 border-t border-slate-200 pt-2 dark:border-slate-800">
              <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                Align (จัดตำแหน่งบนกระดาษ)
              </span>
              <div className="grid grid-cols-6 gap-1">
                {(
                  [
                    { dir: 'left', title: 'ชิดซ้าย', Icon: AlignStartVertical },
                    { dir: 'center-h', title: 'กึ่งกลางแนวนอน', Icon: AlignCenterVertical },
                    { dir: 'right', title: 'ชิดขวา', Icon: AlignEndVertical },
                    { dir: 'top', title: 'ชิดบน', Icon: AlignStartHorizontal },
                    { dir: 'center-v', title: 'กึ่งกลางแนวตั้ง', Icon: AlignCenterHorizontal },
                    { dir: 'bottom', title: 'ชิดล่าง', Icon: AlignEndHorizontal },
                  ] as Array<{ dir: AlignDirection; title: string; Icon: typeof AlignStartVertical }>
                ).map(({ dir, title, Icon }) => (
                  <button
                    key={dir}
                    type="button"
                    title={title}
                    aria-label={title}
                    onClick={() => alignSelected(dir)}
                    className={MINI_BTN}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </button>
                ))}
              </div>
            </div>

            {/* Rotate (Angle degrees + 90° + Flip H/V) */}
            <div className="space-y-1.5 border-t border-slate-200 pt-2 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  Rotate (องศา °)
                </span>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={-180}
                    max={360}
                    step={1}
                    aria-label="มุมหมุน (องศา)"
                    value={selectedRotationDeg}
                    onChange={(e) => rotateSelectedToDeg(Number(e.target.value))}
                    className="w-20 rounded border border-slate-300 bg-white px-2 py-0.5 text-right font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <span className="font-mono text-xs text-slate-500">°</span>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-1">
                <button
                  type="button"
                  title="หมุนซ้าย 90°"
                  onClick={() => rotateSelectedByDeg(-90)}
                  className={MINI_BTN}
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>-90°</span>
                </button>
                <button
                  type="button"
                  title="หมุนขวา 90°"
                  onClick={() => rotateSelectedByDeg(90)}
                  className={MINI_BTN}
                >
                  <RotateCw className="h-3 w-3" />
                  <span>+90°</span>
                </button>
                <button
                  type="button"
                  title="Flip Horizontal (พลิกซ้าย-ขวา)"
                  onClick={() => flipSelected('horizontal')}
                  className={MINI_BTN}
                >
                  <FlipHorizontal2 className="h-3 w-3" />
                  <span>พลิก H</span>
                </button>
                <button
                  type="button"
                  title="Flip Vertical (พลิกบน-ล่าง)"
                  onClick={() => flipSelected('vertical')}
                  className={MINI_BTN}
                >
                  <FlipVertical2 className="h-3 w-3" />
                  <span>พลิก V</span>
                </button>
              </div>

              {/* Quick snap angle pills */}
              <div className="grid grid-cols-5 gap-1">
                {[0, 45, 90, 180, -45].map((deg) => (
                  <button
                    key={deg}
                    type="button"
                    onClick={() => rotateSelectedToDeg(deg)}
                    className={`rounded border py-0.5 font-mono text-[9px] ${
                      Math.abs(selectedRotationDeg - deg) < 0.5
                        ? 'border-sky-500 bg-sky-50 font-semibold text-sky-800 dark:bg-sky-500/20 dark:text-sky-200'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                    }`}
                  >
                    {deg}°
                  </button>
                ))}
              </div>
              <p className="text-[9px] text-slate-400">
                ลากจุดหมุนบนกระดานจะขึ้นวงแหวนวัดองศา (กด Shift ค้างเพื่อล็อกทีละ 45°)
              </p>
            </div>
          </section>
        )}

        {/* Paper Setup */}
        <section className={CARD_CLASS}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <FileText className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span>ขนาดหน้ากระดาษ</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={togglePaperOrientation}
                title="สลับแนวตั้ง / แนวนอน"
                aria-label="สลับแนวตั้ง / แนวนอน"
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] text-slate-700 hover:border-sky-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                <RotateCw className="h-3 w-3" />
                <span>สลับแนว</span>
              </button>
              <Badge variant="accent">mm</Badge>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1">
            {PAPER_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setPaperPreset(preset)}
                className={`rounded border px-2 py-1 text-[11px] font-medium transition-colors ${
                  preset === 'Custom' ? 'col-span-3' : ''
                } ${
                  paper.preset === preset
                    ? 'border-sky-500 bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:border-slate-700'
                }`}
              >
                {preset === 'Custom' ? 'Custom (กำหนดเอง)' : preset}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <label className="space-y-0.5">
              <span className="text-[10px] text-slate-500 dark:text-slate-400">กว้าง (mm)</span>
              <input
                type="number"
                min={1}
                step={0.5}
                value={paperWidthDraft}
                onChange={(e) => setPaperWidthDraft(e.target.value)}
                onBlur={() => commitCustomPaperDraft(paperWidthDraft, paperHeightDraft)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitCustomPaperDraft(paperWidthDraft, paperHeightDraft);
                  }
                }}
                className={INPUT_CLASS}
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-[10px] text-slate-500 dark:text-slate-400">สูง (mm)</span>
              <input
                type="number"
                min={1}
                step={0.5}
                value={paperHeightDraft}
                onChange={(e) => setPaperHeightDraft(e.target.value)}
                onBlur={() => commitCustomPaperDraft(paperWidthDraft, paperHeightDraft)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitCustomPaperDraft(paperWidthDraft, paperHeightDraft);
                  }
                }}
                className={INPUT_CLASS}
              />
            </label>
          </div>

          <Button size="sm" variant="outline" className="w-full" onClick={onOpenNewSheet}>
            <FilePlus2 className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            <span>ตั้งค่าหน้ากระดาษใหม่</span>
          </Button>

          <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
            300 DPI: {widthPx300.toLocaleString()} × {heightPx300.toLocaleString()} px
          </p>
        </section>

        {/* Auto Mark Configuration */}
        <section className={CARD_CLASS}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <Crosshair className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span>Auto Mark 4 มุม</span>
            </div>
            <Switch
              checked={autoMark.enabled}
              onCheckedChange={(enabled) => updateAutoMark({ enabled })}
              ariaLabel="เปิดหรือปิด Auto Mark 4 มุม"
            />
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <label className="space-y-0.5">
              <span className="text-[10px] text-slate-500 dark:text-slate-400">ขนาดจุด (mm)</span>
              <input
                type="number"
                min={1}
                max={30}
                step={0.5}
                value={autoMark.diameterMm}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val > 0) updateAutoMark({ diameterMm: val });
                }}
                className={INPUT_CLASS}
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-[10px] text-slate-500 dark:text-slate-400">ระยะร่นขอบ (mm)</span>
              <input
                type="number"
                min={0}
                max={100}
                step={0.5}
                value={autoMark.insetMm}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val >= 0) updateAutoMark({ insetMm: val });
                }}
                className={INPUT_CLASS}
              />
            </label>
          </div>

          <div className="flex items-center justify-between pt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
            <span>แสดงกรอบระยะปลอดภัย</span>
            <Switch
              checked={showSafeZone}
              onCheckedChange={toggleSafeZone}
              ariaLabel="แสดงกรอบระยะปลอดภัย"
            />
          </div>

          {marksPreview.data ? (
            <div className="space-y-1 rounded border border-slate-200 bg-white p-2 font-mono text-[10px] text-slate-600 dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-300">
              <div className="flex justify-between">
                <span>ศูนย์กลางห่างขอบ:</span>
                <span className="text-sky-700 dark:text-sky-300">
                  {marksPreview.data.centerOffsetMm.toFixed(1)} mm
                </span>
              </div>
              <div className="border-t border-slate-200 pt-1 dark:border-slate-800">
                Safe Zone: {marksPreview.data.safeZoneMm.widthMm} ×{' '}
                {marksPreview.data.safeZoneMm.heightMm} mm
              </div>
            </div>
          ) : (
            <div className="rounded border border-amber-300 bg-amber-50 p-2 text-[10px] text-amber-800 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200">
              {marksPreview.error}
            </div>
          )}
        </section>

        {/* White Ink Mask Choke */}
        {whiteInkLayer && (
          <section className={CARD_CLASS}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                White Ink Choke
              </span>
              <Badge variant="muted" className="font-mono">
                RDG_WHITE
              </Badge>
            </div>
            <label className="flex items-center justify-between gap-2">
              <span className="text-[10px] text-slate-500 dark:text-slate-400">
                หดขอบหมึกขาว (mm)
              </span>
              <input
                type="number"
                step={0.05}
                max={0}
                min={-5}
                value={currentChokeMm}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val)) setWhiteInkChokeMm(val);
                }}
                className="w-24 rounded border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </label>
          </section>
        )}
      </div>
    </div>
  );
}
