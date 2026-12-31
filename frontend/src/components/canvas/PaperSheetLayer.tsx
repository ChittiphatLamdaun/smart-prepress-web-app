'use client';

import { Layer, Rect } from 'react-konva';
import type { PaperConfig, SafeZoneMm } from '@/types/prepress';
import { mmToPx, SCREEN_DPI } from '@/utils/units';

interface PaperSheetLayerProps {
  paper: PaperConfig;
  safeZoneMm: SafeZoneMm | null;
  showSafeZone: boolean;
  zoomScale: number;
}

export function PaperSheetLayer({
  paper,
  safeZoneMm,
  showSafeZone,
  zoomScale,
}: PaperSheetLayerProps) {
  const sheetWidthPx = mmToPx(paper.widthMm, SCREEN_DPI);
  const sheetHeightPx = mmToPx(paper.heightMm, SCREEN_DPI);
  const hairlinePx = Math.max(0.5, 1 / zoomScale);

  return (
    <Layer listening={false}>
      {/* White physical artboard sheet */}
      <Rect
        x={0}
        y={0}
        width={sheetWidthPx}
        height={sheetHeightPx}
        fill="#FFFFFF"
        stroke="#64748B"
        strokeWidth={hairlinePx}
        shadowColor="#020617"
        shadowBlur={18 / Math.max(zoomScale, 0.25)}
        shadowOpacity={0.45}
        shadowOffsetY={4 / Math.max(zoomScale, 0.25)}
      />

      {/* Safe printable area inside the 4 corner registration marks */}
      {showSafeZone && safeZoneMm && (
        <Rect
          x={mmToPx(safeZoneMm.xMm, SCREEN_DPI)}
          y={mmToPx(safeZoneMm.yMm, SCREEN_DPI)}
          width={mmToPx(safeZoneMm.widthMm, SCREEN_DPI)}
          height={mmToPx(safeZoneMm.heightMm, SCREEN_DPI)}
          stroke="#38BDF8"
          strokeWidth={hairlinePx}
          dash={[6 / zoomScale, 4 / zoomScale]}
          opacity={0.75}
        />
      )}
    </Layer>
  );
}
