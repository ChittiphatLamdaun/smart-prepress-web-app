import type { LayerId, LayerMetadata, PrepressItemKind, StandardLayerId } from '@/types/prepress';

export const DEFAULT_WHITE_CHOKE_MM = -0.2;

export const STANDARD_LAYER_IDS: ReadonlySet<string> = new Set<StandardLayerId>([
  'registration_mark',
  'die_cut',
  'kiss_cut',
  'crease',
  'print_artwork',
  'white_ink_mask',
]);

/**
 * Standardized 6-layer schema in strict top-to-bottom Z-Index order (1 -> 6).
 */
export function createStandardLayers(): LayerMetadata[] {
  return [
    {
      id: 'registration_mark',
      name: 'registration_mark',
      thaiDescription: 'จุดมาร์ก 4 มุม (6 มม. ระยะร่น 5 มม.)',
      zIndex: 1,
      color: '#000000',
      spotColorName: 'Registration',
      overprintStroke: false,
      dashed: false,
      chokeMm: null,
      visible: true,
      locked: true,
      printable: true,
      isMaster: true,
      isCustom: false,
    },
    {
      id: 'die_cut',
      name: 'die_cut',
      thaiDescription: 'เส้นตัดทะลุ (CutContour)',
      zIndex: 2,
      color: '#FF00FF',
      spotColorName: 'CutContour',
      overprintStroke: true,
      dashed: false,
      chokeMm: null,
      visible: true,
      locked: false,
      printable: true,
      isMaster: false,
      isCustom: false,
    },
    {
      id: 'kiss_cut',
      name: 'kiss_cut',
      thaiDescription: 'เส้นตัดครึ่งแผ่น (KissCut)',
      zIndex: 3,
      color: '#00FFFF',
      spotColorName: 'KissCut',
      overprintStroke: true,
      dashed: false,
      chokeMm: null,
      visible: true,
      locked: false,
      printable: true,
      isMaster: false,
      isCustom: false,
    },
    {
      id: 'crease',
      name: 'crease',
      thaiDescription: 'เส้นพับ / เส้นกรีด (เส้นประ)',
      zIndex: 4,
      color: '#00FF00',
      spotColorName: 'Crease',
      overprintStroke: true,
      dashed: true,
      chokeMm: null,
      visible: true,
      locked: false,
      printable: true,
      isMaster: false,
      isCustom: false,
    },
    {
      id: 'print_artwork',
      name: 'print_artwork',
      thaiDescription: 'ภาพพิมพ์หลัก (PNG / JPEG)',
      zIndex: 5,
      color: '#3B82F6',
      spotColorName: 'CMYK',
      overprintStroke: false,
      dashed: false,
      chokeMm: null,
      visible: true,
      locked: false,
      printable: true,
      isMaster: false,
      isCustom: false,
    },
    {
      id: 'white_ink_mask',
      name: 'white_ink_mask',
      thaiDescription: 'หมึกขาวรองพื้น (Choke -0.2 มม.)',
      zIndex: 6,
      color: '#94A3B8',
      spotColorName: 'RDG_WHITE',
      overprintStroke: false,
      dashed: false,
      chokeMm: DEFAULT_WHITE_CHOKE_MM,
      visible: true,
      locked: false,
      printable: true,
      isMaster: false,
      isCustom: false,
    },
  ];
}

const ITEM_KIND_TO_LAYER_MAP: Record<PrepressItemKind, LayerId> = {
  registration_mark: 'registration_mark',
  die_cut_path: 'die_cut',
  kiss_cut_path: 'kiss_cut',
  crease_path: 'crease',
  raster_artwork: 'print_artwork',
  vector_artwork: 'print_artwork',
  white_ink_mask: 'white_ink_mask',
};

/**
 * Automatically route any prepress item kind to its designated standard layer.
 */
export function routeItemKindToLayerId(kind: PrepressItemKind): LayerId {
  return ITEM_KIND_TO_LAYER_MAP[kind];
}

/**
 * Sort layers from bottom-to-top (zIndex 6 -> 1) for Konva Stage painting,
 * ensuring marks and cut lines always render on top of print artwork.
 */
export function getKonvaRenderOrder(layers: LayerMetadata[]): LayerMetadata[] {
  return [...layers].sort((a, b) => b.zIndex - a.zIndex);
}
