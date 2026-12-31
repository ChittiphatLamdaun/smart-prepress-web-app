'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Eye,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Switch';
import { quickTraceApi } from '@/services/prepressApi';
import type {
  ArtworkItem,
  QuickTraceApiResponse,
  TraceCurveMode,
  TraceMode,
  TraceRequestOptions,
} from '@/types/prepress';

interface TraceModalProps {
  open: boolean;
  artwork: ArtworkItem;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (options: TraceRequestOptions, precomputedResult?: QuickTraceApiResponse) => void;
}

const HIGH_QUALITY_PRESETS: Array<{
  id: string;
  label: string;
  colormode: 'color' | 'binary';
  quality: number;
  sharpness: number;
  filterSpeckle: number;
  curveMode: TraceCurveMode;
  removeBackground: boolean;
  maxColors: number | null;
}> = [
  {
    id: 'logo',
    label: 'โลโก้คมกริบ',
    colormode: 'color',
    quality: 90,
    sharpness: 88,
    filterSpeckle: 3,
    curveMode: 'spline',
    removeBackground: true,
    maxColors: 8,
  },
  {
    id: 'lineart',
    label: 'ขาว-ดำ Line Art',
    colormode: 'binary',
    quality: 90,
    sharpness: 85,
    filterSpeckle: 3,
    curveMode: 'spline',
    removeBackground: true,
    maxColors: null,
  },
  {
    id: 'sticker',
    label: 'การ์ตูน / สติกเกอร์',
    colormode: 'color',
    quality: 85,
    sharpness: 75,
    filterSpeckle: 3,
    curveMode: 'spline',
    removeBackground: true,
    maxColors: 16,
  },
  {
    id: 'photo',
    label: 'ภาพละเอียดสูง',
    colormode: 'color',
    quality: 96,
    sharpness: 60,
    filterSpeckle: 2,
    curveMode: 'spline',
    removeBackground: false,
    maxColors: 48,
  },
];

function formatBytes(byteLength: number): string {
  if (byteLength < 1024) return `${byteLength} B`;
  return `${(byteLength / 1024).toFixed(1)} KB`;
}

