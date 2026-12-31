'use client';

import { Loader2 } from 'lucide-react';
import { cn } from '@/components/ui/cn';
import type { BooleanShapeOp } from '@/types/prepress';

export interface ShapingOperationMeta {
  op: BooleanShapeOp;
  label: string;
  shortLabel: string;
  thaiHint: string;
}

export const SHAPING_OPERATIONS: ShapingOperationMeta[] = [
  {
    op: 'weld',
    label: 'Weld',
    shortLabel: 'Weld',
    thaiHint: 'รวมรูปทรงทั้งหมดเป็นชิ้นเดียว (ลบเส้นซ้อนทับข้างใน)',
  },
  {
    op: 'trim',
    label: 'Trim',
    shortLabel: 'Trim',
    thaiHint: 'ใช้ชิ้นบนสุดตัดเจาะชิ้นที่อยู่ด้านหลัง (ชิ้นบนสุดคงอยู่)',
  },
  {
    op: 'intersect',
    label: 'Intersect',
    shortLabel: 'Intersect',
    thaiHint: 'สร้างรูปทรงใหม่จากส่วนที่ซ้อนทับกัน (คงต้นฉบับไว้)',
  },
  {
    op: 'simplify',
    label: 'Simplify',
    shortLabel: 'Simplify',
    thaiHint: 'ตัดส่วนที่ถูกบังใต้รูปทรงด้านบนออกทุกชั้น',
  },
  {
    op: 'front_minus_back',
    label: 'Front minus Back',
    shortLabel: 'Front - Back',
    thaiHint: 'เก็บเฉพาะชิ้นบนสุด ลบส่วนที่ซ้อนกับชิ้นด้านหลังออก',
  },
  {
    op: 'back_minus_front',
    label: 'Back minus Front',
    shortLabel: 'Back - Front',
    thaiHint: 'เก็บเฉพาะชิ้นด้านหลัง เจาะส่วนที่ชิ้นบนสุดทับอยู่ออก',
  },
  {
    op: 'create_boundary',
    label: 'Create Boundary',
    shortLabel: 'Boundary',
    thaiHint: 'สร้างเส้นขอบรอบนอกของรูปทรงทั้งหมด (คงต้นฉบับไว้)',
  },
];

