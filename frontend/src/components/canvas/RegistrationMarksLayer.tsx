'use client';

import { Circle, Group, Layer, Line } from 'react-konva';
import type { AutoMarkConfig, RegistrationMarkPoint } from '@/types/prepress';
import { mmToPx, SCREEN_DPI } from '@/utils/units';

interface RegistrationMarksLayerProps {
  marks: RegistrationMarkPoint[];
  config: AutoMarkConfig;
  visible: boolean;
  zoomScale: number;
}

export function RegistrationMarksLayer({
  marks,
  config,
  visible,
  zoomScale,
}: RegistrationMarksLayerProps) {
  if (!visible || !config.enabled || marks.length === 0) {
    return null;
  }

  const crosshairStrokePx = Math.max(0.4, 0.8 / zoomScale);

  return (
    <Layer listening={false}>
      {marks.map((mark) => {
        const cxPx = mmToPx(mark.cxMm, SCREEN_DPI);
        const cyPx = mmToPx(mark.cyMm, SCREEN_DPI);
        const radiusPx = mmToPx(mark.radiusMm, SCREEN_DPI);
        const crossArmPx = radiusPx * 1.35;

        return (
          <Group key={mark.id} x={cxPx} y={cyPx}>
            {/* Solid registration circle (e.g. 6 mm black circle) */}
            <Circle
              x={0}
              y={0}
              radius={radiusPx}
              fill={config.color}
              perfectDrawEnabled={false}
            />
            {/* Subtle alignment hairlines centered on the mark */}
            <Line
              points={[-crossArmPx, 0, crossArmPx, 0]}
              stroke="#000000"
              strokeWidth={crosshairStrokePx}
              opacity={0.28}
            />
            <Line
              points={[0, -crossArmPx, 0, crossArmPx]}
              stroke="#000000"
              strokeWidth={crosshairStrokePx}
              opacity={0.28}
            />
          </Group>
        );
      })}
    </Layer>
  );
}
