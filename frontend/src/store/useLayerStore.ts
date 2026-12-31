import { create } from 'zustand';
import type { LayerId, LayerMetadata } from '@/types/prepress';
import { createStandardLayers, STANDARD_LAYER_IDS } from '@/utils/layerRouter';

const CUSTOM_LAYER_COLORS = [
  '#0EA5E9',
  '#8B5CF6',
  '#F59E0B',
  '#10B981',
  '#EF4444',
  '#EC4899',
  '#6366F1',
];

function reindexLayers(layers: LayerMetadata[]): LayerMetadata[] {
  return layers.map((layer, index) => ({
    ...layer,
    zIndex: index + 1,
  }));
}

function generateCustomLayerId(): LayerId {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `custom_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export interface AddCustomLayerOptions {
  name?: string;
  isMaster?: boolean;
  color?: string;
}

interface LayerStoreState {
  layers: LayerMetadata[];
  activeLayerId: LayerId;
  toggleLayerVisibility: (id: LayerId) => void;
  toggleLayerLock: (id: LayerId) => void;
  toggleLayerPrintable: (id: LayerId) => void;
  setActiveLayerId: (id: LayerId) => void;
  setWhiteInkChokeMm: (chokeMm: number) => void;
  addCustomLayer: (options?: AddCustomLayerOptions) => LayerMetadata;
  renameLayer: (id: LayerId, newName: string) => void;
  deleteCustomLayer: (id: LayerId) => boolean;
  setLayers: (layers: LayerMetadata[]) => void;
  isLayerInteractive: (id: LayerId) => boolean;
  resetLayers: () => void;
}

export const useLayerStore = create<LayerStoreState>((set, get) => ({
  layers: createStandardLayers(),
  activeLayerId: 'print_artwork',

  toggleLayerVisibility: (id) =>
    set((state) => ({
      layers: state.layers.map((layer) =>
        layer.id === id ? { ...layer, visible: !layer.visible } : layer
      ),
    })),

  toggleLayerLock: (id) =>
    set((state) => ({
      layers: state.layers.map((layer) =>
        layer.id === id ? { ...layer, locked: !layer.locked } : layer
      ),
    })),

  toggleLayerPrintable: (id) =>
    set((state) => ({
      layers: state.layers.map((layer) =>
        layer.id === id
          ? { ...layer, printable: !(layer.printable ?? true) }
          : layer
      ),
    })),

  setActiveLayerId: (id) => set({ activeLayerId: id }),

  setWhiteInkChokeMm: (chokeMm) =>
    set((state) => ({
      layers: state.layers.map((layer) =>
        layer.id === 'white_ink_mask'
          ? {
              ...layer,
              chokeMm,
              thaiDescription: `หมึกขาวรองพื้น (Choke ${chokeMm.toFixed(2)} มม.)`,
            }
          : layer
      ),
    })),

  addCustomLayer: (options = {}) => {
    const state = get();
    const customCount = state.layers.filter((layer) => layer.isCustom).length;
    const isMaster = Boolean(options.isMaster);
    const defaultName = isMaster
      ? `Master Layer ${customCount + 1}`
      : `Layer ${customCount + 1}`;
    const name = options.name?.trim() || defaultName;
    const color =
      options.color ||
      CUSTOM_LAYER_COLORS[customCount % CUSTOM_LAYER_COLORS.length];

    const newLayer: LayerMetadata = {
      id: generateCustomLayerId(),
      name,
      thaiDescription: isMaster
        ? 'เลเยอร์หลัก (แสดงทุกหน้า)'
        : 'เลเยอร์กำหนดเอง',
      zIndex: 2,
      color,
      spotColorName: name,
      overprintStroke: false,
      dashed: false,
      chokeMm: null,
      visible: true,
      locked: false,
      printable: true,
      isMaster,
      isCustom: true,
    };

    const sorted = [...state.layers].sort((a, b) => a.zIndex - b.zIndex);
    const regIndex = sorted.findIndex((layer) => layer.id === 'registration_mark');
    const insertAt = regIndex >= 0 ? regIndex + 1 : 0;
    const nextLayers = reindexLayers([
      ...sorted.slice(0, insertAt),
      newLayer,
      ...sorted.slice(insertAt),
    ]);

    const created = nextLayers.find((layer) => layer.id === newLayer.id) ?? newLayer;
    set({ layers: nextLayers, activeLayerId: created.id });
    return created;
  },

  renameLayer: (id, newName) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    set((state) => ({
      layers: state.layers.map((layer) => {
        if (layer.id !== id) return layer;
        if (STANDARD_LAYER_IDS.has(layer.id) && !layer.isCustom) return layer;
        return {
          ...layer,
          name: trimmed,
          spotColorName: trimmed,
        };
      }),
    }));
  },

  deleteCustomLayer: (id) => {
    const state = get();
    const target = state.layers.find((layer) => layer.id === id);
    if (!target || (STANDARD_LAYER_IDS.has(target.id) && !target.isCustom)) {
      return false;
    }
    const nextLayers = reindexLayers(
      state.layers
        .filter((layer) => layer.id !== id)
        .sort((a, b) => a.zIndex - b.zIndex)
    );
    const nextActive =
      state.activeLayerId === id
        ? nextLayers.find((layer) => layer.id === 'print_artwork')?.id ??
          nextLayers[0]?.id ??
          'print_artwork'
        : state.activeLayerId;
    set({ layers: nextLayers, activeLayerId: nextActive });
    return true;
  },

  setLayers: (layers) => {
    const normalized =
      layers.length > 0
        ? layers.map((layer) => ({
            ...layer,
            printable: layer.printable ?? true,
            isMaster: layer.isMaster ?? layer.id === 'registration_mark',
            isCustom: layer.isCustom ?? !STANDARD_LAYER_IDS.has(layer.id),
          }))
        : createStandardLayers();
    set({ layers: reindexLayers(normalized.sort((a, b) => a.zIndex - b.zIndex)) });
  },

  isLayerInteractive: (id) => {
    const layer = get().layers.find((entry) => entry.id === id);
    return Boolean(layer && layer.visible && !layer.locked);
  },

  resetLayers: () =>
    set({
      layers: createStandardLayers(),
      activeLayerId: 'print_artwork',
    }),
}));
