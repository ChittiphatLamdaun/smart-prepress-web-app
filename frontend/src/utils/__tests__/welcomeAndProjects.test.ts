import { beforeEach, describe, expect, it } from 'vitest';
import { useCanvasStore } from '@/store/useCanvasStore';
import { useProjectStore } from '@/store/useProjectStore';
import {
  clearInMemoryProjectsForTests,
  generateProjectThumbnailDataUrl,
  parseProjectFile,
  serializeProjectFile,
} from '@/utils/projectStorage';
import {
  displayUnitToMm,
  formatFileSizeBytes,
  mmToDisplayUnit,
  PRINT_DPI,
  SCREEN_DPI,
} from '@/utils/units';

describe('Welcome Screen, multi-unit conversion & project persistence', () => {
  beforeEach(() => {
    clearInMemoryProjectsForTests();
    useCanvasStore.getState().resetDocument();
    useProjectStore.getState().resetProjectStoreForTests();
  });

  it('converts accurately across mm, cm, in, pt, and px (300 & 96 dpi)', () => {
    expect(mmToDisplayUnit(100, 'cm')).toBeCloseTo(10, 6);
    expect(displayUnitToMm(10, 'cm')).toBeCloseTo(100, 6);

    expect(mmToDisplayUnit(25.4, 'in')).toBeCloseTo(1, 6);
    expect(displayUnitToMm(1, 'in')).toBeCloseTo(25.4, 6);

    expect(mmToDisplayUnit(25.4, 'pt')).toBeCloseTo(72, 6);
    expect(displayUnitToMm(72, 'pt')).toBeCloseTo(25.4, 6);

    expect(mmToDisplayUnit(25.4, 'px', PRINT_DPI)).toBeCloseTo(300, 6);
    expect(displayUnitToMm(300, 'px', PRINT_DPI)).toBeCloseTo(25.4, 6);
    expect(mmToDisplayUnit(25.4, 'px', SCREEN_DPI)).toBeCloseTo(96, 6);

    expect(formatFileSizeBytes(423 * 1024)).toBe('423 KB');
    expect(formatFileSizeBytes(1.25 * 1024 * 1024)).toBe('1.25 MB');
  });

  it('generates an SVG thumbnail containing the 4 registration marks and die-cut outline', () => {
    const dataUrl = generateProjectThumbnailDataUrl({
      paper: { preset: 'A0', widthMm: 841, heightMm: 1189 },
      autoMark: { enabled: true, diameterMm: 6, insetMm: 5, color: '#000000' },
      artworkItems: [],
      vectorItems: [
        {
          id: 'v1',
          kind: 'die_cut_path',
          layerId: 'die_cut',
          name: 'cut',
          svgPathData: 'M 100 100 L 200 100 L 200 200 L 100 200 Z',
          xMm: 0,
          yMm: 0,
          strokeWidthMm: 0.25,
          closed: true,
        },
      ],
    });
    expect(dataUrl.startsWith('data:image/svg+xml;base64,')).toBe(true);
    const decoded = atob(dataUrl.split(',')[1]);
    expect((decoded.match(/<circle /g) ?? []).length).toBe(4);
    expect(decoded).toContain('#ff00ff');
  });

  it('creates, saves, switches tabs, round-trips JSON file, and deletes projects', async () => {
    const store = useProjectStore.getState();
    expect(store.activeView).toBe('welcome');

    const projA = await store.createAndOpenProject({
      name: 'Keychain-Batch-1',
      preset: 'A0',
      widthMm: 841,
      heightMm: 1189,
      displayUnit: 'mm',
      resolutionDpi: 300,
      colorMode: 'CMYK',
      autoMarkEnabled: true,
    });
    expect(useProjectStore.getState().activeView).toBe('editor');
    expect(useProjectStore.getState().openTabs).toHaveLength(1);
    expect(useProjectStore.getState().recentProjects).toHaveLength(1);

    // Add artwork to Project A and save
    useCanvasStore.getState().addArtworkItem({
      name: 'cat.png',
      dataUrl: 'data:image/png;base64,AAAA',
      naturalWidthPx: 600,
      naturalHeightPx: 600,
      xMm: 50,
      yMm: 60,
      widthMm: 80,
      heightMm: 80,
    });
    useProjectStore.getState().markActiveDirty();
    await useProjectStore.getState().saveActiveProject();

    // Create second project (A5)
    const projB = await useProjectStore.getState().createAndOpenProject({
      name: 'Card-A5',
      preset: 'A5',
      widthMm: 148,
      heightMm: 210,
      displayUnit: 'cm',
      resolutionDpi: 300,
      colorMode: 'RGB',
      autoMarkEnabled: true,
    });
    expect(useCanvasStore.getState().paper.preset).toBe('A5');
    expect(useCanvasStore.getState().artworkItems).toHaveLength(0);

    // Switch back to Project A and confirm exact state restored
    await useProjectStore.getState().openProjectById(projA.id);
    expect(useCanvasStore.getState().paper.preset).toBe('A0');
    expect(useCanvasStore.getState().artworkItems).toHaveLength(1);
    expect(useCanvasStore.getState().artworkItems[0].name).toBe('cat.png');

    // Export and re-import .prepress.json file
    const exported = useProjectStore.getState().exportActiveProjectJson();
    expect(exported?.filename).toContain('.prepress.json');
    const reparsed = parseProjectFile(serializeProjectFile(projA));
    expect(reparsed.paper.widthMm).toBe(841);

    // Delete both projects -> returns to Welcome Screen
    await useProjectStore.getState().deleteProject(projB.id);
    await useProjectStore.getState().deleteProject(projA.id);
    expect(useProjectStore.getState().recentProjects).toHaveLength(0);
    expect(useProjectStore.getState().openTabs).toHaveLength(0);
    expect(useProjectStore.getState().activeView).toBe('welcome');
  });

  it('binds diskFilePath on Open and renames/rebinds on Save As', async () => {
    const store = useProjectStore.getState();
    const created = await store.createAndOpenProject({
      name: 'Original-Doc',
      preset: 'A4',
      widthMm: 210,
      heightMm: 297,
      displayUnit: 'mm',
      resolutionDpi: 300,
      colorMode: 'CMYK',
    });

    const jsonText = serializeProjectFile(created);
    await useProjectStore
      .getState()
      .importProjectFromJson(jsonText, 'C:\\work\\demo.prepress.json');

    let tab = useProjectStore.getState().openTabs.find((t) => t.id === created.id);
    expect(tab?.diskFilePath).toBe('C:\\work\\demo.prepress.json');

    const renamed = await useProjectStore.getState().renameAndBindActiveProjectDiskPath({
      name: 'renamed-job',
      diskFilePath: 'C:\\work\\renamed-job.prepress.json',
    });
    expect(renamed?.name).toBe('renamed-job');

    tab = useProjectStore.getState().openTabs.find((t) => t.id === created.id);
    expect(tab?.name).toBe('renamed-job');
    expect(tab?.diskFilePath).toBe('C:\\work\\renamed-job.prepress.json');
    expect(tab?.isDirty).toBe(false);
    expect(useProjectStore.getState().recentProjects[0]?.name).toBe('renamed-job');
  });
});
