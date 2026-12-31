import type { ShapeItem } from '@/types/prepress';

const SVG_TOKEN_RE = /[MLHVZmlhvz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;

export function isClosedBooleanShape(shape: ShapeItem): boolean {
  return shape.shapeType !== 'line' && shape.shapeType !== 'arrow';
}

function rotatePointCW(
  lx: number,
  ly: number,
  cx: number,
  cy: number,
  rotationDeg: number
): [number, number] {
  const rad = (rotationDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [cx + lx * c - ly * s, cy + lx * s + ly * c];
}

function pointsToSvgSubpath(pts: Array<[number, number]>): string {
  if (pts.length < 3) return '';
  const parts = [`M ${pts[0][0].toFixed(3)} ${pts[0][1].toFixed(3)}`];
  for (let i = 1; i < pts.length; i += 1) {
    parts.push(`L ${pts[i][0].toFixed(3)} ${pts[i][1].toFixed(3)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

function parseLocalSvgRings(svgPath: string): Array<Array<[number, number]>> {
  const tokens = svgPath.match(SVG_TOKEN_RE) ?? [];
  const rings: Array<Array<[number, number]>> = [];
  let current: Array<[number, number]> = [];
  let cmd: string | null = null;
  let i = 0;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;

  const flush = () => {
    if (current.length >= 3) rings.push(current);
    current = [];
  };

  while (i < tokens.length) {
    const tok = tokens[i];
    if (/^[A-Za-z]$/.test(tok)) {
      cmd = tok;
      i += 1;
      if (cmd === 'Z' || cmd === 'z') {
        flush();
        cx = sx;
        cy = sy;
        cmd = null;
      }
      continue;
    }
    if (!cmd) {
      i += 1;
      continue;
    }
    if (cmd === 'M' || cmd === 'm') {
      if (i + 1 >= tokens.length) break;
      flush();
      const xv = Number(tokens[i]);
      const yv = Number(tokens[i + 1]);
      i += 2;
      if (cmd === 'm') {
        cx += xv;
        cy += yv;
        cmd = 'l';
      } else {
        cx = xv;
        cy = yv;
        cmd = 'L';
      }
      sx = cx;
      sy = cy;
      current.push([cx, cy]);
    } else if (cmd === 'L' || cmd === 'l') {
      if (i + 1 >= tokens.length) break;
      const xv = Number(tokens[i]);
      const yv = Number(tokens[i + 1]);
      i += 2;
      if (cmd === 'l') {
        cx += xv;
        cy += yv;
      } else {
        cx = xv;
        cy = yv;
      }
      current.push([cx, cy]);
    } else if (cmd === 'H' || cmd === 'h') {
      const xv = Number(tokens[i]);
      i += 1;
      cx = cmd === 'h' ? cx + xv : xv;
      current.push([cx, cy]);
    } else if (cmd === 'V' || cmd === 'v') {
      const yv = Number(tokens[i]);
      i += 1;
      cy = cmd === 'v' ? cy + yv : yv;
      current.push([cx, cy]);
    } else {
      i += 1;
    }
  }
  flush();
  return rings;
}

/**
 * Convert any closed ShapeItem (rect with cornerRadius, ellipse, polygon, star, or custom path)
 * into an exact world-space millimeter SVG path ready for Shapely boolean operations.
 */
export function shapeItemToWorldSvgPathMm(shape: ShapeItem): string {
  const w = Math.max(0.1, shape.widthMm);
  const h = Math.max(0.1, shape.heightMm);

  // 1) Existing custom boolean/curve path (supports compound paths with holes!)
  if (shape.shapeType === 'path' && shape.svgPathData) {
    const baseW = shape.baseWidthMm && shape.baseWidthMm > 0 ? shape.baseWidthMm : w;
    const baseH = shape.baseHeightMm && shape.baseHeightMm > 0 ? shape.baseHeightMm : h;
    const sx = w / baseW;
    const sy = h / baseH;
    const rings = parseLocalSvgRings(shape.svgPathData);
    const subpaths: string[] = [];

    for (const ring of rings) {
      const worldPts = ring.map(([lx, ly]): [number, number] => {
        let px = lx * sx;
        let py = ly * sy;
        if (shape.flipX) px = w - px;
        if (shape.flipY) py = h - py;
        return rotatePointCW(px, py, shape.xMm, shape.yMm, shape.rotationDeg);
      });
      const sp = pointsToSvgSubpath(worldPts);
      if (sp) subpaths.push(sp);
    }
    return subpaths.join(' ');
  }

  // 2) Rectangle (including rounded corners!) — top-left anchored
  if (shape.shapeType === 'rect') {
    const r = Math.min(Math.max(0, shape.cornerRadiusMm ?? 0), w / 2, h / 2);
    const localPts: Array<[number, number]> = [];
    if (r < 0.05) {
      localPts.push([0, 0], [w, 0], [w, h], [0, h]);
    } else {
      const segs = 8;
      const corners: Array<{ cx: number; cy: number; start: number; end: number }> = [
        { cx: w - r, cy: r, start: -Math.PI / 2, end: 0 },
        { cx: w - r, cy: h - r, start: 0, end: Math.PI / 2 },
        { cx: r, cy: h - r, start: Math.PI / 2, end: Math.PI },
        { cx: r, cy: r, start: Math.PI, end: (3 * Math.PI) / 2 },
      ];
      for (const c of corners) {
        for (let k = 0; k <= segs; k += 1) {
          const a = c.start + ((c.end - c.start) * k) / segs;
          localPts.push([c.cx + r * Math.cos(a), c.cy + r * Math.sin(a)]);
        }
      }
    }
    const worldPts = localPts.map(([lx, ly]) =>
      rotatePointCW(lx, ly, shape.xMm, shape.yMm, shape.rotationDeg)
    );
    return pointsToSvgSubpath(worldPts);
  }

  // 3) Centered shapes: ellipse, polygon, star
  const cx = shape.xMm + w / 2;
  const cy = shape.yMm + h / 2;
  const flipSignX = shape.flipX ? -1 : 1;
  const flipSignY = shape.flipY ? -1 : 1;

  if (shape.shapeType === 'ellipse') {
    const rx = w / 2;
    const ry = h / 2;
    const segs = 48;
    const worldPts: Array<[number, number]> = [];
    for (let i = 0; i < segs; i += 1) {
      const a = (Math.PI * 2 * i) / segs;
      const lx = rx * Math.cos(a) * flipSignX;
      const ly = ry * Math.sin(a) * flipSignY;
      worldPts.push(rotatePointCW(lx, ly, cx, cy, shape.rotationDeg));
    }
    return pointsToSvgSubpath(worldPts);
  }

  if (shape.shapeType === 'polygon') {
    const sides = Math.min(24, Math.max(3, Math.round(shape.sides ?? 6)));
    const radius = Math.min(w, h) / 2;
    const worldPts: Array<[number, number]> = [];
    for (let i = 0; i < sides; i += 1) {
      const a = -Math.PI / 2 + (Math.PI * 2 * i) / sides;
      const lx = radius * Math.cos(a) * flipSignX;
      const ly = radius * Math.sin(a) * flipSignY;
      worldPts.push(rotatePointCW(lx, ly, cx, cy, shape.rotationDeg));
    }
    return pointsToSvgSubpath(worldPts);
  }

  if (shape.shapeType === 'star') {
    const numPoints = Math.min(12, Math.max(3, Math.round(shape.sides ?? 5)));
    const outerR = Math.min(w, h) / 2;
    const innerR = Math.min(w, h) * 0.22;
    const worldPts: Array<[number, number]> = [];
    for (let i = 0; i < numPoints * 2; i += 1) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = -Math.PI / 2 + (Math.PI * i) / numPoints;
      const lx = r * Math.cos(a) * flipSignX;
      const ly = r * Math.sin(a) * flipSignY;
      worldPts.push(rotatePointCW(lx, ly, cx, cy, shape.rotationDeg));
    }
    return pointsToSvgSubpath(worldPts);
  }

  return '';
}
