'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CircleDot,
  Layers,
  Loader2,
  MoveHorizontal,
  RefreshCw,
  Scissors,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Switch';
import { autoTraceApi } from '@/services/prepressApi';
import type {
  ArtworkItem,
  AutoTraceApiResponse,
  DieCutMode,
  DieCutRequestOptions,
  KeychainHolePosition,
  KeychainHoleStyle,
  StandeeBaseShape,
} from '@/types/prepress';

interface DieCutModalProps {
  open: boolean;
  artwork: ArtworkItem;
  initialMode?: DieCutMode;
  initialOffsetMm: number;
  chokeMm: number;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (options: DieCutRequestOptions, precomputed?: AutoTraceApiResponse) => void;
}

const MODE_CARDS: Array<{
  id: DieCutMode;
  title: string;
  subtitle: string;
}> = [
  { id: 'standard', title: 'ไดคัดธรรมดา', subtitle: 'ตัดรอบชิ้นงานตาม Offset' },
  { id: 'keychain', title: 'ไดคัดพวงกุญแจ', subtitle: 'เพิ่มติ่ง + เจาะรูใส่ห่วง' },
  { id: 'standee', title: 'สแตนดี้พร้อมฐาน', subtitle: 'ขาเสียบ 1-2 ขา + ฐานมีช่อง' },
];

const HOLE_DIAMETER_PRESETS = [2.5, 3.0, 3.5, 4.0];
const ACRYLIC_THICKNESS_PRESETS = [2.0, 3.0, 4.0, 5.0];

const HOLE_POSITION_PRESETS: Array<{ id: Exclude<KeychainHolePosition, 'custom'>; label: string }> = [
  { id: 'top_left', label: 'ซ้ายบน' },
  { id: 'top_center', label: 'บนกลาง' },
  { id: 'top_right', label: 'ขวาบน' },
  { id: 'left', label: 'ซ้าย' },
  { id: 'right', label: 'ขวา' },
];

function clientToSvgMm(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
  vbX: number,
  vbY: number,
  vbW: number,
  vbH: number
): { xMm: number; yMm: number } | null {
  const rect = svg.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0 || vbW <= 0 || vbH <= 0) return null;

  // Match SVG preserveAspectRatio="xMidYMid meet" letterboxing exactly
  const scale = Math.min(rect.width / vbW, rect.height / vbH);
  const drawnW = vbW * scale;
  const drawnH = vbH * scale;
  const offsetLeft = rect.left + (rect.width - drawnW) / 2;
  const offsetTop = rect.top + (rect.height - drawnH) / 2;

  return {
    xMm: vbX + (clientX - offsetLeft) / scale,
    yMm: vbY + (clientY - offsetTop) / scale,
  };
}

