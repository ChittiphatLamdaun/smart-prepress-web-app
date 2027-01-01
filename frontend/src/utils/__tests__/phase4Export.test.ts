import { beforeEach, describe, expect, it } from 'vitest';
import { buildPrepressExportPayload, getApiBaseUrl } from '@/services/prepressApi';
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

  it('filters layers cleanly for UV Print (.pdf/.ai) and Laser Cut (.dxf) export presets', () => {
    const art = useCanvasStore.getState().addArtworkItem({
      name: 'standee.png',
      dataUrl: 'data:image/png;base64,BBBB',
      naturalWidthPx: 400,
      naturalHeightPx: 600,
      xMm: 20,
      yMm: 20,
      widthMm: 50,
      heightMm: 75,
    });
    useCanvasStore.getState().applyAutoTraceResult(art.id, {
      dieCutSvgPathMm: 'M 0 0 L 50 0 L 50 75 L 0 75 Z',
      whiteInkSvgPathMm: 'M 1 1 L 49 1 L 49 74 L 1 74 Z',
      offsetMm: 2.0,
      chokeMm: -0.2,
    });

    const canvas = useCanvasStore.getState();
    const layers = useLayerStore.getState().layers;

    // 1) UV Print (.ai): only registration_mark + print_artwork + white_ink_mask
    const uvPayload = buildPrepressExportPayload({
      filename: 'job-uv',
      format: 'ai',
      paper: canvas.paper,
      autoMark: canvas.autoMark,
      layers,
      artworkItems: canvas.artworkItems,
      vectorItems: canvas.vectorItems,
      selectedLayerIds: ['registration_mark', 'print_artwork', 'white_ink_mask'],
    });
    expect(uvPayload.format).toBe('ai');
    expect(uvPayload.auto_mark.enabled).toBe(true);
    expect(uvPayload.artwork_items).toHaveLength(1);
    expect(uvPayload.vector_items.map((v) => v.layer_id)).toEqual(['white_ink_mask']);
    expect(uvPayload.layers.filter((l) => l.printable).map((l) => l.id).sort()).toEqual([
      'print_artwork',
      'registration_mark',
      'white_ink_mask',
    ]);

    // 2) Laser / High-Speed Cut (.dxf): only registration_mark + cut layers (no raster PNG upload)
    const dxfPayload = buildPrepressExportPayload({
      filename: 'job-cut',
      format: 'dxf',
      paper: canvas.paper,
      autoMark: canvas.autoMark,
      layers,
      artworkItems: canvas.artworkItems,
      vectorItems: canvas.vectorItems,
      selectedLayerIds: ['registration_mark', 'die_cut', 'kiss_cut', 'crease'],
    });
    expect(dxfPayload.format).toBe('dxf');
    expect(dxfPayload.auto_mark.enabled).toBe(true);
    expect(dxfPayload.artwork_items).toHaveLength(0);
    expect(dxfPayload.vector_items.map((v) => v.layer_id)).toEqual(['die_cut']);
    expect(dxfPayload.layers.filter((l) => l.printable).map((l) => l.id).sort()).toEqual([
      'crease',
      'die_cut',
      'kiss_cut',
      'registration_mark',
    ]);
  });

  it('resolves same-origin empty API base URL when NEXT_PUBLIC_API_URL is same-origin', () => {
    const prev = process.env.NEXT_PUBLIC_API_URL;
    try {
      process.env.NEXT_PUBLIC_API_URL = 'same-origin';
      expect(getApiBaseUrl()).toBe('');
      process.env.NEXT_PUBLIC_API_URL = 'http://127.0.0.1:9999/';
      expect(getApiBaseUrl()).toBe('http://127.0.0.1:9999');
    } finally {
      if (prev === undefined) {
        delete process.env.NEXT_PUBLIC_API_URL;
      } else {
        process.env.NEXT_PUBLIC_API_URL = prev;
      }
    }
  });
});
