import { beforeEach, describe, expect, it } from 'vitest';
import { useCanvasStore } from '@/store/useCanvasStore';
import { useLayerStore } from '@/store/useLayerStore';
import {
  createStandardLayers,
  getKonvaRenderOrder,
  routeItemKindToLayerId,
} from '@/utils/layerRouter';

describe('Auto-layering schema & routing', () => {
  beforeEach(() => {
    useLayerStore.getState().resetLayers();
    useCanvasStore.getState().resetDocument();
  });

  it('maintains strict 6-layer top-to-bottom Z-Index order', () => {
    const layers = createStandardLayers();
    expect(layers.map((l) => l.id)).toEqual([
      'registration_mark',
      'die_cut',
      'kiss_cut',
      'crease',
      'print_artwork',
      'white_ink_mask',
    ]);
    expect(layers.map((l) => l.zIndex)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('reverses order for Konva rendering (bottom-to-top: white_ink_mask first, marks last)', () => {
    const ordered = getKonvaRenderOrder(createStandardLayers());
    expect(ordered[0].id).toBe('white_ink_mask');
    expect(ordered[ordered.length - 1].id).toBe('registration_mark');
  });

  it('routes every prepress item kind to its designated layer automatically', () => {
    expect(routeItemKindToLayerId('registration_mark')).toBe('registration_mark');
    expect(routeItemKindToLayerId('die_cut_path')).toBe('die_cut');
    expect(routeItemKindToLayerId('kiss_cut_path')).toBe('kiss_cut');
    expect(routeItemKindToLayerId('crease_path')).toBe('crease');
    expect(routeItemKindToLayerId('raster_artwork')).toBe('print_artwork');
    expect(routeItemKindToLayerId('vector_artwork')).toBe('print_artwork');
    expect(routeItemKindToLayerId('white_ink_mask')).toBe('white_ink_mask');
  });

  it('defaults canvas store to A0 paper and auto-routes uploaded artwork with Undo/Redo', () => {
    const store = useCanvasStore.getState();
    expect(store.paper).toEqual({ preset: 'A0', widthMm: 841, heightMm: 1189 });
    expect(store.autoMark).toEqual({
      enabled: true,
      diameterMm: 6,
      insetMm: 5,
      color: '#000000',
    });

    const added = store.addArtworkItem({
      name: 'sticker.png',
      dataUrl: 'data:image/png;base64,AAA=',
      naturalWidthPx: 1181,
      naturalHeightPx: 1181,
      xMm: 100,
      yMm: 150,
      widthMm: 100,
      heightMm: 100,
    });

    expect(added.layerId).toBe('print_artwork');
    expect(useCanvasStore.getState().artworkItems).toHaveLength(1);

    useCanvasStore.getState().updateArtworkItemMm(added.id, { xMm: 220, yMm: 300 });
    expect(useCanvasStore.getState().artworkItems[0].xMm).toBe(220);

    useCanvasStore.getState().undo();
    expect(useCanvasStore.getState().artworkItems[0].xMm).toBe(100);

    useCanvasStore.getState().redo();
    expect(useCanvasStore.getState().artworkItems[0].xMm).toBe(220);
  });

  it('supports layer visibility and lock toggles', () => {
    useLayerStore.getState().toggleLayerVisibility('die_cut');
    const dieCut = useLayerStore.getState().layers.find((l) => l.id === 'die_cut');
    expect(dieCut?.visible).toBe(false);
    expect(useLayerStore.getState().isLayerInteractive('die_cut')).toBe(false);

    useLayerStore.getState().toggleLayerLock('print_artwork');
    expect(useLayerStore.getState().isLayerInteractive('print_artwork')).toBe(false);
  });
});
