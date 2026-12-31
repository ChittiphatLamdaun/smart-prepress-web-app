'use client';

import { useState } from 'react';
import { Download, FileCode2, FileText, Layers, Loader2, X } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import type {
  ArtworkItem,
  AutoMarkConfig,
  ExportFormat,
  LayerMetadata,
  PaperConfig,
  ShapeItem,
  TextItem,
  VectorPathItem,
} from '@/types/prepress';
import { mmToPx, PRINT_DPI } from '@/utils/units';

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
  onConfirm: (options: { filename: string; format: ExportFormat }) => void;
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
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [filename, setFilename] = useState<string>(
    `smart-prepress-${paper.preset.toLowerCase()}`
  );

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = filename.trim() || `smart-prepress-${paper.preset.toLowerCase()}`;
    onConfirm({ filename: cleaned, format });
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
        className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Download className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <div>
              <h2
                id="export-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                ส่งออกไฟล์ Prepress (แยกเลเยอร์)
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

        <div className="space-y-4 p-4">
          {/* Format cards */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setFormat('pdf')}
              className={`rounded-lg border p-3 text-left transition-colors ${
                format === 'pdf'
                  ? 'border-sky-500 bg-sky-50 text-sky-900 dark:bg-sky-500/15 dark:text-sky-100'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-400 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <FileText className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <span>Layered PDF</span>
              </div>
              <p className="mt-1 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                ไฟล์พร้อมพิมพ์แยกเลเยอร์ด้วย PDF OCG ขนาดมิลลิเมตรเป๊ะ
              </p>
            </button>

            <button
              type="button"
              onClick={() => setFormat('svg')}
              className={`rounded-lg border p-3 text-left transition-colors ${
                format === 'svg'
                  ? 'border-sky-500 bg-sky-50 text-sky-900 dark:bg-sky-500/15 dark:text-sky-100'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-400 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <FileCode2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <span>Layered SVG</span>
              </div>
              <p className="mt-1 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                ไฟล์เวกเตอร์ 1:1 mm เปิดแก้ไขต่อใน Illustrator / Inkscape ได้ทันที
              </p>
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
                onChange={(e) => setFilename(e.target.value)}
                className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <Badge variant="muted" className="font-mono text-xs">
                .{format}
              </Badge>
            </div>
          </label>

          {/* Layer Prepress Summary */}
          <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/75">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-800 dark:text-slate-200">
              <Layers className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span>สรุปเลเยอร์ที่จะส่งออก ({layers.length} เลเยอร์)</span>
            </div>
            <div className="max-h-48 divide-y divide-slate-200 overflow-y-auto dark:divide-slate-800/80">
              {layers.map((layer) => {
                const isPrintable = layer.printable ?? true;
                return (
                  <div
                    key={layer.id}
                    className="flex items-center justify-between py-1.5 text-[11px]"
                  >
                    <div className="flex items-center gap-2">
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
                      {!isPrintable ? (
                        <span className="text-rose-500">NO PRINT</span>
                      ) : (
                        <span
                          className={
                            layer.visible
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-400 dark:text-slate-600'
                          }
                        >
                          {layer.visible ? 'ON' : 'OFF'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <Button type="button" variant="outline" onClick={onClose} disabled={isExporting}>
            ยกเลิก
          </Button>
          <Button type="submit" disabled={isExporting}>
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
