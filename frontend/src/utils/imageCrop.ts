import type { ArtworkItem } from '@/types/prepress';
import { roundMm } from '@/utils/units';

export interface CropRectMm {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

export interface CropPixelRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  targetXMm: number;
  targetYMm: number;
  targetWidthMm: number;
  targetHeightMm: number;
}

/**
 * Pure calculation mapping a canvas crop rectangle (mm) to source image pixel coordinates.
 * Works identically in Node/Vitest and browsers.
 */
export function computeCropPixelRect(
  artwork: Pick<ArtworkItem, 'xMm' | 'yMm' | 'widthMm' | 'heightMm' | 'naturalWidthPx' | 'naturalHeightPx'>,
  cropRectMm: CropRectMm
): CropPixelRect | null {
  if (
    artwork.widthMm <= 0 ||
    artwork.heightMm <= 0 ||
    artwork.naturalWidthPx <= 0 ||
    artwork.naturalHeightPx <= 0
  ) {
    return null;
  }

  const x0 = Math.max(artwork.xMm, cropRectMm.xMm);
  const y0 = Math.max(artwork.yMm, cropRectMm.yMm);
  const x1 = Math.min(artwork.xMm + artwork.widthMm, cropRectMm.xMm + cropRectMm.widthMm);
  const y1 = Math.min(artwork.yMm + artwork.heightMm, cropRectMm.yMm + cropRectMm.heightMm);

  const interW = x1 - x0;
  const interH = y1 - y0;
  if (interW < 0.5 || interH < 0.5) {
    return null;
  }

  const pxPerMmX = artwork.naturalWidthPx / artwork.widthMm;
  const pxPerMmY = artwork.naturalHeightPx / artwork.heightMm;

  const sx = Math.max(0, Math.floor((x0 - artwork.xMm) * pxPerMmX));
  const sy = Math.max(0, Math.floor((y0 - artwork.yMm) * pxPerMmY));
  const sw = Math.max(1, Math.min(artwork.naturalWidthPx - sx, Math.round(interW * pxPerMmX)));
  const sh = Math.max(1, Math.min(artwork.naturalHeightPx - sy, Math.round(interH * pxPerMmY)));

  return {
    sx,
    sy,
    sw,
    sh,
    targetXMm: roundMm(x0, 2),
    targetYMm: roundMm(y0, 2),
    targetWidthMm: roundMm(interW, 2),
    targetHeightMm: roundMm(interH, 2),
  };
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('ไม่สามารถโหลดรูปภาพสำหรับครอบตัดได้'));
    img.src = src;
  });
}

/**
 * Crop an ArtworkItem in the browser using an offscreen HTML canvas and return the cropped PNG Data URL.
 */
export async function cropArtworkDataUrl(
  artwork: ArtworkItem,
  cropRectMm: CropRectMm
): Promise<{
  dataUrl: string;
  naturalWidthPx: number;
  naturalHeightPx: number;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}> {
  const sourceUrl = artwork.rasterSourceDataUrl ?? artwork.dataUrl;
  const img = await loadHtmlImage(sourceUrl);
  const actualW = img.naturalWidth || artwork.naturalWidthPx;
  const actualH = img.naturalHeight || artwork.naturalHeightPx;

  const rect = computeCropPixelRect(
    {
      xMm: artwork.xMm,
      yMm: artwork.yMm,
      widthMm: artwork.widthMm,
      heightMm: artwork.heightMm,
      naturalWidthPx: actualW,
      naturalHeightPx: actualH,
    },
    cropRectMm
  );
  if (!rect) {
    throw new Error('พื้นที่ครอบตัดต้องอยู่ภายในขอบเขตรูปภาพ');
  }

  const canvas = document.createElement('canvas');
  canvas.width = rect.sw;
  canvas.height = rect.sh;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('ไม่สามารถสร้าง Canvas สำหรับครอบตัดได้');
  }
  ctx.drawImage(img, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, rect.sw, rect.sh);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    naturalWidthPx: rect.sw,
    naturalHeightPx: rect.sh,
    xMm: rect.targetXMm,
    yMm: rect.targetYMm,
    widthMm: rect.targetWidthMm,
    heightMm: rect.targetHeightMm,
  };
}
