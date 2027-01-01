'use client';

import { useRef } from 'react';
import {
  ArrowUpCircle,
  ClipboardList,
  Crosshair,
  Download,
  Moon,
  Redo2,
  Sun,
  Undo2,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useCanvasStore } from '@/store/useCanvasStore';
import { useThemeStore } from '@/store/useThemeStore';

interface TopToolbarProps {
  isEditorActive: boolean;
  isOnline?: boolean;
  aiBgModelReady?: boolean | null;
  appVersion?: string;
  updateAvailableVersion?: string | null;
  onCheckUpdate?: () => void;
  onUploadFiles: (files: FileList | null) => void;
  onOpenExport: () => void;
  onOpenSpec: () => void;
}

export function TopToolbar({
  isEditorActive,
  isOnline = true,
  aiBgModelReady = null,
  appVersion = '1.1.0',
  updateAvailableVersion = null,
  onCheckUpdate,
  onUploadFiles,
  onOpenExport,
  onOpenSpec,
}: TopToolbarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const paper = useCanvasStore((s) => s.paper);
  const autoMark = useCanvasStore((s) => s.autoMark);
  const canUndo = useCanvasStore((s) => s.past.length > 0);
  const canRedo = useCanvasStore((s) => s.future.length > 0);

  const toggleAutoMark = useCanvasStore((s) => s.toggleAutoMark);
  const undo = useCanvasStore((s) => s.undo);
  const redo = useCanvasStore((s) => s.redo);

  const theme = useThemeStore((s) => s.theme);
  const toggleTheme = useThemeStore((s) => s.toggleTheme);

  const editorDisabled = !isEditorActive;

  return (
    <header className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-3 dark:border-slate-800 dark:bg-slate-900">
      {/* Left: Brand */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-sky-600 text-xs font-bold text-white shadow-sm">
            SP
          </div>
          <div className="leading-tight">
            <h1 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Smart Prepress
            </h1>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              {isEditorActive
                ? `${paper.colorMode ?? 'CMYK'} · ${paper.resolutionDpi ?? 300} dpi`
                : 'Welcome Screen'}
            </p>
          </div>
        </div>
      </div>

      {/* Center: Upload, Auto Mark 6mm, Undo/Redo */}
      <div className="flex items-center gap-1.5">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg"
          multiple
          className="hidden"
          onChange={(e) => {
            onUploadFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <Button
          size="sm"
          disabled={editorDisabled}
          variant="secondary"
          onClick={() => fileInputRef.current?.click()}
          title="อัปโหลดไฟล์ PNG / JPEG เข้าเลเยอร์ print_artwork"
        >
          <Upload className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">อัปโหลด</span>
        </Button>

        <div className="mx-0.5 h-5 w-px bg-slate-200 dark:bg-slate-800" />

        <Button
          size="sm"
          disabled={editorDisabled}
          variant={autoMark.enabled && isEditorActive ? 'default' : 'outline'}
          onClick={toggleAutoMark}
          title="เปิด/ปิดจุดมาร์ก 4 มุมอัตโนมัติ"
        >
          <Crosshair className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Mark {autoMark.diameterMm}mm</span>
        </Button>

        <div className="mx-0.5 h-5 w-px bg-slate-200 dark:bg-slate-800" />

        <Button
          size="icon"
          variant="ghost"
          disabled={editorDisabled || !canUndo}
          onClick={undo}
          title="ย้อนกลับ (Undo)"
          aria-label="Undo"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          disabled={editorDisabled || !canRedo}
          onClick={redo}
          title="ทำซ้ำ (Redo)"
          aria-label="Redo"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </Button>
      </div>

      {/* Right: Connection Status, Theme toggle, Spec & Export */}
      <div className="flex items-center gap-1">
        <div
          title={
            isOnline
              ? aiBgModelReady === false
                ? 'ออนไลน์ — ฟีเจอร์ทั้งหมดใช้งานได้เต็มรูปแบบ (กด Remove BG ครั้งแรกจะโหลดโมเดล AI เก็บไว้ใช้แบบออฟไลน์ได้)'
                : 'ออนไลน์ — พร้อมใช้งานทุกฟีเจอร์ (รวม AI Remove BG ในเครื่อง)'
              : aiBgModelReady
                ? 'ออฟไลน์ — ฟีเจอร์ทั้งหมดยังใช้งานได้ครบในเครื่อง (มีโมเดล AI Remove BG แคชไว้แล้ว)'
                : 'ออฟไลน์ — ไดคัท/Trace/Shaping/Export ใช้งานได้ครบ 100% (Remove BG จะใช้โหมด OpenCV แทนชั่วคราวจนกว่าจะออนไลน์เพื่อโหลดโมเดล AI ครั้งแรก)'
          }
          className={`hidden items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium md:inline-flex ${
            isOnline
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300'
              : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-300'
          }`}
        >
          {isOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
          <span>{isOnline ? 'ออนไลน์' : 'ออฟไลน์'}</span>
        </div>

        {onCheckUpdate && (
          <button
            type="button"
            onClick={onCheckUpdate}
            title={
              updateAvailableVersion
                ? `พบเวอร์ชันใหม่ v${updateAvailableVersion} คลิกเพื่ออัปเดต`
                : `เวอร์ชันปัจจุบัน v${appVersion} — คลิกเพื่อตรวจสอบอัปเดต`
            }
            className={`hidden items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors md:inline-flex ${
              updateAvailableVersion
                ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
            }`}
          >
            {updateAvailableVersion && <ArrowUpCircle className="h-3 w-3" />}
            <span>
              {updateAvailableVersion ? `อัปเดต v${updateAvailableVersion}` : `v${appVersion}`}
            </span>
          </button>
        )}

        <Button
          size="icon"
          variant="ghost"
          onClick={toggleTheme}
          title={theme === 'light' ? 'สลับเป็นโหมดมืด (Dark Mode)' : 'สลับเป็นโหมดสว่าง (Light Mode)'}
          aria-label={theme === 'light' ? 'สลับเป็นโหมดมืด' : 'สลับเป็นโหมดสว่าง'}
        >
          {theme === 'light' ? (
            <Moon className="h-3.5 w-3.5 text-slate-600" />
          ) : (
            <Sun className="h-3.5 w-3.5 text-amber-400" />
          )}
        </Button>

        <div className="mx-0.5 h-5 w-px bg-slate-200 dark:bg-slate-800" />

        <Button
          size="sm"
          variant="outline"
          disabled={editorDisabled}
          onClick={onOpenSpec}
          title="ใบสั่งผลิต (Production Spec Sheet)"
        >
          <ClipboardList className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          <span className="hidden lg:inline">Spec</span>
        </Button>
        <Button
          size="sm"
          variant="default"
          disabled={editorDisabled}
          onClick={onOpenExport}
          title="ส่งออกไฟล์ Prepress แยกเลเยอร์ (PDF / SVG)"
        >
          <Download className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Export</span>
        </Button>
      </div>
    </header>
  );
}
