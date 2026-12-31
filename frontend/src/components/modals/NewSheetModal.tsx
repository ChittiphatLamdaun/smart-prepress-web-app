'use client';

import { useState } from 'react';
import {
  FilePlus2,
  RectangleHorizontal,
  RectangleVertical,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Switch';
import type {
  ColorMode,
  DisplayUnit,
  PaperConfig,
  PaperOrientation,
  PaperPreset,
} from '@/types/prepress';
import {
  DISPLAY_UNIT_OPTIONS,
  displayUnitToMm,
  getPaperDimensionsMm,
  mmToDisplayUnit,
  RESOLUTION_DPI_OPTIONS,
  roundMm,
} from '@/utils/units';

const STANDARD_PRESETS: Array<Exclude<PaperPreset, 'Custom'>> = [
  'A0',
  'A1',
  'A2',
  'A3',
  'A4',
  'A5',
];

export interface NewSheetSubmitOptions {
  name: string;
  preset: PaperPreset;
  widthMm: number;
  heightMm: number;
  displayUnit: DisplayUnit;
  resolutionDpi: number;
  colorMode: ColorMode;
  pageCount: number;
  clearItems: boolean;
}

interface NewSheetModalProps {
  open: boolean;
  mode?: 'create' | 'resize';
  initialName?: string;
  initialPageCount?: number;
  onClose: () => void;
  currentPaper: PaperConfig;
  onConfirm: (options: NewSheetSubmitOptions) => void;
}

function formatUnitInput(mm: number, unit: DisplayUnit, dpi: number): string {
  const val = mmToDisplayUnit(mm, unit, dpi);
  if (unit === 'px') return String(Math.round(val));
  return String(roundMm(val, unit === 'in' || unit === 'cm' ? 2 : 1));
}

export function NewSheetModal({
  open,
  mode = 'create',
  initialName = 'Untitled-1',
  initialPageCount = 1,
  onClose,
  currentPaper,
  onConfirm,
}: NewSheetModalProps) {
  const initialOrientation: PaperOrientation =
    currentPaper.widthMm > currentPaper.heightMm ? 'landscape' : 'portrait';
  const initialUnit: DisplayUnit = currentPaper.displayUnit ?? 'mm';
  const initialDpi = currentPaper.resolutionDpi ?? 300;
  const initialColorMode: ColorMode = currentPaper.colorMode ?? 'CMYK';

  const [docName, setDocName] = useState<string>(initialName);
  const [preset, setPreset] = useState<PaperPreset>(currentPaper.preset);
  const [orientation, setOrientation] = useState<PaperOrientation>(initialOrientation);
  const [displayUnit, setDisplayUnit] = useState<DisplayUnit>(initialUnit);
  const [resolutionDpi, setResolutionDpi] = useState<number>(initialDpi);
  const [colorMode, setColorMode] = useState<ColorMode>(initialColorMode);
  const [pageCount, setPageCount] = useState<number>(Math.max(1, Math.min(50, initialPageCount)));
  const [widthMmInput, setWidthMmInput] = useState<string>(
    formatUnitInput(currentPaper.widthMm, initialUnit, initialDpi)
  );
  const [heightMmInput, setHeightMmInput] = useState<string>(
    formatUnitInput(currentPaper.heightMm, initialUnit, initialDpi)
  );
  const [clearItems, setClearItems] = useState<boolean>(false);

  const parsedDisplayW = Number(widthMmInput);
  const parsedDisplayH = Number(heightMmInput);

  const widthMm =
    Number.isFinite(parsedDisplayW) && parsedDisplayW > 0
      ? roundMm(displayUnitToMm(parsedDisplayW, displayUnit, resolutionDpi), 2)
      : NaN;
  const heightMm =
    Number.isFinite(parsedDisplayH) && parsedDisplayH > 0
      ? roundMm(displayUnitToMm(parsedDisplayH, displayUnit, resolutionDpi), 2)
      : NaN;

  const hasValidDims =
    Number.isFinite(widthMm) && Number.isFinite(heightMm) && widthMm > 0 && heightMm > 0;

  if (!open) {
    return null;
  }

  const handleSelectStandard = (nextPreset: Exclude<PaperPreset, 'Custom'>) => {
    const dims = getPaperDimensionsMm(nextPreset, orientation);
    setPreset(nextPreset);
    setWidthMmInput(formatUnitInput(dims.widthMm, displayUnit, resolutionDpi));
    setHeightMmInput(formatUnitInput(dims.heightMm, displayUnit, resolutionDpi));
  };

  const handleSelectOrientation = (nextOrientation: PaperOrientation) => {
    if (nextOrientation === orientation) return;
    setOrientation(nextOrientation);
    if (preset !== 'Custom') {
      const dims = getPaperDimensionsMm(preset, nextOrientation);
      setWidthMmInput(formatUnitInput(dims.widthMm, displayUnit, resolutionDpi));
      setHeightMmInput(formatUnitInput(dims.heightMm, displayUnit, resolutionDpi));
    } else if (hasValidDims) {
      setWidthMmInput(formatUnitInput(heightMm, displayUnit, resolutionDpi));
      setHeightMmInput(formatUnitInput(widthMm, displayUnit, resolutionDpi));
    }
  };

  const handleUnitChange = (nextUnit: DisplayUnit) => {
    if (nextUnit === displayUnit) return;
    if (hasValidDims) {
      setWidthMmInput(formatUnitInput(widthMm, nextUnit, resolutionDpi));
      setHeightMmInput(formatUnitInput(heightMm, nextUnit, resolutionDpi));
    }
    setDisplayUnit(nextUnit);
  };

  const handleDpiChange = (nextDpi: number) => {
    if (displayUnit === 'px' && hasValidDims) {
      setWidthMmInput(formatUnitInput(widthMm, displayUnit, nextDpi));
      setHeightMmInput(formatUnitInput(heightMm, displayUnit, nextDpi));
    }
    setResolutionDpi(nextDpi);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasValidDims) return;
    onConfirm({
      name: docName.trim() || initialName,
      preset,
      widthMm,
      heightMm,
      displayUnit,
      resolutionDpi,
      colorMode,
      pageCount: Math.min(50, Math.max(1, Math.round(pageCount) || 1)),
      clearItems,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-sheet-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm dark:bg-slate-950/75"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-xl rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <FilePlus2 className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <div>
              <h2
                id="new-sheet-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                {mode === 'create'
                  ? 'Create a New Document (สร้างเอกสารใหม่)'
                  : 'เปลี่ยนขนาดหน้ากระดาษ'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                เก็บพิกัดจริงเป็นหน่วย mm เสมอ (Auto Mark เปิดใช้งานเป็นค่าเริ่มต้น)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[75vh] space-y-4 overflow-y-auto p-4">
          {/* General section */}
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              General
            </span>

            {mode === 'create' && (
              <label className="grid grid-cols-[130px_1fr] items-center gap-2">
                <span className="text-xs text-slate-700 dark:text-slate-300">Name:</span>
                <input
                  type="text"
                  value={docName}
                  onChange={(e) => setDocName(e.target.value)}
                  placeholder="Untitled-1"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </label>
            )}

            <label className="grid grid-cols-[130px_1fr] items-center gap-2">
              <span className="text-xs text-slate-700 dark:text-slate-300">
                Number of pages (หน้า):
              </span>
              <input
                type="number"
                min={1}
                max={50}
                step={1}
                aria-label="จำนวนหน้า"
                value={pageCount}
                onChange={(e) => setPageCount(Math.min(50, Math.max(1, Number(e.target.value) || 1)))}
                className="w-24 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </label>

            <div className="grid grid-cols-[130px_1fr] items-center gap-2">
              <span className="text-xs text-slate-700 dark:text-slate-300">Primary color:</span>
              <div className="flex items-center gap-2">
                {(['CMYK', 'RGB'] as ColorMode[]).map((cm) => (
                  <button
                    key={cm}
                    type="button"
                    onClick={() => setColorMode(cm)}
                    className={`inline-flex items-center gap-1.5 rounded border px-3 py-1 text-[11px] font-medium transition-colors ${
                      colorMode === cm
                        ? 'border-sky-500 bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-100'
                        : 'border-slate-300 bg-white text-slate-600 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        colorMode === cm ? 'bg-sky-500' : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                    />
                    {cm}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Dimensions section */}
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Dimensions
              </span>
              {hasValidDims && displayUnit !== 'mm' && (
                <span className="font-mono text-[10px] text-sky-700 dark:text-sky-300">
                  = {widthMm} × {heightMm} mm
                </span>
              )}
            </div>

            {/* Page Size presets */}
            <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
              {STANDARD_PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handleSelectStandard(p)}
                  className={`rounded border px-2 py-1 text-[11px] font-semibold transition-colors ${
                    preset === p
                      ? 'border-sky-500 bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-100'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {p}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setPreset('Custom')}
                className={`rounded border px-2 py-1 text-[11px] font-semibold transition-colors ${
                  preset === 'Custom'
                    ? 'border-sky-500 bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                Custom
              </button>
            </div>

            {/* Width + Height + Unit Dropdown */}
            <div className="grid grid-cols-[130px_1fr_140px] items-center gap-2">
              <span className="text-xs text-slate-700 dark:text-slate-300">Width / Height:</span>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  min={0.01}
                  step="any"
                  aria-label="ความกว้างหน้ากระดาษ"
                  value={widthMmInput}
                  onChange={(e) => {
                    setWidthMmInput(e.target.value);
                    setPreset('Custom');
                  }}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <input
                  type="number"
                  min={0.01}
                  step="any"
                  aria-label="ความสูงหน้ากระดาษ"
                  value={heightMmInput}
                  onChange={(e) => {
                    setHeightMmInput(e.target.value);
                    setPreset('Custom');
                  }}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <select
                aria-label="หน่วยหน้ากระดาษ"
                value={displayUnit}
                onChange={(e) => handleUnitChange(e.target.value as DisplayUnit)}
                className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {DISPLAY_UNIT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Orientation */}
            <div className="grid grid-cols-[130px_1fr] items-center gap-2">
              <span className="text-xs text-slate-700 dark:text-slate-300">Orientation:</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSelectOrientation('portrait')}
                  className={`inline-flex items-center gap-1.5 rounded border px-3 py-1 text-[11px] font-medium transition-colors ${
                    orientation === 'portrait'
                      ? 'border-sky-500 bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-100'
                      : 'border-slate-300 bg-white text-slate-600 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                  }`}
                >
                  <RectangleVertical className="h-3.5 w-3.5" />
                  <span>แนวตั้ง</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectOrientation('landscape')}
                  className={`inline-flex items-center gap-1.5 rounded border px-3 py-1 text-[11px] font-medium transition-colors ${
                    orientation === 'landscape'
                      ? 'border-sky-500 bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-100'
                      : 'border-slate-300 bg-white text-slate-600 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                  }`}
                >
                  <RectangleHorizontal className="h-3.5 w-3.5" />
                  <span>แนวนอน</span>
                </button>
              </div>
            </div>

            {/* Resolution DPI dropdown (300/200/150/100/96/72) */}
            <div className="grid grid-cols-[130px_1fr] items-center gap-2">
              <span className="text-xs text-slate-700 dark:text-slate-300">Resolution:</span>
              <div className="flex items-center gap-2">
                <select
                  aria-label="ความละเอียด DPI"
                  value={resolutionDpi}
                  onChange={(e) => handleDpiChange(Number(e.target.value))}
                  className="w-28 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  {RESOLUTION_DPI_OPTIONS.map((dpi) => (
                    <option key={dpi} value={dpi}>
                      {dpi}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-slate-500 dark:text-slate-400">dpi</span>
              </div>
            </div>
          </div>

          {mode === 'resize' && (
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
              <div>
                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  เริ่มหน้ากระดาษเปล่า
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  ล้างรูปภาพและเส้นตัดเดิมทั้งหมดเมื่อกดยืนยัน
                </p>
              </div>
              <Switch
                checked={clearItems}
                onCheckedChange={setClearItems}
                ariaLabel="ล้างชิ้นงานเดิมเพื่อเริ่มหน้ากระดาษเปล่า"
              />
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!hasValidDims}>
            <FilePlus2 className="h-3.5 w-3.5" />
            <span>{mode === 'create' ? 'OK — สร้างเอกสาร' : `ใช้ขนาด ${preset}`}</span>
          </Button>
        </div>
      </form>
    </div>
  );
}
