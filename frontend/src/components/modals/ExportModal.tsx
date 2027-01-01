'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FileCode2,
  Layers,
  Loader2,
  Printer,
  RotateCcw,
  Scissors,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import type {
  ArtworkItem,
  AutoMarkConfig,
  ExportFormat,
  ExportPresetId,
  LayerMetadata,
  PaperConfig,
  ShapeItem,
  TextItem,
  VectorPathItem,
} from '@/types/prepress';
import { mmToPx, PRINT_DPI } from '@/utils/units';

const UV_PRINT_LAYER_IDS = ['registration_mark', 'print_artwork', 'white_ink_mask'];
const LASER_CUT_LAYER_IDS = ['registration_mark', 'die_cut', 'kiss_cut', 'crease'];

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  paper: PaperConfig;
  autoMark: AutoMarkConfig;
  layers: LayerMetadata[];
  artworkItems: ArtworkItem[];
  vectorItems: VectorPathItem[];
  shapeItems?: ShapeItem[];
  textItems?: TextItem[];
  isExporting: boolean;
  onConfirm: (options: {
    filename: string;
    format: ExportFormat;
    selectedLayerIds: string[];
  }) => void;
}

function getPresetLayerIds(preset: ExportPresetId, layers: LayerMetadata[]): string[] {
  const existing = new Set(layers.map((l) => l.id));
  if (preset === 'uv_print') {
    return UV_PRINT_LAYER_IDS.filter((id) => existing.has(id));
  }
  if (preset === 'laser_cut') {
    return LASER_CUT_LAYER_IDS.filter((id) => existing.has(id));
  }
  return layers.filter((l) => l.printable ?? true).map((l) => l.id);
}

