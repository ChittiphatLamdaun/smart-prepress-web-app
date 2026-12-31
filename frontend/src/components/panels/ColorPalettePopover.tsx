'use client';

import type { ShapeDashStyle, ShapeGradient } from '@/types/prepress';

const THEME_BASE_COLORS = [
  '#FFFFFF',
  '#000000',
  '#E7E6E6',
  '#1F3864',
  '#0F766E',
  '#ED7D31',
  '#15803D',
  '#0EA5E9',
  '#A21CAF',
  '#65A30D',
];

const THEME_SHADE_ROWS: string[][] = [
  ['#F2F2F2', '#7F7F7F', '#D0CECE', '#D9E1F2', '#CCFBF1', '#FCE4D6', '#DCFCE7', '#E0F2FE', '#FAE8FF', '#ECFCCB'],
  ['#D9D9D9', '#595959', '#AEAAAA', '#B4C6E7', '#99F6E4', '#F8CBAD', '#BBF7D0', '#BAE6FD', '#F5D0FE', '#D9F99D'],
  ['#BFBFBF', '#3F3F3F', '#757171', '#8EA9DB', '#5EEAD4', '#F4B084', '#86EFAC', '#7DD3FC', '#E879F9', '#BEF264'],
  ['#A6A6A6', '#262626', '#3A3838', '#305496', '#0D9488', '#C65911', '#16A34A', '#0284C7', '#86198F', '#4D7C0F'],
  ['#7F7F7F', '#0D0D0D', '#171717', '#203764', '#115E59', '#833C0C', '#166534', '#0369A1', '#701A75', '#3F6212'],
];

const STANDARD_COLORS = [
  '#C00000',
  '#FF0000',
  '#FFC000',
  '#FFFF00',
  '#92D050',
  '#00B050',
  '#00B0F0',
  '#0070C0',
  '#002060',
  '#7030A0',
];

const GRADIENT_PRESETS: Array<{ label: string; gradient: ShapeGradient }> = [
  { label: 'Ocean', gradient: { from: '#38bdf8', to: '#1d4ed8', angleDeg: 135 } },
  { label: 'Sunset', gradient: { from: '#fb923c', to: '#e11d48', angleDeg: 135 } },
  { label: 'Mint', gradient: { from: '#34d399', to: '#0284c7', angleDeg: 135 } },
  { label: 'Royal', gradient: { from: '#a855f7', to: '#4338ca', angleDeg: 135 } },
  { label: 'Gold', gradient: { from: '#fde047', to: '#ea580c', angleDeg: 135 } },
  { label: 'Slate', gradient: { from: '#f8fafc', to: '#64748b', angleDeg: 180 } },
];

const WEIGHT_OPTIONS = [0.25, 0.5, 1, 1.5, 2, 3];

const DASH_OPTIONS: Array<{ id: ShapeDashStyle; label: string; preview: string }> = [
  { id: 'solid', label: 'เส้นทึบ', preview: '────' },
  { id: 'dashed', label: 'เส้นประ', preview: '── ──' },
  { id: 'dotted', label: 'จุดไข่ปลา', preview: '· · · ·' },
  { id: 'dashdot', label: 'ประสลับจุด', preview: '─ · ─' },
];

interface ColorPalettePopoverProps {
  mode: 'fill' | 'outline';
  currentColor: string;
  currentGradient?: ShapeGradient | null;
  currentWeightMm?: number;
  currentDashStyle?: ShapeDashStyle;
  onSelectColor: (color: string) => void;
  onSelectGradient?: (gradient: ShapeGradient | null) => void;
  onSelectWeightMm?: (weightMm: number) => void;
  onSelectDashStyle?: (dash: ShapeDashStyle) => void;
}

