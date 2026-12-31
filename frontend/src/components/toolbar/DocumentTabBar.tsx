'use client';

import { CheckCircle2, FileDown, Home, Plus, Save, X } from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { useProjectStore } from '@/store/useProjectStore';

interface DocumentTabBarProps {
  onOpenNewDocument: () => void;
  onSaveProject: () => void;
  onSaveProjectFile: () => void;
}

export function DocumentTabBar({
  onOpenNewDocument,
  onSaveProject,
  onSaveProjectFile,
}: DocumentTabBarProps) {
  const activeView = useProjectStore((s) => s.activeView);
  const activeProjectId = useProjectStore((s) => s.activeProjectId);
  const openTabs = useProjectStore((s) => s.openTabs);
  const lastSavedAt = useProjectStore((s) => s.lastSavedAt);

  const setActiveView = useProjectStore((s) => s.setActiveView);
  const openProjectById = useProjectStore((s) => s.openProjectById);
  const closeProjectTab = useProjectStore((s) => s.closeProjectTab);

  const activeTab = openTabs.find((tab) => tab.id === activeProjectId);
  const formattedTime = lastSavedAt
    ? new Date(lastSavedAt).toLocaleTimeString('th-TH', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  return (
    <div className="flex h-9 shrink-0 items-center justify-between border-b border-slate-200 bg-slate-100 px-2 dark:border-slate-800 dark:bg-slate-950">
      <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
        {/* Pinned Welcome Screen tab */}
        <button
          type="button"
          onClick={() => setActiveView('welcome')}
          className={cn(
            'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-t-md border border-b-0 px-2.5 text-[11px] font-medium transition-colors',
            activeView === 'welcome'
              ? 'border-slate-300 bg-white text-sky-700 dark:border-slate-700 dark:bg-slate-900 dark:text-sky-300'
              : 'border-transparent bg-transparent text-slate-600 hover:bg-white/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-900/60 dark:hover:text-slate-200'
          )}
        >
          <Home className="h-3.5 w-3.5" />
          <span>Welcome Screen</span>
        </button>

        {/* Open Document Tabs */}
        {openTabs.map((tab) => {
          const isActive = activeView === 'editor' && activeProjectId === tab.id;
          return (
            <div
              key={tab.id}
              onClick={() => void openProjectById(tab.id)}
              role="tab"
              aria-selected={isActive}
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  void openProjectById(tab.id);
                }
              }}
              className={cn(
                'group inline-flex h-7 max-w-[210px] shrink-0 cursor-pointer items-center gap-1.5 rounded-t-md border border-b-0 px-2.5 text-[11px] transition-colors',
                isActive
                  ? 'border-slate-300 bg-white text-slate-900 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
                  : 'border-transparent bg-transparent text-slate-600 hover:bg-white/70 hover:text-slate-900 dark:bg-slate-950/60 dark:text-slate-400 dark:hover:bg-slate-900/60 dark:hover:text-slate-200'
              )}
            >
              <span className="truncate font-medium">
                {tab.name}
                {tab.isDirty ? ' •' : ''}
              </span>
              <span className="shrink-0 rounded bg-slate-200/80 px-1 py-0.5 font-mono text-[9px] text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                {tab.preset}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void closeProjectTab(tab.id);
                }}
                aria-label={`ปิดแท็บ ${tab.name}`}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-800 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}

        {/* New Document (+) button */}
        <button
          type="button"
          onClick={onOpenNewDocument}
          title="สร้างเอกสารใหม่ (New Document)"
          aria-label="สร้างเอกสารใหม่"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-white hover:text-sky-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-sky-300"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>

      {/* Right side: Quick Save actions when editing a document */}
      {activeView === 'editor' && activeProjectId && (
        <div className="ml-2 flex shrink-0 items-center gap-2">
          {formattedTime && !activeTab?.isDirty && (
            <span className="hidden items-center gap-1 text-[10px] text-emerald-600 dark:text-emerald-400/90 md:inline-flex">
              <CheckCircle2 className="h-3 w-3" />
              บันทึกแล้ว {formattedTime}
            </span>
          )}
          <button
            type="button"
            onClick={onSaveProject}
            title="บันทึกเอกสารนี้ลงเครื่อง (Ctrl+S)"
            className="inline-flex h-6 items-center gap-1 rounded border border-slate-300 bg-white px-2 text-[10px] font-medium text-slate-700 transition-colors hover:border-sky-400 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-sky-500/60 dark:hover:text-sky-200"
          >
            <Save className="h-3 w-3" />
            <span className="hidden sm:inline">บันทึก</span>
          </button>
          <button
            type="button"
            onClick={onSaveProjectFile}
            title="ดาวน์โหลดไฟล์โปรเจกต์ (.prepress.json)"
            className="inline-flex h-6 items-center gap-1 rounded border border-slate-300 bg-white px-2 text-[10px] font-medium text-slate-600 transition-colors hover:border-slate-400 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:text-white"
          >
            <FileDown className="h-3 w-3" />
            <span className="hidden lg:inline">.prepress.json</span>
          </button>
        </div>
      )}
    </div>
  );
}
