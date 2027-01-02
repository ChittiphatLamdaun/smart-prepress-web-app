'use client';

import {
  ArrowUpCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  WifiOff,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { UpdateCheckResponse } from '@/services/prepressApi';

interface UpdateModalProps {
  open: boolean;
  appVersion: string;
  updateInfo: UpdateCheckResponse | null;
  isChecking: boolean;
  isInstalling: boolean;
  onClose: () => void;
  onRecheck: () => void;
  onInstall: () => void;
}

export function UpdateModal({
  open,
  appVersion,
  updateInfo,
  isChecking,
  isInstalling,
  onClose,
  onRecheck,
  onInstall,
}: UpdateModalProps) {
  if (!open) return null;

  const hasUpdate = Boolean(updateInfo?.update_available);
  const isOfflineError = updateInfo !== null && !updateInfo.checked_online;
  const canAutoInstall =
    typeof window !== 'undefined' &&
    typeof window.pywebview?.api?.install_update === 'function' &&
    Boolean(updateInfo?.download_url);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="ตรวจสอบอัปเดตโปรแกรม"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <ArrowUpCircle className="h-5 w-5 text-sky-600 dark:text-sky-400" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ตรวจสอบอัปเดตโปรแกรม
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Smart Prepress Studio · v{updateInfo?.current_version ?? appVersion}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isInstalling}
            aria-label="ปิดหน้าต่าง"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 px-5 py-4">
          {isChecking ? (
            <div className="flex items-center gap-2.5 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-3 text-xs text-sky-800 dark:border-sky-800/70 dark:bg-sky-950/40 dark:text-sky-200">
              <Loader2 className="h-4 w-4 animate-spin shrink-0" />
              <span>กำลังเชื่อมต่อ GitHub Releases เพื่อตรวจสอบเวอร์ชันล่าสุด...</span>
            </div>
          ) : hasUpdate && updateInfo ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-3 dark:border-emerald-800/70 dark:bg-emerald-950/40">
                <div>
                  <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                    พบเวอร์ชันใหม่พร้อมอัปเดต!
                  </p>
                  <p className="mt-0.5 text-[11px] text-emerald-700 dark:text-emerald-300">
                    v{updateInfo.current_version} →{' '}
                    <span className="font-semibold">v{updateInfo.latest_version}</span>
                  </p>
                </div>
                <ArrowUpCircle className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
              </div>

              {updateInfo.release_notes && (
                <div>
                  <p className="mb-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    รายละเอียดการอัปเดต
                  </p>
                  <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 font-sans text-[11px] leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                    {updateInfo.release_notes}
                  </pre>
                </div>
              )}

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                ข้อมูลโปรเจกต์ที่บันทึกไว้และโมเดล AI ในเครื่องจะยังคงอยู่ครบ ไม่ถูกลบระหว่างอัปเดต
              </p>
            </div>
          ) : isOfflineError && updateInfo ? (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-medium">{updateInfo.message}</p>
                <p className="mt-0.5 text-[11px] opacity-80">
                  คุณยังสามารถใช้งานโปรแกรมแบบออฟไลน์ได้ตามปกติ
                </p>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div>
                <p className="font-medium">
                  {updateInfo?.message ?? `คุณกำลังใช้งานเวอร์ชันล่าสุดแล้ว (v${appVersion})`}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  อัปเดตผ่าน GitHub Releases อัตโนมัติเมื่อมีการปล่อยเวอร์ชันใหม่
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 rounded-b-xl dark:border-slate-800 dark:bg-slate-900/60">
          <Button
            size="sm"
            variant="ghost"
            disabled={isChecking || isInstalling}
            onClick={onRecheck}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isChecking ? 'animate-spin' : ''}`} />
            <span>ตรวจสอบอีกครั้ง</span>
          </Button>

          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" disabled={isInstalling} onClick={onClose}>
              ปิด
            </Button>
            {hasUpdate && (
              <Button size="sm" variant="default" disabled={isInstalling} onClick={onInstall}>
                {isInstalling ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>กำลังดาวน์โหลด...</span>
                  </>
                ) : canAutoInstall ? (
                  <>
                    <ArrowUpCircle className="h-3.5 w-3.5" />
                    <span>ดาวน์โหลดและอัปเดตทันที</span>
                  </>
                ) : (
                  <>
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>เปิดหน้าดาวน์โหลด</span>
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
