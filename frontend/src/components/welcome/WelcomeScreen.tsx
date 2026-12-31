'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  FolderOpen,
  Layers,
  LayoutTemplate,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { getApiBaseUrl } from '@/services/prepressApi';
import type { CreateProjectOptions } from '@/store/useProjectStore';
import { useProjectStore } from '@/store/useProjectStore';
import type { PrepressProjectSummary } from '@/types/prepress';
import { formatFileSizeBytes } from '@/utils/units';

type WelcomeSection = 'get-started' | 'templates';

interface PrepressTemplate extends Omit<CreateProjectOptions, 'name'> {
  id: string;
  title: string;
  description: string;
  accentClass: string;
  defaultName: string;
}

const PREPRESS_TEMPLATES: PrepressTemplate[] = [
  {
    id: 'tpl_keychain_a0',
    defaultName: 'Keychain-A0',
    title: 'Acrylic Keychain Sheet (A0)',
    description: 'แผ่นใหญ่ A0 สำหรับปั๊มซ้ำพวงกุญแจอะคริลิกใส พร้อมมาร์ก 6 มม. 4 มุม',
    accentClass: 'from-sky-500/20 to-indigo-500/10 border-sky-500/30',
    preset: 'A0',
    widthMm: 841,
    heightMm: 1189,
    displayUnit: 'mm',
    resolutionDpi: 300,
    colorMode: 'CMYK',
    autoMarkEnabled: true,
    productType: 'Keychain',
    material: 'Clear Acrylic',
    materialThicknessMm: 3,
  },
  {
    id: 'tpl_sticker_a4',
    defaultName: 'Sticker-A4',
    title: 'Die-Cut Sticker Sheet (A4)',
    description: 'แผ่นสติกเกอร์ A4 มาตรฐาน เหมาะกับ Kiss-Cut และ Die-Cut ไดคัทส่งลูกค้า',
    accentClass: 'from-fuchsia-500/20 to-pink-500/10 border-fuchsia-500/30',
    preset: 'A4',
    widthMm: 210,
    heightMm: 297,
    displayUnit: 'mm',
    resolutionDpi: 300,
    colorMode: 'CMYK',
    autoMarkEnabled: true,
    productType: 'Sticker',
    material: 'PP Matte Sticker',
    materialThicknessMm: 0.2,
  },
  {
    id: 'tpl_standee_a3',
    defaultName: 'Standee-A3',
    title: 'Acrylic Standee Layout (A3)',
    description: 'ขนาด A3 สำหรับวางตัวละครและฐานสแตนดี้ พร้อมหมึกขาวรองพื้น Choke -0.2 mm',
    accentClass: 'from-emerald-500/20 to-teal-500/10 border-emerald-500/30',
    preset: 'A3',
    widthMm: 297,
    heightMm: 420,
    displayUnit: 'mm',
    resolutionDpi: 300,
    colorMode: 'CMYK',
    autoMarkEnabled: true,
    productType: 'Standee',
    material: 'Clear Acrylic',
    materialThicknessMm: 5,
  },
  {
    id: 'tpl_tag_a5',
    defaultName: 'Card-A5',
    title: 'Postcard / Backing Card (A5)',
    description: 'การ์ดรองหลังแพ็กเกจหรือโปสการ์ดขนาด A5 พกพาง่าย ตัดขอบแม่นยำ',
    accentClass: 'from-amber-500/20 to-orange-500/10 border-amber-500/30',
    preset: 'A5',
    widthMm: 148,
    heightMm: 210,
    displayUnit: 'mm',
    resolutionDpi: 300,
    colorMode: 'CMYK',
    autoMarkEnabled: true,
    productType: 'Custom',
    material: 'Art Card 300gsm',
    materialThicknessMm: 0.4,
  },
  {
    id: 'tpl_custom_banner',
    defaultName: 'Wide-Sheet-Custom',
    title: 'Custom Wide Sheet (1091 × 790 mm)',
    description: 'ไซส์แนวนอนยอดนิยมสำหรับเครื่องพิมพ์ UV/Plotter หน้ากว้าง',
    accentClass: 'from-violet-500/20 to-purple-500/10 border-violet-500/30',
    preset: 'Custom',
    widthMm: 1091,
    heightMm: 790,
    displayUnit: 'mm',
    resolutionDpi: 300,
    colorMode: 'CMYK',
    autoMarkEnabled: true,
    productType: 'Custom',
    material: 'PVC Vinyl',
    materialThicknessMm: 2,
  },
];