export function DieCutModal({
  open,
  artwork,
  initialMode = 'standard',
  initialOffsetMm,
  chokeMm,
  isSubmitting,
  onClose,
  onConfirm,
}: DieCutModalProps) {
  const [dieCutMode, setDieCutMode] = useState<DieCutMode>(initialMode);
  const [offsetMm, setOffsetMm] = useState<number>(initialOffsetMm);

  // Keychain settings
  const [holeStyle, setHoleStyle] = useState<KeychainHoleStyle>('ear');
  const [holePosition, setHolePosition] = useState<KeychainHolePosition>('top_center');
  const [holeDiameterMm, setHoleDiameterMm] = useState<number>(3.0);
  const [holeEarBorderMm, setHoleEarBorderMm] = useState<number>(2.5);
  const [holeXMm, setHoleXMm] = useState<number | null>(null);
  const [holeYMm, setHoleYMm] = useState<number | null>(null);

  // Standee settings
  const [standeeTabCount, setStandeeTabCount] = useState<1 | 2>(1);
  const [standeeTabWidthMm, setStandeeTabWidthMm] = useState<number>(
    Math.min(24, Math.max(8, Math.round(artwork.widthMm * 0.35)))
  );
  const [tabWidthEdited, setTabWidthEdited] = useState<boolean>(false);
  const [standeeTabHeightMm, setStandeeTabHeightMm] = useState<number>(3.2);
  const [standeeMaterialThicknessMm, setStandeeMaterialThicknessMm] = useState<number>(3.0);
  const [standeeSlotToleranceMm, setStandeeSlotToleranceMm] = useState<number>(-0.1);
  const [standeeTabOffsetXMm, setStandeeTabOffsetXMm] = useState<number>(0);
  const [standeeTabSpacingMm, setStandeeTabSpacingMm] = useState<number>(
    Math.max(8, Math.min(30, Math.round(artwork.widthMm * 0.25)))
  );
  const [standeeBaseShape, setStandeeBaseShape] = useState<StandeeBaseShape>('oval');
  const [useAutoBaseSize, setUseAutoBaseSize] = useState<boolean>(true);
  const [standeeBaseWidthMm, setStandeeBaseWidthMm] = useState<number>(
    Math.max(40, Math.round(artwork.widthMm * 0.8))
  );
  const [standeeBaseHeightMm, setStandeeBaseHeightMm] = useState<number>(
    Math.max(24, Math.round(artwork.widthMm * 0.36))
  );
  const [createStandeeBase, setCreateStandeeBase] = useState<boolean>(true);

  // Live preview state
  const [previewResult, setPreviewResult] = useState<AutoTraceApiResponse | null>(null);
  const [previewSignature, setPreviewSignature] = useState<string>('');
  const [isPreviewLoading, setIsPreviewLoading] = useState<boolean>(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [isDraggingHandle, setIsDraggingHandle] = useState<boolean>(false);

  const reqCounterRef = useRef<number>(0);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const currentOptions: DieCutRequestOptions = useMemo(
    () => ({
      offsetMm: Math.max(0, Number.isFinite(offsetMm) ? offsetMm : 0),
      chokeMm,
      dieCutMode,
      holeDiameterMm: Math.min(20, Math.max(1, Number.isFinite(holeDiameterMm) ? holeDiameterMm : 3)),
      holeEarBorderMm: Math.min(
        15,
        Math.max(0.8, Number.isFinite(holeEarBorderMm) ? holeEarBorderMm : 2.5)
      ),
      holeStyle,
      holePosition,
      holeXMm,
      holeYMm,
      standeeTabCount,
      standeeTabWidthMm: Math.min(
        200,
        Math.max(4, Number.isFinite(standeeTabWidthMm) ? standeeTabWidthMm : 20)
      ),
      standeeTabHeightMm: Math.min(
        25,
        Math.max(1.5, Number.isFinite(standeeTabHeightMm) ? standeeTabHeightMm : 3.2)
      ),
      standeeMaterialThicknessMm: Math.min(
        20,
        Math.max(1, Number.isFinite(standeeMaterialThicknessMm) ? standeeMaterialThicknessMm : 3)
      ),
      standeeSlotToleranceMm: Math.min(
        1,
        Math.max(-1, Number.isFinite(standeeSlotToleranceMm) ? standeeSlotToleranceMm : -0.1)
      ),
      standeeTabOffsetXMm: Number.isFinite(standeeTabOffsetXMm) ? standeeTabOffsetXMm : 0,
      standeeTabSpacingMm: Math.min(
        250,
        Math.max(2, Number.isFinite(standeeTabSpacingMm) ? standeeTabSpacingMm : 16)
      ),
      standeeBaseShape,
      standeeBaseWidthMm: useAutoBaseSize ? null : Math.max(20, standeeBaseWidthMm),
      standeeBaseHeightMm: useAutoBaseSize ? null : Math.max(12, standeeBaseHeightMm),
      createStandeeBase,
    }),
    [
      offsetMm,
      chokeMm,
      dieCutMode,
      holeDiameterMm,
      holeEarBorderMm,
      holeStyle,
      holePosition,
      holeXMm,
      holeYMm,
      standeeTabCount,
      standeeTabWidthMm,
      standeeTabHeightMm,
      standeeMaterialThicknessMm,
      standeeSlotToleranceMm,
      standeeTabOffsetXMm,
      standeeTabSpacingMm,
      standeeBaseShape,
      useAutoBaseSize,
      standeeBaseWidthMm,
      standeeBaseHeightMm,
      createStandeeBase,
    ]
  );

  const optionsSignature = useMemo(
    () =>
      JSON.stringify({
        artworkId: artwork.id,
        offsetMm: currentOptions.offsetMm,
        chokeMm: currentOptions.chokeMm,
        dieCutMode: currentOptions.dieCutMode,
        holeDiameterMm: currentOptions.holeDiameterMm,
        holeEarBorderMm: currentOptions.holeEarBorderMm,
        holeStyle: currentOptions.holeStyle,
        holePosition: currentOptions.holePosition,
        holeXMm: currentOptions.holeXMm,
        holeYMm: currentOptions.holeYMm,
        standeeTabCount: currentOptions.standeeTabCount,
        standeeTabWidthMm: currentOptions.standeeTabWidthMm,
        standeeTabHeightMm: currentOptions.standeeTabHeightMm,
        standeeMaterialThicknessMm: currentOptions.standeeMaterialThicknessMm,
        standeeSlotToleranceMm: currentOptions.standeeSlotToleranceMm,
        standeeTabOffsetXMm: currentOptions.standeeTabOffsetXMm,
        standeeTabSpacingMm: currentOptions.standeeTabSpacingMm,
        standeeBaseShape: currentOptions.standeeBaseShape,
        standeeBaseWidthMm: currentOptions.standeeBaseWidthMm,
        standeeBaseHeightMm: currentOptions.standeeBaseHeightMm,
      }),
    [artwork.id, currentOptions]
  );

  const runPreview = useCallback(async () => {
    const reqId = reqCounterRef.current + 1;
    reqCounterRef.current = reqId;
    setIsPreviewLoading(true);
    setPreviewError(null);
    try {
      const res = await autoTraceApi(artwork, currentOptions);
      if (reqCounterRef.current !== reqId) return;
      setPreviewResult(res);
      setPreviewSignature(optionsSignature);
    } catch (err) {
      if (reqCounterRef.current !== reqId) return;
      setPreviewError(err instanceof Error ? err.message : 'ไม่สามารถคำนวณเส้นไดคัทได้');
    } finally {
      if (reqCounterRef.current === reqId) {
        setIsPreviewLoading(false);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artwork, optionsSignature]);

  useEffect(() => {
    if (!open) return;
    const delay = isDraggingHandle ? 180 : 280;
    const timer = window.setTimeout(() => {
      void runPreview();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [open, runPreview, isDraggingHandle]);

  const standeeBaseLayout = useMemo(() => {
    const base = previewResult?.standee_base;
    if (dieCutMode !== 'standee' || !base) return null;
    const dieMaxY = previewResult?.die_cut_bounds_mm?.max_y_mm ?? artwork.heightMm + offsetMm;
    const gapMm = Math.max(8, artwork.heightMm * 0.12);
    return {
      xMm: artwork.widthMm / 2 - base.width_mm / 2,
      yMm: dieMaxY + gapMm,
      base,
    };
  }, [dieCutMode, previewResult, artwork.widthMm, artwork.heightMm, offsetMm]);

  const viewBox = useMemo(() => {
    const b = previewResult?.die_cut_bounds_mm;
    let minX = Math.min(0, b ? b.min_x_mm : -offsetMm);
    let minY = Math.min(0, b ? b.min_y_mm : -offsetMm);
    let maxX = Math.max(artwork.widthMm, b ? b.max_x_mm : artwork.widthMm + offsetMm);
    let maxY = Math.max(artwork.heightMm, b ? b.max_y_mm : artwork.heightMm + offsetMm);

    if (dieCutMode === 'keychain') {
      const hx =
        holePosition === 'custom' && holeXMm !== null
          ? holeXMm
          : previewResult?.hole_center_mm?.x_mm;
      const hy =
        holePosition === 'custom' && holeYMm !== null
          ? holeYMm
          : previewResult?.hole_center_mm?.y_mm;
      if (hx !== undefined && hy !== undefined) {
        const padR = currentOptions.holeDiameterMm / 2 + currentOptions.holeEarBorderMm + 2;
        minX = Math.min(minX, hx - padR);
        minY = Math.min(minY, hy - padR);
        maxX = Math.max(maxX, hx + padR);
        maxY = Math.max(maxY, hy + padR);
      }
    }

    if (standeeBaseLayout) {
      minX = Math.min(minX, standeeBaseLayout.xMm);
      maxX = Math.max(maxX, standeeBaseLayout.xMm + standeeBaseLayout.base.width_mm);
      maxY = Math.max(maxY, standeeBaseLayout.yMm + standeeBaseLayout.base.height_mm);
    }

    const pad = Math.max(6, Math.max(maxX - minX, maxY - minY) * 0.08);
    return {
      x: minX - pad,
      y: minY - pad,
      w: Math.max(10, maxX - minX + pad * 2),
      h: Math.max(10, maxY - minY + pad * 2),
    };
  }, [
    previewResult,
    artwork.widthMm,
    artwork.heightMm,
    offsetMm,
    dieCutMode,
    holePosition,
    holeXMm,
    holeYMm,
    currentOptions.holeDiameterMm,
    currentOptions.holeEarBorderMm,
    standeeBaseLayout,
  ]);

  const applyPointerToPreview = useCallback(
    (clientX: number, clientY: number) => {
      const svg = svgRef.current;
      if (!svg) return;
      const pt = clientToSvgMm(svg, clientX, clientY, viewBox.x, viewBox.y, viewBox.w, viewBox.h);
      if (!pt) return;

      if (dieCutMode === 'keychain') {
        const clampedX = Math.max(-offsetMm - 10, Math.min(artwork.widthMm + offsetMm + 10, pt.xMm));
        const clampedY = Math.max(-offsetMm - 10, Math.min(artwork.heightMm + offsetMm + 10, pt.yMm));
        setHolePosition('custom');
        setHoleXMm(Math.round(clampedX * 10) / 10);
        setHoleYMm(Math.round(clampedY * 10) / 10);
      } else if (dieCutMode === 'standee') {
        const maxShift = Math.max(10, artwork.widthMm * 0.45);
        const shift = pt.xMm - artwork.widthMm / 2;
        const clamped = Math.max(-maxShift, Math.min(maxShift, shift));
        setStandeeTabOffsetXMm(Math.round(clamped * 2) / 2);
      }
    },
    [dieCutMode, viewBox, offsetMm, artwork.widthMm, artwork.heightMm]
  );

  if (!open) return null;

  const isPreviewFresh = previewResult !== null && previewSignature === optionsSignature;
  const activeHoleCenter =
    holePosition === 'custom' && holeXMm !== null && holeYMm !== null
      ? { x_mm: holeXMm, y_mm: holeYMm }
      : previewResult?.hole_center_mm ?? null;

  const handleSelectTabCount = (count: 1 | 2) => {
    setStandeeTabCount(count);
    if (!tabWidthEdited) {
      if (count === 1) {
        setStandeeTabWidthMm(Math.min(24, Math.max(8, Math.round(artwork.widthMm * 0.35))));
      } else {
        setStandeeTabWidthMm(Math.min(16, Math.max(6, Math.round(artwork.widthMm * 0.2))));
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm(currentOptions, isPreviewFresh ? previewResult : undefined);
  };

  const maxOffsetShift = Math.max(15, Math.round(artwork.widthMm * 0.45));
  const strokeWidthSvg = Math.max(0.25, Math.max(viewBox.w, viewBox.h) * 0.006);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="diecut-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm dark:bg-slate-950/75"
    >
      <form
        onSubmit={handleSubmit}
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Scissors className="h-4 w-4 text-fuchsia-600 dark:text-fuchsia-400" />
            <div>
              <h2
                id="diecut-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                ตั้งค่า Auto Die-Cut (ธรรมดา / พวงกุญแจ / สแตนดี้พร้อมฐาน)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {artwork.name} ({artwork.widthMm} × {artwork.heightMm} mm) · หน่วยมิลลิเมตรจริงสำหรับงานอะคริลิกและสติกเกอร์
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 3 Mode Selector Cards */}
        <div className="grid shrink-0 grid-cols-3 gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
          {MODE_CARDS.map((card) => {
            const active = dieCutMode === card.id;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => setDieCutMode(card.id)}
                className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                  active
                    ? 'border-fuchsia-500 bg-fuchsia-50 text-fuchsia-950 shadow-sm dark:border-fuchsia-500 dark:bg-fuchsia-500/15 dark:text-fuchsia-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${
                    active
                      ? 'bg-fuchsia-600 text-white'
                      : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {card.id === 'standard' && <Scissors className="h-4 w-4" />}
                  {card.id === 'keychain' && <CircleDot className="h-4 w-4" />}
                  {card.id === 'standee' && <Layers className="h-4 w-4" />}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold">{card.title}</div>
                  <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                    {card.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Main Content: Left Interactive Preview + Right Controls */}
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-12">
          {/* Left: Interactive SVG Millimeter Preview */}
          <div className="flex flex-col gap-2 border-b border-slate-200 bg-slate-50/60 p-4 md:col-span-6 md:border-b-0 md:border-r dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                ตัวอย่างเส้นตัดจริง (1:1 mm)
              </span>
              <button
                type="button"
                disabled={isPreviewLoading}
                onClick={() => void runPreview()}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:border-sky-400 hover:text-sky-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                <RefreshCw className={`h-3 w-3 ${isPreviewLoading ? 'animate-spin' : ''}`} />
                รีเฟรช
              </button>
            </div>

            <div
              className="relative flex min-h-[340px] flex-1 items-center justify-center overflow-hidden rounded-lg border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900"
              style={{
                backgroundImage:
                  'linear-gradient(45deg,#e2e8f0 25%,transparent 25%),linear-gradient(-45deg,#e2e8f0 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#e2e8f0 75%),linear-gradient(-45deg,transparent 75%,#e2e8f0 75%)',
                backgroundSize: '16px 16px',
                backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0',
              }}
            >
              <svg
                ref={svgRef}
                viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
                preserveAspectRatio="xMidYMid meet"
                className={`h-full max-h-[420px] w-full select-none ${
                  dieCutMode === 'keychain'
                    ? 'cursor-crosshair'
                    : dieCutMode === 'standee'
                      ? 'cursor-ew-resize'
                      : 'cursor-default'
                }`}
                onPointerDown={(e) => {
                  if (dieCutMode === 'standard') return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setIsDraggingHandle(true);
                  applyPointerToPreview(e.clientX, e.clientY);
                }}
                onPointerMove={(e) => {
                  if (!isDraggingHandle || dieCutMode === 'standard') return;
                  applyPointerToPreview(e.clientX, e.clientY);
                }}
                onPointerUp={() => setIsDraggingHandle(false)}
                onPointerCancel={() => setIsDraggingHandle(false)}
              >
                {/* Artwork Preview */}
                <image
                  href={artwork.dataUrl}
                  x={0}
                  y={0}
                  width={artwork.widthMm}
                  height={artwork.heightMm}
                  preserveAspectRatio="none"
                />

                {/* White Ink Choke preview */}
                {previewResult?.white_ink_svg_path_mm && (
                  <path
                    d={previewResult.white_ink_svg_path_mm}
                    fill="rgba(148,163,184,0.18)"
                    stroke="#64748b"
                    strokeWidth={strokeWidthSvg * 0.65}
                    strokeDasharray={`${strokeWidthSvg * 2.5} ${strokeWidthSvg * 2}`}
                    fillRule="evenodd"
                  />
                )}

                {/* Die-Cut Path preview */}
                {previewResult?.die_cut_svg_path_mm && (
                  <path
                    d={previewResult.die_cut_svg_path_mm}
                    fill="rgba(255,0,255,0.06)"
                    stroke="#FF00FF"
                    strokeWidth={strokeWidthSvg}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    fillRule="evenodd"
                  />
                )}

                {/* Keychain interactive crosshair handle */}
                {dieCutMode === 'keychain' && activeHoleCenter && (
                  <g pointerEvents="none">
                    <circle
                      cx={activeHoleCenter.x_mm}
                      cy={activeHoleCenter.y_mm}
                      r={currentOptions.holeDiameterMm / 2}
                      fill="rgba(255,255,255,0.75)"
                      stroke="#0284c7"
                      strokeWidth={strokeWidthSvg * 0.85}
                    />
                    <line
                      x1={activeHoleCenter.x_mm - currentOptions.holeDiameterMm}
                      y1={activeHoleCenter.y_mm}
                      x2={activeHoleCenter.x_mm + currentOptions.holeDiameterMm}
                      y2={activeHoleCenter.y_mm}
                      stroke="#0284c7"
                      strokeWidth={strokeWidthSvg * 0.55}
                    />
                    <line
                      x1={activeHoleCenter.x_mm}
                      y1={activeHoleCenter.y_mm - currentOptions.holeDiameterMm}
                      x2={activeHoleCenter.x_mm}
                      y2={activeHoleCenter.y_mm + currentOptions.holeDiameterMm}
                      stroke="#0284c7"
                      strokeWidth={strokeWidthSvg * 0.55}
                    />
                  </g>
                )}

                {/* Standee Matching Base Preview */}
                {standeeBaseLayout && (
                  <g transform={`translate(${standeeBaseLayout.xMm} ${standeeBaseLayout.yMm})`}>
                    <path
                      d={standeeBaseLayout.base.svg_path_local_mm}
                      fill="rgba(255,255,255,0.65)"
                      stroke="#FF00FF"
                      strokeWidth={strokeWidthSvg}
                      fillRule="evenodd"
                    />
                  </g>
                )}
              </svg>

              {isPreviewLoading && (
                <div className="pointer-events-none absolute right-2 top-2 inline-flex items-center gap-1.5 rounded-md border border-sky-200 bg-white/90 px-2 py-1 text-[10px] font-medium text-sky-700 shadow-sm dark:border-sky-800 dark:bg-slate-900/90 dark:text-sky-300">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  กำลังคำนวณ...
                </div>
              )}

              {previewError && (
                <div className="absolute inset-x-3 bottom-3 rounded-md border border-rose-300 bg-rose-50/95 px-2.5 py-1.5 text-[11px] text-rose-700 shadow dark:border-rose-700 dark:bg-rose-950/90 dark:text-rose-200">
                  {previewError}
                </div>
              )}
            </div>

            {/* Live Spec & Interaction Hint */}
            <div className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[10px] text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
              {dieCutMode === 'standard' && (
                <span>
                  เส้นสีชมพู (`die_cut`): Offset +{currentOptions.offsetMm} mm · เส้นประเทา (`white_ink_mask`): Choke {chokeMm} mm
                </span>
              )}
              {dieCutMode === 'keychain' && (
                <span className="flex flex-wrap items-center justify-between gap-1">
                  <span>
                    คลิกหรือลากบนรูปเพื่อย้ายรูใส่ห่วงได้อิสระ · รู Ø{currentOptions.holeDiameterMm.toFixed(1)} mm
                    {holeStyle === 'ear' ? ` · ขอบ ${currentOptions.holeEarBorderMm.toFixed(1)} mm` : ''}
                  </span>
                  {activeHoleCenter && (
                    <span className="font-mono text-sky-700 dark:text-sky-300">
                      ({activeHoleCenter.x_mm.toFixed(1)}, {activeHoleCenter.y_mm.toFixed(1)} mm)
                    </span>
                  )}
                </span>
              )}
              {dieCutMode === 'standee' && (
                <span className="flex flex-wrap items-center justify-between gap-1">
                  <span>
                    คลิกหรือลากแนวนอนบนรูปเพื่อเลื่อนตำแหน่งขา · {standeeTabCount} ขา (เยื้อง{' '}
                    {standeeTabOffsetXMm > 0 ? `+${standeeTabOffsetXMm}` : standeeTabOffsetXMm} mm)
                  </span>
                  {previewResult?.standee_base && (
                    <span className="font-mono text-fuchsia-700 dark:text-fuchsia-300">
                      ฐาน {previewResult.standee_base.width_mm} × {previewResult.standee_base.height_mm} mm · ช่อง{' '}
                      {previewResult.standee_base.slot_width_mm} × {previewResult.standee_base.slot_height_mm} mm
                    </span>
                  )}
                </span>
              )}
            </div>
          </div>

          {/* Right: Controls */}
          <div className="space-y-3 p-4 md:col-span-6">
            {/* Shared Offset */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
                    ระยะขอบไดคัท (Die-Cut Offset)
                  </span>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400">
                    ระยะห่างจากขอบภาพถึงเส้นตัด (mm)
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={0}
                    max={25}
                    step={0.25}
                    value={offsetMm}
                    onChange={(e) => setOffsetMm(Number(e.target.value))}
                    className="w-20 rounded border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs text-slate-900 focus:border-fuchsia-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <span className="text-[11px] text-slate-500">mm</span>
                </div>
              </div>
            </div>

            {/* Keychain Mode Controls */}
            {dieCutMode === 'keychain' && (
              <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-slate-800 dark:text-slate-100">
                    รูปแบบห่วงพวงกุญแจ
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'ear', label: 'ติ่งกลมยื่นออก + รู (แนะนำ)' },
                        { id: 'inside', label: 'เจาะรูบนตัวชิ้นงาน' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setHoleStyle(opt.id)}
                        className={`rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                          holeStyle === opt.id
                            ? 'border-fuchsia-500 bg-fuchsia-50 text-fuchsia-900 dark:bg-fuchsia-500/20 dark:text-fuchsia-100'
                            : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                      ตำแหน่งรูใส่ห่วง
                    </span>
                    {holePosition === 'custom' && (
                      <span className="text-[10px] font-medium text-sky-600 dark:text-sky-400">
                        กำหนดเองบนภาพ
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {HOLE_POSITION_PRESETS.map((pos) => (
                      <button
                        key={pos.id}
                        type="button"
                        onClick={() => {
                          setHolePosition(pos.id);
                          setHoleXMm(null);
                          setHoleYMm(null);
                        }}
                        className={`rounded border px-1 py-1.5 text-[10px] font-medium transition-colors ${
                          holePosition === pos.id
                            ? 'border-sky-500 bg-sky-50 text-sky-800 dark:bg-sky-500/20 dark:text-sky-100'
                            : 'border-slate-300 bg-white text-slate-600 hover:border-sky-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        {pos.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                      ขนาดรูใส่ห่วง (Ø mm)
                    </span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={1}
                        max={20}
                        step={0.5}
                        value={holeDiameterMm}
                        onChange={(e) => setHoleDiameterMm(Number(e.target.value))}
                        className="w-16 rounded border border-slate-300 bg-white px-1.5 py-1 text-right font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                      <span className="text-[11px] text-slate-500">mm</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {HOLE_DIAMETER_PRESETS.map((size) => (
                      <button
                        key={size}
                        type="button"
                        onClick={() => setHoleDiameterMm(size)}
                        className={`rounded border py-1 font-mono text-[10px] font-medium ${
                          Math.abs(holeDiameterMm - size) < 0.01
                            ? 'border-sky-500 bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-100'
                            : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        {size.toFixed(1)} mm
                      </button>
                    ))}
                  </div>
                </div>

                {holeStyle === 'ear' && (
                  <label className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                    <div>
                      <span className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                        ความหนาขอบอะคริลิกรอบรู
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        มาตรฐาน 2.5 mm เพื่อกันห่วงฉีกแตก
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={0.8}
                        max={15}
                        step={0.25}
                        value={holeEarBorderMm}
                        onChange={(e) => setHoleEarBorderMm(Number(e.target.value))}
                        className="w-16 rounded border border-slate-300 bg-white px-1.5 py-1 text-right font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                      <span className="text-[11px] text-slate-500">mm</span>
                    </div>
                  </label>
                )}
              </div>
            )}

            {/* Standee + Base Mode Controls */}
            {dieCutMode === 'standee' && (
              <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                {/* Tab Count */}
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-slate-800 dark:text-slate-100">
                    จำนวนขาตัวล็อกสแตนดี้
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {([1, 2] as const).map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => handleSelectTabCount(cnt)}
                        className={`rounded-md border px-2 py-1.5 text-xs font-semibold transition-colors ${
                          standeeTabCount === cnt
                            ? 'border-fuchsia-500 bg-fuchsia-50 text-fuchsia-900 dark:bg-fuchsia-500/20 dark:text-fuchsia-100'
                            : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        {cnt} ขาเสียบ {cnt === 1 ? '(กลางชิ้นงาน)' : '(ฐานคู่)'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Tab X Position Slider */}
                <label className="block space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-200">
                      <MoveHorizontal className="h-3.5 w-3.5 text-sky-600" />
                      ตำแหน่งขาซ้าย-ขวา
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                        {standeeTabOffsetXMm > 0 ? `+${standeeTabOffsetXMm}` : standeeTabOffsetXMm} mm
                      </span>
                      <button
                        type="button"
                        onClick={() => setStandeeTabOffsetXMm(0)}
                        className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] text-slate-600 hover:border-sky-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                      >
                        กึ่งกลาง
                      </button>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={-maxOffsetShift}
                    max={maxOffsetShift}
                    step={0.5}
                    value={standeeTabOffsetXMm}
                    onChange={(e) => setStandeeTabOffsetXMm(Number(e.target.value))}
                    className="w-full accent-fuchsia-600"
                  />
                </label>

                {/* Tab Spacing (only for 2 tabs) */}
                {standeeTabCount === 2 && (
                  <label className="block space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        ระยะห่างระหว่าง 2 ขา
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                        {standeeTabSpacingMm} mm
                      </span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={Math.max(40, Math.round(artwork.widthMm * 0.75))}
                      step={0.5}
                      value={standeeTabSpacingMm}
                      onChange={(e) => setStandeeTabSpacingMm(Number(e.target.value))}
                      className="w-full accent-sky-600"
                    />
                  </label>
                )}

                {/* Acrylic thickness & tab dimensions */}
                <div className="space-y-1.5 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                      ความหนาอะคริลิก (ใช้กำหนดความกว้างร่องเสียบ)
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                      {standeeMaterialThicknessMm.toFixed(1)} mm
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {ACRYLIC_THICKNESS_PRESETS.map((th) => (
                      <button
                        key={th}
                        type="button"
                        onClick={() => setStandeeMaterialThicknessMm(th)}
                        className={`rounded border py-1 font-mono text-[10px] font-medium ${
                          Math.abs(standeeMaterialThicknessMm - th) < 0.01
                            ? 'border-sky-500 bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-100'
                            : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        {th.toFixed(1)} mm
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <label className="space-y-0.5">
                      <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                        กว้างต่อขา (mm)
                      </span>
                      <input
                        type="number"
                        min={4}
                        max={200}
                        step={0.5}
                        value={standeeTabWidthMm}
                        onChange={(e) => {
                          setTabWidthEdited(true);
                          setStandeeTabWidthMm(Number(e.target.value));
                        }}
                        className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-right font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                        ความลึกขา (mm)
                      </span>
                      <input
                        type="number"
                        min={1.5}
                        max={25}
                        step={0.2}
                        value={standeeTabHeightMm}
                        onChange={(e) => setStandeeTabHeightMm(Number(e.target.value))}
                        className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-right font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                        เผื่อร่องแน่น (mm)
                      </span>
                      <input
                        type="number"
                        min={-1}
                        max={1}
                        step={0.05}
                        value={standeeSlotToleranceMm}
                        onChange={(e) => setStandeeSlotToleranceMm(Number(e.target.value))}
                        className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-right font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </label>
                  </div>
                </div>

                {/* Base shape & size */}
                <div className="space-y-2 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                  <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
                    รูปทรงฐานสแตนดี้
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'oval', label: 'วงรี (Oval)' },
                        { id: 'circle', label: 'วงกลม' },
                        { id: 'rounded_rect', label: 'สี่เหลี่ยมมน' },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setStandeeBaseShape(s.id)}
                        className={`rounded border py-1 text-[11px] font-medium ${
                          standeeBaseShape === s.id
                            ? 'border-fuchsia-500 bg-fuchsia-50 text-fuchsia-900 dark:bg-fuchsia-500/20 dark:text-fuchsia-100'
                            : 'border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center justify-between pt-0.5">
                    <span className="text-[11px] text-slate-700 dark:text-slate-300">
                      คำนวณขนาดฐานอัตโนมัติ
                    </span>
                    <Switch
                      checked={useAutoBaseSize}
                      onCheckedChange={setUseAutoBaseSize}
                      ariaLabel="คำนวณขนาดฐานอัตโนมัติ"
                    />
                  </div>

                  {!useAutoBaseSize && (
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-0.5">
                        <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                          กว้างฐาน (mm)
                        </span>
                        <input
                          type="number"
                          min={20}
                          max={400}
                          step={1}
                          value={standeeBaseWidthMm}
                          onChange={(e) => setStandeeBaseWidthMm(Number(e.target.value))}
                          className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </label>
                      <label className="space-y-0.5">
                        <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                          {standeeBaseShape === 'circle' ? 'เส้นผ่านศูนย์กลาง (mm)' : 'สูงฐาน (mm)'}
                        </span>
                        <input
                          type="number"
                          min={12}
                          max={400}
                          step={1}
                          value={standeeBaseShape === 'circle' ? standeeBaseWidthMm : standeeBaseHeightMm}
                          disabled={standeeBaseShape === 'circle'}
                          onChange={(e) => setStandeeBaseHeightMm(Number(e.target.value))}
                          className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </label>
                    </div>
                  )}

                  <div className="flex items-center justify-between border-t border-slate-200 pt-2 dark:border-slate-800">
                    <div>
                      <span className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                        สร้างชิ้นฐานแยกวางบนกระดาน
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        ลากย้ายจัดเรียงแยกจากตัวสแตนดี้ได้ (เลเยอร์ die_cut)
                      </span>
                    </div>
                    <Switch
                      checked={createStandeeBase}
                      onCheckedChange={setCreateStandeeBase}
                      ariaLabel="สร้างชิ้นฐานแยกวางบนกระดาน"
                    />
                  </div>
                </div>
              </div>
            )}

            {dieCutMode === 'standard' && (
              <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
                สร้างเส้นตัดรอบนอกตามรูปทรงจริง (`die_cut` +offset) พร้อมแผ่นรองหมึกขาว (`white_ink_mask` choke {chokeMm} mm) เหมาะสำหรับสติกเกอร์ แม่เหล็ก และงานตัดแผ่นเรียบทั่วไป
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={isSubmitting}
          >
            ยกเลิก
          </Button>
          <Button type="submit" size="sm" disabled={isSubmitting || isPreviewLoading}>
            {isSubmitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Scissors className="h-3.5 w-3.5" />
            )}
            <span>
              {isSubmitting
                ? 'กำลังสร้างเส้นตัด...'
                : dieCutMode === 'keychain'
                  ? 'สร้าง Die-Cut พวงกุญแจ'
                  : dieCutMode === 'standee'
                    ? 'สร้าง Die-Cut สแตนดี้ + ฐาน'
                    : 'สร้าง Die-Cut ธรรมดา'}
            </span>
          </Button>
        </div>
      </form>
    </div>
  );
}