export function ColorPalettePopover({
  mode,
  currentColor,
  currentGradient,
  currentWeightMm = 0.5,
  currentDashStyle = 'solid',
  onSelectColor,
  onSelectGradient,
  onSelectWeightMm,
  onSelectDashStyle,
}: ColorPalettePopoverProps) {
  const isNoColor = currentColor === 'transparent' && !currentGradient;

  return (
    <div className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-2.5 shadow-sm dark:border-slate-700 dark:bg-slate-900">
      {/* Theme Colors */}
      <div className="space-y-1">
        <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
          Theme Colors
        </span>
        <div className="grid grid-cols-10 gap-0.5">
          {THEME_BASE_COLORS.map((hex) => (
            <button
              key={hex}
              type="button"
              title={hex}
              onClick={() => {
                onSelectGradient?.(null);
                onSelectColor(hex);
              }}
              className={`h-4 w-full rounded-[2px] border transition-transform hover:scale-110 ${
                currentColor.toUpperCase() === hex.toUpperCase() && !currentGradient
                  ? 'border-sky-500 ring-1 ring-sky-400'
                  : 'border-slate-300 dark:border-slate-700'
              }`}
              style={{ backgroundColor: hex }}
            />
          ))}
        </div>
        <div className="space-y-0.5 pt-0.5">
          {THEME_SHADE_ROWS.map((row, rowIdx) => (
            <div key={rowIdx} className="grid grid-cols-10 gap-0.5">
              {row.map((hex) => (
                <button
                  key={`${rowIdx}_${hex}`}
                  type="button"
                  title={hex}
                  onClick={() => {
                    onSelectGradient?.(null);
                    onSelectColor(hex);
                  }}
                  className={`h-3.5 w-full rounded-[1px] border transition-transform hover:scale-110 ${
                    currentColor.toUpperCase() === hex.toUpperCase() && !currentGradient
                      ? 'border-sky-500 ring-1 ring-sky-400'
                      : 'border-black/10'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* Standard Colors */}
      <div className="space-y-1 border-t border-slate-200 pt-2 dark:border-slate-800">
        <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
          Standard Colors
        </span>
        <div className="grid grid-cols-10 gap-0.5">
          {STANDARD_COLORS.map((hex) => (
            <button
              key={hex}
              type="button"
              title={hex}
              onClick={() => {
                onSelectGradient?.(null);
                onSelectColor(hex);
              }}
              className={`h-4 w-full rounded-[2px] border transition-transform hover:scale-110 ${
                currentColor.toUpperCase() === hex.toUpperCase() && !currentGradient
                  ? 'border-sky-500 ring-1 ring-sky-400'
                  : 'border-black/15'
              }`}
              style={{ backgroundColor: hex }}
            />
          ))}
        </div>
      </div>

      {/* No Fill / No Outline + Custom Picker */}
      <div className="flex items-center gap-1.5 border-t border-slate-200 pt-2 dark:border-slate-800">
        <button
          type="button"
          onClick={() => {
            onSelectGradient?.(null);
            onSelectColor('transparent');
          }}
          className={`flex flex-1 items-center justify-center gap-1 rounded border px-2 py-1 text-[10px] font-medium transition-colors ${
            isNoColor
              ? 'border-sky-500 bg-sky-50 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200'
              : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
          }`}
        >
          <span>{mode === 'fill' ? 'No Fill' : 'No Outline'}</span>
        </button>

        <label className="flex cursor-pointer items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-medium text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
          <span>สีเพิ่มเติม</span>
          <input
            type="color"
            value={currentColor && currentColor !== 'transparent' ? currentColor : '#0ea5e9'}
            onChange={(e) => {
              onSelectGradient?.(null);
              onSelectColor(e.target.value);
            }}
            className="h-3.5 w-5 cursor-pointer border-0 bg-transparent p-0"
          />
        </label>
      </div>

      {/* Fill mode: Gradient presets */}
      {mode === 'fill' && onSelectGradient && (
        <div className="space-y-1 border-t border-slate-200 pt-2 dark:border-slate-800">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
              Gradient
            </span>
            {currentGradient && (
              <button
                type="button"
                onClick={() => onSelectGradient(null)}
                className="text-[9px] text-rose-600 hover:underline dark:text-rose-400"
              >
                ล้างไล่สี
              </button>
            )}
          </div>
          <div className="grid grid-cols-6 gap-1">
            {GRADIENT_PRESETS.map((item) => (
              <button
                key={item.label}
                type="button"
                title={`Gradient: ${item.label}`}
                onClick={() => onSelectGradient(item.gradient)}
                className={`h-5 w-full rounded border transition-transform hover:scale-105 ${
                  currentGradient?.from === item.gradient.from &&
                  currentGradient?.to === item.gradient.to
                    ? 'border-sky-500 ring-1 ring-sky-400'
                    : 'border-slate-300 dark:border-slate-700'
                }`}
                style={{
                  background: `linear-gradient(${item.gradient.angleDeg}deg, ${item.gradient.from}, ${item.gradient.to})`,
                }}
              />
            ))}
          </div>
        </div>
      )}

      {/* Outline mode: Weight + Dashes */}
      {mode === 'outline' && (
        <div className="space-y-2 border-t border-slate-200 pt-2 dark:border-slate-800">
          {onSelectWeightMm && (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                  Weight (mm)
                </span>
                <input
                  type="number"
                  min={0}
                  max={25}
                  step={0.1}
                  value={currentWeightMm}
                  onChange={(e) => onSelectWeightMm(Number(e.target.value))}
                  className="w-16 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-right font-mono text-[10px] text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div className="grid grid-cols-6 gap-1">
                {WEIGHT_OPTIONS.map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => onSelectWeightMm(w)}
                    className={`rounded border py-0.5 font-mono text-[9px] ${
                      Math.abs(currentWeightMm - w) < 0.01
                        ? 'border-sky-500 bg-sky-50 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200'
                        : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400'
                    }`}
                  >
                    {w}
                  </button>
                ))}
              </div>
            </div>
          )}

          {onSelectDashStyle && (
            <div className="space-y-1">
              <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                Dashes
              </span>
              <div className="grid grid-cols-4 gap-1">
                {DASH_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.label}
                    onClick={() => onSelectDashStyle(opt.id)}
                    className={`rounded border px-1 py-1 font-mono text-[9px] ${
                      currentDashStyle === opt.id
                        ? 'border-sky-500 bg-sky-50 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200'
                        : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400'
                    }`}
                  >
                    {opt.preview}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
