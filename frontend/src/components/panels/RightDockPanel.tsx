'use client';

import { useState } from 'react';
import { Columns2, Layers, Sliders } from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { useCanvasStore } from '@/store/useCanvasStore';
import type { BooleanShapeOp, DieCutMode, ImagePipelineAction } from '@/types/prepress';
import { LayerPanel } from './LayerPanel';
import { PropertiesPanel } from './PropertiesPanel';

type RightDockMode = 'properties' | 'layers' | 'split';

const COLOR_SWATCHES = [
  'transparent',
  '#000000',
  '#334155',
  '#64748B',
  '#94A3B8',
  '#E2E8F0',
  '#FFFFFF',
  '#EF4444',
  '#F97316',
  '#F59E0B',
  '#FACC15',
  '#84CC16',
  '#22C55E',
  '#10B981',
  '#06B6D4',
  '#0EA5E9',
  '#3B82F6',
  '#6366F1',
  '#8B5CF6',
  '#A855F7',
  '#EC4899',
  '#FF00FF',
  '#00FFFF',
  '#00FF00',
];

interface RightDockPanelProps {
  onOpenNewSheet: () => void;
  onRemoveBg: () => void;
  onOpenBgRefine: () => void;
  onAutoTrace: (initialMode?: DieCutMode) => void;
  onOpenTrace: () => void;
  onOpenDuplicate: () => void;
  onBooleanShapes?: (op: BooleanShapeOp) => void;
  shapingOp?: BooleanShapeOp | null;
  processingByArtworkId: Record<string, ImagePipelineAction>;
  onCancelArtworkTask?: (artworkId: string) => void;
  onNotifyColor?: (msg: string) => void;
}

export function RightDockPanel({
  onOpenNewSheet,
  onRemoveBg,
  onOpenBgRefine,
  onAutoTrace,
  onOpenTrace,
  onOpenDuplicate,
  onBooleanShapes,
  shapingOp = null,
  processingByArtworkId,
  onCancelArtworkTask,
  onNotifyColor,
}: RightDockPanelProps) {
  // Default to Properties Only per user preference
  const [dockMode, setDockMode] = useState<RightDockMode>('properties');
  const applyFillColorToSelected = useCanvasStore((s) => s.applyFillColorToSelected);
  const applyStrokeColorToSelected = useCanvasStore((s) => s.applyStrokeColorToSelected);

  return (
    <aside className="flex h-full shrink-0 border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      {/* Main Dock Content */}
      <div className="flex h-full w-72 flex-col overflow-hidden lg:w-80">
        {(dockMode === 'split' || dockMode === 'layers') && (
          <div
            className={cn(
              'min-h-0 overflow-hidden',
              dockMode === 'split'
                ? 'h-[45%] border-b-2 border-slate-200 dark:border-slate-800'
                : 'flex-1'
            )}
          >
            <LayerPanel />
          </div>
        )}

        {(dockMode === 'split' || dockMode === 'properties') && (
          <div className="min-h-0 flex-1 overflow-hidden">
            <PropertiesPanel
              onOpenNewSheet={onOpenNewSheet}
              onRemoveBg={onRemoveBg}
              onOpenBgRefine={onOpenBgRefine}
              onAutoTrace={onAutoTrace}
              onOpenTrace={onOpenTrace}
              onOpenDuplicate={onOpenDuplicate}
              onBooleanShapes={onBooleanShapes}
              shapingOp={shapingOp}
              onOpenSelectionPane={() =>
                setDockMode((prev) => (prev === 'layers' ? 'properties' : 'layers'))
              }
              processingByArtworkId={processingByArtworkId}
              onCancelArtworkTask={onCancelArtworkTask}
            />
          </div>
        )}
      </div>

      {/* Slim vertical dock mode rail */}
      <div className="flex w-7 shrink-0 flex-col items-center gap-1 border-l border-slate-200 bg-slate-50 py-2 dark:border-slate-800 dark:bg-slate-950">
        <button
          type="button"
          onClick={() => setDockMode('properties')}
          title="Properties (คุณสมบัติ)"
          aria-label="แสดงเฉพาะคุณสมบัติ"
          className={cn(
            'flex h-6 w-5 items-center justify-center rounded transition-colors',
            dockMode === 'properties'
              ? 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300'
              : 'text-slate-500 hover:bg-slate-200 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800'
          )}
        >
          <Sliders className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setDockMode('layers')}
          title="Selection Pane / เลเยอร์"
          aria-label="แสดงเฉพาะเลเยอร์"
          className={cn(
            'flex h-6 w-5 items-center justify-center rounded transition-colors',
            dockMode === 'layers'
              ? 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300'
              : 'text-slate-500 hover:bg-slate-200 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800'
          )}
        >
          <Layers className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setDockMode('split')}
          title="แสดงทั้ง Layers และ Properties"
          aria-label="แสดงทั้งสองชั้น"
          className={cn(
            'flex h-6 w-5 items-center justify-center rounded transition-colors',
            dockMode === 'split'
              ? 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300'
              : 'text-slate-500 hover:bg-slate-200 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800'
          )}
        >
          <Columns2 className="h-3.5 w-3.5 rotate-90" />
        </button>
      </div>

      {/* Far-right vertical Color Swatches strip (Left-click = Fill, Right-click = Stroke) */}
      <div
        aria-label="แถบสีด่วน"
        className="flex w-6 shrink-0 flex-col items-center gap-0.5 overflow-y-auto border-l border-slate-200 bg-slate-100 py-1 dark:border-slate-800 dark:bg-slate-950"
      >
        {COLOR_SWATCHES.map((swatch) => {
          const isNone = swatch === 'transparent';
          return (
            <button
              key={swatch}
              type="button"
              title={
                isNone
                  ? 'ไม่มีสี (คลิกซ้าย = Fill, คลิกขวา = Stroke)'
                  : `${swatch} (คลิกซ้าย = Fill, คลิกขวา = Stroke)`
              }
              aria-label={`เลือกสี ${swatch}`}
              onClick={() => {
                const applied = applyFillColorToSelected(swatch);
                if (!applied) {
                  onNotifyColor?.('เลือกรูปทรงหรือข้อความก่อนคลิกสี Fill');
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                const applied = applyStrokeColorToSelected(swatch);
                if (!applied) {
                  onNotifyColor?.('เลือกรูปทรงหรือข้อความก่อนคลิกขวาเปลี่ยนสีขอบ');
                }
              }}
              className="relative h-4 w-4 shrink-0 overflow-hidden rounded-[2px] border border-slate-400/60 transition-transform hover:scale-110"
              style={isNone ? { backgroundColor: '#ffffff' } : { backgroundColor: swatch }}
            >
              {isNone && (
                <span className="pointer-events-none absolute inset-0 bg-[linear-gradient(135deg,transparent_45%,#ef4444_45%,#ef4444_55%,transparent_55%)]" />
              )}
            </button>
          );
        })}
      </div>
    </aside>
  );
}
