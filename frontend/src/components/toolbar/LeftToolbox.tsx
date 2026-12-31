'use client';

import {
  Circle,
  Crop,
  Hand,
  Hexagon,
  Minus,
  MousePointer2,
  Search,
  Square,
  Type,
} from 'lucide-react';
import { useCanvasStore } from '@/store/useCanvasStore';
import type { ToolMode } from '@/types/prepress';
import { cn } from '@/components/ui/cn';

interface ToolDef {
  id: ToolMode;
  label: string;
  shortcut: string;
  icon: typeof MousePointer2;
  dividerAfter?: boolean;
}

const TOOL_ITEMS: ToolDef[] = [
  { id: 'select', label: 'เลือก / ย้ายวัตถุ', shortcut: 'V', icon: MousePointer2 },
  { id: 'pan', label: 'เลื่อนกระดาษ', shortcut: 'H', icon: Hand },
  { id: 'zoom', label: 'ซูมเข้า / ออก (Alt)', shortcut: 'Z', icon: Search, dividerAfter: true },
  { id: 'crop', label: 'ครอบตัดภาพ (Crop)', shortcut: 'C', icon: Crop, dividerAfter: true },
  { id: 'rect', label: 'สี่เหลี่ยม', shortcut: 'R', icon: Square },
  { id: 'ellipse', label: 'วงกลม / วงรี', shortcut: 'E', icon: Circle },
  { id: 'polygon', label: 'หลายเหลี่ยม', shortcut: 'P', icon: Hexagon },
  { id: 'line', label: 'เส้นตรง', shortcut: 'L', icon: Minus, dividerAfter: true },
  { id: 'text', label: 'ข้อความ (Text)', shortcut: 'T', icon: Type },
];

export function LeftToolbox() {
  const toolMode = useCanvasStore((s) => s.toolMode);
  const setToolMode = useCanvasStore((s) => s.setToolMode);

  return (
    <aside
      aria-label="แถบเครื่องมือ"
      className="flex w-11 shrink-0 flex-col items-center gap-0.5 border-r border-slate-200 bg-white py-2 dark:border-slate-800 dark:bg-slate-900"
    >
      {TOOL_ITEMS.map((tool) => {
        const Icon = tool.icon;
        const active = toolMode === tool.id;
        return (
          <div key={tool.id} className="flex w-full flex-col items-center">
            <button
              type="button"
              onClick={() => setToolMode(tool.id)}
              title={`${tool.label} (${tool.shortcut})`}
              aria-label={`${tool.label} (${tool.shortcut})`}
              aria-pressed={active}
              className={cn(
                'flex h-8 w-8 items-center justify-center rounded-md border transition-colors',
                active
                  ? 'border-sky-500/70 bg-sky-100 text-sky-700 shadow-sm dark:border-sky-500/60 dark:bg-sky-500/20 dark:text-sky-300'
                  : 'border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              )}
            >
              <Icon className="h-4 w-4" strokeWidth={active ? 2.2 : 1.75} />
            </button>
            {tool.dividerAfter && (
              <div className="my-1.5 h-px w-6 bg-slate-200 dark:bg-slate-700/80" />
            )}
          </div>
        );
      })}
    </aside>
  );
}
