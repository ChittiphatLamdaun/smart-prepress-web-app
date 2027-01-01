'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Eraser,
  Loader2,
  Paintbrush,
  Redo2,
  RotateCcw,
  Sparkles,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { removeBackgroundApi } from '@/services/prepressApi';
import type { ArtworkItem } from '@/types/prepress';

type BrushMode = 'erase' | 'restore';
type PreviewBackdrop = 'checker' | 'white' | 'black' | 'magenta';

interface BgRefineModalProps {
  open: boolean;
  artwork: ArtworkItem;
  onClose: () => void;
  onApply: (result: {
    dataUrl: string;
    naturalWidthPx: number;
    naturalHeightPx: number;
    hasTransparentBg: boolean;
  }) => void;
  onNotify?: (message: string, tone: 'info' | 'warning' | 'error') => void;
}

const MAX_HISTORY = 25;
const MAX_WORK_EDGE = 2048;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('ไม่สามารถโหลดรูปภาพเพื่อแก้ไขพื้นหลังได้'));
    img.src = src;
  });
}

function getBackdropStyle(backdrop: PreviewBackdrop): React.CSSProperties {
  if (backdrop === 'white') return { backgroundColor: '#ffffff' };
  if (backdrop === 'black') return { backgroundColor: '#0f172a' };
  if (backdrop === 'magenta') return { backgroundColor: '#fdf2f8' };
  return {
    backgroundColor: '#ffffff',
    backgroundImage:
      'linear-gradient(45deg, #cbd5e1 25%, transparent 25%), linear-gradient(-45deg, #cbd5e1 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #cbd5e1 75%), linear-gradient(-45deg, transparent 75%, #cbd5e1 75%)',
    backgroundSize: '16px 16px',
    backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
  };
}

