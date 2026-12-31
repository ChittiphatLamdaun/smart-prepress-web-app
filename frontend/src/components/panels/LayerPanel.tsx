'use client';

import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Circle,
  Eye,
  EyeOff,
  Hexagon,
  Image as ImageIcon,
  Layers,
  Lock,
  Minus,
  Pencil,
  Printer,
  Search,
  Spline,
  Square,
  Trash2,
  Type,
  Unlock,
} from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { useCanvasStore } from '@/store/useCanvasStore';
import { useLayerStore } from '@/store/useLayerStore';
import { STANDARD_LAYER_IDS } from '@/utils/layerRouter';
import type { LayerMetadata, ShapeType } from '@/types/prepress';

interface TreeChildObject {
  id: string;
  name: string;
  kind: 'artwork' | 'vector' | 'shape' | 'text';
  shapeType?: ShapeType;
}

function ChildIcon({ child }: { child: TreeChildObject }) {
  if (child.kind === 'artwork') return <ImageIcon className="h-3 w-3 shrink-0 text-sky-600 dark:text-sky-400" />;
  if (child.kind === 'vector') return <Spline className="h-3 w-3 shrink-0 text-fuchsia-600 dark:text-fuchsia-400" />;
  if (child.kind === 'text') return <Type className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />;
  if (child.shapeType === 'ellipse') return <Circle className="h-3 w-3 shrink-0 text-slate-500" />;
  if (child.shapeType === 'polygon') return <Hexagon className="h-3 w-3 shrink-0 text-slate-500" />;
  if (child.shapeType === 'line') return <Minus className="h-3 w-3 shrink-0 text-slate-500" />;
  return <Square className="h-3 w-3 shrink-0 text-slate-500" />;
}

