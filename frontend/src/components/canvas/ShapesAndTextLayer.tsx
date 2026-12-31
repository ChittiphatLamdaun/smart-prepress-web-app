'use client';

import { useEffect, useRef } from 'react';
import type Konva from 'konva';
import {
  Arrow,
  Ellipse,
  Group,
  Layer,
  Line,
  Path,
  Rect,
  RegularPolygon,
  Star,
  Text,
  Transformer,
} from 'react-konva';
import type {
  ActiveRotationHud,
  LayerMetadata,
  ShapeDashStyle,
  ShapeItem,
  ShapeShadowPreset,
  TextItem,
} from '@/types/prepress';
import {
  computeCenterFromTopLeftMm,
  normalizeAngleDeg,
  rotateTopLeftAroundCenterMm,
  snapProtractorAngleDeg,
} from '@/utils/transformMath';
import { mmToPx, pxToMm, roundMm, SCREEN_DPI } from '@/utils/units';
import { getProtractorOuterRadiusPx } from './RotationProtractorLayer';

const PT_TO_MM = 25.4 / 72;

interface ShapeRotationSession {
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
  isCenteredShape: boolean;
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

function getDashPattern(dashStyle: ShapeDashStyle | undefined, strokePx: number): number[] | undefined {
  const unit = Math.max(2, strokePx * 1.6);
  if (dashStyle === 'dashed') return [unit * 3, unit * 2];
  if (dashStyle === 'dotted') return [unit * 0.8, unit * 1.5];
  if (dashStyle === 'dashdot') return [unit * 3, unit * 1.5, unit * 0.8, unit * 1.5];
  return undefined;
}

function getShadowProps(preset: ShapeShadowPreset | undefined) {
  if (preset === 'soft') {
    return { shadowEnabled: true, shadowColor: '#0f172a', shadowBlur: 14, shadowOffsetX: 3, shadowOffsetY: 5, shadowOpacity: 0.22 };
  }
  if (preset === 'medium') {
    return { shadowEnabled: true, shadowColor: '#0f172a', shadowBlur: 10, shadowOffsetX: 5, shadowOffsetY: 7, shadowOpacity: 0.35 };
  }
  if (preset === 'hard') {
    return { shadowEnabled: true, shadowColor: '#0f172a', shadowBlur: 2, shadowOffsetX: 6, shadowOffsetY: 6, shadowOpacity: 0.45 };
  }
  return { shadowEnabled: false };
}

function getGradientProps(item: ShapeItem, wPx: number, hPx: number, centeredOrigin: boolean) {
  const grad = item.fillGradient;
  if (!grad) {
    return {
      fill: item.fill && item.fill !== 'transparent' ? item.fill : undefined,
      fillPriority: 'color' as const,
    };
  }
  const rad = ((grad.angleDeg ?? 0) * Math.PI) / 180;
  const cx = centeredOrigin ? 0 : wPx / 2;
  const cy = centeredOrigin ? 0 : hPx / 2;
  const rx = (Math.cos(rad) * wPx) / 2;
  const ry = (Math.sin(rad) * hPx) / 2;
  return {
    fill: undefined,
    fillPriority: 'linear-gradient' as const,
    fillLinearGradientStartPoint: { x: cx - rx, y: cy - ry },
    fillLinearGradientEndPoint: { x: cx + rx, y: cy + ry },
    fillLinearGradientColorStops: [0, grad.from, 1, grad.to],
  };
}

interface ShapeNodeProps {
  item: ShapeItem;
  isSelected: boolean;
  isInteractive: boolean;
  zoomScale: number;
  shiftKeyPressed: boolean;
  onSelect: (shiftKey: boolean) => void;
  onRotationHudChange?: (hud: ActiveRotationHud | null) => void;
  onUpdate: (partial: Partial<Omit<ShapeItem, 'id' | 'kind' | 'shapeType'>>) => void;
}

function ShapeNode({
  item,
  isSelected,
  isInteractive,
  zoomScale,
  shiftKeyPressed,
  onSelect,
  onRotationHudChange,
  onUpdate,
}: ShapeNodeProps) {
  // Always positive scale (1, 1) on the Transformer-attached node so flip never glitches Transformer
  const nodeRef = useRef<Konva.Node | null>(null);
  const trRef = useRef<Konva.Transformer | null>(null);
  const rotSessionRef = useRef<ShapeRotationSession | null>(null);

  useEffect(() => {
    if (isSelected && isInteractive && trRef.current && nodeRef.current) {
      trRef.current.nodes([nodeRef.current]);
      trRef.current.getLayer()?.batchDraw();
    }
  }, [
    isSelected,
    isInteractive,
    item.shapeType,
    item.widthMm,
    item.heightMm,
    item.svgPathData,
    item.flipX,
    item.flipY,
  ]);

  const xPx = mmToPx(item.xMm, SCREEN_DPI);
  const yPx = mmToPx(item.yMm, SCREEN_DPI);
  const wPx = Math.max(1, mmToPx(item.widthMm, SCREEN_DPI));
  const hPx = Math.max(1, mmToPx(item.heightMm, SCREEN_DPI));
  const strokePx =
    item.stroke && item.stroke !== 'transparent' && item.strokeWidthMm > 0
      ? Math.max(mmToPx(item.strokeWidthMm, SCREEN_DPI), 0.75 / zoomScale)
      : 0;
  const strokeVal = strokePx > 0 ? item.stroke : undefined;
  const dash = getDashPattern(item.dashStyle, strokePx);
  const shadow = getShadowProps(item.shadowPreset);
  const innerSignX = item.flipX ? -1 : 1;
  const innerSignY = item.flipY ? -1 : 1;

  const isCenteredShape =
    item.shapeType === 'ellipse' || item.shapeType === 'polygon' || item.shapeType === 'star';
  const fillProps = getGradientProps(item, wPx, hPx, isCenteredShape);

  const commonDragEnd = (e: Konva.KonvaEventObject<DragEvent>) => {
    if (isCenteredShape) {
      onUpdate({
        xMm: pxToMm(e.target.x() - wPx / 2, SCREEN_DPI),
        yMm: pxToMm(e.target.y() - hPx / 2, SCREEN_DPI),
      });
    } else {
      onUpdate({
        xMm: pxToMm(e.target.x(), SCREEN_DPI),
        yMm: pxToMm(e.target.y(), SCREEN_DPI),
      });
    }
  };

  const handleTransformStart = () => {
    const node = nodeRef.current;
    if (!node || trRef.current?.getActiveAnchor() !== 'rotater') {
      rotSessionRef.current = null;
      return;
    }

    const center = isCenteredShape
      ? { cxMm: item.xMm + item.widthMm / 2, cyMm: item.yMm + item.heightMm / 2 }
      : computeCenterFromTopLeftMm(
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
      radiusMm: Math.max(12, Math.hypot(item.widthMm, item.heightMm) / 2),
      startPointerAngleDeg: startPtrDeg,
      lastSnappedDeg: item.rotationDeg,
      isCenteredShape,
    };
  };

  const handleTransform = () => {
    const node = nodeRef.current;
    const session = rotSessionRef.current;
    if (!node || !session || trRef.current?.getActiveAnchor() !== 'rotater') return;

    const worldPtr = getWorldPointerPx(node);
    if (!worldPtr) return;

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

    if (session.isCenteredShape) {
      node.position({ x: cxPx, y: cyPx });
      node.rotation(snappedDeg);
    } else {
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
    }
    trRef.current.forceUpdate();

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
  };

  const handleTransformEnd = () => {
    const node = nodeRef.current;
    const session = rotSessionRef.current;
    rotSessionRef.current = null;
    onRotationHudChange?.(null);
    if (!node) return;

    const sx = Math.abs(node.scaleX());
    const sy = Math.abs(node.scaleY());
    // ALWAYS reset Transformer-attached node to positive (1, 1)
    node.scaleX(1);
    node.scaleY(1);

    if (session) {
      if (session.isCenteredShape) {
        onUpdate({ rotationDeg: session.lastSnappedDeg });
      } else {
        const nextPos = rotateTopLeftAroundCenterMm(
          session.startXMm,
          session.startYMm,
          session.widthMm,
          session.heightMm,
          session.startRotationDeg,
          session.lastSnappedDeg
        );
        onUpdate({
          xMm: nextPos.xMm,
          yMm: nextPos.yMm,
          rotationDeg: nextPos.rotationDeg,
        });
      }
      return;
    }

    const finalRot = normalizeAngleDeg(node.rotation());

    if (item.shapeType === 'line' || item.shapeType === 'arrow') {
      const nextX2Mm = roundMm((item.x2Mm ?? item.widthMm) * sx, 2);
      const nextY2Mm = roundMm((item.y2Mm ?? item.heightMm) * sy, 2);
      onUpdate({
        xMm: pxToMm(node.x(), SCREEN_DPI),
        yMm: pxToMm(node.y(), SCREEN_DPI),
        widthMm: nextX2Mm,
        heightMm: nextY2Mm,
        x2Mm: nextX2Mm,
        y2Mm: nextY2Mm,
        rotationDeg: finalRot,
      });
      return;
    }

    const nextW = Math.max(1, pxToMm(wPx * sx, SCREEN_DPI));
    const nextH = Math.max(1, pxToMm(hPx * sy, SCREEN_DPI));
    if (isCenteredShape) {
      onUpdate({
        xMm: pxToMm(node.x(), SCREEN_DPI) - nextW / 2,
        yMm: pxToMm(node.y(), SCREEN_DPI) - nextH / 2,
        widthMm: nextW,
        heightMm: nextH,
        rotationDeg: finalRot,
      });
      return;
    }

    onUpdate({
      xMm: pxToMm(node.x(), SCREEN_DPI),
      yMm: pxToMm(node.y(), SCREEN_DPI),
      widthMm: nextW,
      heightMm: nextH,
      rotationDeg: finalRot,
    });
  };

  return (
    <>
      {item.shapeType === 'rect' && (
        <Rect
          ref={(n) => {
            nodeRef.current = n;
          }}
          x={xPx}
          y={yPx}
          width={wPx}
          height={hPx}
          rotation={item.rotationDeg}
          cornerRadius={mmToPx(item.cornerRadiusMm ?? 0, SCREEN_DPI)}
          {...fillProps}
          stroke={strokeVal}
          strokeWidth={strokePx}
          dash={dash}
          opacity={item.opacity ?? 1}
          {...shadow}
          draggable={isInteractive}
          perfectDrawEnabled={false}
          onClick={(e) => onSelect(Boolean(e.evt?.shiftKey))}
          onTap={() => onSelect(false)}
          onDragEnd={commonDragEnd}
          onTransformStart={handleTransformStart}
          onTransform={handleTransform}
          onTransformEnd={handleTransformEnd}
        />
      )}

      {isCenteredShape && (
        <Group
          ref={(n) => {
            nodeRef.current = n;
          }}
          x={xPx + wPx / 2}
          y={yPx + hPx / 2}
          rotation={item.rotationDeg}
          opacity={item.opacity ?? 1}
          draggable={isInteractive}
          onClick={(e) => onSelect(Boolean(e.evt?.shiftKey))}
          onTap={() => onSelect(false)}
          onDragEnd={commonDragEnd}
          onTransformStart={handleTransformStart}
          onTransform={handleTransform}
          onTransformEnd={handleTransformEnd}
        >
          {item.shapeType === 'ellipse' && (
            <Ellipse
              x={0}
              y={0}
              radiusX={Math.max(1, wPx / 2)}
              radiusY={Math.max(1, hPx / 2)}
              scaleX={innerSignX}
              scaleY={innerSignY}
              {...fillProps}
              stroke={strokeVal}
              strokeWidth={strokePx}
              dash={dash}
              {...shadow}
              perfectDrawEnabled={false}
            />
          )}

          {item.shapeType === 'polygon' && (
            <RegularPolygon
              x={0}
              y={0}
              sides={Math.min(24, Math.max(3, Math.round(item.sides ?? 6)))}
              radius={Math.max(1, Math.min(wPx, hPx) / 2)}
              scaleX={innerSignX}
              scaleY={innerSignY}
              {...fillProps}
              stroke={strokeVal}
              strokeWidth={strokePx}
              dash={dash}
              {...shadow}
              perfectDrawEnabled={false}
            />
          )}

          {item.shapeType === 'star' && (
            <Star
              x={0}
              y={0}
              numPoints={Math.min(12, Math.max(3, Math.round(item.sides ?? 5)))}
              innerRadius={Math.max(1, Math.min(wPx, hPx) * 0.22)}
              outerRadius={Math.max(2, Math.min(wPx, hPx) / 2)}
              scaleX={innerSignX}
              scaleY={innerSignY}
              {...fillProps}
              stroke={strokeVal}
              strokeWidth={strokePx}
              dash={dash}
              {...shadow}
              perfectDrawEnabled={false}
            />
          )}
        </Group>
      )}

      {item.shapeType === 'path' && item.svgPathData && (() => {
        const baseW = Math.max(0.001, item.baseWidthMm ?? item.widthMm);
        const baseH = Math.max(0.001, item.baseHeightMm ?? item.heightMm);
        const sxPath = wPx / baseW;
        const syPath = hPx / baseH;
        const pathFillProps = getGradientProps(item, baseW, baseH, false);
        const screenStrokePx = strokePx > 0 ? Math.max(0.75, strokePx * zoomScale) : 0;
        const screenDash = getDashPattern(item.dashStyle, screenStrokePx);
        return (
          <Group
            ref={(n) => {
              nodeRef.current = n;
            }}
            x={xPx}
            y={yPx}
            rotation={item.rotationDeg}
            opacity={item.opacity ?? 1}
            draggable={isInteractive}
            onClick={(e) => onSelect(Boolean(e.evt?.shiftKey))}
            onTap={() => onSelect(false)}
            onDragEnd={commonDragEnd}
            onTransformStart={handleTransformStart}
            onTransform={handleTransform}
            onTransformEnd={handleTransformEnd}
          >
            <Path
              data={item.svgPathData}
              x={item.flipX ? wPx : 0}
              y={item.flipY ? hPx : 0}
              scaleX={innerSignX * sxPath}
              scaleY={innerSignY * syPath}
              fillRule="evenodd"
              {...pathFillProps}
              stroke={strokeVal}
              strokeWidth={screenStrokePx}
              strokeScaleEnabled={false}
              hitStrokeWidth={Math.max(12, screenStrokePx)}
              dash={screenDash}
              lineJoin="round"
              lineCap="round"
              {...shadow}
              perfectDrawEnabled={false}
            />
          </Group>
        );
      })()}

      {item.shapeType === 'arrow' && (
        <Arrow
          ref={(n) => {
            nodeRef.current = n;
          }}
          x={xPx}
          y={yPx}
          points={[
            0,
            0,
            mmToPx(item.x2Mm ?? item.widthMm, SCREEN_DPI),
            mmToPx(item.y2Mm ?? item.heightMm, SCREEN_DPI),
          ]}
          rotation={item.rotationDeg}
          fill={item.stroke && item.stroke !== 'transparent' ? item.stroke : '#0f172a'}
          stroke={item.stroke && item.stroke !== 'transparent' ? item.stroke : '#0f172a'}
          strokeWidth={Math.max(strokePx, 2 / zoomScale)}
          pointerLength={Math.max(10 / zoomScale, strokePx * 4)}
          pointerWidth={Math.max(10 / zoomScale, strokePx * 4)}
          hitStrokeWidth={12 / zoomScale}
          dash={dash}
          opacity={item.opacity ?? 1}
          {...shadow}
          draggable={isInteractive}
          perfectDrawEnabled={false}
          onClick={(e) => onSelect(Boolean(e.evt?.shiftKey))}
          onTap={() => onSelect(false)}
          onDragEnd={commonDragEnd}
          onTransformStart={handleTransformStart}
          onTransform={handleTransform}
          onTransformEnd={handleTransformEnd}
        />
      )}

      {item.shapeType === 'line' && (
        <Line
          ref={(n) => {
            nodeRef.current = n;
          }}
          x={xPx}
          y={yPx}
          points={[
            0,
            0,
            mmToPx(item.x2Mm ?? item.widthMm, SCREEN_DPI),
            mmToPx(item.y2Mm ?? item.heightMm, SCREEN_DPI),
          ]}
          rotation={item.rotationDeg}
          stroke={item.stroke && item.stroke !== 'transparent' ? item.stroke : '#0f172a'}
          strokeWidth={Math.max(strokePx, 1.5 / zoomScale)}
          hitStrokeWidth={12 / zoomScale}
          dash={dash}
          lineCap="round"
          opacity={item.opacity ?? 1}
          {...shadow}
          draggable={isInteractive}
          perfectDrawEnabled={false}
          onClick={(e) => onSelect(Boolean(e.evt?.shiftKey))}
          onTap={() => onSelect(false)}
          onDragEnd={commonDragEnd}
          onTransformStart={handleTransformStart}
          onTransform={handleTransform}
          onTransformEnd={handleTransformEnd}
        />
      )}

      {isSelected && isInteractive && (
        <Transformer
          ref={trRef}
          rotateEnabled
          rotateAnchorOffset={28}
          boundBoxFunc={(oldBox, newBox) => {
            if (Math.abs(newBox.width) < 6 && Math.abs(newBox.height) < 6) {
              return oldBox;
            }
            return newBox;
          }}
        />
      )}
    </>
  );
}

interface TextNodeProps {
  item: TextItem;
  isSelected: boolean;
  isInteractive: boolean;
  isEditing: boolean;
  zoomScale: number;
  shiftKeyPressed: boolean;
  onSelect: (shiftKey: boolean) => void;
  onStartEdit: () => void;
  onRotationHudChange?: (hud: ActiveRotationHud | null) => void;
  onUpdate: (partial: Partial<Omit<TextItem, 'id' | 'kind'>>) => void;
}

function TextNode({
  item,
  isSelected,
  isInteractive,
  isEditing,
  zoomScale,
  shiftKeyPressed,
  onSelect,
  onStartEdit,
  onRotationHudChange,
  onUpdate,
}: TextNodeProps) {
  const groupRef = useRef<Konva.Group | null>(null);
  const textRef = useRef<Konva.Text | null>(null);
  const trRef = useRef<Konva.Transformer | null>(null);
  const rotSessionRef = useRef<ShapeRotationSession | null>(null);

  useEffect(() => {
    if (isSelected && isInteractive && !isEditing && trRef.current && groupRef.current) {
      trRef.current.nodes([groupRef.current]);
      trRef.current.getLayer()?.batchDraw();
    }
  }, [isSelected, isInteractive, isEditing, item.text, item.fontSizePt, item.flipX, item.flipY]);

  const fontSizePx = mmToPx(item.fontSizePt * PT_TO_MM, SCREEN_DPI);
  const strokePx =
    item.stroke && item.stroke !== 'transparent' && (item.strokeWidthMm ?? 0) > 0
      ? Math.max(mmToPx(item.strokeWidthMm ?? 0.2, SCREEN_DPI), 0.5 / zoomScale)
      : 0;
  const textW = textRef.current?.width() ?? 0;
  const textH = textRef.current?.height() ?? 0;

  return (
    <>
      <Group
        ref={groupRef}
        x={mmToPx(item.xMm, SCREEN_DPI)}
        y={mmToPx(item.yMm, SCREEN_DPI)}
        rotation={item.rotationDeg}
        opacity={isEditing ? 0.15 : (item.opacity ?? 1)}
        draggable={isInteractive && !isEditing}
        onClick={(e) => onSelect(Boolean(e.evt?.shiftKey))}
        onTap={() => onSelect(false)}
        onDblClick={onStartEdit}
        onDblTap={onStartEdit}
        onDragEnd={(e) => {
          onUpdate({
            xMm: pxToMm(e.target.x(), SCREEN_DPI),
            yMm: pxToMm(e.target.y(), SCREEN_DPI),
          });
        }}
        onTransformStart={() => {
          const node = groupRef.current;
          const tNode = textRef.current;
          if (!node || !tNode || trRef.current?.getActiveAnchor() !== 'rotater') {
            rotSessionRef.current = null;
            return;
          }
          const wMm = pxToMm(tNode.width(), SCREEN_DPI);
          const hMm = pxToMm(tNode.height(), SCREEN_DPI);
          const center = computeCenterFromTopLeftMm(
            item.xMm,
            item.yMm,
            wMm,
            hMm,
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
            widthMm: wMm,
            heightMm: hMm,
            centerXMm: center.cxMm,
            centerYMm: center.cyMm,
            radiusMm: Math.max(15, Math.hypot(wMm, hMm) / 2),
            startPointerAngleDeg: startPtrDeg,
            lastSnappedDeg: item.rotationDeg,
            isCenteredShape: false,
          };
        }}
        onTransform={() => {
          const node = groupRef.current;
          const session = rotSessionRef.current;
          if (!node || !session || trRef.current?.getActiveAnchor() !== 'rotater') return;
          const worldPtr = getWorldPointerPx(node);
          if (!worldPtr) return;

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
        }}
        onTransformEnd={() => {
          const node = groupRef.current;
          const session = rotSessionRef.current;
          rotSessionRef.current = null;
          onRotationHudChange?.(null);
          if (!node) return;
          const scale = (Math.abs(node.scaleX()) + Math.abs(node.scaleY())) / 2;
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
            onUpdate({
              xMm: nextPos.xMm,
              yMm: nextPos.yMm,
              rotationDeg: nextPos.rotationDeg,
            });
            return;
          }

          onUpdate({
            xMm: pxToMm(node.x(), SCREEN_DPI),
            yMm: pxToMm(node.y(), SCREEN_DPI),
            fontSizePt: Math.max(4, roundMm(item.fontSizePt * scale, 1)),
            rotationDeg: normalizeAngleDeg(node.rotation()),
          });
        }}
      >
        <Text
          ref={textRef}
          x={0}
          y={0}
          text={item.text}
          fontSize={fontSizePx}
          fontFamily={item.fontFamily}
          fontStyle={item.fontStyle}
          fill={item.fill}
          stroke={strokePx > 0 ? item.stroke : undefined}
          strokeWidth={strokePx}
          offsetX={item.flipX ? textW : 0}
          offsetY={item.flipY ? textH : 0}
          scaleX={item.flipX ? -1 : 1}
          scaleY={item.flipY ? -1 : 1}
          perfectDrawEnabled={false}
        />
      </Group>

      {isSelected && isInteractive && !isEditing && (
        <Transformer
          ref={trRef}
          rotateEnabled
          rotateAnchorOffset={28}
          enabledAnchors={['top-left', 'top-right', 'bottom-left', 'bottom-right']}
        />
      )}
    </>
  );
}

