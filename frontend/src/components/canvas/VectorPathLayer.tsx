'use client';

import { Layer, Path } from 'react-konva';
import type { LayerMetadata, LiveTransformOverride, VectorPathItem } from '@/types/prepress';
import { mmToPx, SCREEN_DPI } from '@/utils/units';

interface VectorPathLayerProps {
  layer: LayerMetadata;
  items: VectorPathItem[];
  zoomScale: number;
  liveTransformOverrides?: Record<string, LiveTransformOverride>;
}

export function VectorPathLayer({
  layer,
  items,
  zoomScale,
  liveTransformOverrides,
}: VectorPathLayerProps) {
  if (!layer.visible || items.length === 0) {
    return null;
  }

  const isWhiteInkMask = layer.id === 'white_ink_mask';
  const pxPerMm = mmToPx(1, SCREEN_DPI);
  // With strokeScaleEnabled={false}, Konva draws lineWidth & dash in fixed screen pixels
  // independent of both node scale and Stage zoomScale (constant hairline at every zoom).
  const fixedScreenStrokePx = isWhiteInkMask ? 1.0 : 1.25;

  return (
    <Layer listening={!layer.locked}>
      {items.map((item) => {
        const live = item.sourceArtworkId
          ? liveTransformOverrides?.[item.sourceArtworkId]
          : undefined;
        const renderXMm = live ? live.xMm : item.xMm;
        const renderYMm = live ? live.yMm : item.yMm;
        const renderRotation = live ? live.rotationDeg : (item.rotationDeg ?? 0);

        let renderScaleX = item.scaleX ?? 1;
        let renderScaleY = item.scaleY ?? 1;
        if (live) {
          const baseW = item.baseWidthMm && item.baseWidthMm > 0 ? item.baseWidthMm : live.widthMm;
          const baseH = item.baseHeightMm && item.baseHeightMm > 0 ? item.baseHeightMm : live.heightMm;
          renderScaleX = live.widthMm / baseW;
          renderScaleY = live.heightMm / baseH;
        }

        return (
          <Path
            key={item.id}
            x={mmToPx(renderXMm, SCREEN_DPI)}
            y={mmToPx(renderYMm, SCREEN_DPI)}
            scaleX={pxPerMm * renderScaleX}
            scaleY={pxPerMm * renderScaleY}
            rotation={renderRotation}
            data={item.svgPathData}
            fill={isWhiteInkMask ? 'rgba(148, 163, 184, 0.35)' : undefined}
            stroke={layer.color}
            strokeWidth={fixedScreenStrokePx}
            strokeScaleEnabled={false}
            lineJoin="round"
            lineCap="round"
            dash={layer.dashed ? [6, 4] : undefined}
            closed={item.closed}
            perfectDrawEnabled={false}
          />
        );
      })}
    </Layer>
  );
}
