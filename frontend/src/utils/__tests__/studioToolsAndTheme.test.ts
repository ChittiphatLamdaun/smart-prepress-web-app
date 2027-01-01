import { beforeEach, describe, expect, it } from 'vitest';
import { useCanvasStore } from '@/store/useCanvasStore';
import { useLayerStore } from '@/store/useLayerStore';
import { useThemeStore } from '@/store/useThemeStore';
import { computeCropPixelRect } from '@/utils/imageCrop';
import { buildPrepressExportPayload } from '@/services/prepressApi';
import { computeSvgPreviewCanvasSize } from '@/utils/svgPreview';
import { isClosedBooleanShape, shapeItemToWorldSvgPathMm } from '@/utils/shapeGeometry';
import {
  computeCenterFromTopLeftMm,
  normalizeAngleDeg,
  rotateTopLeftAroundCenterMm,
  snapProtractorAngleDeg,
  snapRotationDeg,
} from '@/utils/transformMath';

describe('Studio Light/Dark theme, layers, multi-page, shapes, text & crop', () => {
  beforeEach(() => {
    useThemeStore.setState({ theme: 'light', hydrated: false });
    useLayerStore.getState().resetLayers();
    useCanvasStore.getState().resetDocument();
  });

  it('defaults to light theme and toggles between light and dark', () => {
    expect(useThemeStore.getState().theme).toBe('light');
    useThemeStore.getState().toggleTheme();
    expect(useThemeStore.getState().theme).toBe('dark');
    useThemeStore.getState().toggleTheme();
    expect(useThemeStore.getState().theme).toBe('light');
  });

  it('manages custom layers, master layers, rename, printable toggle and protects core 6', () => {
    const store = useLayerStore.getState();
    expect(store.layers).toHaveLength(6);

    // Core 6 layers cannot be deleted or renamed
    expect(store.deleteCustomLayer('die_cut')).toBe(false);
    expect(store.deleteCustomLayer('registration_mark')).toBe(false);
    store.renameLayer('die_cut', 'SHOULD_NOT_CHANGE');
    expect(useLayerStore.getState().layers.find((l) => l.id === 'die_cut')?.name).toBe('die_cut');

    // Add normal custom layer & rename it to CUT
    const custom = store.addCustomLayer({ name: 'Layer 1', isMaster: false });
    expect(custom.isCustom).toBe(true);
    expect(custom.isMaster).toBe(false);
    expect(custom.printable).toBe(true);
    useLayerStore.getState().renameLayer(custom.id, 'CUT');
    expect(useLayerStore.getState().layers.find((l) => l.id === custom.id)?.name).toBe('CUT');

    // Toggle printable
    useLayerStore.getState().toggleLayerPrintable(custom.id);
    expect(useLayerStore.getState().layers.find((l) => l.id === custom.id)?.printable).toBe(false);

    // Add master layer
    const master = useLayerStore.getState().addCustomLayer({ isMaster: true });
    expect(master.isMaster).toBe(true);
    expect(useLayerStore.getState().layers).toHaveLength(8);

    // Delete custom layers cleanly
    expect(useLayerStore.getState().deleteCustomLayer(custom.id)).toBe(true);
    expect(useLayerStore.getState().deleteCustomLayer(master.id)).toBe(true);
    expect(useLayerStore.getState().layers).toHaveLength(6);
  });

  it('supports multi-page document management', () => {
    const canvas = useCanvasStore.getState();
    expect(canvas.pages).toHaveLength(1);
    expect(canvas.deletePage('page_1')).toBe(false);

    canvas.setPageCount(4);
    expect(useCanvasStore.getState().pages).toHaveLength(4);

    const p5 = useCanvasStore.getState().addPage();
    expect(useCanvasStore.getState().pages).toHaveLength(5);
    expect(useCanvasStore.getState().activePageId).toBe(p5.id);

    useCanvasStore.getState().setActivePageId('page_1');
    expect(useCanvasStore.getState().activePageId).toBe('page_1');

    expect(useCanvasStore.getState().deletePage(p5.id)).toBe(true);
    expect(useCanvasStore.getState().pages).toHaveLength(4);
  });

  it('creates shapes/texts, applies fill/stroke swatches, and supports undo/redo', () => {
    const rect = useCanvasStore.getState().addShapeItem({
      shapeType: 'rect',
      xMm: 20,
      yMm: 30,
      widthMm: 80,
      heightMm: 50,
    });
    expect(useCanvasStore.getState().selectedItemId).toBe(rect.id);
    expect(useCanvasStore.getState().applyFillColorToSelected('#EF4444')).toBe(true);
    expect(useCanvasStore.getState().applyStrokeColorToSelected('#000000')).toBe(true);
    expect(useCanvasStore.getState().shapeItems[0].fill).toBe('#EF4444');
    expect(useCanvasStore.getState().shapeItems[0].stroke).toBe('#000000');

    const txt = useCanvasStore.getState().addTextItem({
      text: 'ทดสอบ',
      xMm: 100,
      yMm: 40,
      fontSizePt: 20,
    });
    expect(useCanvasStore.getState().applyFillColorToSelected('#0EA5E9')).toBe(true);
    expect(useCanvasStore.getState().textItems.find((t) => t.id === txt.id)?.fill).toBe('#0EA5E9');

    // Verify payload serialization includes shapes & texts
    const state = useCanvasStore.getState();
    const payload = buildPrepressExportPayload({
      filename: 'test',
      format: 'svg',
      paper: state.paper,
      autoMark: state.autoMark,
      layers: useLayerStore.getState().layers,
      artworkItems: state.artworkItems,
      vectorItems: state.vectorItems,
      shapeItems: state.shapeItems,
      textItems: state.textItems,
    });
    expect(payload.vector_items.some((v) => v.id === rect.id)).toBe(true);
    expect(payload.text_items?.some((t) => t.id === txt.id)).toBe(true);

    // Undo text color change
    useCanvasStore.getState().undo();
    expect(useCanvasStore.getState().textItems.find((t) => t.id === txt.id)?.fill).toBe('#0f172a');
    useCanvasStore.getState().redo();
    expect(useCanvasStore.getState().textItems.find((t) => t.id === txt.id)?.fill).toBe('#0EA5E9');
  });

  it('computes exact crop pixel rectangle and updates artwork on crop', () => {
    const pixelRect = computeCropPixelRect(
      {
        xMm: 10,
        yMm: 20,
        widthMm: 100,
        heightMm: 50,
        naturalWidthPx: 1000,
        naturalHeightPx: 500,
      },
      { xMm: 20, yMm: 30, widthMm: 50, heightMm: 25 }
    );
    expect(pixelRect).toEqual({
      sx: 100,
      sy: 100,
      sw: 500,
      sh: 250,
      targetXMm: 20,
      targetYMm: 30,
      targetWidthMm: 50,
      targetHeightMm: 25,
    });

    const outOfBounds = computeCropPixelRect(
      {
        xMm: 10,
        yMm: 20,
        widthMm: 50,
        heightMm: 50,
        naturalWidthPx: 500,
        naturalHeightPx: 500,
      },
      { xMm: 200, yMm: 200, widthMm: 20, heightMm: 20 }
    );
    expect(outOfBounds).toBeNull();

    const art = useCanvasStore.getState().addArtworkItem({
      name: 'sticker.png',
      dataUrl: 'data:image/png;base64,AAAA',
      naturalWidthPx: 1000,
      naturalHeightPx: 500,
      xMm: 10,
      yMm: 20,
      widthMm: 100,
      heightMm: 50,
    });
    useCanvasStore.getState().applyAutoTraceResult(art.id, {
      dieCutSvgPathMm: 'M 0 0 L 100 0 L 100 50 L 0 50 Z',
      whiteInkSvgPathMm: 'M 1 1 L 99 1 L 99 49 L 1 49 Z',
      offsetMm: 2,
      chokeMm: -0.2,
    });
    expect(useCanvasStore.getState().vectorItems).toHaveLength(2);

    useCanvasStore.getState().cropArtworkItem(art.id, {
      dataUrl: 'data:image/png;base64,BBBB',
      naturalWidthPx: 500,
      naturalHeightPx: 250,
      xMm: 20,
      yMm: 30,
      widthMm: 50,
      heightMm: 25,
    });
    const updated = useCanvasStore.getState().artworkItems.find((a) => a.id === art.id);
    expect(updated?.widthMm).toBe(50);
    expect(updated?.naturalWidthPx).toBe(500);
    // Stale traces removed on crop
    expect(useCanvasStore.getState().vectorItems).toHaveLength(0);
  });

  it('rotates around center with inside 22.5° / outside 1° / Shift 45° snap, world-flips, arranges, and aligns cleanly', () => {
    expect(normalizeAngleDeg(315)).toBe(-45);
    expect(snapRotationDeg(38, true)).toBe(45);
    expect(snapRotationDeg(-41, true)).toBe(-45);
    expect(snapRotationDeg(13.4, false)).toBe(13);
    // Inside protractor ring snaps to 22.5° ticks; outside glides by 1°
    expect(snapProtractorAngleDeg(20, { shiftPressed: false, isInsideRing: true })).toBe(22.5);
    expect(snapProtractorAngleDeg(20.4, { shiftPressed: false, isInsideRing: false })).toBe(20);
    expect(snapProtractorAngleDeg(60, { shiftPressed: true, isInsideRing: true })).toBe(45);

    const beforeCenter = computeCenterFromTopLeftMm(100, 100, 80, 40, 0);
    const rotated = rotateTopLeftAroundCenterMm(100, 100, 80, 40, 0, 90);
    const afterCenter = computeCenterFromTopLeftMm(
      rotated.xMm,
      rotated.yMm,
      80,
      40,
      rotated.rotationDeg
    );
    expect(afterCenter.cxMm).toBeCloseTo(beforeCenter.cxMm, 1);
    expect(afterCenter.cyMm).toBeCloseTo(beforeCenter.cyMm, 1);

    const s1 = useCanvasStore.getState().addShapeItem({
      shapeType: 'rect',
      xMm: 100,
      yMm: 100,
      widthMm: 80,
      heightMm: 40,
      rotationDeg: 29,
      fillGradient: { from: '#38bdf8', to: '#1d4ed8', angleDeg: 135 },
      dashStyle: 'dashed',
      shadowPreset: 'soft',
    });
    // Flipping a rotated rectangle mirrors its world tilt (+29° -> -29°) around its center
    const rectCenterBefore = computeCenterFromTopLeftMm(100, 100, 80, 40, 29);
    expect(useCanvasStore.getState().flipSelected('horizontal')).toBe(true);
    const flippedRect = useCanvasStore.getState().shapeItems.find((s) => s.id === s1.id)!;
    expect(flippedRect.rotationDeg).toBe(-29);
    const rectCenterAfter = computeCenterFromTopLeftMm(
      flippedRect.xMm,
      flippedRect.yMm,
      flippedRect.widthMm,
      flippedRect.heightMm,
      flippedRect.rotationDeg
    );
    expect(rectCenterAfter.cxMm).toBeCloseTo(rectCenterBefore.cxMm, 1);
    expect(rectCenterAfter.cyMm).toBeCloseTo(rectCenterBefore.cyMm, 1);

    const s2 = useCanvasStore.getState().addShapeItem({
      shapeType: 'star',
      xMm: 200,
      yMm: 200,
      widthMm: 60,
      heightMm: 60,
    });

    // Arrange order (s2 starts on top -> send to back)
    expect(useCanvasStore.getState().shapeItems.map((s) => s.id)).toEqual([s1.id, s2.id]);
    expect(useCanvasStore.getState().arrangeSelected('back')).toBe(true);
    expect(useCanvasStore.getState().shapeItems.map((s) => s.id)).toEqual([s2.id, s1.id]);
    expect(useCanvasStore.getState().arrangeSelected('forward')).toBe(true);
    expect(useCanvasStore.getState().shapeItems.map((s) => s.id)).toEqual([s1.id, s2.id]);

    // Rotate by +90 and flip
    expect(useCanvasStore.getState().rotateSelectedByDeg(90)).toBe(true);
    expect(useCanvasStore.getState().shapeItems.find((s) => s.id === s2.id)?.rotationDeg).toBe(90);
    expect(useCanvasStore.getState().flipSelected('horizontal')).toBe(true);
    expect(useCanvasStore.getState().shapeItems.find((s) => s.id === s2.id)?.flipX).toBe(true);

    // Align left & top on paper
    expect(useCanvasStore.getState().alignSelected('left')).toBe(true);
    expect(useCanvasStore.getState().alignSelected('top')).toBe(true);
    const aligned = useCanvasStore.getState().shapeItems.find((s) => s.id === s2.id);
    expect(aligned?.xMm).toBe(0);
    expect(aligned?.yMm).toBe(0);
  });

  it('supports marquee multi-selection, group/ungroup, move-together, and bulk delete with Undo', () => {
    const art = useCanvasStore.getState().addArtworkItem({
      name: 'logo.png',
      dataUrl: 'data:image/png;base64,AAAA',
      naturalWidthPx: 200,
      naturalHeightPx: 200,
      xMm: 20,
      yMm: 30,
      widthMm: 50,
      heightMm: 50,
    });
    useCanvasStore.getState().applyAutoTraceResult(art.id, {
      dieCutSvgPathMm: 'M 0 0 L 50 0 L 50 50 L 0 50 Z',
      whiteInkSvgPathMm: '',
      offsetMm: 2,
      chokeMm: -0.2,
    });
    const rect = useCanvasStore.getState().addShapeItem({
      shapeType: 'rect',
      xMm: 100,
      yMm: 40,
      widthMm: 60,
      heightMm: 30,
    });
    const txt = useCanvasStore.getState().addTextItem({
      text: 'Label',
      xMm: 180,
      yMm: 50,
    });

    // Select all 3 together and group them
    useCanvasStore.getState().selectItems([art.id, rect.id, txt.id]);
    expect(useCanvasStore.getState().selectedItemIds).toHaveLength(3);

    const groupId = useCanvasStore.getState().groupSelectedItems();
    expect(groupId).toBeTruthy();

    // Selecting any single grouped member automatically selects the whole group
    useCanvasStore.getState().selectItem(null);
    expect(useCanvasStore.getState().selectedItemIds).toHaveLength(0);
    useCanvasStore.getState().selectItem(rect.id);
    expect(new Set(useCanvasStore.getState().selectedItemIds)).toEqual(
      new Set([art.id, rect.id, txt.id])
    );

    // Move entire group together by (+25, +15) mm — linked die-cut moves too!
    expect(useCanvasStore.getState().moveSelectedItemsByMm(25, 15, true)).toBe(true);
    expect(useCanvasStore.getState().artworkItems[0]).toMatchObject({ xMm: 45, yMm: 45 });
    expect(useCanvasStore.getState().vectorItems[0]).toMatchObject({ xMm: 45, yMm: 45 });
    expect(useCanvasStore.getState().shapeItems[0]).toMatchObject({ xMm: 125, yMm: 55 });
    expect(useCanvasStore.getState().textItems[0]).toMatchObject({ xMm: 205, yMm: 65 });

    // Ungroup -> clicking 1 item now selects only that item
    expect(useCanvasStore.getState().ungroupSelectedItems()).toBe(true);
    useCanvasStore.getState().selectItem(rect.id);
    expect(useCanvasStore.getState().selectedItemIds).toEqual([rect.id]);

    // Bulk delete all 3 items + linked vector in 1 single Undo step
    useCanvasStore.getState().selectItems([art.id, rect.id, txt.id]);
    expect(useCanvasStore.getState().removeSelectedItems()).toBe(3);
    expect(useCanvasStore.getState().artworkItems).toHaveLength(0);
    expect(useCanvasStore.getState().vectorItems).toHaveLength(0);
    expect(useCanvasStore.getState().shapeItems).toHaveLength(0);
    expect(useCanvasStore.getState().textItems).toHaveLength(0);

    // Single Undo brings everything back
    useCanvasStore.getState().undo();
    expect(useCanvasStore.getState().artworkItems).toHaveLength(1);
    expect(useCanvasStore.getState().vectorItems).toHaveLength(1);
    expect(useCanvasStore.getState().shapeItems).toHaveLength(1);
    expect(useCanvasStore.getState().textItems).toHaveLength(1);
  });

  it('serializes closed shapes to mm SVG paths and applies boolean results with Undo & export', () => {
    const rectA = useCanvasStore.getState().addShapeItem({
      shapeType: 'rect',
      xMm: 10,
      yMm: 20,
      widthMm: 100,
      heightMm: 100,
      fill: '#0ea5e9',
      stroke: '#0f172a',
      strokeWidthMm: 0.6,
    });
    const ellipseB = useCanvasStore.getState().addShapeItem({
      shapeType: 'ellipse',
      xMm: 60,
      yMm: 40,
      widthMm: 80,
      heightMm: 60,
      fill: '#f97316',
    });
    const lineC = useCanvasStore.getState().addShapeItem({
      shapeType: 'line',
      xMm: 0,
      yMm: 0,
      widthMm: 50,
      heightMm: 0,
    });

    expect(isClosedBooleanShape(rectA)).toBe(true);
    expect(isClosedBooleanShape(ellipseB)).toBe(true);
    expect(isClosedBooleanShape(lineC)).toBe(false);

    const rectPath = shapeItemToWorldSvgPathMm(rectA);
    expect(rectPath).toContain('M 10.000 20.000');
    expect(rectPath.endsWith('Z')).toBe(true);

    const ellipsePath = shapeItemToWorldSvgPathMm(ellipseB);
    expect(ellipsePath.startsWith('M ')).toBe(true);
    expect(ellipsePath.endsWith('Z')).toBe(true);

    // Apply Weld boolean result (replaces rectA and ellipseB with 1 compound path shape)
    const createdWeld = useCanvasStore.getState().applyBooleanShapeResult({
      operation: 'weld',
      remove_source_ids: [rectA.id, ellipseB.id],
      created_shapes: [
        {
          svg_path_local_mm: 'M 0 0 L 130 0 L 130 100 L 0 100 Z M 40 40 L 60 40 L 60 60 L 40 60 Z',
          x_mm: 10,
          y_mm: 20,
          width_mm: 130,
          height_mm: 100,
          source_id: rectA.id,
          outline_only: false,
        },
      ],
    });
    expect(createdWeld).toHaveLength(1);
    expect(createdWeld[0].shapeType).toBe('path');
    expect(createdWeld[0].fill).toBe('#0ea5e9');
    expect(createdWeld[0].baseWidthMm).toBe(130);
    expect(createdWeld[0].baseHeightMm).toBe(100);
    expect(useCanvasStore.getState().shapeItems.map((s) => s.id)).toEqual([
      lineC.id,
      createdWeld[0].id,
    ]);

    // Compound path serializes back to world mm (preserving both subpaths / holes)
    const weldedWorldPath = shapeItemToWorldSvgPathMm(createdWeld[0]);
    expect(weldedWorldPath.match(/M /g)?.length).toBe(2);

    // Flipping a 'path' shape toggles flipX (unlike symmetric rect)
    useCanvasStore.getState().selectItem(createdWeld[0].id);
    expect(useCanvasStore.getState().flipSelected('horizontal')).toBe(true);
    const flippedPath = useCanvasStore.getState().shapeItems.find((s) => s.id === createdWeld[0].id)!;
    expect(flippedPath.flipX).toBe(true);

    // Export payload includes the path shape with exact scale_x/scale_y
    const exportPayload = buildPrepressExportPayload({
      filename: 'test-shaping',
      format: 'svg',
      paper: useCanvasStore.getState().paper,
      autoMark: useCanvasStore.getState().autoMark,
      layers: useLayerStore.getState().layers,
      artworkItems: [],
      vectorItems: [],
      shapeItems: [flippedPath],
      textItems: [],
    });
    expect(exportPayload.vector_items).toHaveLength(1);
    expect(exportPayload.vector_items[0].svg_path_data).toContain('M 40 40');

    // Create Boundary adds transparent-fill outline while keeping existing shapes
    const createdBoundary = useCanvasStore.getState().applyBooleanShapeResult({
      operation: 'create_boundary',
      remove_source_ids: [],
      created_shapes: [
        {
          svg_path_local_mm: 'M 0 0 L 130 0 L 130 100 L 0 100 Z',
          x_mm: 10,
          y_mm: 20,
          width_mm: 130,
          height_mm: 100,
          source_id: null,
          outline_only: true,
        },
      ],
    });
    expect(createdBoundary).toHaveLength(1);
    expect(createdBoundary[0].fill).toBe('transparent');
    expect(createdBoundary[0].strokeWidthMm).toBeGreaterThan(0);

    // Undo removes boundary, second Undo restores flip, third Undo restores original rectA + ellipseB!
    useCanvasStore.getState().undo();
    useCanvasStore.getState().undo();
    useCanvasStore.getState().undo();
    const restoredIds = useCanvasStore.getState().shapeItems.map((s) => s.id);
    expect(restoredIds).toContain(rectA.id);
    expect(restoredIds).toContain(ellipseB.id);
  });

  it('computes crisp capped offscreen bitmap preview dimensions for SVG artworks', () => {
    // Small mm-sized SVG scales up to 2048px preview so edges stay sharp on canvas
    expect(computeSvgPreviewCanvasSize(160, 160, 500, 500)).toEqual({ width: 2048, height: 2048 });
    // Tall portrait DSLR photo (4000x6000) caps longest side to 2048px preserving 2:3 ratio
    expect(computeSvgPreviewCanvasSize(4000, 6000, 4000, 6000)).toEqual({
      width: 1365,
      height: 2048,
    });
    // Zero-dimension SVG falls back to item naturalWidthPx / naturalHeightPx
    expect(computeSvgPreviewCanvasSize(0, 0, 1200, 600)).toEqual({ width: 2048, height: 1024 });
  });

  it('creates standee base on die_cut layer, replaces on re-run, cleans up, and supports Undo', () => {
    const art = useCanvasStore.getState().addArtworkItem({
      name: 'chibi.png',
      dataUrl: 'data:image/png;base64,AAAA',
      naturalWidthPx: 600,
      naturalHeightPx: 900,
      xMm: 100,
      yMm: 100,
      widthMm: 60,
      heightMm: 90,
    });

    useCanvasStore.getState().applyAutoTraceResult(art.id, {
      dieCutSvgPathMm: 'M 0 0 L 60 0 L 60 95 L 0 95 Z',
      whiteInkSvgPathMm: 'M 1 1 L 59 1 L 59 89 L 1 89 Z',
      offsetMm: 2,
      chokeMm: -0.2,
      dieCutMode: 'standee',
      createStandeeBase: true,
      standeeBase: {
        svg_path_local_mm:
          'M 0 15 L 60 15 L 60 30 L 0 30 Z M 20 13 L 40 13 L 40 16 L 20 16 Z',
        width_mm: 60,
        height_mm: 30,
        base_shape: 'oval',
        tab_count: 1,
        slot_width_mm: 19.9,
        slot_height_mm: 2.9,
      },
    });

    expect(useCanvasStore.getState().vectorItems).toHaveLength(2);
    expect(useCanvasStore.getState().vectorItems[0].name).toContain('สแตนดี้');
    expect(useCanvasStore.getState().shapeItems).toHaveLength(1);
    const base1 = useCanvasStore.getState().shapeItems[0];
    expect(base1.layerId).toBe('die_cut');
    expect(base1.shapeType).toBe('path');
    expect(base1.sourceArtworkId).toBe(art.id);
    expect(base1.yMm).toBeGreaterThan(art.yMm + art.heightMm);

    // Re-running with 2 tabs replaces the previous base (no duplicate leftover)
    useCanvasStore.getState().applyAutoTraceResult(art.id, {
      dieCutSvgPathMm: 'M 0 0 L 60 0 L 60 95 L 0 95 Z',
      whiteInkSvgPathMm: '',
      offsetMm: 2,
      chokeMm: -0.2,
      dieCutMode: 'standee',
      createStandeeBase: true,
      standeeBase: {
        svg_path_local_mm: 'M 0 0 L 70 0 L 70 30 L 0 30 Z',
        width_mm: 70,
        height_mm: 30,
        base_shape: 'rounded_rect',
        tab_count: 2,
        slot_width_mm: 11.9,
        slot_height_mm: 2.9,
      },
    });
    expect(useCanvasStore.getState().shapeItems).toHaveLength(1);
    expect(useCanvasStore.getState().shapeItems[0].name).toContain('2 ขา');

    // Undo restores the 1-tab standee base in 1 step
    useCanvasStore.getState().undo();
    expect(useCanvasStore.getState().shapeItems).toHaveLength(1);
    expect(useCanvasStore.getState().shapeItems[0].name).toContain('1 ขา');

    // clearArtworkTraces cleans up both vector paths and linked standee base
    useCanvasStore.getState().clearArtworkTraces(art.id);
    expect(useCanvasStore.getState().vectorItems).toHaveLength(0);
    expect(useCanvasStore.getState().shapeItems).toHaveLength(0);
  });
});
