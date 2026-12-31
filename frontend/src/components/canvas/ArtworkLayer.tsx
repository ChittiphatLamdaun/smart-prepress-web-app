'use client';

import { useEffect, useRef, useState } from 'react';
import type Konva from 'konva';
import { Group, Image as KonvaImage, Layer, Transformer } from 'react-konva';
import type {
  ActiveRotationHud,
  ArtworkItem,
  LayerMetadata,
  LiveTransformOverride,
} from '@/types/prepress';
import { computeSvgPreviewCanvasSize } from '@/utils/svgPreview';
import {
  computeCenterFromTopLeftMm,
  normalizeAngleDeg,
  rotateTopLeftAroundCenterMm,
  snapProtractorAngleDeg,
} from '@/utils/transformMath';
import { mmToPx, pxToMm, SCREEN_DPI } from '@/utils/units';
import { getProtractorOuterRadiusPx } from './RotationProtractorLayer';

interface ArtworkNodeProps {
  item: ArtworkItem;
  isSelected: boolean;
  isInteractive: boolean;
  shiftKeyPressed: boolean;
  onSelect: (shiftKey: boolean) => void;
  onLiveTransformMm?: (live: LiveTransformOverride) => void;
  onRotationHudChange?: (hud: ActiveRotationHud | null) => void;
  onTransformChangeMm: (
    next: Pick<ArtworkItem, 'xMm' | 'yMm' | 'widthMm' | 'heightMm' | 'rotationDeg'>
  ) => void;
}

interface RotationSession {
  startRotationDeg: number;
  startXMm: number;
  startYMm: number;
  widthMm: number;
  heightMm: number;
  centerXMm: number;
  centerYMm: number;
  radiusMm: number;
  startPointerAngleDeg: number;
  lastSnappedDeg: number;
}

function getWorldPointerPx(node: Konva.Node): { x: number; y: number; stageScale: number } | null {
  const stage = node.getStage();
  const pointer = stage?.getPointerPosition();
  if (!stage || !pointer) return null;
  const stageScale = Math.max(stage.scaleX(), 0.05);
  return {
    x: (pointer.x - stage.x()) / stageScale,
    y: (pointer.y - stage.y()) / stageScale,
    stageScale,
  };
}

// Shared renderable image cache so 100+ duplicated artworks decode/rasterize only once.
// SVG data URLs are pre-rasterized ONCE onto an offscreen bitmap canvas (max 2048px) so
// Konva renders at 60 FPS with zero Skia/Chrome zoom glitches, while item.dataUrl keeps
// the 100% lossless vector SVG intact for PDF/SVG export.
const MAX_IMAGE_CACHE_ENTRIES = 48;
type RenderableImage = HTMLImageElement | HTMLCanvasElement;
const HTML_IMAGE_CACHE = new Map<string, RenderableImage>();

function cacheRenderableImage(key: string, value: RenderableImage): void {
  if (HTML_IMAGE_CACHE.size >= MAX_IMAGE_CACHE_ENTRIES && !HTML_IMAGE_CACHE.has(key)) {
    const oldestKey = HTML_IMAGE_CACHE.keys().next().value;
    if (oldestKey !== undefined) {
      HTML_IMAGE_CACHE.delete(oldestKey);
    }
  }
  HTML_IMAGE_CACHE.set(key, value);
}

function rasterizeSvgToOffscreenCanvas(
  img: HTMLImageElement,
  fallbackW: number,
  fallbackH: number
): RenderableImage {
  try {
    const { width, height } = computeSvgPreviewCanvasSize(
      img.naturalWidth,
      img.naturalHeight,
      fallbackW,
      fallbackH
    );
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return img;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return canvas;
  } catch {
    return img;
  }
}