function ShapingIcon({ op, className }: { op: BooleanShapeOp; className?: string }) {
  switch (op) {
    case 'weld':
      // Two overlapping squares merged into one clean outer silhouette
      return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
          <path
            d="M2.5 2.5 H10.5 V6.5 H15.5 V15.5 H6.5 V10.5 H2.5 Z"
            fill="currentColor"
            fillOpacity="0.14"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'trim':
      // Back top-left trimmed by front bottom-right; front kept solid
      return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
          <path
            d="M2.5 2.5 H10.5 V6.5 H6.5 V10.5 H2.5 Z"
            fill="currentColor"
            fillOpacity="0.1"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          <rect
            x="6.5"
            y="6.5"
            width="9"
            height="9"
            fill="currentColor"
            fillOpacity="0.22"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'intersect':
      // Both outer squares dashed, overlap center solid
      return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
          <rect
            x="2.5"
            y="2.5"
            width="8.5"
            height="8.5"
            stroke="currentColor"
            strokeWidth="1.15"
            strokeDasharray="1.8 1.4"
          />
          <rect
            x="7"
            y="7"
            width="8.5"
            height="8.5"
            stroke="currentColor"
            strokeWidth="1.15"
            strokeDasharray="1.8 1.4"
          />
          <rect
            x="7"
            y="7"
            width="4"
            height="4"
            fill="currentColor"
            fillOpacity="0.35"
            stroke="currentColor"
            strokeWidth="1.4"
          />
        </svg>
      );
    case 'simplify':
      // Back trimmed cleanly under front (hidden lines removed)
      return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
          <path
            d="M2.5 2.5 H10.5 V6.5 H6.5 V10.5 H2.5 Z"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          <rect
            x="6.5"
            y="6.5"
            width="9"
            height="9"
            fill="currentColor"
            fillOpacity="0.16"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          <path
            d="M6.5 10.5 H10.5 V6.5"
            stroke="currentColor"
            strokeWidth="1.0"
            strokeDasharray="1.5 1.3"
            opacity="0.55"
          />
        </svg>
      );
    case 'front_minus_back':
      // Back top-left dashed (removed), front bottom-right notched solid
      return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
          <rect
            x="2.5"
            y="2.5"
            width="8.5"
            height="8.5"
            stroke="currentColor"
            strokeWidth="1.1"
            strokeDasharray="1.8 1.4"
            opacity="0.65"
          />
          <path
            d="M11 6.5 H15.5 V15.5 H6.5 V11 H11 Z"
            fill="currentColor"
            fillOpacity="0.22"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'back_minus_front':
      // Front bottom-right dashed (removed), back top-left notched solid
      return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
          <rect
            x="7"
            y="7"
            width="8.5"
            height="8.5"
            stroke="currentColor"
            strokeWidth="1.1"
            strokeDasharray="1.8 1.4"
            opacity="0.65"
          />
          <path
            d="M2.5 2.5 H11 V7 H7 V11 H2.5 Z"
            fill="currentColor"
            fillOpacity="0.22"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'create_boundary':
      // Bold outer perimeter outline wrapping the two shapes
      return (
        <svg viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
          <rect x="4" y="4" width="6.5" height="6.5" fill="currentColor" fillOpacity="0.18" />
          <rect x="7.5" y="7.5" width="6.5" height="6.5" fill="currentColor" fillOpacity="0.32" />
          <path
            d="M2.2 2.2 H11.2 V6.2 H15.8 V15.8 H6.2 V11.2 H2.2 Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}

interface ShapingToolbarProps {
  onApply: (op: BooleanShapeOp) => void;
  disabled?: boolean;
  activeOp?: BooleanShapeOp | null;
  variant?: 'inline' | 'grid';
}

export function ShapingToolbar({
  onApply,
  disabled = false,
  activeOp = null,
  variant = 'inline',
}: ShapingToolbarProps) {
  const isBusy = activeOp !== null;

  if (variant === 'grid') {
    return (
      <div className="space-y-1.5">
        <div className="grid grid-cols-7 gap-1">
          {SHAPING_OPERATIONS.map((item) => {
            const isRunning = activeOp === item.op;
            return (
              <button
                key={item.op}
                type="button"
                disabled={disabled || isBusy}
                onClick={() => onApply(item.op)}
                title={`${item.label} — ${item.thaiHint}`}
                aria-label={item.label}
                className={cn(
                  'flex h-7 items-center justify-center rounded border border-slate-200 bg-white text-slate-700 transition-colors hover:border-sky-400 hover:bg-sky-50 hover:text-sky-700 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-sky-500 dark:hover:bg-sky-500/15 dark:hover:text-sky-300',
                  isRunning && 'border-sky-500 bg-sky-50 text-sky-700 dark:bg-sky-500/20'
                )}
              >
                {isRunning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ShapingIcon op={item.op} className="h-4 w-4" />
                )}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-2 gap-1">
          {SHAPING_OPERATIONS.map((item) => {
            const isRunning = activeOp === item.op;
            return (
              <button
                key={`${item.op}_label`}
                type="button"
                disabled={disabled || isBusy}
                onClick={() => onApply(item.op)}
                title={item.thaiHint}
                className={cn(
                  'flex items-center gap-1.5 rounded border border-slate-200 bg-white px-2 py-1 text-left text-[10px] font-medium text-slate-700 transition-colors hover:border-sky-400 hover:bg-sky-50 hover:text-sky-700 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-sky-500 dark:hover:bg-sky-500/15 dark:hover:text-sky-200',
                  item.op === 'create_boundary' && 'col-span-2 justify-center',
                  isRunning && 'border-sky-500 bg-sky-50 text-sky-700 dark:bg-sky-500/20'
                )}
              >
                {isRunning ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                ) : (
                  <ShapingIcon op={item.op} className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // Inline compact CorelDRAW toolbar row (for Floating Bar on Canvas)
  return (
    <div
      role="group"
      aria-label="Shaping (รวมและตัดรูปทรง)"
      className="inline-flex items-center gap-0.5 rounded border border-slate-200 bg-slate-50/90 p-0.5 dark:border-slate-700 dark:bg-slate-800/80"
    >
      {SHAPING_OPERATIONS.map((item) => {
        const isRunning = activeOp === item.op;
        return (
          <button
            key={item.op}
            type="button"
            disabled={disabled || isBusy}
            onClick={() => onApply(item.op)}
            title={`${item.label} — ${item.thaiHint}`}
            aria-label={item.label}
            className={cn(
              'flex h-6 w-6 items-center justify-center rounded text-slate-700 transition-colors hover:bg-sky-100 hover:text-sky-700 disabled:cursor-not-allowed disabled:opacity-45 dark:text-slate-200 dark:hover:bg-sky-500/20 dark:hover:text-sky-300',
              isRunning && 'bg-sky-100 text-sky-700 dark:bg-sky-500/25 dark:text-sky-200'
            )}
          >
            {isRunning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ShapingIcon op={item.op} className="h-4 w-4" />
            )}
          </button>
        );
      })}
    </div>
  );
}
