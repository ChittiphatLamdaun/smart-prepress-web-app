'use client';

import { useRef, useState } from 'react';
import { Group, Layer, Rect } from 'react-konva';
import type { RectBoundsMm } from '@/utils/transformMath';
import { mmToPx, pxToMm, roundMm, SCREEN_DPI } from '@/utils/units';

export interface MarqueeRectMm {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

interface MultiSelectionOverlayLayerProps {
  marqueeRectMm: MarqueeRectMm | null;
  selectedBoundsMm: RectBoundsMm[];
  combinedBoundsMm: RectBoundsMm | null;
  isGrouped: boolean;
  zoomScale: number;
  onMoveSelectionByMm: (dxMm: number, dyMm: number) => void;
}

export function MultiSelectionOverlayLayer({
  marqueeRectMm,
  selectedBoundsMm,
  combinedBoundsMm,
  isGrouped,
  zoomScale,
  onMoveSelectionByMm,
}: MultiSelectionOverlayLayerProps) {
  const dragGroupRef = useRef<import('konva/lib/Group').Group | null>(null);
  const [isDraggingGroup, setIsDraggingGroup] = useState(false);

  const invZoom = 1 / Math.max(zoomScale, 0.05);
  const strokeColor = isGrouped ? '#6366f1' : '#0284c7';
  const fillTint = isGrouped ? 'rgba(99, 102, 241, 0.08)' : 'rgba(14, 165, 233, 0.07)';

  return (
    <Layer>
      {/* Multi-selection combined draggable frame */}
      {combinedBoundsMm && selectedBoundsMm.length >= 2 && (
        <Group
          ref={dragGroupRef}
          x={mmToPx(combinedBoundsMm.minXMm, SCREEN_DPI)}
          y={mmToPx(combinedBoundsMm.minYMm, SCREEN_DPI)}
          draggable
          onDragStart={() => setIsDraggingGroup(true)}
          onDragEnd={(e) => {
            setIsDraggingGroup(false);
            const target = e.target;
            const newMinXMm = pxToMm(target.x(), SCREEN_DPI);
            const newMinYMm = pxToMm(target.y(), SCREEN_DPI);
            const dxMm = roundMm(newMinXMm - combinedBoundsMm.minXMm, 2);
            const dyMm = roundMm(newMinYMm - combinedBoundsMm.minYMm, 2);
            // Reset group back to origin before store updates combinedBoundsMm
            target.position({
              x: mmToPx(combinedBoundsMm.minXMm, SCREEN_DPI),
              y: mmToPx(combinedBoundsMm.minYMm, SCREEN_DPI),
            });
            if (Math.abs(dxMm) > 0.01 || Math.abs(dyMm) > 0.01) {
              onMoveSelectionByMm(dxMm, dyMm);
            }
          }}
        >
          {/* Individual item outlines relative to combinedBoundsMm origin */}
          {selectedBoundsMm.map((b, idx) => (
            <Rect
              key={idx}
              x={mmToPx(b.minXMm - combinedBoundsMm.minXMm, SCREEN_DPI)}
              y={mmToPx(b.minYMm - combinedBoundsMm.minYMm, SCREEN_DPI)}
              width={Math.max(2, mmToPx(b.maxXMm - b.minXMm, SCREEN_DPI))}
              height={Math.max(2, mmToPx(b.maxYMm - b.minYMm, SCREEN_DPI))}
              stroke={strokeColor}
              strokeWidth={1 * invZoom}
              opacity={isDraggingGroup ? 0.8 : 0.45}
              listening={false}
              perfectDrawEnabled={false}
            />
          ))}

          {/* Outer combined draggable bounding box */}
          <Rect
            x={0}
            y={0}
            width={Math.max(4, mmToPx(combinedBoundsMm.maxXMm - combinedBoundsMm.minXMm, SCREEN_DPI))}
            height={Math.max(4, mmToPx(combinedBoundsMm.maxYMm - combinedBoundsMm.minYMm, SCREEN_DPI))}
            fill={isDraggingGroup ? 'rgba(14, 165, 233, 0.14)' : fillTint}
            stroke={strokeColor}
            strokeWidth={1.75 * invZoom}
            dash={isGrouped ? [7 * invZoom, 4 * invZoom] : undefined}
            perfectDrawEnabled={false}
          />

          {/* 4 visual corner squares */}
          {[
            [0, 0],
            [mmToPx(combinedBoundsMm.maxXMm - combinedBoundsMm.minXMm, SCREEN_DPI), 0],
            [0, mmToPx(combinedBoundsMm.maxYMm - combinedBoundsMm.minYMm, SCREEN_DPI)],
            [
              mmToPx(combinedBoundsMm.maxXMm - combinedBoundsMm.minXMm, SCREEN_DPI),
              mmToPx(combinedBoundsMm.maxYMm - combinedBoundsMm.minYMm, SCREEN_DPI),
            ],
          ].map(([cx, cy], idx) => {
            const size = 7 * invZoom;
            return (
              <Rect
                key={`corner_${idx}`}
                x={cx - size / 2}
                y={cy - size / 2}
                width={size}
                height={size}
                fill="#ffffff"
                stroke={strokeColor}
                strokeWidth={1.4 * invZoom}
                listening={false}
                perfectDrawEnabled={false}
              />
            );
          })}
        </Group>
      )}

      {/* Active Marquee drag box */}
      {marqueeRectMm && (
        <Rect
          x={mmToPx(marqueeRectMm.xMm, SCREEN_DPI)}
          y={mmToPx(marqueeRectMm.yMm, SCREEN_DPI)}
          width={mmToPx(marqueeRectMm.widthMm, SCREEN_DPI)}
          height={mmToPx(marqueeRectMm.heightMm, SCREEN_DPI)}
          fill="rgba(14, 165, 233, 0.14)"
          stroke="#0284c7"
          strokeWidth={1.5 * invZoom}
          dash={[5 * invZoom, 3 * invZoom]}
          listening={false}
          perfectDrawEnabled={false}
        />
      )}
    </Layer>
  );
}