function useLoadedHtmlImage(
  src: string,
  fallbackW: number,
  fallbackH: number
): RenderableImage | null {
  const [image, setImage] = useState<RenderableImage | null>(() => {
    const cached = HTML_IMAGE_CACHE.get(src);
    if (!cached) return null;
    if (cached instanceof HTMLCanvasElement) return cached;
    return cached.complete ? cached : null;
  });

  useEffect(() => {
    const cached = HTML_IMAGE_CACHE.get(src);
    if (cached) {
      if (cached instanceof HTMLCanvasElement || cached.complete) {
        setImage(cached);
        return;
      }
    }

    let cancelled = false;
    const isSvg = src.startsWith('data:image/svg+xml');
    const img = new window.Image();
    img.onload = () => {
      const renderable: RenderableImage = isSvg
        ? rasterizeSvgToOffscreenCanvas(img, fallbackW, fallbackH)
        : img;
      cacheRenderableImage(src, renderable);
      if (!cancelled) {
        setImage(renderable);
      }
    };
    img.src = src;
    return () => {
      cancelled = true;
    };
  }, [src, fallbackW, fallbackH]);

  return image;
}

function ArtworkNode({
  item,
  isSelected,
  isInteractive,
  shiftKeyPressed,
  onSelect,
  onLiveTransformMm,
  onRotationHudChange,
  onTransformChangeMm,
}: ArtworkNodeProps) {
  const image = useLoadedHtmlImage(item.dataUrl, item.naturalWidthPx, item.naturalHeightPx);
  const groupRef = useRef<Konva.Group | null>(null);
  const trRef = useRef<Konva.Transformer | null>(null);
  const rotSessionRef = useRef<RotationSession | null>(null);

  useEffect(() => {
    if (isSelected && isInteractive && trRef.current && groupRef.current) {
      trRef.current.nodes([groupRef.current]);
      trRef.current.getLayer()?.batchDraw();
    }
  }, [isSelected, isInteractive, image, item.widthMm, item.heightMm, item.flipX, item.flipY]);

  if (!image) {
    return null;
  }

  const widthPx = mmToPx(item.widthMm, SCREEN_DPI);
  const heightPx = mmToPx(item.heightMm, SCREEN_DPI);

  return (
    <>
      {/* Outer Group ALWAYS has positive scale (1, 1) so Konva Transformer never glitches on flip */}
      <Group
        ref={groupRef}
        x={mmToPx(item.xMm, SCREEN_DPI)}
        y={mmToPx(item.yMm, SCREEN_DPI)}
        width={widthPx}
        height={heightPx}
        rotation={item.rotationDeg}
        opacity={item.opacity ?? 1}
        draggable={isInteractive}
        onClick={(e) => onSelect(Boolean(e.evt?.shiftKey))}
        onTap={() => onSelect(false)}
        onDragMove={(e) => {
          onLiveTransformMm?.({
            xMm: pxToMm(e.target.x(), SCREEN_DPI),
            yMm: pxToMm(e.target.y(), SCREEN_DPI),
            widthMm: item.widthMm,
            heightMm: item.heightMm,
            rotationDeg: item.rotationDeg,
          });
        }}
        onDragEnd={(e) => {
          onTransformChangeMm({
            xMm: pxToMm(e.target.x(), SCREEN_DPI),
            yMm: pxToMm(e.target.y(), SCREEN_DPI),
            widthMm: item.widthMm,
            heightMm: item.heightMm,
            rotationDeg: item.rotationDeg,
          });
        }}
        onTransformStart={() => {
          const node = groupRef.current;
          if (!node || trRef.current?.getActiveAnchor() !== 'rotater') {
            rotSessionRef.current = null;
            return;
          }
          const center = computeCenterFromTopLeftMm(
            item.xMm,
            item.yMm,
            item.widthMm,
            item.heightMm,
            item.rotationDeg
          );
          const worldPtr = getWorldPointerPx(node);
          const cxPx = mmToPx(center.cxMm, SCREEN_DPI);
          const cyPx = mmToPx(center.cyMm, SCREEN_DPI);
          const startPtrDeg = worldPtr
            ? (Math.atan2(worldPtr.y - cyPx, worldPtr.x - cxPx) * 180) / Math.PI
            : -90 + item.rotationDeg;

          rotSessionRef.current = {
            startRotationDeg: item.rotationDeg,
            startXMm: item.xMm,
            startYMm: item.yMm,
            widthMm: item.widthMm,
            heightMm: item.heightMm,
            centerXMm: center.cxMm,
            centerYMm: center.cyMm,
            radiusMm: Math.hypot(item.widthMm, item.heightMm) / 2,
            startPointerAngleDeg: startPtrDeg,
            lastSnappedDeg: item.rotationDeg,
          };
        }}
        onTransform={() => {
          const node = groupRef.current;
          if (!node) return;

          if (trRef.current?.getActiveAnchor() === 'rotater' && rotSessionRef.current) {
            const session = rotSessionRef.current;
            const worldPtr = getWorldPointerPx(node);
            if (worldPtr) {
              const cxPx = mmToPx(session.centerXMm, SCREEN_DPI);
              const cyPx = mmToPx(session.centerYMm, SCREEN_DPI);
              const distPx = Math.hypot(worldPtr.x - cxPx, worldPtr.y - cyPx);
              const outerR = getProtractorOuterRadiusPx(session.radiusMm, worldPtr.stageScale);
              const isInsideRing = distPx <= outerR;

              const ptrDeg = (Math.atan2(worldPtr.y - cyPx, worldPtr.x - cxPx) * 180) / Math.PI;
              const rawDelta = normalizeAngleDeg(ptrDeg - session.startPointerAngleDeg);
              const snappedDeg = snapProtractorAngleDeg(session.startRotationDeg + rawDelta, {
                shiftPressed: shiftKeyPressed,
                isInsideRing,
              });
              const snappedDelta = normalizeAngleDeg(snappedDeg - session.startRotationDeg);
              session.lastSnappedDeg = snappedDeg;

              const nextPos = rotateTopLeftAroundCenterMm(
                session.startXMm,
                session.startYMm,
                session.widthMm,
                session.heightMm,
                session.startRotationDeg,
                snappedDeg
              );
              node.position({
                x: mmToPx(nextPos.xMm, SCREEN_DPI),
                y: mmToPx(nextPos.yMm, SCREEN_DPI),
              });
              node.rotation(snappedDeg);
              trRef.current.forceUpdate();

              onLiveTransformMm?.({
                xMm: nextPos.xMm,
                yMm: nextPos.yMm,
                widthMm: session.widthMm,
                heightMm: session.heightMm,
                rotationDeg: snappedDeg,
              });

              onRotationHudChange?.({
                itemId: item.id,
                centerXMm: session.centerXMm,
                centerYMm: session.centerYMm,
                radiusMm: session.radiusMm,
                startAngleDeg: session.startRotationDeg,
                currentAngleDeg: snappedDeg,
                deltaDeg: snappedDelta,
                baseRayAngleDeg: session.startPointerAngleDeg,
                activeRayAngleDeg: session.startPointerAngleDeg + snappedDelta,
                isInsideRing,
                shiftSnap: shiftKeyPressed,
              });
              return;
            }
          }

          onLiveTransformMm?.({
            xMm: pxToMm(node.x(), SCREEN_DPI),
            yMm: pxToMm(node.y(), SCREEN_DPI),
            widthMm: pxToMm(Math.max(5, widthPx * Math.abs(node.scaleX())), SCREEN_DPI),
            heightMm: pxToMm(Math.max(5, heightPx * Math.abs(node.scaleY())), SCREEN_DPI),
            rotationDeg: node.rotation(),
          });
        }}
        onTransformEnd={() => {
          const node = groupRef.current;
          const session = rotSessionRef.current;
          rotSessionRef.current = null;
          onRotationHudChange?.(null);
          if (!node) return;

          const absScaleX = Math.abs(node.scaleX());
          const absScaleY = Math.abs(node.scaleY());
          node.scaleX(1);
          node.scaleY(1);

          if (session) {
            const nextPos = rotateTopLeftAroundCenterMm(
              session.startXMm,
              session.startYMm,
              session.widthMm,
              session.heightMm,
              session.startRotationDeg,
              session.lastSnappedDeg
            );
            onTransformChangeMm({
              xMm: nextPos.xMm,
              yMm: nextPos.yMm,
              widthMm: session.widthMm,
              heightMm: session.heightMm,
              rotationDeg: nextPos.rotationDeg,
            });
            return;
          }

          const nextWidthPx = Math.max(5, widthPx * absScaleX);
          const nextHeightPx = Math.max(5, heightPx * absScaleY);

          onTransformChangeMm({
            xMm: pxToMm(node.x(), SCREEN_DPI),
            yMm: pxToMm(node.y(), SCREEN_DPI),
            widthMm: pxToMm(nextWidthPx, SCREEN_DPI),
            heightMm: pxToMm(nextHeightPx, SCREEN_DPI),
            rotationDeg: normalizeAngleDeg(node.rotation()),
          });
        }}
      >
        <KonvaImage
          image={image}
          x={0}
          y={0}
          width={widthPx}
          height={heightPx}
          offsetX={item.flipX ? widthPx : 0}
          offsetY={item.flipY ? heightPx : 0}
          scaleX={item.flipX ? -1 : 1}
          scaleY={item.flipY ? -1 : 1}
          perfectDrawEnabled={false}
          shadowForStrokeEnabled={false}
        />
      </Group>

      {isSelected && isInteractive && (
        <Transformer
          ref={trRef}
          rotateEnabled
          rotateAnchorOffset={28}
          keepRatio
          enabledAnchors={['top-left', 'top-right', 'bottom-left', 'bottom-right']}
          boundBoxFunc={(oldBox, newBox) => {
            if (Math.abs(newBox.width) < 12 || Math.abs(newBox.height) < 12) {
              return oldBox;
            }
            return newBox;
          }}
        />
      )}
    </>
  );
}