export function TraceModal({
  open,
  artwork,
  isSubmitting,
  onClose,
  onConfirm,
}: TraceModalProps) {
  const [traceMode, setTraceMode] = useState<TraceMode>('quick');
  const [colormode, setColormode] = useState<'color' | 'binary'>('color');
  const [curveMode, setCurveMode] = useState<TraceCurveMode>('spline');
  const [quality, setQuality] = useState<number>(88);
  const [sharpness, setSharpness] = useState<number>(82);
  const [filterSpeckle, setFilterSpeckle] = useState<number>(3);
  const [removeBackground, setRemoveBackground] = useState<boolean>(true);
  const [maxColors, setMaxColors] = useState<number>(12);
  const [limitColors, setLimitColors] = useState<boolean>(false);

  const [previewResult, setPreviewResult] = useState<QuickTraceApiResponse | null>(null);
  const [previewSignature, setPreviewSignature] = useState<string>('');
  const [isPreviewLoading, setIsPreviewLoading] = useState<boolean>(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const requestCounterRef = useRef<number>(0);

  const currentOptions: TraceRequestOptions = {
    traceMode,
    colormode,
    curveMode: traceMode === 'quick' ? 'spline' : curveMode,
    quality,
    sharpness,
    filterSpeckle: traceMode === 'quick' ? 4 : filterSpeckle,
    removeBackground,
    maxColors: traceMode === 'high_quality' && colormode === 'color' && limitColors ? maxColors : null,
  };

  const optionsSignature = JSON.stringify({
    artworkId: artwork.id,
    ...currentOptions,
  });

  const runPreview = useCallback(async () => {
    const reqId = requestCounterRef.current + 1;
    requestCounterRef.current = reqId;
    setIsPreviewLoading(true);
    setPreviewError(null);
    try {
      const res = await quickTraceApi(artwork, {
        colormode: currentOptions.colormode,
        filterSpeckle: currentOptions.filterSpeckle,
        traceMode: currentOptions.traceMode,
        curveMode: currentOptions.curveMode,
        quality: currentOptions.traceMode === 'high_quality' ? currentOptions.quality : undefined,
        sharpness:
          currentOptions.traceMode === 'high_quality' ? currentOptions.sharpness : undefined,
        removeBackground: currentOptions.removeBackground,
        maxColors: currentOptions.maxColors,
      });
      if (requestCounterRef.current !== reqId) return;
      setPreviewResult(res);
      setPreviewSignature(optionsSignature);
    } catch (err) {
      if (requestCounterRef.current !== reqId) return;
      setPreviewError(err instanceof Error ? err.message : 'ไม่สามารถสร้างตัวอย่าง Trace ได้');
    } finally {
      if (requestCounterRef.current === reqId) {
        setIsPreviewLoading(false);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artwork, optionsSignature]);

  // Auto-generate live preview with a smooth debounce whenever modal opens or settings change
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      void runPreview();
    }, 320);
    return () => window.clearTimeout(timer);
  }, [open, runPreview]);

  if (!open) return null;

  const originalSrc = artwork.rasterSourceDataUrl ?? artwork.dataUrl;
  const isPreviewFresh = previewResult !== null && previewSignature === optionsSignature;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm(currentOptions, isPreviewFresh ? previewResult : undefined);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="trace-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm dark:bg-slate-950/75"
    >
      <form
        onSubmit={handleSubmit}
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h2
                id="trace-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Trace — แปลงภาพเป็นเวกเตอร์ SVG คมชัด
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {artwork.name} ({artwork.widthMm} × {artwork.heightMm} mm) · ตัดคราบขอบอัตโนมัติ
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body: Left Live Preview + Right Controls */}
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-12">
          {/* Left: Live Before/After Preview */}
          <div className="flex flex-col gap-2.5 border-b border-slate-200 bg-slate-50/80 p-4 md:col-span-6 md:border-b-0 md:border-r dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <Eye className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                ตัวอย่างผลลัพธ์จริง (Before / After)
              </span>
              <button
                type="button"
                disabled={isPreviewLoading}
                onClick={() => void runPreview()}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:border-sky-400 hover:text-sky-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                <RefreshCw className={`h-3 w-3 ${isPreviewLoading ? 'animate-spin' : ''}`} />
                รีเฟรช
              </button>
            </div>

            <div className="grid flex-1 grid-cols-2 gap-2">
              {/* Original Bitmap */}
              <div className="flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <div className="border-b border-slate-200 bg-slate-100/80 px-2 py-1 text-[10px] font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                  ต้นฉบับ (Bitmap)
                </div>
                <div
                  className="flex min-h-[210px] flex-1 items-center justify-center p-3"
                  style={{
                    backgroundImage:
                      'linear-gradient(45deg,#e2e8f0 25%,transparent 25%),linear-gradient(-45deg,#e2e8f0 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#e2e8f0 75%),linear-gradient(-45deg,transparent 75%,#e2e8f0 75%)',
                    backgroundSize: '14px 14px',
                    backgroundPosition: '0 0, 0 7px, 7px -7px, -7px 0',
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={originalSrc}
                    alt="ต้นฉบับ"
                    className="max-h-56 max-w-full object-contain"
                  />
                </div>
              </div>

              {/* Traced Vector SVG Preview */}
              <div className="flex flex-col overflow-hidden rounded-lg border border-emerald-300 bg-white dark:border-emerald-800/70 dark:bg-slate-900">
                <div className="flex items-center justify-between border-b border-emerald-200 bg-emerald-50/80 px-2 py-1 text-[10px] font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300">
                  <span>เวกเตอร์ (SVG)</span>
                  {previewResult && (
                    <span className="font-mono text-[9px]">
                      {previewResult.path_count ?? '—'} path ·{' '}
                      {formatBytes(previewResult.svg_content.length)}
                    </span>
                  )}
                </div>
                <div
                  className="relative flex min-h-[210px] flex-1 items-center justify-center p-3"
                  style={{
                    backgroundImage:
                      'linear-gradient(45deg,#e2e8f0 25%,transparent 25%),linear-gradient(-45deg,#e2e8f0 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#e2e8f0 75%),linear-gradient(-45deg,transparent 75%,#e2e8f0 75%)',
                    backgroundSize: '14px 14px',
                    backgroundPosition: '0 0, 0 7px, 7px -7px, -7px 0',
                  }}
                >
                  {previewResult ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={previewResult.svg_data_url}
                      alt="ตัวอย่างเวกเตอร์ SVG"
                      className={`max-h-56 max-w-full object-contain transition-opacity ${
                        isPreviewLoading ? 'opacity-45' : 'opacity-100'
                      }`}
                    />
                  ) : previewError ? (
                    <p className="px-2 text-center text-[11px] text-rose-600 dark:text-rose-400">
                      {previewError}
                    </p>
                  ) : null}

                  {isPreviewLoading && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-white/60 backdrop-blur-[1px] dark:bg-slate-900/60">
                      <Loader2 className="h-5 w-5 animate-spin text-sky-600" />
                      <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                        กำลังสร้างเวกเตอร์...
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <p className="text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
              ระบบขยายความละเอียดภาพ 3× และล้างคราบขอบสีเทา (Anti-Halo) ให้อัตโนมัติก่อนแปลงเป็นเส้นเวกเตอร์คมชัด
            </p>
          </div>

          {/* Right: Controls */}
          <div className="space-y-3.5 p-4 md:col-span-6">
            {/* Trace Mode Selector: Quick Trace vs High Quality */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setTraceMode('quick')}
                className={`rounded-lg border p-2.5 text-left transition-colors ${
                  traceMode === 'quick'
                    ? 'border-sky-500 bg-sky-50 text-sky-900 dark:bg-sky-500/15 dark:text-sky-100'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Zap className="h-4 w-4 text-amber-500" />
                  <span>Quick Trace</span>
                </div>
                <p className="mt-0.5 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                  คมอัตโนมัติในคลิกเดียว เหมาะกับโลโก้และสติกเกอร์ทั่วไป
                </p>
              </button>

              <button
                type="button"
                onClick={() => setTraceMode('high_quality')}
                className={`rounded-lg border p-2.5 text-left transition-colors ${
                  traceMode === 'high_quality'
                    ? 'border-sky-500 bg-sky-50 text-sky-900 dark:bg-sky-500/15 dark:text-sky-100'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <SlidersHorizontal className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Trace คุณภาพสูง</span>
                </div>
                <p className="mt-0.5 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                  ปรับความคม มุมแหลม จำนวนสี และความเนียนเส้นเองได้
                </p>
              </button>
            </div>

            {/* Color Mode & Remove Background */}
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  โหมดสี (Color Mode)
                </span>
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      { id: 'color', label: 'ภาพสี (Color)' },
                      { id: 'binary', label: 'ขาว-ดำ (B&W)' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setColormode(opt.id)}
                      className={`rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        colormode === opt.id
                          ? 'border-sky-500 bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-100'
                          : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-slate-200 pt-2 dark:border-slate-800">
                <div>
                  <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    ตัดพื้นหลังสีพื้นอัตโนมัติ
                  </span>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400">
                    ช่วยให้พื้นหลังโปร่งใส ไม่มีกรอบสี่เหลี่ยมสีขาวติดมา
                  </span>
                </div>
                <Switch
                  checked={removeBackground}
                  onCheckedChange={setRemoveBackground}
                  ariaLabel="ตัดพื้นหลังสีพื้นอัตโนมัติ"
                />
              </div>
            </div>

            {/* High Quality Precision Sliders */}
            {traceMode === 'high_quality' && (
              <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                {/* Quick Presets */}
                <div className="space-y-1">
                  <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                    Preset ด่วน (สไตล์ PowerTRACE):
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {HIGH_QUALITY_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setColormode(preset.colormode);
                          setQuality(preset.quality);
                          setSharpness(preset.sharpness);
                          setFilterSpeckle(preset.filterSpeckle);
                          setCurveMode(preset.curveMode);
                          setRemoveBackground(preset.removeBackground);
                          if (preset.maxColors !== null) {
                            setLimitColors(true);
                            setMaxColors(preset.maxColors);
                          } else {
                            setLimitColors(false);
                          }
                        }}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-left text-[10px] font-medium text-slate-700 transition-colors hover:border-sky-400 hover:bg-sky-50 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-sky-500 dark:hover:bg-sky-500/15"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Quality Slider */}
                <label className="block space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      ความละเอียดสี (Quality)
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                      {quality}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    step={5}
                    value={quality}
                    onChange={(e) => setQuality(Number(e.target.value))}
                    className="w-full accent-sky-600"
                  />
                </label>

                {/* Sharpness Slider */}
                <label className="block space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      ความคมของขอบและมุมแหลม (Sharpness)
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                      {sharpness}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={sharpness}
                    onChange={(e) => setSharpness(Number(e.target.value))}
                    className="w-full accent-emerald-600"
                  />
                </label>

                {/* Optional Max Colors Limit for Color Mode */}
                {colormode === 'color' && (
                  <div className="space-y-1.5 rounded border border-slate-200 bg-white/80 p-2 dark:border-slate-800 dark:bg-slate-900/60">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        จำกัดจำนวนสี (ลดเฉดสีเกิน)
                      </span>
                      <Switch
                        checked={limitColors}
                        onCheckedChange={setLimitColors}
                        ariaLabel="จำกัดจำนวนสี"
                      />
                    </div>
                    {limitColors && (
                      <label className="block space-y-0.5">
                        <div className="flex justify-between text-[10px] text-slate-500 dark:text-slate-400">
                          <span>จำนวนสีสูงสุด</span>
                          <span className="font-mono font-semibold text-sky-700 dark:text-sky-300">
                            {maxColors} สี
                          </span>
                        </div>
                        <input
                          type="range"
                          min={2}
                          max={64}
                          step={2}
                          value={maxColors}
                          onChange={(e) => setMaxColors(Number(e.target.value))}
                          className="w-full accent-sky-600"
                        />
                      </label>
                    )}
                  </div>
                )}

                {/* Filter Speckle & Curve Mode */}
                <div className="grid grid-cols-2 gap-3 pt-0.5">
                  <label className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-600 dark:text-slate-300">ลดจุดรบกวน</span>
                      <span className="font-mono text-slate-700 dark:text-slate-200">
                        {filterSpeckle} px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={20}
                      step={1}
                      value={filterSpeckle}
                      onChange={(e) => setFilterSpeckle(Number(e.target.value))}
                      className="w-full accent-sky-600"
                    />
                  </label>

                  <div className="space-y-1">
                    <span className="block text-[11px] text-slate-600 dark:text-slate-300">
                      ลักษณะเส้นเวกเตอร์
                    </span>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() => setCurveMode('spline')}
                        className={`rounded border px-1.5 py-1 text-[10px] font-medium ${
                          curveMode === 'spline'
                            ? 'border-sky-500 bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-100'
                            : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                        }`}
                      >
                        โค้ง (Spline)
                      </button>
                      <button
                        type="button"
                        onClick={() => setCurveMode('polygon')}
                        className={`rounded border px-1.5 py-1 text-[10px] font-medium ${
                          curveMode === 'polygon'
                            ? 'border-sky-500 bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-100'
                            : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                        }`}
                      >
                        เหลี่ยมคม
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isSubmitting}>
            ยกเลิก
          </Button>
          <Button type="submit" size="sm" disabled={isSubmitting || isPreviewLoading}>
            {isSubmitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>
              {isSubmitting
                ? 'กำลัง Trace...'
                : isPreviewFresh
                  ? 'ใช้ผลลัพธ์เวกเตอร์นี้'
                  : traceMode === 'high_quality'
                    ? 'เริ่ม Trace คุณภาพสูง'
                    : 'เริ่ม Quick Trace'}
            </span>
          </Button>
        </div>
      </form>
    </div>
  );
}