interface ShapesAndTextLayerProps {
  layer: LayerMetadata;
  shapeItems: ShapeItem[];
  textItems: TextItem[];
  selectedItemId: string | null;
  editingTextId: string | null;
  zoomScale: number;
  shiftKeyPressed?: boolean;
  allowSelection: boolean;
  onSelectItem: (id: string, shiftKey?: boolean) => void;
  onStartEditText: (item: TextItem) => void;
  onRotationHudChange?: (hud: ActiveRotationHud | null) => void;
  onUpdateShape: (id: string, partial: Partial<Omit<ShapeItem, 'id' | 'kind' | 'shapeType'>>) => void;
  onUpdateText: (id: string, partial: Partial<Omit<TextItem, 'id' | 'kind'>>) => void;
}

export function ShapesAndTextLayer({
  layer,
  shapeItems,
  textItems,
  selectedItemId,
  editingTextId,
  zoomScale,
  shiftKeyPressed = false,
  allowSelection,
  onSelectItem,
  onStartEditText,
  onRotationHudChange,
  onUpdateShape,
  onUpdateText,
}: ShapesAndTextLayerProps) {
  if (!layer.visible || (shapeItems.length === 0 && textItems.length === 0)) {
    return null;
  }

  const isInteractive = allowSelection && !layer.locked;

  return (
    <Layer listening={isInteractive}>
      {shapeItems.map((shape) => (
        <ShapeNode
          key={shape.id}
          item={shape}
          isSelected={shape.id === selectedItemId}
          isInteractive={isInteractive}
          zoomScale={zoomScale}
          shiftKeyPressed={shiftKeyPressed}
          onSelect={(shift) => {
            if (isInteractive) onSelectItem(shape.id, shift);
          }}
          onRotationHudChange={onRotationHudChange}
          onUpdate={(partial) => onUpdateShape(shape.id, partial)}
        />
      ))}

      {textItems.map((txt) => (
        <TextNode
          key={txt.id}
          item={txt}
          isSelected={txt.id === selectedItemId}
          isInteractive={isInteractive}
          isEditing={txt.id === editingTextId}
          zoomScale={zoomScale}
          shiftKeyPressed={shiftKeyPressed}
          onSelect={(shift) => {
            if (isInteractive) onSelectItem(txt.id, shift);
          }}
          onStartEdit={() => {
            if (isInteractive) onStartEditText(txt);
          }}
          onRotationHudChange={onRotationHudChange}
          onUpdate={(partial) => onUpdateText(txt.id, partial)}
        />
      ))}
    </Layer>
  );
}
