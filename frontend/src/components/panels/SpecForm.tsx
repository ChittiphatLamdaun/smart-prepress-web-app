'use client';

import { ClipboardList, FileJson, FileText, Loader2, X } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useSpecStore } from '@/store/useSpecStore';
import type { PaperConfig, ProductType, SpecExportFormat } from '@/types/prepress';

const PRODUCT_TYPES: ProductType[] = ['Keychain', 'Standee', 'Sticker', 'Custom'];
const THICKNESS_PRESETS = [2, 3, 5];
const FINISH_OPTIONS = ['Gloss', 'Matte', 'Epoxy', 'Double-Sided'];

interface SpecFormProps {
  open: boolean;
  onClose: () => void;
  paper: PaperConfig;
  itemsPerSheet: number;
  exportingFormat: SpecExportFormat | null;
  onExportSpec: (format: SpecExportFormat) => void;
}

export function SpecForm({
  open,
  onClose,
  paper,
  itemsPerSheet,
  exportingFormat,
  onExportSpec,
}: SpecFormProps) {
  const jobName = useSpecStore((s) => s.jobName);
  const customerName = useSpecStore((s) => s.customerName);
  const productType = useSpecStore((s) => s.productType);
  const material = useSpecStore((s) => s.material);
  const materialThicknessMm = useSpecStore((s) => s.materialThicknessMm);
  const quantity = useSpecStore((s) => s.quantity);
  const finishType = useSpecStore((s) => s.finishType);
  const notes = useSpecStore((s) => s.notes);
  const updateSpec = useSpecStore((s) => s.updateSpec);

  if (!open) {
    return null;
  }

  const effectivePerSheet = Math.max(1, itemsPerSheet);
  const sheetsNeeded = Math.ceil(Math.max(1, quantity) / effectivePerSheet);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="spec-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm dark:bg-slate-950/75"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <div>
              <h2 id="spec-modal-title" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ใบสั่งผลิต (Production Spec Sheet)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                บันทึกสเปกวัสดุ ความหนา และจำนวนผลิตเพื่อส่งออก JSON / PDF
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={exportingFormat !== null}
            aria-label="ปิดหน้าต่าง"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[75vh] space-y-3.5 overflow-y-auto p-4">
          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="text-[11px] text-slate-600 dark:text-slate-400">ชื่องาน</span>
              <input
                type="text"
                value={jobName}
                onChange={(e) => updateSpec({ jobName: e.target.value })}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-600 dark:text-slate-400">ชื่อลูกค้า / แบรนด์</span>
              <input
                type="text"
                value={customerName}
                placeholder="ไม่บังคับ"
                onChange={(e) => updateSpec({ customerName: e.target.value })}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <span className="text-[11px] text-slate-600 dark:text-slate-400">ประเภทชิ้นงาน (Product Type)</span>
            <div className="grid grid-cols-4 gap-1.5">
              {PRODUCT_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => updateSpec({ productType: type })}
                  className={`rounded border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                    productType === type
                      ? 'border-sky-500 bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-100'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400 dark:hover:border-slate-700'
                  }`}
                >
                  {type}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="text-[11px] text-slate-600 dark:text-slate-400">วัสดุ (Material)</span>
              <input
                type="text"
                value={material}
                onChange={(e) => updateSpec({ material: e.target.value })}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-600 dark:text-slate-400">เคลือบผิว (Finish)</span>
              <select
                value={finishType}
                onChange={(e) => updateSpec({ finishType: e.target.value })}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {FINISH_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <span className="text-[11px] text-slate-600 dark:text-slate-400">ความหนาวัสดุ (mm)</span>
              <div className="flex items-center gap-1">
                {THICKNESS_PRESETS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => updateSpec({ materialThicknessMm: t })}
                    className={`rounded border px-2 py-1 font-mono text-[10px] transition-colors ${
                      materialThicknessMm === t
                        ? 'border-sky-500 bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-100'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400 dark:hover:border-slate-700'
                    }`}
                  >
                    {t}mm
                  </button>
                ))}
                <input
                  type="number"
                  min={0.1}
                  max={50}
                  step={0.5}
                  value={materialThicknessMm}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (Number.isFinite(val) && val > 0) {
                      updateSpec({ materialThicknessMm: val });
                    }
                  }}
                  className="w-16 rounded border border-slate-300 bg-white px-1.5 py-1 text-right font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <label className="space-y-1">
              <span className="text-[11px] text-slate-600 dark:text-slate-400">จำนวนสั่งผลิต (ชิ้น)</span>
              <input
                type="number"
                min={1}
                step={1}
                value={quantity}
                onChange={(e) => {
                  const val = Math.max(1, Math.round(Number(e.target.value) || 1));
                  updateSpec({ quantity: val });
                }}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </label>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] dark:border-slate-800 dark:bg-slate-950/75">
            <span className="text-slate-600 dark:text-slate-400">
              กระดาษ {paper.preset} ({paper.widthMm} × {paper.heightMm} mm) · วางได้{' '}
              <span className="font-mono text-slate-900 dark:text-slate-200">{effectivePerSheet}</span> ชิ้น/แผ่น
            </span>
            <Badge variant="accent" className="font-mono">
              ต้องใช้ {sheetsNeeded} แผ่น
            </Badge>
          </div>

          <label className="block space-y-1">
            <span className="text-[11px] text-slate-600 dark:text-slate-400">หมายเหตุการผลิต</span>
            <textarea
              rows={3}
              value={notes}
              placeholder="เช่น พิมพ์หมึกขาวรองพื้น Choke -0.2 mm พร้อมลอกฟิล์มกันรอย"
              onChange={(e) => updateSpec({ notes: e.target.value })}
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={exportingFormat !== null}
          >
            ปิด
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={exportingFormat !== null}
            onClick={() => onExportSpec('json')}
          >
            {exportingFormat === 'json' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileJson className="h-3.5 w-3.5 text-emerald-400" />
            )}
            <span>ส่งออก JSON</span>
          </Button>
          <Button
            type="button"
            disabled={exportingFormat !== null}
            onClick={() => onExportSpec('pdf')}
          >
            {exportingFormat === 'pdf' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileText className="h-3.5 w-3.5" />
            )}
            <span>ส่งออก PDF</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
