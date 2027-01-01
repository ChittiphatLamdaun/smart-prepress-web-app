export type PaperPreset = 'A0' | 'A1' | 'A2' | 'A3' | 'A4' | 'A5' | 'Custom';

export type PaperOrientation = 'portrait' | 'landscape';

export type DisplayUnit = 'mm' | 'cm' | 'in' | 'pt' | 'px';

export type ColorMode = 'CMYK' | 'RGB';

export type ResolutionDpi = 300 | 200 | 150 | 100 | 96 | 72;

export interface PaperConfig {
  preset: PaperPreset;
  /** Physical width in millimeters (Source of Truth). */
  widthMm: number;
  /** Physical height in millimeters (Source of Truth). */
  heightMm: number;
  displayUnit?: DisplayUnit;
  resolutionDpi?: number;
  colorMode?: ColorMode;
}

export type StandardLayerId =
  | 'registration_mark'
  | 'die_cut'
  | 'kiss_cut'
  | 'crease'
  | 'print_artwork'
  | 'white_ink_mask';

export type LayerId = StandardLayerId | (string & {});

export interface LayerMetadata {
  id: LayerId;
  name: string;
  thaiDescription: string;
  /** Strict top-to-bottom stack order (1 = top, N = bottom). */
  zIndex: number;
  color: string;
  spotColorName: string;
  overprintStroke: boolean;
  dashed: boolean;
  chokeMm: number | null;
  visible: boolean;
  locked: boolean;
  printable?: boolean;
  isMaster?: boolean;
  isCustom?: boolean;
}

export interface PageSpec {
  id: string;
  name: string;
}

export type ShapeType = 'rect' | 'ellipse' | 'polygon' | 'star' | 'arrow' | 'line' | 'path';

export type BooleanShapeOp =
  | 'weld'
  | 'trim'
  | 'intersect'
  | 'simplify'
  | 'front_minus_back'
  | 'back_minus_front'
  | 'create_boundary';

export interface ShapeBooleanPayload {
  operation: BooleanShapeOp;
  shapes: Array<{
    id: string;
    svg_path_mm: string;
  }>;
}

export interface ShapeBooleanResultItem {
  source_id: string | null;
  svg_path_local_mm: string;
  x_mm: number;
  y_mm: number;
  width_mm: number;
  height_mm: number;
  outline_only: boolean;
}

export interface ShapeBooleanApiResponse {
  operation: BooleanShapeOp;
  remove_source_ids: string[];
  created_shapes: ShapeBooleanResultItem[];
}

export type ShapeDashStyle = 'solid' | 'dashed' | 'dotted' | 'dashdot';

export type ShapeShadowPreset = 'none' | 'soft' | 'medium' | 'hard';

export interface ShapeGradient {
  from: string;
  to: string;
  angleDeg: number;
}

export type AlignDirection = 'left' | 'center-h' | 'right' | 'top' | 'center-v' | 'bottom';

export type ArrangeDirection = 'forward' | 'backward' | 'front' | 'back';

export interface ActiveRotationHud {
  itemId: string;
  centerXMm: number;
  centerYMm: number;
  radiusMm: number;
  startAngleDeg: number;
  currentAngleDeg: number;
  deltaDeg: number;
  /** Screen-space ray angle (deg, 0=right, 90=down) where rotation started (under cursor). */
  baseRayAngleDeg: number;
  /** Screen-space ray angle (deg) pointing directly at the snapped cursor direction. */
  activeRayAngleDeg: number;
  /** True when pointer is inside the protractor ring (22.5° step snap); false outside (1° fine). */
  isInsideRing: boolean;
  shiftSnap: boolean;
}

