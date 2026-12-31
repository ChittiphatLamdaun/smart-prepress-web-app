import { computeUploadedImageSizeMm } from '@/utils/units';

const ACCEPTED_MIME_TYPES = new Set(['image/png', 'image/jpeg']);

export interface LoadedImageMetadata {
  name: string;
  dataUrl: string;
  naturalWidthPx: number;
  naturalHeightPx: number;
  widthMm: number;
  heightMm: number;
}

export function isSupportedArtworkFile(file: File): boolean {
  if (ACCEPTED_MIME_TYPES.has(file.type)) return true;
  const lower = file.name.toLowerCase();
  return lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg');
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพได้'));
      }
    };
    reader.onerror = () => reject(new Error('เกิดข้อผิดพลาดระหว่างอ่านไฟล์รูปภาพ'));
    reader.readAsDataURL(file);
  });
}

function measureImageDataUrl(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => reject(new Error('ไม่สามารถถอดรหัสรูปภาพได้'));
    img.src = dataUrl;
  });
}

export async function loadArtworkFile(
  file: File,
  maxWidthMm: number,
  maxHeightMm: number
): Promise<LoadedImageMetadata> {
  if (!isSupportedArtworkFile(file)) {
    throw new Error('รองรับเฉพาะไฟล์รูปภาพ PNG และ JPEG เท่านั้น');
  }

  const dataUrl = await readFileAsDataUrl(file);
  const { width, height } = await measureImageDataUrl(dataUrl);
  const { widthMm, heightMm } = computeUploadedImageSizeMm(
    width,
    height,
    maxWidthMm,
    maxHeightMm
  );

  return {
    name: file.name,
    dataUrl,
    naturalWidthPx: width,
    naturalHeightPx: height,
    widthMm,
    heightMm,
  };
}