export function BgRefineModal({
  open,
  artwork,
  onClose,
  onApply,
  onNotify,
}: BgRefineModalProps) {
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const originalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const brushStampCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  const historyRef = useRef<ImageData[]>([]);
  const historyIndexRef = useRef<number>(-1);
  const isDrawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  const [brushMode, setBrushMode] = useState<BrushMode>('erase');
  const [brushSize, setBrushSize] = useState<number>(36);
  const [softness, setSoftness] = useState<number>(20);
  const [backdrop, setBackdrop] = useState<PreviewBackdrop>('checker');
  const [zoom, setZoom] = useState<number>(1);
  const [canvasDims, setCanvasDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [isLoadingImage, setIsLoadingImage] = useState(true);
  const [isRunningAutoBg, setIsRunningAutoBg] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [cursorOverlay, setCursorOverlay] = useState<{ x: number; y: number; visible: boolean }>({
    x: 0,
    y: 0,
    visible: false,
  });

  const syncHistoryFlags = useCallback(() => {
    setCanUndo(historyIndexRef.current > 0);
    setCanRedo(
      historyIndexRef.current >= 0 && historyIndexRef.current < historyRef.current.length - 1
    );
  }, []);

  const pushSnapshot = useCallback(() => {
    const canvas = displayCanvasRef.current;
    const ctx = canvas?.getContext('2d', { willReadFrequently: true });
    if (!canvas || !ctx || canvas.width === 0 || canvas.height === 0) return;

    const snap = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const trimmed = historyRef.current.slice(0, historyIndexRef.current + 1);
    trimmed.push(snap);
    if (trimmed.length > MAX_HISTORY) {
      trimmed.shift();
    }
    historyRef.current = trimmed;
    historyIndexRef.current = trimmed.length - 1;
    syncHistoryFlags();
  }, [syncHistoryFlags]);

  const handleUndo = useCallback(() => {
    const canvas = displayCanvasRef.current;
    const ctx = canvas?.getContext('2d', { willReadFrequently: true });
    if (!canvas || !ctx || historyIndexRef.current <= 0) return;
    historyIndexRef.current -= 1;
    ctx.putImageData(historyRef.current[historyIndexRef.current], 0, 0);
    syncHistoryFlags();
  }, [syncHistoryFlags]);

  const handleRedo = useCallback(() => {
    const canvas = displayCanvasRef.current;
    const ctx = canvas?.getContext('2d', { willReadFrequently: true });
    if (
      !canvas ||
      !ctx ||
      historyIndexRef.current < 0 ||
      historyIndexRef.current >= historyRef.current.length - 1
    ) {
      return;
    }
    historyIndexRef.current += 1;
    ctx.putImageData(historyRef.current[historyIndexRef.current], 0, 0);
    syncHistoryFlags();
  }, [syncHistoryFlags]);

  // Load original + current raster images into canvases when modal opens
  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setIsLoadingImage(true);
    historyRef.current = [];
    historyIndexRef.current = -1;
    syncHistoryFlags();

    const currentSrc = artwork.rasterSourceDataUrl ?? artwork.dataUrl;
    const originalSrc = artwork.originalRasterDataUrl ?? currentSrc;

    Promise.all([loadImage(currentSrc), loadImage(originalSrc)])
      .then(([currImg, origImg]) => {
        if (cancelled) return;

        const naturalW = currImg.naturalWidth || artwork.naturalWidthPx || 512;
        const naturalH = currImg.naturalHeight || artwork.naturalHeightPx || 512;
        const downscale = Math.min(1, MAX_WORK_EDGE / Math.max(naturalW, naturalH));
        const workW = Math.max(1, Math.round(naturalW * downscale));
        const workH = Math.max(1, Math.round(naturalH * downscale));

        setCanvasDims({ w: workW, h: workH });

        // Prepare hidden original canvas (for Restore brush)
        const origCanvas = document.createElement('canvas');
        origCanvas.width = workW;
        origCanvas.height = workH;
        const origCtx = origCanvas.getContext('2d');
        origCtx?.drawImage(origImg, 0, 0, workW, workH);
        originalCanvasRef.current = origCanvas;

        // Draw current artwork into visible working canvas
        const workCanvas = displayCanvasRef.current;
        if (workCanvas) {
          workCanvas.width = workW;
          workCanvas.height = workH;
          const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });
          if (workCtx) {
            workCtx.clearRect(0, 0, workW, workH);
            workCtx.drawImage(currImg, 0, 0, workW, workH);
          }
          pushSnapshot();
        }

        // Compute initial fit zoom inside modal viewport
        const vp = viewportRef.current;
        if (vp) {
          const fitScale = Math.min(
            (vp.clientWidth - 48) / workW,
            (vp.clientHeight - 48) / workH,
            1.5
          );
          setZoom(Math.max(0.15, Math.round(fitScale * 100) / 100));
        }

        // Set smart default brush size proportional to image
        setBrushSize(Math.max(10, Math.min(120, Math.round(Math.min(workW, workH) * 0.055))));
        setIsLoadingImage(false);
      })
      .catch((err) => {
        if (!cancelled) {
          setIsLoadingImage(false);
          onNotify?.(
            err instanceof Error ? err.message : 'ไม่สามารถเปิดเครื่องมือแก้ไขพื้นหลังได้',
            'error'
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, artwork, pushSnapshot, syncHistoryFlags, onNotify]);

  // Keyboard shortcuts inside modal
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (e.key === '[') {
        setBrushSize((s) => Math.max(4, s - 6));
      } else if (e.key === ']') {
        setBrushSize((s) => Math.min(200, s + 6));
      } else if (e.key.toLowerCase() === 'e') {
        setBrushMode('erase');
      } else if (e.key.toLowerCase() === 'b') {
        setBrushMode('restore');
      } else if (e.key === 'Escape' && !isRunningAutoBg) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, handleUndo, handleRedo, isRunningAutoBg, onClose]);

  const stampBrushAt = useCallback(
    (cx: number, cy: number) => {
      const workCanvas = displayCanvasRef.current;
      const workCtx = workCanvas?.getContext('2d', { willReadFrequently: true });
      if (!workCanvas || !workCtx) return;

      const radius = Math.max(2, brushSize / 2);
      const feather = Math.max(0, Math.min(0.95, softness / 100));
      const innerR = radius * (1 - feather);

      if (brushMode === 'erase') {
        workCtx.save();
        workCtx.globalCompositeOperation = 'destination-out';
        if (feather <= 0.01) {
          workCtx.fillStyle = 'rgba(0,0,0,1)';
          workCtx.beginPath();
          workCtx.arc(cx, cy, radius, 0, Math.PI * 2);
          workCtx.fill();
        } else {
          const grad = workCtx.createRadialGradient(cx, cy, innerR, cx, cy, radius);
          grad.addColorStop(0, 'rgba(0,0,0,1)');
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          workCtx.fillStyle = grad;
          workCtx.beginPath();
          workCtx.arc(cx, cy, radius, 0, Math.PI * 2);
          workCtx.fill();
        }
        workCtx.restore();
        return;
      }

      // Restore mode: copy pixels from untouched originalCanvas masked by circular brush
      const origCanvas = originalCanvasRef.current;
      if (!origCanvas) return;

      const diameter = Math.ceil(radius * 2) + 2;
      let stamp = brushStampCanvasRef.current;
      if (!stamp) {
        stamp = document.createElement('canvas');
        brushStampCanvasRef.current = stamp;
      }
      if (stamp.width !== diameter || stamp.height !== diameter) {
        stamp.width = diameter;
        stamp.height = diameter;
      }
      const sCtx = stamp.getContext('2d');
      if (!sCtx) return;

      const half = diameter / 2;
      sCtx.clearRect(0, 0, diameter, diameter);
      sCtx.globalCompositeOperation = 'source-over';
      if (feather <= 0.01) {
        sCtx.fillStyle = 'rgba(0,0,0,1)';
      } else {
        const grad = sCtx.createRadialGradient(half, half, innerR, half, half, radius);
        grad.addColorStop(0, 'rgba(0,0,0,1)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        sCtx.fillStyle = grad;
      }
      sCtx.beginPath();
      sCtx.arc(half, half, radius, 0, Math.PI * 2);
      sCtx.fill();

      sCtx.globalCompositeOperation = 'source-in';
      sCtx.drawImage(
        origCanvas,
        cx - half,
        cy - half,
        diameter,
        diameter,
        0,
        0,
        diameter,
        diameter
      );

      workCtx.save();
      workCtx.globalCompositeOperation = 'source-over';
      workCtx.drawImage(stamp, cx - half, cy - half);
      workCtx.restore();
    },
    [brushMode, brushSize, softness]
  );

  const paintStroke = useCallback(
    (from: { x: number; y: number }, to: { x: number; y: number }) => {
      const dist = Math.hypot(to.x - from.x, to.y - from.y);
      const step = Math.max(1.5, brushSize * 0.18);
      const steps = Math.max(1, Math.ceil(dist / step));
      for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        stampBrushAt(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t);
      }
    },
    [brushSize, stampBrushAt]
  );

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = displayCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isLoadingImage || isRunningAutoBg) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getCanvasPoint(e);
    if (!pt) return;
    isDrawingRef.current = true;
    lastPointRef.current = pt;
    stampBrushAt(pt.x, pt.y);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    setCursorOverlay({ x: e.clientX, y: e.clientY, visible: true });
    if (!isDrawingRef.current) return;
    const pt = getCanvasPoint(e);
    if (!pt) return;
    paintStroke(lastPointRef.current ?? pt, pt);
    lastPointRef.current = pt;
  };

  const handlePointerUp = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    lastPointRef.current = null;
    pushSnapshot();
  };

  const handleRunAutoBgInside = async () => {
    const origCanvas = originalCanvasRef.current;
    const workCanvas = displayCanvasRef.current;
    if (!origCanvas || !workCanvas) return;

    setIsRunningAutoBg(true);
    try {
      const sourceItem: ArtworkItem = {
        ...artwork,
        rasterSourceDataUrl: artwork.originalRasterDataUrl ?? artwork.rasterSourceDataUrl ?? artwork.dataUrl,
      };
      const result = await removeBackgroundApi(sourceItem);
      const img = await loadImage(result.data_url);
      const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.clearRect(0, 0, workCanvas.width, workCanvas.height);
        ctx.drawImage(img, 0, 0, workCanvas.width, workCanvas.height);
        pushSnapshot();
      }
      if (result.engine === 'opencv_fallback') {
        onNotify?.(
          'ไม่พบสัญญาณอินเทอร์เน็ตหรือโมเดล AI — ลบพื้นหลังด้วยโหมดออฟไลน์ OpenCV แทน (ใช้แปรงลบ/กู้คืนเก็บขอบต่อได้เลย)',
          'warning'
        );
      } else {
        onNotify?.('ลบพื้นหลังอัตโนมัติสำเร็จ — ใช้แปรงลบ/กู้คืนเพื่อเก็บรายละเอียดต่อได้เลย', 'info');
      }
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'เชื่อมต่อ API ลบพื้นหลังไม่สำเร็จ',
        'error'
      );
    } finally {
      setIsRunningAutoBg(false);
    }
  };

  const handleResetToOriginal = () => {
    const origCanvas = originalCanvasRef.current;
    const workCanvas = displayCanvasRef.current;
    const ctx = workCanvas?.getContext('2d', { willReadFrequently: true });
    if (!origCanvas || !workCanvas || !ctx) return;
    ctx.clearRect(0, 0, workCanvas.width, workCanvas.height);
    ctx.drawImage(origCanvas, 0, 0, workCanvas.width, workCanvas.height);
    pushSnapshot();
  };

  const handleConfirmApply = () => {
    const workCanvas = displayCanvasRef.current;
    if (!workCanvas || workCanvas.width === 0 || workCanvas.height === 0) return;
    const dataUrl = workCanvas.toDataURL('image/png');
    onApply({
      dataUrl,
      naturalWidthPx: workCanvas.width,
      naturalHeightPx: workCanvas.height,
      hasTransparentBg: true,
    });
  };

  if (!open) return null;

  const displayBrushDiameterPx = Math.max(6, brushSize * zoom);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bg-refine-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm dark:bg-slate-950/80"
    >
      <div className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Eraser className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <div>
              <h2
                id="bg-refine-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                แก้ไขพื้นหลัง (Auto Remove BG + แปรงลบ / กู้คืน)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                เลือก <strong className="text-rose-600 dark:text-rose-400">ลบออก (E)</strong> หรือ{' '}
                <strong className="text-emerald-600 dark:text-emerald-400">กู้คืน (B)</strong>{' '}
                แล้วระบายบนภาพได้เหมือน Canva · กด <code>[</code> / <code>]</code> ปรับขนาดแปรง
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isRunningAutoBg}
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Main Workspace */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Left Brush Controls */}
          <aside className="flex w-64 shrink-0 flex-col gap-3 overflow-y-auto border-r border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <Button
              variant="default"
              size="md"
              className="w-full"
              disabled={isLoadingImage || isRunningAutoBg}
              onClick={() => void handleRunAutoBgInside()}
            >
              {isRunningAutoBg ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              <span>{isRunningAutoBg ? 'กำลังลบพื้นหลัง...' : 'Auto Remove BG'}</span>
            </Button>

            {/* Erase / Restore toggle */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                โหมดแปรงระบายเอง
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setBrushMode('erase')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-xs font-medium transition-colors ${
                    brushMode === 'erase'
                      ? 'border-rose-500 bg-rose-50 text-rose-700 dark:bg-rose-500/20 dark:text-rose-200'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  <Eraser className="h-3.5 w-3.5" />
                  <span>ลบออก</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBrushMode('restore')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-xs font-medium transition-colors ${
                    brushMode === 'restore'
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  <Paintbrush className="h-3.5 w-3.5" />
                  <span>กู้คืน</span>
                </button>
              </div>
              <p className="text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                {brushMode === 'erase'
                  ? 'ระบายเพื่อลบส่วนเกินที่ยังติดอยู่ให้โปร่งใส'
                  : 'ระบายเพื่อนำส่วนของภาพต้นฉบับที่โดนลบเกินกลับมา'}
              </p>
            </div>

            {/* Brush Size */}
            <label className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-700 dark:text-slate-300">ขนาดแปรง</span>
                <span className="font-mono text-slate-600 dark:text-slate-400">{brushSize} px</span>
              </div>
              <input
                type="range"
                min={4}
                max={200}
                step={2}
                value={brushSize}
                onChange={(e) => setBrushSize(Number(e.target.value))}
                className="w-full accent-sky-600"
              />
            </label>

            {/* Softness */}
            <label className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-700 dark:text-slate-300">ความนุ่มขอบ</span>
                <span className="font-mono text-slate-600 dark:text-slate-400">{softness}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={90}
                step={5}
                value={softness}
                onChange={(e) => setSoftness(Number(e.target.value))}
                className="w-full accent-sky-600"
              />
            </label>

            {/* Preview Backdrop */}
            <div className="space-y-1.5 border-t border-slate-200 pt-2.5 dark:border-slate-800">
              <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                พื้นหลังช่วยเช็กขอบ
              </span>
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    { id: 'checker', label: 'โปร่งใส' },
                    { id: 'white', label: 'ขาว' },
                    { id: 'black', label: 'ดำ' },
                    { id: 'magenta', label: 'ชมพู' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setBackdrop(item.id)}
                    className={`rounded border px-1.5 py-1 text-[10px] font-medium ${
                      backdrop === item.id
                        ? 'border-sky-500 bg-sky-50 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200'
                        : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* History & Reset */}
            <div className="space-y-1.5 border-t border-slate-200 pt-2.5 dark:border-slate-800">
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!canUndo}
                  onClick={handleUndo}
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  <span>Undo</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!canRedo}
                  onClick={handleRedo}
                >
                  <Redo2 className="h-3.5 w-3.5" />
                  <span>Redo</span>
                </Button>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="w-full"
                disabled={isLoadingImage || isRunningAutoBg}
                onClick={handleResetToOriginal}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>คืนค่าภาพต้นฉบับทั้งหมด</span>
              </Button>
            </div>
          </aside>

          {/* Interactive Brush Canvas Area */}
          <div className="relative flex min-w-0 flex-1 flex-col bg-slate-100 dark:bg-slate-950">
            {/* Zoom strip */}
            <div className="flex items-center justify-between border-b border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900">
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {artwork.name} ({canvasDims.w} × {canvasDims.h} px)
              </span>
              <div className="flex items-center gap-1">
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => setZoom((z) => Math.max(0.15, Math.round((z / 1.25) * 100) / 100))}
                  aria-label="ซูมออก"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </Button>
                <span className="min-w-[46px] text-center font-mono text-[11px] text-slate-700 dark:text-slate-200">
                  {Math.round(zoom * 100)}%
                </span>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => setZoom((z) => Math.min(4, Math.round(z * 1.25 * 100) / 100))}
                  aria-label="ซูมเข้า"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            <div
              ref={viewportRef}
              className="relative flex flex-1 items-center justify-center overflow-auto p-6"
            >
              {isLoadingImage && (
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>กำลังโหลดรูปภาพ...</span>
                </div>
              )}

              <div
                className={isLoadingImage ? 'hidden' : 'relative shadow-lg ring-1 ring-slate-300 dark:ring-slate-700'}
                style={getBackdropStyle(backdrop)}
              >
                <canvas
                  ref={displayCanvasRef}
                  style={{
                    width: canvasDims.w * zoom,
                    height: canvasDims.h * zoom,
                    cursor: 'none',
                    touchAction: 'none',
                    display: 'block',
                  }}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  onPointerLeave={() => {
                    handlePointerUp();
                    setCursorOverlay((prev) => ({ ...prev, visible: false }));
                  }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <Button type="button" variant="outline" onClick={onClose} disabled={isRunningAutoBg}>
            ยกเลิก
          </Button>
          <Button
            type="button"
            disabled={isLoadingImage || isRunningAutoBg}
            onClick={handleConfirmApply}
          >
            <Check className="h-3.5 w-3.5" />
            <span>บันทึกการแก้ไข</span>
          </Button>
        </div>
      </div>

      {/* Live circular brush cursor */}
      {cursorOverlay.visible && !isLoadingImage && (
        <div
          className="pointer-events-none fixed z-[60] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 shadow"
          style={{
            left: cursorOverlay.x,
            top: cursorOverlay.y,
            width: displayBrushDiameterPx,
            height: displayBrushDiameterPx,
            borderColor: brushMode === 'erase' ? '#e11d48' : '#059669',
            backgroundColor:
              brushMode === 'erase'
                ? 'rgba(225, 29, 72, 0.14)'
                : 'rgba(5, 150, 105, 0.14)',
          }}
        />
      )}
    </div>
  );
}