export function ExportModal({
  open,
  onClose,
  paper,
  autoMark,
  layers,
  artworkItems,
  vectorItems,
  shapeItems = [],
  textItems = [],
  isExporting,
  onConfirm,
}: ExportModalProps) {
  const baseName = `smart-prepress-${paper.preset.toLowerCase()}`;

  const [preset, setPreset] = useState<ExportPresetId>('uv_print');
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [filename, setFilename] = useState<string>(`${baseName}-uv`);
  const [filenameTouched, setFilenameTouched] = useState<boolean>(false);
  const [selectedLayerIds, setSelectedLayerIds] = useState<string[]>(() =>
    getPresetLayerIds('uv_print', layers)
  );

  const selectedSet = useMemo(() => new Set(selectedLayerIds), [selectedLayerIds]);

  if (!open) {
    return null;
  }

  const widthPx300 = Math.round(mmToPx(paper.widthMm, PRINT_DPI));
  const heightPx300 = Math.round(mmToPx(paper.heightMm, PRINT_DPI));

  const getLayerCount = (layerId: LayerMetadata['id']): number => {
    if (layerId === 'registration_mark') return autoMark.enabled ? 4 : 0;
    return (
      artworkItems.filter((item) => item.layerId === layerId).length +
      vectorItems.filter((item) => item.layerId === layerId).length +
      shapeItems.filter((item) => item.layerId === layerId).length +
      textItems.filter((item) => item.layerId === layerId).length
    );
  };

  const applyPreset = (nextPreset: ExportPresetId, nextFormat: ExportFormat) => {
    setPreset(nextPreset);
    setFormat(nextFormat);
    setSelectedLayerIds(getPresetLayerIds(nextPreset, layers));
    if (!filenameTouched) {
      if (nextPreset === 'uv_print') setFilename(`${baseName}-uv`);
      else if (nextPreset === 'laser_cut') setFilename(`${baseName}-cut`);
      else setFilename(baseName);
    }
  };

  const toggleLayer = (layerId: string) => {
    setSelectedLayerIds((prev) =>
      prev.includes(layerId) ? prev.filter((id) => id !== layerId) : [...prev, layerId]
    );
  };

  const selectedCutItemCount =
    (selectedSet.has('die_cut') ? getLayerCount('die_cut') : 0) +
    (selectedSet.has('kiss_cut') ? getLayerCount('kiss_cut') : 0) +
    (selectedSet.has('crease') ? getLayerCount('crease') : 0);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedLayerIds.length === 0) return;
    const cleaned = filename.trim() || baseName;
    onConfirm({ filename: cleaned, format, selectedLayerIds });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm dark:bg-slate-950/75"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-xl rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Download className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <div>
              <h2
                id="export-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                ส่งออกไฟล์ผลิต (เครื่องพิมพ์ UV / เครื่องตัดเลเซอร์)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {paper.preset} · {paper.widthMm} × {paper.heightMm} mm ({widthPx300.toLocaleString()} ×{' '}
                {heightPx300.toLocaleString()} px @ 300 DPI)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isExporting}
            aria-label="ปิดหน้าต่าง"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3.5 p-4">
          {/* 2 Primary Production Workflow Cards */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {/* UV Printer Card (.PDF / .AI) */}
            <div
              role="button"
              tabIndex={0}
              onClick={() =>
                applyPreset('uv_print', format === 'ai' ? 'ai' : 'pdf')
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  applyPreset('uv_print', format === 'ai' ? 'ai' : 'pdf');
                }
              }}
              className={`cursor-pointer rounded-lg border p-3 text-left transition-colors ${
                preset === 'uv_print'
                  ? 'border-sky-500 bg-sky-50/90 text-sky-950 shadow-sm dark:border-sky-500 dark:bg-sky-500/15 dark:text-sky-100'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-400 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Printer className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                  <span>งานพิมพ์ UV</span>
                </div>
                <Badge variant={preset === 'uv_print' ? 'accent' : 'muted'} className="font-mono text-[9px]">
                  3 เลเยอร์
                </Badge>
              </div>
              <p className="mt-1 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                Mark 6mm + Artwork + White Ink (ตัดเส้นไดคัทออกอัตโนมัติ)
              </p>
              <div
                className="mt-2 grid grid-cols-2 gap-1"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => applyPreset('uv_print', 'pdf')}
                  className={`rounded border py-1 font-mono text-[10px] font-semibold transition-colors ${
                    preset === 'uv_print' && format === 'pdf'
                      ? 'border-sky-600 bg-sky-600 text-white'
                      : 'border-slate-300 bg-white text-slate-600 hover:border-sky-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  .PDF
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('uv_print', 'ai')}
                  className={`rounded border py-1 font-mono text-[10px] font-semibold transition-colors ${
                    preset === 'uv_print' && format === 'ai'
                      ? 'border-amber-600 bg-amber-600 text-white'
                      : 'border-slate-300 bg-white text-slate-600 hover:border-amber-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  .AI
                </button>
              </div>
            </div>

            {/* Laser / High-Speed Cutter Card (.DXF) */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => applyPreset('laser_cut', 'dxf')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  applyPreset('laser_cut', 'dxf');
                }
              }}
              className={`cursor-pointer rounded-lg border p-3 text-left transition-colors ${
                preset === 'laser_cut'
                  ? 'border-fuchsia-500 bg-fuchsia-50/90 text-fuchsia-950 shadow-sm dark:border-fuchsia-500 dark:bg-fuchsia-500/15 dark:text-fuchsia-100'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-400 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Scissors className="h-4 w-4 text-fuchsia-600 dark:text-fuchsia-400" />
                  <span>ตัดเลเซอร์ / ไฮสปีดคัต</span>
                </div>
                <Badge variant={preset === 'laser_cut' ? 'accent' : 'muted'} className="font-mono text-[9px]">
                  1:1 mm
                </Badge>
              </div>
              <p className="mt-1 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                Mark 6mm + เส้นไดคัททั้งหมด (die_cut, kiss_cut, crease)
              </p>
              <div className="mt-2">
                <div
                  className={`rounded border py-1 text-center font-mono text-[10px] font-semibold ${
                    preset === 'laser_cut'
                      ? 'border-fuchsia-600 bg-fuchsia-600 text-white'
                      : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  .DXF (AutoCAD R12)
                </div>
              </div>
            </div>
          </div>

          {/* Secondary SVG option */}
          <div className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-[10px] dark:border-slate-800 dark:bg-slate-950/50">
            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
              <FileCode2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              ต้องการไฟล์เวกเตอร์รวมทุกเลเยอร์สำหรับแก้ไขต่อ?
            </span>
            <button
              type="button"
              onClick={() => applyPreset('all_layers', 'svg')}
              className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors ${
                preset === 'all_layers' && format === 'svg'
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:border-emerald-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
              }`}
            >
              ใช้ .SVG (ทุกเลเยอร์)
            </button>
          </div>

          {/* Filename */}
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              ชื่อไฟล์ส่งออก
            </span>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={filename}
                onChange={(e) => {
                  setFilenameTouched(true);
                  setFilename(e.target.value);
                }}
                className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <Badge variant="muted" className="font-mono text-xs">
                .{format}
              </Badge>
            </div>
          </label>

          {/* Interactive Layer Checklist */}
          <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/75">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-800 dark:text-slate-200">
                <Layers className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>
                  เลเยอร์ที่จะส่งออก ({selectedLayerIds.length}/{layers.length} เลเยอร์)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLayerIds(getPresetLayerIds(preset, layers))}
                className="inline-flex items-center gap-1 text-[10px] font-medium text-sky-600 hover:underline dark:text-sky-400"
              >
                <RotateCcw className="h-3 w-3" />
                รีเซ็ตตามโหมด
              </button>
            </div>

            <div className="max-h-48 divide-y divide-slate-200 overflow-y-auto dark:divide-slate-800/80">
              {layers.map((layer) => {
                const isChecked = selectedSet.has(layer.id);
                return (
                  <label
                    key={layer.id}
                    className={`flex cursor-pointer items-center justify-between py-1.5 text-[11px] transition-opacity ${
                      isChecked ? 'opacity-100' : 'opacity-55'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleLayer(layer.id)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600 accent-sky-600 focus:ring-sky-500"
                      />
                      <span
                        className="h-2.5 w-2.5 rounded-full border border-black/20"
                        style={{ backgroundColor: layer.color }}
                      />
                      <span className="font-mono text-slate-800 dark:text-slate-200">
                        {layer.name}
                      </span>
                      <Badge variant="muted" className="font-mono text-[9px]">
                        {layer.spotColorName}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                      <span>{getLayerCount(layer.id)} items</span>
                      <span
                        className={
                          isChecked
                            ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-400 dark:text-slate-600'
                        }
                      >
                        {isChecked ? 'ส่งออก' : 'ข้าม'}
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>

            {selectedLayerIds.length === 0 && (
              <div className="flex items-center gap-1.5 rounded border border-rose-300 bg-rose-50 px-2 py-1 text-[10px] text-rose-700 dark:border-rose-700/60 dark:bg-rose-950/60 dark:text-rose-200">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>กรุณาเลือกอย่างน้อย 1 เลเยอร์เพื่อส่งออกไฟล์</span>
              </div>
            )}

            {format === 'dxf' && selectedLayerIds.length > 0 && selectedCutItemCount === 0 && (
              <div className="flex items-center gap-1.5 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[10px] text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/60 dark:text-amber-200">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>ยังไม่มีเส้นไดคัทในงานนี้ — ไฟล์ DXF จะมีเฉพาะจุดมาร์ก 4 มุม (ถ้าเปิดใช้งาน)</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <Button type="button" variant="outline" onClick={onClose} disabled={isExporting}>
            ยกเลิก
          </Button>
          <Button
            type="submit"
            disabled={isExporting || selectedLayerIds.length === 0}
          >
            {isExporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>ดาวน์โหลด .{format.toUpperCase()}</span>
          </Button>
        </div>
      </form>
    </div>
  );
}