interface ArtworkLayerProps {
  layer: LayerMetadata;
  items: ArtworkItem[];
  selectedItemId: string | null;
  shiftKeyPressed?: boolean;
  onSelectItem: (id: string, shiftKey?: boolean) => void;
  onLiveTransformMm?: (id: string, live: LiveTransformOverride) => void;
  onRotationHudChange?: (hud: ActiveRotationHud | null) => void;
  onUpdateItemMm: (
    id: string,
    partial: Pick<ArtworkItem, 'xMm' | 'yMm' | 'widthMm' | 'heightMm' | 'rotationDeg'>
  ) => void;
}

export function ArtworkLayer({
  layer,
  items,
  selectedItemId,
  shiftKeyPressed = false,
  onSelectItem,
  onLiveTransformMm,
  onRotationHudChange,
  onUpdateItemMm,
}: ArtworkLayerProps) {
  if (!layer.visible) {
    return null;
  }

  const isInteractive = !layer.locked;

  return (
    <Layer listening={isInteractive}>
      {items.map((item) => (
        <ArtworkNode
          key={item.id}
          item={item}
          isSelected={item.id === selectedItemId}
          isInteractive={isInteractive}
          shiftKeyPressed={shiftKeyPressed}
          onSelect={(shift) => {
            if (isInteractive) {
              onSelectItem(item.id, shift);
            }
          }}
          onLiveTransformMm={
            onLiveTransformMm ? (live) => onLiveTransformMm(item.id, live) : undefined
          }
          onRotationHudChange={onRotationHudChange}
          onTransformChangeMm={(next) => onUpdateItemMm(item.id, next)}
        />
      ))}
    </Layer>
  );
}
