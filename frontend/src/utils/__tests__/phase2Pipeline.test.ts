import { beforeEach, describe, expect, it } from 'vitest';
import { dataUrlToBlob, getRasterSourceDataUrl } from '@/services/prepressApi';
import { useCanvasStore } from '@/store/useCanvasStore';

describe('Phase 2 pipeline client & Konva path synchronization', () => {
  beforeEach(() => {
    useCanvasStore.getState().resetDocument();
  });

  it('decodes base64 PNG and SVG data URLs into Blobs with exact MIME types', async () => {
    const pngBlob = dataUrlToBlob('data:image/png;base64,iVBORw0KGgo=');
    expect(pngBlob.type).toBe('image/png');
    expect(pngBlob.size).toBe(8);

    const svgText = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
    const svgDataUrl = `data:image/svg+xml;base64,${btoa(svgText)}`;
    const svgBlob = dataUrlToBlob(svgDataUrl);
    expect(svgBlob.type).toBe('image/svg+xml');
    expect(await svgBlob.text()).toBe(svgText);
  });

  it('routes Auto Trace SVG paths to die_cut and white_ink_mask and replaces stale traces on re-trace', () => {
    const artwork = useCanvasStore.getState().addArtworkItem({
      name: 'keychain.png',
      dataUrl: 'data:image/png;base64,AAAA',
      naturalWidthPx: 1181,
      naturalHeightPx: 1181,
      xMm: 50,
      yMm: 60,
      widthMm: 100,
      heightMm: 100,
    });

    useCanvasStore.getState().applyAutoTraceResult(artwork.id, {
      dieCutSvgPathMm: 'M -2 -2 L 102 -2 L 102 102 L -2 102 Z',
      whiteInkSvgPathMm: 'M 0.2 0.2 L 99.8 0.2 L 99.8 99.8 L 0.2 99.8 Z',
      offsetMm: 2.0,
      chokeMm: -0.2,
    });

    let vectors = useCanvasStore.getState().vectorItems;
    expect(vectors).toHaveLength(2);
    expect(vectors.map((v) => v.layerId).sort()).toEqual(['die_cut', 'white_ink_mask']);

    const dieCut = vectors.find((v) => v.layerId === 'die_cut');
    expect(dieCut?.sourceArtworkId).toBe(artwork.id);
    expect(dieCut?.xMm).toBe(50);
    expect(dieCut?.yMm).toBe(60);
    expect(dieCut?.baseWidthMm).toBe(100);
    expect(dieCut?.scaleX).toBe(1);

    // Re-trace should replace, not duplicate
    useCanvasStore.getState().applyAutoTraceResult(artwork.id, {
      dieCutSvgPathMm: 'M -3 -3 L 103 -3 L 103 103 L -3 103 Z',
      whiteInkSvgPathMm: 'M 0.4 0.4 L 99.6 0.4 L 99.6 99.6 L 0.4 99.6 Z',
      offsetMm: 3.0,
      chokeMm: -0.4,
    });
    vectors = useCanvasStore.getState().vectorItems;
    expect(vectors).toHaveLength(2);
    expect(vectors.find((v) => v.layerId === 'die_cut')?.svgPathData).toContain('-3 -3');
  });

  it('keeps linked die_cut and white_ink_mask synchronized on move, resize, rotate, and delete', () => {
    const artwork = useCanvasStore.getState().addArtworkItem({
      name: 'standee.png',
      dataUrl: 'data:image/png;base64,AAAA',
      naturalWidthPx: 1181,
      naturalHeightPx: 1181,
      xMm: 100,
      yMm: 120,
      widthMm: 100,
      heightMm: 100,
    });

    useCanvasStore.getState().applyAutoTraceResult(artwork.id, {
      dieCutSvgPathMm: 'M -2 -2 L 102 -2 L 102 102 L -2 102 Z',
      whiteInkSvgPathMm: 'M 0.2 0.2 L 99.8 0.2 L 99.8 99.8 L 0.2 99.8 Z',
      offsetMm: 2.0,
      chokeMm: -0.2,
    });

    useCanvasStore.getState().updateArtworkItemMm(artwork.id, {
      xMm: 200,
      yMm: 250,
      widthMm: 150,
      heightMm: 150,
      rotationDeg: 45,
    });

    const syncedVectors = useCanvasStore.getState().vectorItems;
    for (const vec of syncedVectors) {
      expect(vec.xMm).toBe(200);
      expect(vec.yMm).toBe(250);
      expect(vec.rotationDeg).toBe(45);
      expect(vec.scaleX).toBeCloseTo(1.5, 6);
      expect(vec.scaleY).toBeCloseTo(1.5, 6);
    }

    // Deleting parent artwork deletes its linked cut and mask paths
    useCanvasStore.getState().removeItem(artwork.id);
    expect(useCanvasStore.getState().artworkItems).toHaveLength(0);
    expect(useCanvasStore.getState().vectorItems).toHaveLength(0);
  });

  it('supports Undo/Redo across replaceArtworkImage and applyAutoTraceResult', () => {
    const artwork = useCanvasStore.getState().addArtworkItem({
      name: 'badge.png',
      dataUrl: 'data:image/png;base64,OLD=',
      naturalWidthPx: 500,
      naturalHeightPx: 500,
      xMm: 20,
      yMm: 20,
      widthMm: 40,
      heightMm: 40,
    });

    useCanvasStore.getState().replaceArtworkImage(artwork.id, {
      dataUrl: 'data:image/png;base64,NEW=',
      hasTransparentBg: true,
    });
    expect(useCanvasStore.getState().artworkItems[0].hasTransparentBg).toBe(true);

    useCanvasStore.getState().applyAutoTraceResult(artwork.id, {
      dieCutSvgPathMm: 'M 0 0 L 40 0 L 40 40 L 0 40 Z',
      whiteInkSvgPathMm: '',
      offsetMm: 0,
      chokeMm: 0,
    });
    expect(useCanvasStore.getState().vectorItems).toHaveLength(1);

    useCanvasStore.getState().undo();
    expect(useCanvasStore.getState().vectorItems).toHaveLength(0);

    useCanvasStore.getState().undo();
    expect(useCanvasStore.getState().artworkItems[0].dataUrl).toBe('data:image/png;base64,OLD=');

    useCanvasStore.getState().redo();
    expect(useCanvasStore.getState().artworkItems[0].hasTransparentBg).toBe(true);

    useCanvasStore.getState().redo();
    expect(useCanvasStore.getState().vectorItems).toHaveLength(1);
  });

  it('preserves rasterSourceDataUrl after Quick Trace SVG replacement so Remove BG / Auto Trace keep working', () => {
    const originalPng = 'data:image/png;base64,iVBORw0KGgo=';
    const svgDataUrl = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg"></svg>')}`;

    const artwork = useCanvasStore.getState().addArtworkItem({
      name: 'mascot.png',
      dataUrl: originalPng,
      naturalWidthPx: 400,
      naturalHeightPx: 400,
      xMm: 10,
      yMm: 10,
      widthMm: 50,
      heightMm: 50,
    });

    useCanvasStore.getState().replaceArtworkImage(artwork.id, {
      dataUrl: svgDataUrl,
      isVectorized: true,
    });

    const updated = useCanvasStore.getState().artworkItems[0];
    expect(updated.dataUrl).toBe(svgDataUrl);
    expect(updated.isVectorized).toBe(true);
    expect(updated.rasterSourceDataUrl).toBe(originalPng);
    expect(updated.originalRasterDataUrl).toBe(originalPng);
    expect(getRasterSourceDataUrl(updated)).toBe(originalPng);

    // After Remove BG replaces dataUrl, originalRasterDataUrl still preserves untouched photo for Restore brush
    const bgRemovedPng = 'data:image/png;base64,REMOVED=';
    useCanvasStore.getState().replaceArtworkImage(artwork.id, {
      dataUrl: bgRemovedPng,
      hasTransparentBg: true,
    });
    const afterBgRemove = useCanvasStore.getState().artworkItems[0];
    expect(afterBgRemove.dataUrl).toBe(bgRemovedPng);
    expect(afterBgRemove.rasterSourceDataUrl).toBe(bgRemovedPng);
    expect(afterBgRemove.originalRasterDataUrl).toBe(originalPng);

    // SVG-only item with no raster source must fail fast with clear error
    expect(() =>
      getRasterSourceDataUrl({
        ...updated,
        rasterSourceDataUrl: undefined,
      })
    ).toThrow(/SVG/);
  });

  it('stores live drag/transform overrides separately without polluting Undo history or artworkItems', () => {
    const artwork = useCanvasStore.getState().addArtworkItem({
      name: 'charm.png',
      dataUrl: 'data:image/png;base64,AAAA',
      naturalWidthPx: 500,
      naturalHeightPx: 500,
      xMm: 40,
      yMm: 50,
      widthMm: 80,
      heightMm: 80,
    });

    useCanvasStore.getState().applyAutoTraceResult(artwork.id, {
      dieCutSvgPathMm: 'M -2 -2 L 82 -2 L 82 82 L -2 82 Z',
      whiteInkSvgPathMm: 'M 0.2 0.2 L 79.8 0.2 L 79.8 79.8 L 0.2 79.8 Z',
      offsetMm: 2.0,
      chokeMm: -0.2,
    });

    const historyLenBeforeDrag = useCanvasStore.getState().past.length;

    useCanvasStore.getState().setLiveTransformOverride(artwork.id, {
      xMm: 95,
      yMm: 110,
      widthMm: 120,
      heightMm: 120,
      rotationDeg: 30,
    });

    // Live override updates without mutating persisted artwork/vectors/history
    expect(useCanvasStore.getState().liveTransformOverrides[artwork.id]).toEqual({
      xMm: 95,
      yMm: 110,
      widthMm: 120,
      heightMm: 120,
      rotationDeg: 30,
    });
    expect(useCanvasStore.getState().artworkItems[0].xMm).toBe(40);
    expect(useCanvasStore.getState().vectorItems[0].xMm).toBe(40);
    expect(useCanvasStore.getState().past.length).toBe(historyLenBeforeDrag);

    // Committing transform clears override, syncs vectors, and Undo restores pre-drag coordinates
    useCanvasStore.getState().updateArtworkItemMm(artwork.id, {
      xMm: 95,
      yMm: 110,
      widthMm: 120,
      heightMm: 120,
      rotationDeg: 30,
    });

    expect(useCanvasStore.getState().liveTransformOverrides[artwork.id]).toBeUndefined();
    expect(useCanvasStore.getState().artworkItems[0].xMm).toBe(95);
    expect(useCanvasStore.getState().vectorItems[0].xMm).toBe(95);
    expect(useCanvasStore.getState().vectorItems[0].scaleX).toBeCloseTo(1.5, 6);
    expect(useCanvasStore.getState().vectorItems[0].rotationDeg).toBe(30);

    useCanvasStore.getState().undo();
    expect(useCanvasStore.getState().artworkItems[0].xMm).toBe(40);
    expect(useCanvasStore.getState().vectorItems[0].xMm).toBe(40);
    expect(useCanvasStore.getState().vectorItems[0].scaleX).toBeCloseTo(1, 6);
  });
});