export function LayerPanel() {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({
    print_artwork: true,
    die_cut: true,
  });
  const [editingLayerId, setEditingLayerId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const layers = useLayerStore((s) => s.layers);
  const activeLayerId = useLayerStore((s) => s.activeLayerId);
  const toggleLayerVisibility = useLayerStore((s) => s.toggleLayerVisibility);
  const toggleLayerLock = useLayerStore((s) => s.toggleLayerLock);
  const toggleLayerPrintable = useLayerStore((s) => s.toggleLayerPrintable);
  const setActiveLayerId = useLayerStore((s) => s.setActiveLayerId);
  const addCustomLayer = useLayerStore((s) => s.addCustomLayer);
  const renameLayer = useLayerStore((s) => s.renameLayer);
  const deleteCustomLayer = useLayerStore((s) => s.deleteCustomLayer);

  const autoMarkEnabled = useCanvasStore((s) => s.autoMark.enabled);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const pages = useCanvasStore((s) => s.pages);
  const artworkItems = useCanvasStore((s) => s.artworkItems);
  const vectorItems = useCanvasStore((s) => s.vectorItems);
  const shapeItems = useCanvasStore((s) => s.shapeItems);
  const textItems = useCanvasStore((s) => s.textItems);
  const selectedItemId = useCanvasStore((s) => s.selectedItemId);
  const selectItem = useCanvasStore((s) => s.selectItem);
  const removeItemsOnLayer = useCanvasStore((s) => s.removeItemsOnLayer);

  const activePageName = pages.find((p) => p.id === activePageId)?.name ?? 'Page 1';
  const activeLayer = layers.find((l) => l.id === activeLayerId);
  const canDeleteActiveLayer = Boolean(
    activeLayer && (!STANDARD_LAYER_IDS.has(activeLayer.id) || activeLayer.isCustom)
  );

  const getLayerChildren = (layer: LayerMetadata): TreeChildObject[] => {
    if (layer.id === 'registration_mark') {
      return autoMarkEnabled
        ? [{ id: '__marks__', name: '4 Corner Marks (6mm)', kind: 'vector' }]
        : [];
    }

    const matchesPage = (item: { pageId?: string }) =>
      Boolean(layer.isMaster) || !item.pageId || item.pageId === activePageId;

    const children: TreeChildObject[] = [];
    for (const art of artworkItems) {
      if (art.layerId === layer.id && matchesPage(art)) {
        children.push({ id: art.id, name: art.name, kind: 'artwork' });
      }
    }
    for (const shp of shapeItems) {
      if (shp.layerId === layer.id && matchesPage(shp)) {
        children.push({ id: shp.id, name: shp.name, kind: 'shape', shapeType: shp.shapeType });
      }
    }
    for (const txt of textItems) {
      if (txt.layerId === layer.id && matchesPage(txt)) {
        children.push({ id: txt.id, name: txt.name || txt.text, kind: 'text' });
      }
    }
    for (const vec of vectorItems) {
      if (vec.layerId === layer.id && matchesPage(vec)) {
        children.push({ id: vec.id, name: vec.name, kind: 'vector' });
      }
    }
    return children;
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredLayers = useMemo(() => {
    if (!normalizedQuery) return layers;
    return layers.filter((layer) => {
      if (layer.name.toLowerCase().includes(normalizedQuery)) return true;
      if (layer.thaiDescription.toLowerCase().includes(normalizedQuery)) return true;
      if (layer.spotColorName.toLowerCase().includes(normalizedQuery)) return true;
      const children = getLayerChildren(layer);
      return children.some((c) => c.name.toLowerCase().includes(normalizedQuery));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers, normalizedQuery, artworkItems, vectorItems, shapeItems, textItems, activePageId, autoMarkEnabled]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const startRename = (layer: LayerMetadata) => {
    if (STANDARD_LAYER_IDS.has(layer.id) && !layer.isCustom) return;
    setEditingLayerId(layer.id);
    setRenameDraft(layer.name);
  };

  const commitRename = () => {
    if (editingLayerId && renameDraft.trim()) {
      renameLayer(editingLayerId, renameDraft.trim());
    }
    setEditingLayerId(null);
  };

  const handleAddLayer = (isMaster: boolean) => {
    const created = addCustomLayer({ isMaster });
    setExpandedIds((prev) => ({ ...prev, [created.id]: true }));
  };

  const handleDeleteLayer = () => {
    if (!activeLayer || !canDeleteActiveLayer) return;
    const deleted = deleteCustomLayer(activeLayer.id);
    if (deleted) {
      removeItemsOnLayer(activeLayer.id);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-white dark:bg-slate-900">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-2.5 py-2 dark:border-slate-800">
        <div className="flex items-center gap-1.5">
          <Layers className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
          <h2 className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">
            Objects / เลเยอร์
          </h2>
        </div>
        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
          {activePageName}
        </span>
      </div>

      {/* Search Bar */}
      <div className="shrink-0 border-b border-slate-200 px-2 py-1.5 dark:border-slate-800">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search"
            className="w-full rounded border border-slate-300 bg-slate-50 py-1 pl-6 pr-2 text-[11px] text-slate-800 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-900"
          />
        </div>
      </div>

      {/* Collapsible Layer Tree */}
      <div className="min-h-0 flex-1 overflow-y-auto px-1 py-1">
        {filteredLayers.map((layer) => {
          const allChildren = getLayerChildren(layer);
          const visibleChildren = normalizedQuery
            ? allChildren.filter(
                (c) =>
                  layer.name.toLowerCase().includes(normalizedQuery) ||
                  c.name.toLowerCase().includes(normalizedQuery)
              )
            : allChildren;
          const isExpanded = Boolean(expandedIds[layer.id] || normalizedQuery);
          const isActive = activeLayerId === layer.id;
          const isCustom = !STANDARD_LAYER_IDS.has(layer.id) || Boolean(layer.isCustom);
          const isPrintable = layer.printable ?? true;

          return (
            <div key={layer.id} className="mb-0.5">
              {/* Layer Row */}
              <div
                onClick={() => setActiveLayerId(layer.id)}
                className={cn(
                  'group flex items-center gap-1 rounded px-1 py-1 transition-colors',
                  isActive
                    ? 'bg-sky-50 ring-1 ring-inset ring-sky-200 dark:bg-sky-500/15 dark:ring-sky-500/40'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800/70',
                  !layer.visible && 'opacity-50'
                )}
              >
                {/* Expand chevron */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleExpand(layer.id);
                  }}
                  aria-label={`ขยาย/ย่อ ${layer.name}`}
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {allChildren.length > 0 ? (
                    isExpanded ? (
                      <ChevronDown className="h-3 w-3" />
                    ) : (
                      <ChevronRight className="h-3 w-3" />
                    )
                  ) : (
                    <span className="h-1 w-1 rounded-full bg-slate-300 dark:bg-slate-700" />
                  )}
                </button>

                {/* Layer name / inline rename */}
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  {editingLayerId === layer.id ? (
                    <input
                      autoFocus
                      type="text"
                      value={renameDraft}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onBlur={commitRename}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename();
                        if (e.key === 'Escape') setEditingLayerId(null);
                      }}
                      className="w-full rounded border border-sky-500 bg-white px-1 py-0.5 text-[11px] text-slate-900 focus:outline-none dark:bg-slate-950 dark:text-slate-100"
                    />
                  ) : (
                    <div
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        startRename(layer);
                      }}
                      className="flex min-w-0 items-center gap-1"
                    >
                      <span
                        className={cn(
                          'truncate text-[11px]',
                          isActive
                            ? 'font-semibold text-slate-900 dark:text-slate-100'
                            : 'font-medium text-slate-700 dark:text-slate-300'
                        )}
                        title={layer.thaiDescription}
                      >
                        {layer.name}
                      </span>
                      {layer.isMaster && (
                        <span className="shrink-0 rounded bg-indigo-50 px-1 text-[8px] font-medium text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                          all pages
                        </span>
                      )}
                      {isCustom && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            startRename(layer);
                          }}
                          title="เปลี่ยนชื่อเลเยอร์"
                          className="hidden rounded p-0.5 text-slate-400 hover:text-slate-700 group-hover:inline-flex dark:hover:text-slate-100"
                        >
                          <Pencil className="h-2.5 w-2.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Right CorelDRAW-style control icons: Eye, Lock, Printer, Color Pill */}
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleLayerVisibility(layer.id);
                    }}
                    title={layer.visible ? 'ซ่อนเลเยอร์' : 'แสดงเลเยอร์'}
                    aria-label={`Toggle visibility for ${layer.name}`}
                    className="rounded p-0.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100"
                  >
                    {layer.visible ? (
                      <Eye className="h-3.5 w-3.5" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5 text-slate-300 dark:text-slate-600" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleLayerLock(layer.id);
                    }}
                    title={layer.locked ? 'ปลดล็อกเลเยอร์' : 'ล็อกเลเยอร์'}
                    aria-label={`Toggle lock for ${layer.name}`}
                    className="rounded p-0.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100"
                  >
                    {layer.locked ? (
                      <Lock className="h-3.5 w-3.5 text-amber-500" />
                    ) : (
                      <Unlock className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleLayerPrintable(layer.id);
                    }}
                    title={isPrintable ? 'รวมในการพิมพ์ / Export' : 'ไม่รวมในการพิมพ์ / Export'}
                    aria-label={`Toggle printable for ${layer.name}`}
                    className={cn(
                      'rounded p-0.5 hover:bg-slate-200 dark:hover:bg-slate-700',
                      isPrintable
                        ? 'text-slate-600 dark:text-slate-300'
                        : 'text-rose-400 opacity-60 line-through'
                    )}
                  >
                    <Printer className="h-3.5 w-3.5" />
                  </button>

                  <span
                    className="ml-0.5 h-4 w-1.5 shrink-0 rounded-full border border-black/15"
                    style={{ backgroundColor: layer.color }}
                    title={`Color: ${layer.spotColorName}`}
                  />
                </div>
              </div>

              {/* Child Objects */}
              {isExpanded && visibleChildren.length > 0 && (
                <div className="ml-5 space-y-0.5 border-l border-slate-200 pl-1.5 dark:border-slate-700/80">
                  {visibleChildren.map((child) => {
                    const selectable = child.id !== '__marks__';
                    const isSelected = selectable && selectedItemId === child.id;
                    return (
                      <button
                        key={child.id}
                        type="button"
                        disabled={!selectable}
                        onClick={() => {
                          if (selectable) {
                            setActiveLayerId(layer.id);
                            selectItem(child.id);
                          }
                        }}
                        className={cn(
                          'flex w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-left text-[11px] transition-colors',
                          isSelected
                            ? 'bg-sky-100 font-medium text-sky-900 dark:bg-sky-500/25 dark:text-sky-200'
                            : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800/80',
                          !selectable && 'cursor-default opacity-75'
                        )}
                      >
                        <ChildIcon child={child} />
                        <span className="truncate">{child.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Bottom CorelDRAW Action Bar: New Layer | New Master Layer (all pages) | Delete */}
      <div className="flex shrink-0 items-center justify-between border-t border-slate-200 bg-slate-50 px-2 py-1.5 dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => handleAddLayer(false)}
            title="New Layer"
            aria-label="New Layer"
            className="inline-flex h-7 items-center gap-1 rounded border border-transparent px-1.5 text-[10px] font-medium text-slate-700 hover:border-slate-300 hover:bg-white dark:text-slate-300 dark:hover:border-slate-700 dark:hover:bg-slate-800"
          >
            <span className="relative inline-flex items-center justify-center">
              <Layers className="h-3.5 w-3.5" />
              <span className="absolute -right-1 -top-1 flex h-2.5 w-2.5 items-center justify-center rounded-sm bg-emerald-600 text-[8px] font-bold leading-none text-white">
                +
              </span>
            </span>
            <span>Layer</span>
          </button>

          <button
            type="button"
            onClick={() => handleAddLayer(true)}
            title="New Master Layer (all pages)"
            aria-label="New Master Layer (all pages)"
            className="inline-flex h-7 items-center gap-1 rounded border border-transparent px-1.5 text-[10px] font-medium text-slate-700 hover:border-slate-300 hover:bg-white dark:text-slate-300 dark:hover:border-slate-700 dark:hover:bg-slate-800"
          >
            <span className="relative inline-flex items-center justify-center">
              <Layers className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              <span className="absolute -right-1 -top-1 flex h-2.5 w-2.5 items-center justify-center rounded-sm bg-emerald-600 text-[8px] font-bold leading-none text-white">
                +
              </span>
            </span>
            <span>Master</span>
          </button>
        </div>

        <button
          type="button"
          disabled={!canDeleteActiveLayer}
          onClick={handleDeleteLayer}
          title={
            canDeleteActiveLayer
              ? `ลบเลเยอร์ "${activeLayer?.name}"`
              : 'เลเยอร์มาตรฐาน 6 เลเยอร์ไม่สามารถลบได้'
          }
          aria-label="Delete Layer"
          className="inline-flex h-7 w-7 items-center justify-center rounded border border-transparent text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:pointer-events-none disabled:opacity-35 dark:text-slate-400 dark:hover:border-rose-800 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
