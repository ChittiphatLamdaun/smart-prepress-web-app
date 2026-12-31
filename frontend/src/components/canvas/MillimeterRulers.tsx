'use client';

import { useMemo } from 'react';
import { useThemeStore } from '@/store/useThemeStore';
import type { PointPx } from '@/types/prepress';
import { mmToPx, SCREEN_DPI } from '@/utils/units';

export const RULER_THICKNESS_PX = 28;

interface MillimeterRulersProps {
  viewportWidthPx: number;
  viewportHeightPx: number;
  panOffsetPx: PointPx;
  zoomScale: number;
  cursorPositionMm: PointPx | null;
}

function chooseMajorTickStepMm(pxPerMm: number): number {
  const minMajorSpacingPx = 64;
  const candidates = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500];
  for (const step of candidates) {
    if (step * pxPerMm >= minMajorSpacingPx) {
      return step;
    }
  }
  return 1000;
}

interface RulerTick {
  mm: number;
  screenPx: number;
  isMajor: boolean;
}

function buildTicks(
  viewportLengthPx: number,
  panOffsetPx: number,
  zoomScale: number
): { ticks: RulerTick[]; majorStepMm: number } {
  if (viewportLengthPx <= 0 || zoomScale <= 0) {
    return { ticks: [], majorStepMm: 100 };
  }

  const pxPerMm = mmToPx(1, SCREEN_DPI, zoomScale);
  const majorStepMm = chooseMajorTickStepMm(pxPerMm);
  const minorStepMm = majorStepMm / 5;

  const startMm = Math.floor((-panOffsetPx) / pxPerMm / minorStepMm) * minorStepMm;
  const endMm = Math.ceil((viewportLengthPx - panOffsetPx) / pxPerMm / minorStepMm) * minorStepMm;

  const ticks: RulerTick[] = [];
  const count = Math.min(800, Math.max(0, Math.round((endMm - startMm) / minorStepMm) + 1));

  for (let i = 0; i < count; i += 1) {
    const mm = Math.round((startMm + i * minorStepMm) * 100) / 100;
    const screenPx = panOffsetPx + mm * pxPerMm;
    if (screenPx < -2 || screenPx > viewportLengthPx + 2) {
      continue;
    }
    const isMajor =
      Math.abs(mm % majorStepMm) < 0.001 || Math.abs((mm % majorStepMm) - majorStepMm) < 0.001;
    ticks.push({ mm, screenPx, isMajor });
  }

  return { ticks, majorStepMm };
}

export function MillimeterRulers({
  viewportWidthPx,
  viewportHeightPx,
  panOffsetPx,
  zoomScale,
  cursorPositionMm,
}: MillimeterRulersProps) {
  const theme = useThemeStore((s) => s.theme);
  const isDark = theme === 'dark';

  const horizontal = useMemo(
    () => buildTicks(viewportWidthPx, panOffsetPx.x, zoomScale),
    [viewportWidthPx, panOffsetPx.x, zoomScale]
  );
  const vertical = useMemo(
    () => buildTicks(viewportHeightPx, panOffsetPx.y, zoomScale),
    [viewportHeightPx, panOffsetPx.y, zoomScale]
  );

  const pxPerMm = mmToPx(1, SCREEN_DPI, zoomScale);
  const cursorXPx = cursorPositionMm ? panOffsetPx.x + cursorPositionMm.x * pxPerMm : null;
  const cursorYPx = cursorPositionMm ? panOffsetPx.y + cursorPositionMm.y * pxPerMm : null;

  const majorStroke = isDark ? '#94A3B8' : '#64748B';
  const minorStroke = isDark ? '#475569' : '#CBD5E1';
  const labelFill = isDark ? '#CBD5E1' : '#334155';
  const zeroStroke = isDark ? '#38BDF8' : '#0284C7';

  return (
    <>
      {/* Corner mm label */}
      <div
        className="pointer-events-none absolute left-0 top-0 z-20 flex items-center justify-center border-b border-r border-slate-300 bg-white text-[9px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
        style={{ width: RULER_THICKNESS_PX, height: RULER_THICKNESS_PX }}
      >
        mm
      </div>

      {/* Horizontal ruler (Top) */}
      <svg
        className="pointer-events-none absolute top-0 z-10 select-none border-b border-slate-300 bg-white/95 dark:border-slate-700 dark:bg-slate-900/95"
        style={{
          left: RULER_THICKNESS_PX,
          width: Math.max(0, viewportWidthPx),
          height: RULER_THICKNESS_PX,
        }}
        aria-hidden="true"
      >
        {horizontal.ticks.map((tick) => (
          <g key={`hx_${tick.mm}`}>
            <line
              x1={tick.screenPx}
              x2={tick.screenPx}
              y1={tick.isMajor ? 6 : RULER_THICKNESS_PX - 8}
              y2={RULER_THICKNESS_PX}
              stroke={tick.mm === 0 ? zeroStroke : tick.isMajor ? majorStroke : minorStroke}
              strokeWidth={tick.mm === 0 ? 1.5 : 1}
            />
            {tick.isMajor && (
              <text
                x={tick.screenPx + 3}
                y={14}
                fill={tick.mm === 0 ? zeroStroke : labelFill}
                fontSize={10}
                fontFamily="ui-monospace, monospace"
              >
                {tick.mm}
              </text>
            )}
          </g>
        ))}
        {cursorXPx !== null && cursorXPx >= 0 && cursorXPx <= viewportWidthPx && (
          <line
            x1={cursorXPx}
            x2={cursorXPx}
            y1={0}
            y2={RULER_THICKNESS_PX}
            stroke={zeroStroke}
            strokeWidth={1.5}
          />
        )}
      </svg>

      {/* Vertical ruler (Left) */}
      <svg
        className="pointer-events-none absolute left-0 z-10 select-none border-r border-slate-300 bg-white/95 dark:border-slate-700 dark:bg-slate-900/95"
        style={{
          top: RULER_THICKNESS_PX,
          width: RULER_THICKNESS_PX,
          height: Math.max(0, viewportHeightPx),
        }}
        aria-hidden="true"
      >
        {vertical.ticks.map((tick) => (
          <g key={`vy_${tick.mm}`}>
            <line
              y1={tick.screenPx}
              y2={tick.screenPx}
              x1={tick.isMajor ? 6 : RULER_THICKNESS_PX - 8}
              x2={RULER_THICKNESS_PX}
              stroke={tick.mm === 0 ? zeroStroke : tick.isMajor ? majorStroke : minorStroke}
              strokeWidth={tick.mm === 0 ? 1.5 : 1}
            />
            {tick.isMajor && (
              <text
                x={12}
                y={tick.screenPx + 3}
                fill={tick.mm === 0 ? zeroStroke : labelFill}
                fontSize={10}
                fontFamily="ui-monospace, monospace"
                transform={`rotate(-90, 12, ${tick.screenPx + 3})`}
              >
                {tick.mm}
              </text>
            )}
          </g>
        ))}
        {cursorYPx !== null && cursorYPx >= 0 && cursorYPx <= viewportHeightPx && (
          <line
            y1={cursorYPx}
            y2={cursorYPx}
            x1={0}
            x2={RULER_THICKNESS_PX}
            stroke={zeroStroke}
            strokeWidth={1.5}
          />
        )}
      </svg>
    </>
  );
}