export interface ShapeItem {
  id: string;
  kind: 'shape';
  shapeType: ShapeType;
  layerId: LayerId;
  pageId?: string;
  groupId?: string;
  name: string;
  /** Position & dimensions stored strictly in millimeters (Source of Truth). */
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotationDeg: number;
  fill: string;
  fillGradient?: ShapeGradient | null;
  stroke: string;
  strokeWidthMm: number;
  dashStyle?: ShapeDashStyle;
  shadowPreset?: ShapeShadowPreset;
  opacity?: number;
  flipX?: boolean;
  flipY?: boolean;
  cornerRadiusMm?: number;
  sides?: number;
  /** For line/arrow shapes: relative endpoint delta in mm from (xMm, yMm). */
  x2Mm?: number;
  y2Mm?: number;
  /** For custom boolean/curve path shapes: local-origin (0,0) SVG path data in mm. */
  svgPathData?: string;
  baseWidthMm?: number;
  baseHeightMm?: number;
  /** Optional artwork owner ID (e.g. standee base linked to its standee artwork). */
  sourceArtworkId?: string;
}

export interface TextItem {
  id: string;
  kind: 'text';
  layerId: LayerId;
  pageId?: string;
  groupId?: string;
  name: string;
  text: string;
  xMm: number;
  yMm: number;
  widthMm?: number;
  rotationDeg: number;
  fontSizePt: number;
  fontFamily: string;
  fontStyle: 'normal' | 'bold' | 'italic' | 'bold italic';
  fill: string;
  stroke?: string;
  strokeWidthMm?: number;
  opacity?: number;
  flipX?: boolean;
  flipY?: boolean;
}

export type MarkCorner = 'top_left' | 'top_right' | 'bottom_left' | 'bottom_right';

export interface AutoMarkConfig {
  enabled: boolean;
  /** Circle diameter in millimeters (default: 6 mm). */
  diameterMm: number;
  /** Inset from paper edge to the OUTER edge of the mark circle (default: 5 mm). */
  insetMm: number;
  color: string;
}

export interface BoundingBoxMm {
  minXMm: number;
  minYMm: number;
  maxXMm: number;
  maxYMm: number;
}

export interface RegistrationMarkPoint {
  id: string;
  corner: MarkCorner;
  cxMm: number;
  cyMm: number;
  radiusMm: number;
  diameterMm: number;
  outerBoundsMm: BoundingBoxMm;
}