function formatRelativeTimeThai(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return 'เมื่อสักครู่';
  if (diffMin < 60) return `${diffMin} นาทีที่แล้ว`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} ชั่วโมงที่แล้ว`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay} วันที่แล้ว`;
  return new Date(iso).toLocaleDateString('th-TH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

interface WelcomeScreenProps {
  onOpenNewDocument: () => void;
  onCreateFromTemplate: (options: CreateProjectOptions) => void;
  onImportProjectFile: (file: File) => void;
  onNotify: (message: string, tone: 'info' | 'error') => void;
}

export function WelcomeScreen({
  onOpenNewDocument,
  onCreateFromTemplate,
  onImportProjectFile,
  onNotify,
}: WelcomeScreenProps) {
  const [section, setSection] = useState<WelcomeSection>('get-started');
  const [searchQuery, setSearchQuery] = useState('');
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PrepressProjectSummary | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const recentProjects = useProjectStore((s) => s.recentProjects);
  const isHydrated = useProjectStore((s) => s.isHydrated);
  const openProjectById = useProjectStore((s) => s.openProjectById);
  const deleteProject = useProjectStore((s) => s.deleteProject);

  // Lightweight backend readiness probe
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2500);
    fetch(`${getApiBaseUrl()}/api/v1/health`, { signal: controller.signal })
      .then((res) => setApiOnline(res.ok))
      .catch(() => setApiOnline(false))
      .finally(() => window.clearTimeout(timer));
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, []);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return recentProjects;
    return recentProjects.filter(
      (proj) =>
        proj.name.toLowerCase().includes(q) ||
        proj.paper.preset.toLowerCase().includes(q)
    );
  }, [recentProjects, searchQuery]);

  useEffect(() => {
    if (!pendingDelete) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDeleting) {
        setPendingDelete(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pendingDelete, isDeleting]);

  const handleRequestDelete = (e: React.MouseEvent, project: PrepressProjectSummary) => {
    e.stopPropagation();
    setPendingDelete(project);
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete || isDeleting) return;
    setIsDeleting(true);
    try {
      const target = pendingDelete;
      await deleteProject(target.id);
      setPendingDelete(null);
      onNotify(`ลบเอกสาร "${target.name}" ออกจากเครื่องเรียบร้อยแล้ว`, 'info');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'ไม่สามารถลบเอกสารได้',
        'error'
      );
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="flex h-full w-full overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Hidden file picker for Open Document (.prepress.json) */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.prepress.json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onImportProjectFile(file);
          e.target.value = '';
        }}
      />

      {/* Left Rail (CorelDRAW-style sidebar) */}
      <aside className="flex w-60 shrink-0 flex-col justify-between border-r border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/90">
        <div className="space-y-6">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-600 text-xs font-bold text-white shadow">
                SP
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Smart Prepress</h2>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">Print &amp; Cut Studio</p>
              </div>
            </div>
          </div>

          <nav className="space-y-1" aria-label="เมนูหน้าเริ่มต้น">
            <button
              type="button"
              onClick={() => setSection('get-started')}
              className={cn(
                'flex w-full items-center gap-2.5 rounded-lg border-l-2 px-3 py-2 text-left text-xs font-medium transition-colors',
                section === 'get-started'
                  ? 'border-sky-500 bg-sky-50 text-sky-700 dark:border-sky-400 dark:bg-sky-500/10 dark:text-sky-200'
                  : 'border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
              )}
            >
              <Sparkles className="h-4 w-4" />
              <span>Get Started</span>
            </button>

            <button
              type="button"
              onClick={() => setSection('templates')}
              className={cn(
                'flex w-full items-center gap-2.5 rounded-lg border-l-2 px-3 py-2 text-left text-xs font-medium transition-colors',
                section === 'templates'
                  ? 'border-sky-500 bg-sky-50 text-sky-700 dark:border-sky-400 dark:bg-sky-500/10 dark:text-sky-200'
                  : 'border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
              )}
            >
              <LayoutTemplate className="h-4 w-4" />
              <span>Templates</span>
            </button>
          </nav>
        </div>

        {/* Status Card */}
        <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] dark:border-slate-800 dark:bg-slate-950/70">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span>เอกสารในเครื่อง</span>
            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
              {recentProjects.length} ไฟล์
            </span>
          </div>
          <div className="flex items-center justify-between border-t border-slate-200 pt-2 dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400">Backend API</span>
            {apiOnline === null ? (
              <Badge variant="muted">Checking...</Badge>
            ) : apiOnline ? (
              <Badge className="gap-1 border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                <Wifi className="h-3 w-3" /> Online
              </Badge>
            ) : (
              <Badge className="gap-1 border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200">
                <WifiOff className="h-3 w-3" /> Offline
              </Badge>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {section === 'get-started' ? (
          <>
            {/* Header & Search */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-8 py-5 dark:border-slate-800/80">
              <div>
                <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  ยินดีต้อนรับสู่ Smart Prepress Studio
                </h1>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  สร้างเอกสารใหม่ หรือคลิกเปิดงานเก่าที่เคยทำไว้ได้ทันที
                </p>
              </div>
              <div className="relative w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ค้นหาเอกสารเก่า..."
                  className="w-full rounded-md border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
              </div>
            </div>

            {/* Thumbnail Grid */}
            <div className="flex-1 overflow-y-auto px-8 py-6">
              <div className="grid grid-cols-2 gap-5 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {/* First Card: New Document... */}
                <button
                  type="button"
                  onClick={onOpenNewDocument}
                  className="group flex flex-col items-center text-center focus:outline-none"
                >
                  <div className="flex aspect-[4/3] w-full items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-white transition-all group-hover:border-sky-500 group-hover:bg-sky-50 group-hover:shadow-md dark:border-slate-700 dark:bg-slate-900/70 dark:group-hover:border-sky-400 dark:group-hover:bg-sky-500/10">
                    <Plus className="h-12 w-12 text-emerald-600 transition-transform group-hover:scale-110 dark:text-emerald-400" />
                  </div>
                  <span className="mt-2.5 text-xs font-semibold text-slate-800 group-hover:text-sky-700 dark:text-slate-100 dark:group-hover:text-sky-300">
                    New Document...
                  </span>
                  <span className="mt-0.5 text-[10px] text-slate-500">
                    กำหนดขนาด หน่วย &amp; DPI
                  </span>
                </button>

                {/* Recent Project Cards */}
                {filteredProjects.map((project) => (
                  <div
                    key={project.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => void openProjectById(project.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        void openProjectById(project.id);
                      }
                    }}
                    className="group relative flex cursor-pointer flex-col items-center text-center focus:outline-none"
                  >
                    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition-all group-hover:border-sky-400 group-hover:shadow-md dark:border-slate-800 dark:bg-slate-900 dark:group-hover:border-sky-500/70">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={project.thumbnailDataUrl}
                        alt={project.name}
                        className="h-full w-full object-contain"
                      />
                      <Badge
                        variant="default"
                        className="absolute bottom-2 left-2 font-mono text-[9px] shadow"
                      >
                        {project.paper.preset}
                      </Badge>
                      <button
                        type="button"
                        onClick={(e) => handleRequestDelete(e, project)}
                        title={`ลบ ${project.name}`}
                        aria-label={`ลบเอกสาร ${project.name}`}
                        className="absolute right-2 top-2 rounded-md border border-slate-300 bg-white/95 p-1 text-slate-500 opacity-0 transition-opacity hover:border-rose-300 hover:text-rose-600 group-hover:opacity-100 dark:border-slate-700 dark:bg-slate-950/90 dark:text-slate-400 dark:hover:border-rose-500/50 dark:hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <span className="mt-2.5 w-full truncate text-xs font-medium text-slate-800 group-hover:text-sky-700 dark:text-slate-100 dark:group-hover:text-sky-300">
                      {project.name}
                    </span>
                    <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-slate-500">
                      <span>{formatFileSizeBytes(project.approxSizeBytes)}</span>
                      <span>·</span>
                      <span>
                        {project.paper.widthMm}×{project.paper.heightMm}mm
                      </span>
                    </div>
                    <span className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-slate-500">
                      <Clock className="h-2.5 w-2.5" />
                      {formatRelativeTimeThai(project.updatedAt)} · {project.artworkCount} รูป
                    </span>
                  </div>
                ))}
              </div>

              {isHydrated && filteredProjects.length === 0 && (
                <div className="mt-8 rounded-xl border border-dashed border-slate-300 bg-white px-6 py-8 text-center dark:border-slate-800 dark:bg-slate-900/40">
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    {searchQuery.trim()
                      ? `ไม่พบเอกสารที่ตรงกับ "${searchQuery}"`
                      : 'ยังไม่มีเอกสารล่าสุดในเครื่อง'}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    กด &ldquo;New Document...&rdquo; เพื่อเริ่มสร้างเอกสารใหม่ หรือเลือกจาก &ldquo;Templates&rdquo; ด้านซ้ายได้เลยครับ
                  </p>
                </div>
              )}
            </div>

            {/* Bottom Action Bar (matching CorelDRAW Welcome Screen) */}
            <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 bg-white px-8 py-4 dark:border-slate-800 dark:bg-slate-900/70">
              <Button
                variant="secondary"
                size="md"
                onClick={() => fileInputRef.current?.click()}
              >
                <FolderOpen className="h-3.5 w-3.5 text-sky-600 dark:text-sky-300" />
                <span>Open Document...</span>
              </Button>
              <Button
                variant="outline"
                size="md"
                onClick={() => setSection('templates')}
              >
                <LayoutTemplate className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>New from Template...</span>
              </Button>
              <span className="ml-auto hidden text-[10px] text-slate-500 sm:inline">
                เอกสารล่าสุดจะถูกบันทึกอัตโนมัติในเบราว์เซอร์ (IndexedDB) และส่งออกเป็น .prepress.json ได้
              </span>
            </div>
          </>
        ) : (
          <div className="flex-1 overflow-y-auto px-8 py-6">
            <div className="mb-5">
              <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Templates พร้อมใช้งาน
              </h1>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                คลิกที่เทมเพลตเพื่อสร้างหน้ากระดาษพร้อมตั้งค่า Auto Mark 6 มม. 4 มุม และ 6 เลเยอร์มาตรฐานทันที
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {PREPRESS_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() =>
                    onCreateFromTemplate({
                      name: tpl.defaultName,
                      preset: tpl.preset,
                      widthMm: tpl.widthMm,
                      heightMm: tpl.heightMm,
                      displayUnit: tpl.displayUnit,
                      resolutionDpi: tpl.resolutionDpi,
                      colorMode: tpl.colorMode,
                      autoMarkEnabled: tpl.autoMarkEnabled,
                      productType: tpl.productType,
                      material: tpl.material,
                      materialThicknessMm: tpl.materialThicknessMm,
                    })
                  }
                  className={cn(
                    'flex flex-col items-start rounded-xl border bg-gradient-to-br p-4 text-left transition-transform hover:-translate-y-0.5 hover:shadow-lg',
                    tpl.accentClass
                  )}
                >
                  <div className="flex w-full items-center justify-between">
                    <Badge variant="accent" className="font-mono">
                      {tpl.preset}
                    </Badge>
                    <span className="font-mono text-[10px] text-slate-600 dark:text-slate-300">
                      {tpl.colorMode} · {tpl.resolutionDpi} dpi
                    </span>
                  </div>
                  <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                    {tpl.title}
                  </h3>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300/90">
                    {tpl.description}
                  </p>
                  <div className="mt-4 flex w-full items-center justify-between border-t border-slate-900/10 pt-2.5 font-mono text-[10px] text-slate-600 dark:border-white/10 dark:text-slate-300">
                    <span>
                      {tpl.widthMm} × {tpl.heightMm} mm
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Layers className="h-3 w-3" /> 6 layers
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Delete Document Confirmation Modal */}
      {pendingDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-doc-modal-title"
          onClick={() => {
            if (!isDeleting) setPendingDelete(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm dark:bg-slate-950/75"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <div>
                  <h2
                    id="delete-doc-modal-title"
                    className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                  >
                    ยืนยันการลบเอกสาร
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    การดำเนินการนี้ไม่สามารถย้อนกลับได้
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setPendingDelete(null)}
                aria-label="ปิดหน้าต่าง"
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 p-4">
              <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                คุณต้องการลบเอกสาร{' '}
                <span className="font-semibold text-slate-950 dark:text-white">
                  &ldquo;{pendingDelete.name}&rdquo;
                </span>{' '}
                ใช่หรือไม่?
              </p>

              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
                <span className="truncate font-sans font-medium text-slate-800 dark:text-slate-100">
                  {pendingDelete.name}
                </span>
                <span className="ml-2 shrink-0 text-[10px] text-slate-500 dark:text-slate-400">
                  {pendingDelete.paper.preset} · {pendingDelete.paper.widthMm}×
                  {pendingDelete.paper.heightMm}mm · {formatFileSizeBytes(pendingDelete.approxSizeBytes)}
                </span>
              </div>

              <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-[11px] leading-relaxed text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-500" />
                <span>
                  คำเตือน: หากยืนยันการลบ ข้อมูลทั้งหมดของเอกสารนี้ (หน้ากระดาษ รูปภาพ รูปทรง ข้อความ เส้นไดคัท และเลเยอร์ทั้งหมด) จะหายไปอย่างถาวรและ<strong>ไม่สามารถกู้คืนได้</strong>
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
              <Button
                type="button"
                variant="outline"
                disabled={isDeleting}
                onClick={() => setPendingDelete(null)}
              >
                ยกเลิก
              </Button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-rose-600 px-3 text-xs font-medium text-white shadow-sm transition-colors hover:bg-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 disabled:pointer-events-none disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{isDeleting ? 'กำลังลบ...' : 'ยืนยันลบเอกสารถาวร'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
