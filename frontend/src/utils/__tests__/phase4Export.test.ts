import { beforeEach, describe, expect, it } from 'vitest';
import { buildPrepressExportPayload } from '@/services/prepressApi';
import { useCanvasStore } from '@/store/useCanvasStore';
import { useLayerStore } from '@/store/useLayerStore';
import { useSpecStore } from '@/store/useSpecStore';

describe('Phase 4 prepress export payload & Production Spec store', () => {
  beforeEach(() => {
    useCanvasStore.getState().resetDocument();
    useLayerStore.getState().resetLayers();
    useSpecStore.getState().resetSpec();
  });

  it('maintains Production Spec defaults and supports updates/reset', () => {
    const initial = useSpecStore.getState();
    expect(initial.productType).toBe('Keychain');
    expect(initial.materialThicknessMm).toBe(3);
    expect(initial.quantity).toBe(100);

    initial.updateSpec({
      jobName: 'Expo Standee Pack',
      productType: 'Standee',
      materialThicknessMm: 5,
      quantity: 250,
    });

    const updated = useSpecStore.getState();
    expect(updated.productType).toBe('Standee');
    expect(updated.materialThicknessMm).toBe(5);
    expect(updated.quantity).toBe(250);

    updated.resetSpec();
    expect(useSpecStore.getState().productType).toBe('Keychain');
  });

  it('builds a strict millimeter export payload containing all 6 layers and linked vectors', () => {
    useCanvasStore.getState().createNewSheet({
      preset: 'A5',
      widthMm: 148,
      heightMm: 210,
      clearItems: true,
    });

    const art = useCanvasStore.getState().addArtworkItem({
      name: 'tag.png',
      dataUrl: 'data:image/png;base64,AAAA',
      naturalWidthPx: 500,
      naturalHeightPx: 500,
      xMm: 20,
      yMm: 30,
      widthMm: 40,
      heightMm: 40,
      rotationDeg: 90,
    });

    useCanvasStore.getState().applyAutoTraceResult(art.id, {
      dieCutSvgPathMm: 'M -2 -2 L 42 -2 L 42 42 L -2 42 Z',
      whiteInkSvgPathMm: 'M 0.2 0.2 L 39.8 0.2 L 39.8 39.8 L 0.2 39.8 Z',
      offsetMm: 2.0,
      chokeMm: -0.2,
    });

    const canvas = useCanvasStore.getState();
    const layers = useLayerStore.getState().layers;

    const payload = buildPrepressExportPayload({
      filename: 'tag-a5',
      format: 'pdf',
      paper: canvas.paper,
      autoMark: canvas.autoMark,
      layers,
      artworkItems: canvas.artworkItems,
      vectorItems: canvas.vectorItems,
    });

    expect(payload.format).toBe('pdf');
    expect(payload.paper).toEqual({ preset: 'A5', width_mm: 148, height_mm: 210 });
    expect(payload.auto_mark).toEqual({
      enabled: true,
      diameter_mm: 6,
      inset_mm: 5,
      color: '#000000',
    });
    expect(payload.layers).toHaveLength(6);
    expect(payload.artwork_items).toHaveLength(1);
    expect(payload.artwork_items[0].rotation_deg).toBe(90);
    expect(payload.vector_items).toHaveLength(2);
    expect(payload.vector_items.map((v) => v.layer_id).sort()).toEqual([
      'die_cut',
      'white_ink_mask',
    ]);
  });
});
