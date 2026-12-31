'use client';

import { Circle, Group, Layer, Line, Ring, Wedge } from 'react-konva';
import type { ActiveRotationHud } from '@/types/prepress';
import { mmToPx, SCREEN_DPI } from '@/utils/units';

interface RotationProtractorLayerProps {
  hud: ActiveRotationHud | null;
  zoomScale: number;
}

const INNER_TICKS_22_5 = Array.from({ length: 16 }, (_, idx) => idx * 22.5);
const OUTER_TICKS_5 = Array.from({ length: 72 }, (_, idx) => idx * 5);

export function getProtractorOuterRadiusPx(radiusMm: number, zoomScale: number): number {
  return Math.max(mmToPx(radiusMm, SCREEN_DPI) + 28 / zoomScale, 72 / zoomScale);
}

export function RotationProtractorLayer({
  hud,
  zoomScale,
}: RotationProtractorLayerProps) {
  if (!hud) return null;

  const cx = mmToPx(hud.centerXMm, SCREEN_DPI);
  const cy = mmToPx(hud.centerYMm, SCREEN_DPI);
  const outerR = getProtractorOuterRadiusPx(hud.radiusMm, zoomScale);
  const bandOuterR = outerR * 0.92;
  const bandInnerR = outerR * 0.78;
  const invZoom = 1 / Math.max(zoomScale, 0.05);

  // Sweep orange sector directly from baseRayAngleDeg (start cursor ray) to activeRayAngleDeg (live cursor ray)
  const sweepDeg = hud.deltaDeg;
  const sweepAbs = Math.min(360, Math.abs(sweepDeg));
  const wedgeStartDeg = sweepDeg >= 0 ? hud.baseRayAngleDeg : hud.baseRayAngleDeg + sweepDeg;

  const baseRad = (hud.baseRayAngleDeg * Math.PI) / 180;
  const activeRad = (hud.activeRayAngleDeg * Math.PI) / 180;
  const pointerLen = hud.isInsideRing ? bandOuterR + 8 * invZoom : outerR + 18 * invZoom;

  return (
    <Layer listening={false}>
      <Group x={cx} y={cy}>
        {/* Outer fine-degree (1°) guide ring — highlights when cursor is outside */}
        <Circle
          radius={outerR}
          stroke={hud.isInsideRing ? '#38bdf8' : '#0284c7'}
          strokeWidth={(hud.isInsideRing ? 1.0 : 1.8) * invZoom}
          opacity={hud.isInsideRing ? 0.55 : 0.95}
          perfectDrawEnabled={false}
        />

        {/* Subtle outer 5° tick marks when cursor is outside (1° fine mode) */}
        {!hud.isInsideRing &&
          OUTER_TICKS_5.map((deg) => {
            const isMajor = deg % 15 === 0;
            const rad = (deg * Math.PI) / 180;
            const r0 = outerR;
            const r1 = outerR + (isMajor ? 6 : 3) * invZoom;
            return (
              <Line
                key={`o_${deg}`}
                points={[
                  Math.cos(rad) * r0,
                  Math.sin(rad) * r0,
                  Math.cos(rad) * r1,
                  Math.sin(rad) * r1,
                ]}
                stroke={isMajor ? '#0284c7' : '#7dd3fc'}
                strokeWidth={(isMajor ? 1.2 : 0.8) * invZoom}
                perfectDrawEnabled={false}
              />
            );
          })}

        {/* Inner 22.5° snap ring band — highlights when cursor is inside */}
        <Ring
          innerRadius={bandInnerR}
          outerRadius={bandOuterR}
          fill={
            hud.isInsideRing || hud.shiftSnap
              ? 'rgba(14, 165, 233, 0.28)'
              : 'rgba(56, 189, 248, 0.14)'
          }
          stroke={hud.isInsideRing ? '#0284c7' : '#38bdf8'}
          strokeWidth={(hud.isInsideRing ? 1.4 : 0.9) * invZoom}
          perfectDrawEnabled={false}
        />

        {/* 16 radial ticks (every 22.5°; emphasized at 45° / 90°) */}
        {INNER_TICKS_22_5.map((deg) => {
          const isMajor = deg % 45 === 0;
          const rad = (deg * Math.PI) / 180;
          const r0 = isMajor ? bandInnerR - 4 * invZoom : bandInnerR;
          const r1 = bandOuterR;
          return (
            <Line
              key={`i_${deg}`}
              points={[
                Math.cos(rad) * r0,
                Math.sin(rad) * r0,
                Math.cos(rad) * r1,
                Math.sin(rad) * r1,
              ]}
              stroke={isMajor ? '#0284c7' : '#38bdf8'}
              strokeWidth={(isMajor ? 1.4 : 0.9) * invZoom}
              perfectDrawEnabled={false}
            />
          );
        })}

        {/* Warm orange swept angle sector from start cursor ray to current cursor ray */}
        {sweepAbs > 0.2 && (
          <Wedge
            radius={hud.isInsideRing ? bandOuterR : outerR}
            angle={sweepAbs}
            rotation={wedgeStartDeg}
            fill="rgba(249, 115, 22, 0.32)"
            stroke="#f97316"
            strokeWidth={1.2 * invZoom}
            perfectDrawEnabled={false}
          />
        )}

        {/* Start reference ray */}
        <Line
          points={[
            0,
            0,
            Math.cos(baseRad) * (hud.isInsideRing ? bandOuterR : outerR),
            Math.sin(baseRad) * (hud.isInsideRing ? bandOuterR : outerR),
          ]}
          stroke="#f97316"
          strokeWidth={1.25 * invZoom}
          opacity={0.7}
          perfectDrawEnabled={false}
        />

        {/* Live active angle ray aligned straight to the cursor/handle */}
        <Line
          points={[0, 0, Math.cos(activeRad) * pointerLen, Math.sin(activeRad) * pointerLen]}
          stroke="#ea580c"
          strokeWidth={1.8 * invZoom}
          perfectDrawEnabled={false}
        />

        {/* Center pivot dot */}
        <Circle
          radius={3.5 * invZoom}
          fill="#f97316"
          stroke="#ffffff"
          strokeWidth={1.2 * invZoom}
          perfectDrawEnabled={false}
        />
      </Group>
    </Layer>
  );
}
