'use client';

import { useState } from 'react';
import { Grid3X3, Layers, Loader2, Sparkles, X } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Switch';
import type { ArtworkItem, AutoMarkConfig, LayoutMode, PaperConfig } from '@/types/prepress';

export interface DuplicateModalSubmitOptions {
  count: number;
  spacingMm: number;
  mode: LayoutMode;
  allowRotation: boolean;
  autoFill: boolean;
}

interface DuplicateModalProps {
  open: boolean;
  onClose: () => void;
  artwork: ArtworkItem;
  paper: PaperConfig;
  autoMark: AutoMarkConfig;
  hasDieCutPath: boolean;
  isSubmitting: boolean;
  onConfirm: (options: DuplicateModalSubmitOptions) => void;
}

const QUICK_COUNTS = [10, 25, 50, 100];

export function DuplicateModal({
  open,
  onClose,
  artwork,
  paper,
  autoMark,
  hasDieCutPath,
  isSubmitting,
  onConfirm,
}: DuplicateModalProps) {
  const [mode, setMode] = useState<LayoutMode>(hasDieCutPath ? 'nest' : 'grid');
  const [count, setCount] = useState<number>(100);
  const [spacingMm, setSpacingMm] = useState<number>(3.0);
  const [allowRotation, setAllowRotation] = useState<boolean>(true);
  const [autoFill, setAutoFill] = useState<boolean>(false);

  if (!open) {
    return null;
  }

  const safeMarginMm = autoMark.enabled ? autoMark.insetMm + autoMark.diameterMm : 0;
  const safeWidthMm = Math.max(0, paper.widthMm - 2 * safeMarginMm);
  const safeHeightMm = Math.max(0, paper.heightMm - 2 * safeMarginMm);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validCount = Math.max(1, Math.min(2000, Math.round(Number(count) || 1)));
    const validSpacing = Math.max(0, Number(spacingMm) || 0);
    onConfirm({
      count: validCount,
      spacingMm: validSpacing,
      mode,
      allowRotation,
      autoFill,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="duplicate-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm dark:bg-slate-950/75"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div>
            <h2 id="duplicate-modal-title" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              ปั๊มซ้ำ &amp; จัดเรียงอัตโนมัติ (Duplicate / Auto-Fill)
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              ต้นฉบับ: <span className="font-medium text-slate-800 dark:text-slate-200">{artwork.name}</span> (
              {artwork.widthMm} × {artwork.heightMm} mm)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="ปิดหน้าต่าง"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4">
          {/* Packing Mode Selector */}
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">รูปแบบการจัดเรียง</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode('grid')}
                className={`rounded-lg border p-3 text-left transition-colors ${
                  mode === 'grid'
                    ? 'border-sky-500 bg-sky-50 text-sky-900 dark:bg-sky-500/15 dark:text-sky-100'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-400 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Grid3X3 className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                  <span>Grid Packing</span>
                </div>
                <p className="mt-1 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                  เรียงแถว-คอลัมน์เป็นระเบียบ เหมาะกับงานสี่เหลี่ยมหรือนามบัตร
                </p>
              </button>

              <button
                type="button"
                onClick={() => setMode('nest')}
                className={`rounded-lg border p-3 text-left transition-colors ${
                  mode === 'nest'
                    ? 'border-sky-500 bg-sky-50 text-sky-900 dark:bg-sky-500/15 dark:text-sky-100'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-400 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Sparkles className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Smart Nesting</span>
                </div>
                <p className="mt-1 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                  วางชิดขอบตามรูปทรงจริง (Shapely) ประหยัดกระดาษสำหรับงานไดคัท
                </p>
              </button>
            </div>
          </div>

          {/* Count & Auto-Fill */}
          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-800 dark:text-slate-200">Auto-Fill เต็มหน้ากระดาษ</span>
              <Switch
                checked={autoFill}
                onCheckedChange={setAutoFill}
                ariaLabel="จัดวางเต็มหน้ากระดาษอัตโนมัติ"
              />
            </div>

            <div className="flex items-center gap-2 pt-1">
              <label className="flex-1 space-y-1">
                <span className="text-[10px] text-slate-500 dark:text-slate-400">จำนวนที่ต้องการ (ชิ้น)</span>
                <input
                  type="number"
                  min={1}
                  max={2000}
                  step={1}
                  disabled={autoFill}
                  value={count}
                  onChange={(e) => setCount(Number(e.target.value))}
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="flex-1 space-y-1">
                <span className="text-[10px] text-slate-500 dark:text-slate-400">ระยะห่างระหว่างชิ้น (mm)</span>
                <input
                  type="number"
                  min={0}
                  max={200}
                  step={0.5}
                  value={spacingMm}
                  onChange={(e) => setSpacingMm(Number(e.target.value))}
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </label>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-slate-500">เลือกด่วน:</span>
              {QUICK_COUNTS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={autoFill}
                  onClick={() => setCount(preset)}
                  className={`rounded border px-2 py-0.5 font-mono text-[10px] transition-colors disabled:opacity-40 ${
                    !autoFill && count === preset
                      ? 'border-sky-500 bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-200'
                      : 'border-slate-300 bg-white text-slate-600 hover:border-slate-400 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:border-slate-700'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Rotation toggle & Safe Zone Summary */}
          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
            <div>
              <p className="text-xs font-medium text-slate-800 dark:text-slate-200">อนุญาตให้หมุนชิ้นงานอัตโนมัติ</p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">หมุน 90° / 180° / 270° เพื่อเพิ่มจำนวนต่อแผ่น</p>
            </div>
            <Switch
              checked={allowRotation}
              onCheckedChange={setAllowRotation}
              ariaLabel="อนุญาตให้หมุนชิ้นงานอัตโนมัติ"
            />
          </div>

          <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-700 dark:border-slate-800 dark:bg-slate-950/80 dark:text-slate-300">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-medium">
                <Layers className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                พื้นที่วางงานปลอดภัย (Safe Zone)
              </span>
              <Badge variant="accent" className="font-mono">
                {paper.preset}
              </Badge>
            </div>
            <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
              {safeWidthMm.toFixed(1)} × {safeHeightMm.toFixed(1)} mm (เว้นระยะขอบ{' '}
              {safeMarginMm.toFixed(1)} mm จาก{autoMark.enabled ? 'ขอบนอกจุดมาร์ก 4 มุม' : 'ขอบกระดาษ'})
            </p>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              ขอบเขตที่ใช้คำนวณ:{' '}
              {hasDieCutPath ? (
                <span className="font-medium text-fuchsia-700 dark:text-fuchsia-300">
                  เส้นไดคัทจริง (CutContour) พร้อมคัดลอก white_ink_mask ตามทุกชิ้น
                </span>
              ) : (
                <span className="text-slate-700 dark:text-slate-300">กรอบสี่เหลี่ยมของรูปภาพ (แนะนำ Auto Trace ก่อนสำหรับรูปทรงอิสระ)</span>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
            ยกเลิก
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Grid3X3 className="h-3.5 w-3.5" />
            )}
            <span>
              {autoFill ? 'จัดเรียงเต็มแผ่น' : `ปั๊มซ้ำ ${count} ชิ้น`}
            </span>
          </Button>
        </div>
      </form>
    </div>
  );
}