export interface SafeZoneMm {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

export interface RegistrationMarksResult {
  centerOffsetMm: number;
  marks: RegistrationMarkPoint[];
  safeZoneMm: SafeZoneMm;
}

export type PrepressItemKind =
  | 'registration_mark'
  | 'die_cut_path'
  | 'kiss_cut_path'
  | 'crease_path'
  | 'raster_artwork'
  | 'vector_artwork'
  | 'white_ink_mask';

export interface ArtworkItem {
  id: string;
  kind: 'raster_artwork';
  layerId: LayerId;
  pageId?: string;
  groupId?: string;
  name: string;
  dataUrl: string;
  /** Original/latest raster PNG/JPEG Data URL preserved for backend Remove BG / Auto Die-Cut after Vector Trace. */
  rasterSourceDataUrl?: string;
  /** Untouched pre-Remove-BG original image preserved so the Canva-style Restore brush can paint pixels back. */
  originalRasterDataUrl?: string;
  naturalWidthPx: number;
  naturalHeightPx: number;
  /** Position and dimensions stored strictly in millimeters. */
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotationDeg: number;
  flipX?: boolean;
  flipY?: boolean;
  opacity?: number;
  hasTransparentBg?: boolean;
  isVectorized?: boolean;
}

export interface LiveTransformOverride {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotationDeg: number;
}

export interface VectorPathItem {
  id: string;
  kind: Exclude<PrepressItemKind, 'raster_artwork' | 'registration_mark'>;
  layerId: LayerId;
  pageId?: string;
  name: string;
  svgPathData: string;
  xMm: number;
  yMm: number;
  strokeWidthMm: number;
  closed: boolean;
  sourceArtworkId?: string;
  baseWidthMm?: number;
  baseHeightMm?: number;
  scaleX?: number;
  scaleY?: number;
  rotationDeg?: number;
}

export type ToolMode =
  | 'select'
  | 'pan'
  | 'zoom'
  | 'crop'
  | 'rect'
  | 'ellipse'
  | 'polygon'
  | 'line'
  | 'text';

export type ImagePipelineAction = 'remove-bg' | 'auto-trace' | 'quick-trace';

export interface PointPx {
  x: number;
  y: number;
}

export interface CanvasDocumentSnapshot {
  paper: PaperConfig;
  autoMark: AutoMarkConfig;
  pages?: PageSpec[];
  activePageId?: string;
  artworkItems: ArtworkItem[];
  vectorItems: VectorPathItem[];
  shapeItems?: ShapeItem[];
  textItems?: TextItem[];
}

export interface RemoveBgApiResponse {
  data_url: string;
  image_base64: string;
  width_px: number;
  height_px: number;
  engine: 'rembg' | 'opencv_fallback' | 'custom';
}

export type DieCutMode = 'standard' | 'keychain' | 'standee';
export type KeychainHoleStyle = 'ear' | 'inside';
export type KeychainHolePosition =
  | 'top_center'
  | 'top_left'
  | 'top_right'
  | 'left'
  | 'right'
  | 'custom';
export type StandeeBaseShape = 'oval' | 'circle' | 'rounded_rect';

export interface StandeeBaseApiInfo {
  svg_path_local_mm: string;
  width_mm: number;
  height_mm: number;
  base_shape: StandeeBaseShape;
  tab_count: 1 | 2;
  slot_width_mm: number;
  slot_height_mm: number;
}

export interface DieCutRequestOptions {
  offsetMm: number;
  chokeMm: number;
  dieCutMode: DieCutMode;
  holeDiameterMm: number;
  holeEarBorderMm: number;
  holeStyle: KeychainHoleStyle;
  holePosition: KeychainHolePosition;
  holeXMm: number | null;
  holeYMm: number | null;
  standeeTabCount: 1 | 2;
  standeeTabWidthMm: number;
  standeeTabHeightMm: number;
  standeeMaterialThicknessMm: number;
  standeeSlotToleranceMm: number;
  standeeTabOffsetXMm: number;
  standeeTabSpacingMm: number;
  standeeBaseShape: StandeeBaseShape;
  standeeBaseWidthMm: number | null;
  standeeBaseHeightMm: number | null;
  createStandeeBase: boolean;
}

export interface AutoTraceApiResponse {
  width_px: number;
  height_px: number;
  artwork_width_mm: number;
  artwork_height_mm: number;
  offset_mm: number;
  choke_mm: number;
  die_cut_mode?: DieCutMode;
  die_cut_svg_path_mm: string;
  white_ink_svg_path_mm: string;
  die_cut_bounds_mm: {
    min_x_mm: number;
    min_y_mm: number;
    max_x_mm: number;
    max_y_mm: number;
  } | null;
  white_ink_bounds_mm: {
    min_x_mm: number;
    min_y_mm: number;
    max_x_mm: number;
    max_y_mm: number;
  } | null;
  hole_center_mm?: {
    x_mm: number;
    y_mm: number;
  } | null;
  standee_tab_centers_x_mm?: number[] | null;
  standee_base?: StandeeBaseApiInfo | null;
  die_cut_layer_id: 'die_cut';
  white_ink_layer_id: 'white_ink_mask';
}

export type TraceMode = 'quick' | 'high_quality';
export type TraceCurveMode = 'spline' | 'polygon';

export interface TraceRequestOptions {
  traceMode: TraceMode;
  colormode: 'color' | 'binary';
  curveMode: TraceCurveMode;
  quality: number;
  sharpness: number;
  filterSpeckle: number;
  removeBackground?: boolean;
  maxColors?: number | null;
}

export interface QuickTraceApiResponse {
  svg_content: string;
  svg_data_url: string;
  width_px: number;
  height_px: number;
  width_mm: number;
  height_mm: number;
  colormode: 'color' | 'binary';
  trace_mode?: TraceMode;
  path_count?: number;
}

export type LayoutMode = 'grid' | 'nest';

export interface LayoutPlacement {
  x: number;
  y: number;
  rotation: number;
  bounds_mm: {
    min_x_mm: number;
    min_y_mm: number;
    max_x_mm: number;
    max_y_mm: number;
  };
}

export interface DuplicateLayoutPayload {
  item_width_mm: number;
  item_height_mm: number;
  count: number;
  spacing_mm: number;
  paper_width_mm: number;
  paper_height_mm: number;
  margin_mm?: number;
  mark_enabled: boolean;
  mark_diameter_mm: number;
  mark_inset_mm: number;
  mode: LayoutMode;
  allow_rotation: boolean;
  auto_fill: boolean;
  die_cut_svg_path_mm?: string;
}

export interface DuplicateLayoutApiResponse {
  mode: LayoutMode;
  requested_count: number;
  placed_count: number;
  overflow_count: number;
  max_capacity: number;
  spacing_mm: number;
  safe_zone_mm: {
    x_mm: number;
    y_mm: number;
    width_mm: number;
    height_mm: number;
  };
  sheet_utilization_pct: number;
  placements: LayoutPlacement[];
}

export interface DuplicateSummary {
  mode: LayoutMode;
  requestedCount: number;
  placedCount: number;
  overflowCount: number;
  maxCapacity: number;
  spacingMm: number;
  sheetUtilizationPct: number;
}

export type ExportFormat = 'pdf' | 'ai' | 'dxf' | 'svg';
export type ExportPresetId = 'uv_print' | 'laser_cut' | 'all_layers';
export type SpecExportFormat = 'json' | 'pdf';
export type ProductType = 'Keychain' | 'Standee' | 'Sticker' | 'Custom';

export interface ProductionSpecState {
  jobName: string;
  customerName: string;
  productType: ProductType;
  material: string;
  materialThicknessMm: number;
  quantity: number;
  finishType: string;
  notes: string;
}

export interface PrepressExportPayload {
  filename: string;
  format: ExportFormat;
  paper: {
    preset: PaperPreset;
    width_mm: number;
    height_mm: number;
  };
  auto_mark: {
    enabled: boolean;
    diameter_mm: number;
    inset_mm: number;
    color: string;
  };
  layers: Array<{
    id: string;
    name?: string;
    color?: string;
    visible: boolean;
    locked: boolean;
    printable?: boolean;
    choke_mm: number | null;
  }>;
  artwork_items: Array<{
    id: string;
    name: string;
    data_url: string;
    raster_source_data_url?: string;
    x_mm: number;
    y_mm: number;
    width_mm: number;
    height_mm: number;
    rotation_deg: number;
  }>;
  vector_items: Array<{
    id: string;
    layer_id: string;
    name: string;
    svg_path_data: string;
    x_mm: number;
    y_mm: number;
    stroke_width_mm: number;
    closed: boolean;
    scale_x: number;
    scale_y: number;
    rotation_deg: number;
    fill?: string;
    stroke?: string;
  }>;
  text_items?: Array<{
    id: string;
    layer_id: string;
    name: string;
    text: string;
    x_mm: number;
    y_mm: number;
    font_size_pt: number;
    fill: string;
    rotation_deg: number;
  }>;
}

export interface ProductionSpecExportPayload {
  job_name: string;
  customer_name: string;
  product_type: ProductType;
  material: string;
  material_thickness_mm: number;
  quantity: number;
  finish_type: string;
  white_ink_enabled: boolean;
  white_ink_choke_mm: number;
  die_cut_offset_mm: number;
  notes: string;
  paper: {
    preset: PaperPreset;
    width_mm: number;
    height_mm: number;
  };
  auto_mark: {
    enabled: boolean;
    diameter_mm: number;
    inset_mm: number;
    color: string;
  };
  items_per_sheet: number;
  active_layers: LayerId[];
  format: SpecExportFormat;
}

export interface PrepressProjectRecord {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  paper: PaperConfig;
  autoMark: AutoMarkConfig;
  dieCutOffsetMm: number;
  layers: LayerMetadata[];
  pages?: PageSpec[];
  activePageId?: string;
  artworkItems: ArtworkItem[];
  vectorItems: VectorPathItem[];
  shapeItems?: ShapeItem[];
  textItems?: TextItem[];
  spec: ProductionSpecState;
  thumbnailDataUrl: string;
  approxSizeBytes: number;
}

export interface PrepressProjectSummary {
  id: string;
  name: string;
  updatedAt: string;
  paper: PaperConfig;
  artworkCount: number;
  vectorCount: number;
  thumbnailDataUrl: string;
  approxSizeBytes: number;
}
