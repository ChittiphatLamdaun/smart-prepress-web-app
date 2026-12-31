import { create } from 'zustand';
import type { ProductionSpecState } from '@/types/prepress';

export const DEFAULT_PRODUCTION_SPEC: ProductionSpecState = {
  jobName: 'smart-prepress-job',
  customerName: '',
  productType: 'Keychain',
  material: 'Clear Acrylic',
  materialThicknessMm: 3,
  quantity: 100,
  finishType: 'Gloss',
  notes: '',
};

interface SpecStoreState extends ProductionSpecState {
  updateSpec: (partial: Partial<ProductionSpecState>) => void;
  resetSpec: () => void;
}

export const useSpecStore = create<SpecStoreState>((set) => ({
  ...DEFAULT_PRODUCTION_SPEC,

  updateSpec: (partial) => set((state) => ({ ...state, ...partial })),

  resetSpec: () => set({ ...DEFAULT_PRODUCTION_SPEC }),
}));
