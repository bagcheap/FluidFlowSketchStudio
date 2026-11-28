// Validation, sanitisation and migration for .flowsketch files.
// Every imported value is coerced into a known-safe shape; nothing is executed.
import type { DiagramBrief,
  Asset, ConnectorAnim, DiagramElement, Endpoint, FlowDocument, IconAsset, IconGradient, IconPaint, IconPart, ShapeAnim, ShapeKind, Style, TextStyle, ToolStyle, Page,
} from './types';
import { SCHEMA_VERSION } from './types';

/** The pause between play steps when a file doesn't set one (seconds; the same as engine/render.ts STEP_PAUSE). */
const STEP_PAUSE = 0.35;

/** Arrowhead size limits (a multiple of the usual size). */
export const HEAD_SIZE_MIN = 0.5, HEAD_SIZE_MAX = 3;
import { DEFAULT_ANIMATION, DEFAULT_CONNECTOR_ANIM, DEFAULT_SHAPE_ANIM, DEFAULT_STYLE, DEFAULT_TEXT, newDocument, newSeed, uid, withoutPlaySlot } from './defaults';
import { cleanSeq, migrateDocument, REF_RE, type PlaylistReport, withRefs } from './playlist';

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_ELEMENTS = 5000; // per page
export const MAX_PAGES = 50;
export const MAX_TOTAL_ELEMENTS = 20000; // across all pages
export const MAX_TEXT = 5000;
/** Longest hover note (characters). */
export const MAX_NOTE = 1000;

/** A note is plain text: control, zero-width and bidi-override characters are removed (line breaks stay). */
export function cleanNote(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, '').slice(0, MAX_NOTE);
}
/** Longest text in one field of the diagram brief (characters). */
export const BRIEF_MAX = 2000;
export const BRIEF_FIELDS = ['about', 'domain', 'audience', 'assumptions', 'focus'] as const;
/** The diagram brief: plain text fields (cleaned like notes, ≤ BRIEF_MAX each); null when every field is empty. */
export function sanitizeBrief(v: unknown): DiagramBrief | null {
  if (!isObj(v)) return null;
  const clean = (x: unknown) => (typeof x === 'string' ? x.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, '').slice(0, BRIEF_MAX) : '');
  const b = Object.fromEntries(BRIEF_FIELDS.map((k) => [k, clean(v[k])])) as unknown as DiagramBrief;
  return BRIEF_FIELDS.some((k) => b[k].trim()) ? b : null;
}
export const MAX_ASSET_BYTES = 8 * 1024 * 1024;

export class DocumentError extends Error {}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, d: number, min = -1e6, max = 1e6) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d;
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const str = (v: unknown, d: string, max = 200) => (typeof v === 'string' ? v.slice(0, max) : d);
function oneOf<T extends string>(v: unknown, opts: readonly T[], d: T): T {
  return typeof v === 'string' && (opts as readonly string[]).includes(v) ? (v as T) : d;
}
const COLOR_RE = /^(#[0-9a-fA-F]{3,8}|transparent|rgba?\([\d\s.,%]+\))$/;
const color = (v: unknown, d: string) => (typeof v === 'string' && COLOR_RE.test(v.trim()) ? v.trim() : d);

export const SHAPE_KINDS: readonly ShapeKind[] = [
  'rectangle', 'roundRect', 'ellipse', 'diamond', 'parallelogram', 'hexagon', 'triangle', 'pill', 'cloud',
  'cylinder', 'document', 'speech', 'sticky', 'trapezoid', 'octagon', 'star',

  'umlClass', 'umlActor', 'umlPackage', 'umlComponent', 'note', 'erEntity',
  'bpmnStart', 'bpmnEnd', 'bpmnIntermediate', 'bpmnGateway', 'bpmnParallel', 'bpmnData',
];
/** The everyday shapes (the toolbar's More shapes, Insert ▸ Flowchart symbol); the rest are notation shapes. */
export const BASIC_SHAPES: readonly ShapeKind[] = SHAPE_KINDS.slice(0, 16);
/** Every arrowhead kind (crow's-foot ones for ER relationships since v16). */
export const HEAD_KINDS = ['none', 'arrow', 'triangle', 'dot', 'bar', 'erOne', 'erOnlyOne', 'erZeroOne', 'erMany', 'erOneMany', 'erZeroMany'] as const;

function style(v: unknown): Style {
  const o = isObj(v) ? v : {};
  const d = DEFAULT_STYLE;
  return {
    stroke: color(o.stroke, d.stroke),
    fill: color(o.fill, d.fill),
    fillStyle: oneOf(o.fillStyle, ['none', 'solid', 'hachure', 'cross-hatch'] as const, d.fillStyle),
    strokeWidth: num(o.strokeWidth, d.strokeWidth, 0, 40),
    strokeStyle: oneOf(o.strokeStyle, ['solid', 'dashed', 'dotted'] as const, d.strokeStyle),
    opacity: num(o.opacity, 1, 0, 1),
    roughness: num(o.roughness, d.roughness, 0, 3),
    cornerRadius: num(o.cornerRadius, d.cornerRadius, 0, 500),
    shadow: bool(o.shadow, false),
  };
}

function textStyle(v: unknown): TextStyle {
  const o = isObj(v) ? v : {};
  const d = DEFAULT_TEXT;
  return {
    fontFamily: oneOf(o.fontFamily, ['hand', 'sans', 'serif', 'mono'] as const, d.fontFamily),
    fontSize: num(o.fontSize, d.fontSize, 6, 200),
    bold: bool(o.bold, false),
    italic: bool(o.italic, false),
    color: color(o.color, d.color),
    align: oneOf(o.align, ['left', 'center', 'right'] as const, d.align),
    vAlign: oneOf(o.vAlign, ['top', 'middle', 'bottom'] as const, d.vAlign),
    padding: num(o.padding, d.padding, 0, 200),
    lineHeight: num(o.lineHeight, d.lineHeight, 0.8, 3),
  };
}

export function sanitizeShapeAnim(v: unknown, partial: true): Partial<ShapeAnim>;
export function sanitizeShapeAnim(v: unknown, partial: false): ShapeAnim;
export function sanitizeShapeAnim(v: unknown, partial: boolean): Partial<ShapeAnim> | ShapeAnim {
  const o = isObj(v) ? v : {};
  const d = DEFAULT_SHAPE_ANIM;
  const full: ShapeAnim = {
    mode: oneOf(o.mode, ['off', 'float', 'wobble', 'boil', 'sway', 'combined'] as const, d.mode),
    intensity: num(o.intensity, d.intensity, 0, 10),
    amplitude: num(o.amplitude, d.amplitude, 0, 50),
    speed: num(o.speed, d.speed, 0, 5),
    rotation: num(o.rotation, d.rotation, 0, 30),
    deform: num(o.deform, d.deform, 0, 30),
    smoothness: num(o.smoothness, d.smoothness, 0, 1),
    phase: num(o.phase, d.phase, 0, 1),
    delay: num(o.delay, d.delay, 0, 600),
    textMotion: oneOf(o.textMotion, ['follow', 'stable', 'independent'] as const, d.textMotion),
  };
  if (!partial) return full;
  const out: Partial<ShapeAnim> = {};
  for (const k of Object.keys(full) as (keyof ShapeAnim)[]) if (k in o) (out as Obj)[k] = full[k];
  return out;
}

/** A play window: two fractions of the loop, 0 ≤ start < end ≤ 1. */
function playWindow(v: unknown): [number, number] | null {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const a = num(v[0], -1, 0, 1), b = num(v[1], -1, 0, 1);
  return a >= 0 && b > a ? [a, b] : null;
}

export function sanitizeConnectorAnim(v: unknown, partial: true): Partial<ConnectorAnim>;
export function sanitizeConnectorAnim(v: unknown, partial: false): ConnectorAnim;
export function sanitizeConnectorAnim(v: unknown, partial: boolean): Partial<ConnectorAnim> | ConnectorAnim {
  const o = isObj(v) ? v : {};
  const d = DEFAULT_CONNECTOR_ANIM;
  const full: ConnectorAnim = {
    mode: oneOf(o.mode, ['none', 'drawOn', 'travel', 'dash', 'pulse'] as const, d.mode),
    speed: num(o.speed, d.speed, 0, 10),
    direction: oneOf(o.direction, ['forward', 'reverse', 'roundTrip'] as const, d.direction),
    highlightColor: color(o.highlightColor, d.highlightColor),
    returnColor: color(o.returnColor, d.returnColor),
    turnPause: num(o.turnPause, d.turnPause, 0, 0.6),
    highlightLength: num(o.highlightLength, d.highlightLength, 2, 2000),
    highlightOpacity: num(o.highlightOpacity, d.highlightOpacity, 0, 1),
    highlightWidth: num(o.highlightWidth, d.highlightWidth, 0, 20),
    segments: Math.round(num(o.segments, d.segments, 1, 12)),
    roundCaps: bool(o.roundCaps, d.roundCaps),
    glow: bool(o.glow, d.glow),
    drawFraction: num(o.drawFraction, d.drawFraction, 0.05, 1),
    pauseFraction: num(o.pauseFraction, d.pauseFraction, 0, 0.9),
    erase: bool(o.erase, d.erase),
    delay: num(o.delay, d.delay, 0, 600),
    arrowPulse: bool(o.arrowPulse, d.arrowPulse),
    ...(playWindow(o.window) ? { window: playWindow(o.window)! } : {}),
  };
  if (!partial) return full;
  const out: Partial<ConnectorAnim> = {};
  for (const k of Object.keys(full) as (keyof ConnectorAnim)[]) if (k in o) (out as Obj)[k] = full[k];
  return out;
}

function endpoint(v: unknown): Endpoint {
  const o = isObj(v) ? v : {};
  // anchors are fractions of the shape's box; beyond it is allowed for sequence-diagram lifelines (below a participant)
  const a = isObj(o.anchor) ? { x: num(o.anchor.x, 0.5, -50, 50), y: num(o.anchor.y, 0.5, -50, 500) } : null;
  return {
    x: num(o.x, 0), y: num(o.y, 0),
    elementId: typeof o.elementId === 'string' ? o.elementId.slice(0, 100) : null,
    anchor: a,
  };
}

function element(v: unknown, warn: (m: string) => void): DiagramElement | null {
  if (!isObj(v)) return null;
  const type = oneOf(v.type, ['shape', 'text', 'freehand', 'image', 'icon', 'container', 'connector'] as const, 'shape');
  if (typeof v.type !== 'string' || v.type !== type) { warn(`Skipped element of unknown type "${String(v.type)}"`); return null; }
  const base = {
    id: str(v.id, uid(), 100) || uid(),
    x: num(v.x, 0), y: num(v.y, 0),
    w: num(v.w, 100, 0, 1e5), h: num(v.h, 60, 0, 1e5),
    rotation: num(v.rotation, 0, -3600, 3600),
    locked: bool(v.locked, false),
    groupIds: Array.isArray(v.groupIds) ? v.groupIds.filter((g): g is string => typeof g === 'string').slice(0, 20) : [],
    seed: Math.round(num(v.seed, newSeed(), 1, 2 ** 31)),
    style: style(v.style),
    text: str(v.text, '', MAX_TEXT),
    textStyle: textStyle(v.textStyle),
    // page links are checked once every page is known (dangling ones are dropped)
    ...(typeof v.link === 'string' && v.link ? { link: v.link.slice(0, 100) } : {}),
    ...(cleanNote(v.note).trim() ? { note: cleanNote(v.note) } : {}),
  };
  const sAnim = isObj(v.anim) ? { anim: sanitizeShapeAnim(v.anim, true) } : {};
  switch (type) {
    case 'shape':
      return { ...base, ...sAnim, type, shape: oneOf(v.shape, SHAPE_KINDS, 'roundRect'), flipX: bool(v.flipX, false), flipY: bool(v.flipY, false) };
    case 'text':
      return { ...base, ...sAnim, type };
    case 'freehand': {
      const pts = Array.isArray(v.points) ? v.points : [];
      const points: [number, number][] = [];
      for (const p of pts.slice(0, 20000)) {
        if (Array.isArray(p) && p.length >= 2) points.push([num(p[0], 0, -1, 2), num(p[1], 0, -1, 2)]);
      }
      if (points.length < 1) return null;
      return { ...base, ...sAnim, type, points, highlighter: bool(v.highlighter, false) };
    }
    case 'image':
      return { ...base, ...sAnim, type, assetId: str(v.assetId, '', 100) };
    case 'container':
      return { ...base, ...sAnim, type, rotation: 0, members: Array.isArray(v.members) ? v.members.filter((m): m is string => typeof m === 'string').slice(0, MAX_ELEMENTS) : [] };
    case 'icon':
      return {
        ...base, ...sAnim, type, iconId: str(v.iconId, '', 140), sketch: bool(v.sketch, false),
        labelPos: oneOf(v.labelPos, ['below', 'right', 'none'] as const, 'below'),
        frame: oneOf(v.frame, ['none', 'circle', 'square'] as const, 'none'),
      };
    case 'connector': {
      const bends = Array.isArray(v.bends)
        ? v.bends.filter(isObj).slice(0, 50).map((b) => ({ x: num(b.x, 0), y: num(b.y, 0) }))
        : [];
      const heads = HEAD_KINDS;
      const seq = cleanSeq(v.seq);
      return {
        ...base, type,
        ...(typeof v.ref === 'string' && REF_RE.test(v.ref) ? { ref: v.ref } : {}),
        ...(seq ? { seq } : {}),
        start: endpoint(v.start), end: endpoint(v.end), bends,
        routing: oneOf(v.routing, ['straight', 'curved', 'elbow'] as const, 'straight'),
        curvature: num(v.curvature, 0, -1, 1),
        elbowRadius: num(v.elbowRadius, 0, 0, 500),
        ...(typeof v.headSize === 'number' && Number.isFinite(v.headSize) ? { headSize: num(v.headSize, 1, HEAD_SIZE_MIN, HEAD_SIZE_MAX) } : {}),
        ...(v.bar === true ? { bar: true } : {}),
        startHead: oneOf(v.startHead, heads, 'none'),
        endHead: oneOf(v.endHead, heads, 'arrow'),
        labelPos: num(v.labelPos, 0.5, 0, 1),
        labelOffset: num(v.labelOffset, 0, -500, 500),
        ...(typeof v.labelWidth === 'number' && Number.isFinite(v.labelWidth) ? { labelWidth: num(v.labelWidth, 120, 40, 2000) } : {}),
        ...(isObj(v.anim) ? { anim: sanitizeConnectorAnim(v.anim, true) } : {}),
      };
    }
  }
}

const DATA_URL_RE = /^data:(image\/(png|jpeg|gif|webp));base64,[A-Za-z0-9+/=]+$/;

/** A raster image (PNG, JPEG, GIF, WebP data URL); null for anything else, including SVG. */
/**
 * A remembered tool style (saved preferences, not a file, but still validated: it flows into every new shape).
 * Anything missing or invalid falls back to `fallback`.
 */
export function sanitizeToolStyle(v: unknown, fallback: ToolStyle): ToolStyle {
  if (!isObj(v)) return fallback;
  const heads = HEAD_KINDS;
  return {
    style: isObj(v.style) ? style({ ...fallback.style, ...v.style }) : fallback.style,
    textStyle: isObj(v.textStyle) ? textStyle({ ...fallback.textStyle, ...v.textStyle }) : fallback.textStyle,
    ...(isObj(v.shapeAnim) ? { shapeAnim: sanitizeShapeAnim(v.shapeAnim, true) } : fallback.shapeAnim ? { shapeAnim: fallback.shapeAnim } : {}),
    ...(isObj(v.connectorAnim) ? { connectorAnim: withoutPlaySlot(sanitizeConnectorAnim(v.connectorAnim, true)) } : fallback.connectorAnim ? { connectorAnim: withoutPlaySlot(fallback.connectorAnim) } : {}),
    ...(v.routing !== undefined || fallback.routing ? { routing: oneOf(v.routing, ['straight', 'curved', 'elbow'] as const, fallback.routing ?? 'straight') } : {}),
    ...(v.curvature !== undefined ? { curvature: num(v.curvature, 0, -1, 1) } : {}),
    ...(v.elbowRadius !== undefined ? { elbowRadius: num(v.elbowRadius, 0, 0, 500) } : {}),
    ...(v.headSize !== undefined ? { headSize: num(v.headSize, 1, HEAD_SIZE_MIN, HEAD_SIZE_MAX) } : {}),
    ...(v.startHead !== undefined || fallback.startHead ? { startHead: oneOf(v.startHead, heads, fallback.startHead ?? 'none') } : {}),
    ...(v.endHead !== undefined || fallback.endHead ? { endHead: oneOf(v.endHead, heads, fallback.endHead ?? 'arrow') } : {}),
  };
}

export function sanitizeAsset(v: unknown): Asset | null {
  if (!isObj(v) || typeof v.dataUrl !== 'string') return null;
  const m = DATA_URL_RE.exec(v.dataUrl);
  if (!m || v.dataUrl.length > MAX_ASSET_BYTES * 1.4) return null;
  return {
    id: str(v.id, uid('asset'), 100),
    mime: m[1] as Asset['mime'],
    dataUrl: v.dataUrl,
    width: num(v.width, 100, 1, 20000),
    height: num(v.height, 100, 1, 20000),
  };
}

// ---- icons -------------------------------------------------------------------------
// Icons arrive as SVG, which can carry scripts, so they are only ever stored as plain path data
// and paint. This check runs on every icon, both after conversion and when a file is opened.
export const MAX_ICON_PARTS = 500;
const PATH_D_RE = /^[MmZzLlHhVvCcSsQqTtAa0-9eE+\-.,\s]+$/;
const finite6 = (v: unknown) => Array.isArray(v) && v.length === 6 && v.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e6);

function iconGradient(o: Obj): IconGradient | null {
  const stops = (Array.isArray(o.stops) ? o.stops : []).filter(isObj).slice(0, 32)
    .map((s) => ({ offset: num(s.offset, 0, 0, 1), color: iconColor(s.color) ?? '', opacity: num(s.opacity, 1, 0, 1) }))
    .filter((s) => s.color && s.color !== 'currentColor');
  if (!stops.length) return null;
  const c = (v: unknown, d: number) => num(v, d, -1e5, 1e5);
  return {
    type: oneOf(o.type, ['linear', 'radial'] as const, 'linear'),
    bbox: bool(o.bbox, true),
    x1: c(o.x1, 0), y1: c(o.y1, 0), x2: c(o.x2, 1), y2: c(o.y2, 0),
    cx: c(o.cx, 0.5), cy: c(o.cy, 0.5), r: num(o.r, 0.5, 0, 1e5), fx: c(o.fx, num(o.cx, 0.5)), fy: c(o.fy, num(o.cy, 0.5)),
    stops,
    ...(finite6(o.m) ? { m: [...(o.m as number[])] as IconGradient['m'] } : {}),
  };
}

const iconPaint = (v: unknown): IconPaint => (isObj(v) ? iconGradient(v) : iconColor(v));

const iconColor = (v: unknown): string | null => {
  if (v === null || v === undefined || v === 'none') return null;
  if (v === 'currentColor') return 'currentColor';
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return COLOR_RE.test(t) || /^[a-zA-Z]{3,20}$/.test(t) ? t : null; // hex, rgb(), or a CSS colour name
};

function iconPart(v: unknown): IconPart | null {
  if (!isObj(v) || typeof v.d !== 'string' || v.d.length > 200000 || !PATH_D_RE.test(v.d)) return null;
  const m = finite6(v.m) ? (v.m as IconPart['m']) : undefined;
  const bb = Array.isArray(v.bbox) && v.bbox.length === 4 && v.bbox.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e6) ? v.bbox as number[] : null;
  return {
    d: v.d,
    fill: iconPaint(v.fill),
    stroke: iconPaint(v.stroke),
    strokeWidth: num(v.strokeWidth, 1, 0, 1000),
    linecap: oneOf(v.linecap, ['butt', 'round', 'square'] as const, 'butt'),
    linejoin: oneOf(v.linejoin, ['miter', 'round', 'bevel'] as const, 'miter'),
    evenodd: bool(v.evenodd, false),
    opacity: num(v.opacity, 1, 0, 1),
    ...(m ? { m: [...m] as IconPart['m'] } : {}),
    ...(bb ? { bbox: [bb[0], bb[1], Math.max(0, bb[2]), Math.max(0, bb[3])] as IconPart['bbox'] } : {}),
  };
}

/** Validate an icon's vector data; null if nothing drawable is left. */
export function sanitizeIconAsset(v: unknown, id: string): IconAsset | null {
  if (!isObj(v) || !Array.isArray(v.parts)) return null;
  // parts left with no fill and no stroke (e.g. their paint was unsafe) draw nothing and are dropped
  const parts = v.parts.slice(0, MAX_ICON_PARTS).map(iconPart).filter((p): p is IconPart => !!p && (p.fill !== null || p.stroke !== null));
  if (!parts.length) return null;
  const isMono = (c: IconPaint) => c === null || c === 'currentColor';
  return {
    id: id.slice(0, 140),
    name: str(v.name, id, 100),
    set: str(v.set, '', 60),
    license: str(v.license, '', 40),
    w: num(v.w, 24, 0.1, 10000),
    h: num(v.h, 24, 0.1, 10000),
    parts,
    mono: parts.every((p) => isMono(p.fill) && isMono(p.stroke)), // computed, never trusted from the file
  };
}

/** Upgrade older schema versions in place. Add a case per future version bump. */
export function migrate(raw: Obj): Obj {
  let version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 0;
  if (version > SCHEMA_VERSION) {
    throw new DocumentError(`This file was made by a newer FlowSketch (schema ${version}); this version supports up to ${SCHEMA_VERSION}.`);
  }
  if (version === 0) {
    // v0 (pre-release): "shapes" + "connectors" arrays
    if (Array.isArray(raw.shapes) || Array.isArray(raw.connectors)) {
      raw.elements = [...((raw.shapes as unknown[]) ?? []), ...((raw.connectors as unknown[]) ?? [])];
    }
    version = 1;
  }
  if (version === 1) {
    // v1 -> v2: adds icons (IconElement + FlowDocument.icons); nothing to convert
    version = 2;
  }
  if (version === 2) {
    // v2 -> v3: icon parts may have gradient paints and a bbox; nothing to convert
    version = 3;
  }
  if (version === 3) {
    // v3 -> v4: adds containers; nothing to convert
    version = 4;
  }
  if (version === 4) {
    // v4 -> v5: arrows may use the round-trip highlight (direction 'roundTrip', returnColor, turnPause); nothing to convert
    version = 5;
  }
  if (version === 5) {
    // v5 -> v6: elbow arrows may have rounded corners (elbowRadius, default 0 = as before). "Curved" arrows with no
    // curve and no bends drew straight; they are now labelled straight (same look), since curved really curves.
    if (Array.isArray(raw.elements)) {
      for (const e of raw.elements as unknown[]) {
        if (!isObj(e) || e.type !== 'connector') continue;
        const noBends = !Array.isArray(e.bends) || e.bends.length === 0;
        const flat = typeof e.curvature !== 'number' || Math.abs(e.curvature) <= 0.001;
        if ((e.routing === 'curved' || e.routing === undefined) && noBends && flat) e.routing = 'straight';
      }
    }
    version = 6;
  }
  if (version === 6) {
    // v6 -> v7: pages. A single-page document keeps its elements; parseDocument wraps them in "Page 1".
    version = 7;
  }
  if (version === 7) {
    // v7 -> v8: arrows may be sequence-diagram activation bars (bar: true); nothing to convert
    version = 8;
  }
  if (version === 8) {
    // v8 -> v9: arrow animations may have a play window (message-by-message playback); nothing to convert
    version = 9;
  }
  if (version === 9) {
    // v9 -> v10: arrow labels may have a width (labelWidth, text wraps); nothing to convert
    version = 10;
  }
  if (version === 10) {
    // v10 -> v11: arrows may have an arrowhead size (headSize); nothing to convert
    version = 11;
  }
  if (version === 11) {
    // v11 -> v12: step captions and step focus switches (animation.captions / stepFocus, off by default); nothing to convert
    version = 12;
  }
  if (version === 12) {
    // v12 -> v13: camera moves switch (animation.camera, off by default); nothing to convert
    version = 13;
  }
  if (version === 13) {
    // v13 -> v14: items may link to a page and carry a hover note (link / note); nothing to convert
    version = 14;
  }
  if (version === 14) {
    // v14 -> v15: line jumps (canvas.lineJumps); older files keep their look (off)
    version = 15;
  }
  if (version === 15) {
    // v15 -> v16: UML, ER and BPMN shape kinds and crow's-foot arrowheads; nothing to convert
    version = 16;
  }
  if (version === 16) {
    // v16 -> v17: highlight thickness (ConnectorAnim.highlightWidth); missing = 1.5, the thickness it always had
    version = 17;
  }
  if (version === 17) {
    // v17 -> v18: pause between steps, caption size and position (animation.stepPause / captionSize / captionPosition);
    // missing = the old fixed 0.35 s, medium, bottom
    version = 18;
  }
  if (version === 18) {
    // v18 -> v19: an optional diagram brief (FlowDocument.brief); nothing to convert
    version = 19;
  }
  if (version === 19) {
    // v19 -> v20: the playlist moves to arrow metadata. Play windows and label numbers are converted once the arrows
    // are parsed (parseDocument, which knows the file's version and reports what changed)
    version = 20;
  }
  raw.schemaVersion = version;
  return raw;
}

export interface ParseResult { doc: FlowDocument; warnings: string[]; /** Set when the file was saved before the playlist moved to arrow metadata (schema v20). */ playlist?: PlaylistReport }

/** A play window (legacy) is dropped: order lives in the arrows' playlist numbers now. */
const dropWindow = (e: DiagramElement): DiagramElement => {
  if (e.type !== 'connector' || !e.anim?.window) return e;
  const { window: _w, ...anim } = e.anim;
  void _w;
  return { ...e, anim };
};

export function parseDocument(input: string | unknown): ParseResult {
  let raw: unknown = input;
  if (typeof input === 'string') {
    if (input.length > MAX_FILE_BYTES) throw new DocumentError('File is too large to open (limit 25 MB).');
    try { raw = JSON.parse(input); } catch { throw new DocumentError('This file is not valid JSON, so it is not a FlowSketch document.'); }
  }
  if (!isObj(raw)) throw new DocumentError('The file does not contain a FlowSketch document.');
  if (raw.format !== undefined && raw.format !== 'flowsketch') throw new DocumentError(`Unsupported file format "${String(raw.format)}".`);
  if (!Array.isArray(raw.elements) && !Array.isArray(raw.shapes) && !Array.isArray(raw.pages)) throw new DocumentError('The document has no element list; it may be corrupted.');
  const fromVersion = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 0;
  const o = migrate({ ...raw });
  const warnings: string[] = [];
  const warn = (m: string) => { if (warnings.length < 20) warnings.push(m); };
  const base = newDocument();
  const anim = isObj(o.animation) ? o.animation : {};
  const da = DEFAULT_ANIMATION;
  const doc: FlowDocument = {
    ...base,
    id: str(o.id, base.id, 100),
    title: str(o.title, 'Untitled diagram', 200) || 'Untitled diagram',
    createdAt: str(o.createdAt, base.createdAt, 40),
    updatedAt: str(o.updatedAt, base.updatedAt, 40),
    canvas: {
      background: color(isObj(o.canvas) ? o.canvas.background : undefined, base.canvas.background),
      grid: oneOf(isObj(o.canvas) ? o.canvas.grid : undefined, ['none', 'dots', 'lines'] as const, 'dots'),
      gridSize: num(isObj(o.canvas) ? o.canvas.gridSize : undefined, 20, 4, 200),
      // files from before line jumps keep their look: off unless the file turns them on
      lineJumps: bool(isObj(o.canvas) ? o.canvas.lineJumps : undefined, false),
    },
    animation: {
      enabled: bool(anim.enabled, da.enabled),
      animateShapes: bool(anim.animateShapes, da.animateShapes),
      animateConnectors: bool(anim.animateConnectors, da.animateConnectors),
      duration: num(anim.duration, da.duration, 0.5, 120),
      loop: bool(anim.loop, da.loop),
      seamless: bool(anim.seamless, da.seamless),
      playbackSpeed: num(anim.playbackSpeed, 1, 0.1, 4),
      synchronize: bool(anim.synchronize, da.synchronize),
      randomizePhases: bool(anim.randomizePhases, da.randomizePhases),
      reducedMotion: bool(anim.reducedMotion, false),
      intensityScale: num(anim.intensityScale, 1, 0, 3),
      speedScale: num(anim.speedScale, 1, 0, 5),
      arrowSpeedScale: num(anim.arrowSpeedScale, 1, 0, 5),
      captions: bool(anim.captions, false),
      stepFocus: bool(anim.stepFocus, false),
      camera: bool(anim.camera, false),
      ...(anim.stepPause !== undefined ? { stepPause: num(anim.stepPause, STEP_PAUSE, 0, 5) } : {}),
      ...(anim.captionSize !== undefined ? { captionSize: oneOf(anim.captionSize, ['small', 'medium', 'large'] as const, 'medium') } : {}),
      ...(anim.captionPosition !== undefined ? { captionPosition: oneOf(anim.captionPosition, ['bottom', 'top'] as const, 'bottom') } : {}),
      shape: sanitizeShapeAnim(anim.shape, false),
      connector: sanitizeConnectorAnim(anim.connector, false),
    },
    exportPrefs: {
      gifWidth: num(isObj(o.exportPrefs) ? o.exportPrefs.gifWidth : undefined, 1280, 64, 4096),
      gifFps: num(isObj(o.exportPrefs) ? o.exportPrefs.gifFps : undefined, 15, 1, 50),
      padding: num(isObj(o.exportPrefs) ? o.exportPrefs.padding : undefined, 40, 0, 1000),
    },
    ...(sanitizeBrief(o.brief) ? { brief: sanitizeBrief(o.brief)! } : {}),
    ...(typeof o.arrowCounter === 'number' && o.arrowCounter >= 1 ? { arrowCounter: Math.floor(Math.min(o.arrowCounter, 1e9)) } : {}),
    elements: [],
    assets: {},
    icons: {},
  };
  // assets
  if (isObj(o.assets)) {
    for (const [k, v] of Object.entries(o.assets).slice(0, 500)) {
      const a = sanitizeAsset(v);
      if (a) doc.assets[k] = { ...a, id: k }; else warn(`Dropped an image asset that was not a safe raster image (${k}).`);
    }
  }
  // icons
  if (isObj(o.icons)) {
    for (const [k, v] of Object.entries(o.icons).slice(0, 2000)) {
      const ic = sanitizeIconAsset(v, k);
      if (ic) doc.icons[ic.id] = ic; else warn(`Dropped an icon whose data was not valid (${k.slice(0, 60)}).`);
    }
  }
  // pages: each page's elements go through the same checks; element ids are unique across the whole document
  const seen = new Set<string>();
  let total = 0;
  const readElements = (list: unknown): DiagramElement[] => {
    const all = Array.isArray(list) ? list : [];
    const els = all.slice(0, Math.min(MAX_ELEMENTS, MAX_TOTAL_ELEMENTS - total));
    if (all.length > els.length) warn(`Only the first ${els.length} elements of a page were loaded.`);
    const out: DiagramElement[] = [];
    for (const raw of els) {
      const e = element(raw, warn);
      if (!e) continue;
      if (seen.has(e.id)) e.id = uid();
      seen.add(e.id);
      if (e.type === 'image' && !doc.assets[e.assetId]) { warn('Removed an image whose data is missing.'); continue; }
      if (e.type === 'icon' && !doc.icons[e.iconId]) { warn('Removed an icon whose data is missing.'); continue; }
      out.push(e);
    }
    total += out.length;
    checkReferences(out, warn);
    return out;
  };
  const rawPages = (Array.isArray(o.pages) ? o.pages : []).filter(isObj).slice(0, MAX_PAGES);
  if (Array.isArray(o.pages) && o.pages.length > MAX_PAGES) warn(`Only the first ${MAX_PAGES} pages were loaded.`);
  const pages: Page[] = [];
  const pageIds = new Set<string>();
  for (const [i, rp] of rawPages.entries()) {
    let id = str(rp.id, '', 100) || uid('page');
    if (pageIds.has(id)) id = uid('page');
    pageIds.add(id);
    pages.push({ id, name: str(rp.name, '', 60).trim() || `Page ${i + 1}`, elements: readElements(rp.elements) });
  }
  if (!pages.length) pages.push({ id: uid('page'), name: 'Page 1', elements: readElements(o.elements) });
  // a link must go to another page of this document
  for (const pg of pages) for (const e of pg.elements) {
    if (e.link !== undefined && (!pageIds.has(e.link) || e.link === pg.id)) { delete e.link; warn('Removed a link to a page that is not in this file.'); }
  }
  const active = pages.find((pg) => pg.id === o.activePage) ?? pages[0];
  doc.pages = pages.map((pg) => (pg === active ? { ...pg, elements: [] } : pg));
  doc.activePage = active.id;
  doc.elements = active.elements;
  // files saved before schema 20 kept the order in play windows and label numbers: convert them once, and report it
  if (fromVersion < 20) {
    const m = migrateDocument(doc);
    return { doc: withRefs(m.doc), warnings, playlist: m.report };
  }
  const dropAll: FlowDocument = { ...doc, elements: doc.elements.map(dropWindow), pages: doc.pages.map((pg) => ({ ...pg, elements: pg.elements.map(dropWindow) })) };
  return { doc: withRefs(dropAll), warnings };
}

/** Within one page: container members must be valid and acyclic; connectors may only attach to shapes on the page. */
function checkReferences(elements: DiagramElement[], warn: (m: string) => void) {
  // containers: members must exist, not be the container itself, belong to one container only, and form no cycles
  const ids = new Set(elements.map((e) => e.id));
  const parent = new Map<string, string>();
  for (const e of elements) {
    if (e.type !== 'container') continue;
    const kept: string[] = [];
    for (const m of e.members) {
      if (!ids.has(m) || m === e.id || parent.has(m)) continue;
      let p: string | undefined = e.id, cyclic = false; // would e become its own ancestor?
      for (let guard = 0; p && guard < MAX_ELEMENTS; guard++) { if (p === m) { cyclic = true; break; } p = parent.get(p); }
      if (cyclic) { warn('Removed a container loop.'); continue; }
      parent.set(m, e.id);
      kept.push(m);
    }
    e.members = kept;
  }
  // referential integrity: connectors may only attach to existing non-connector elements
  const boxes = new Set(elements.filter((e) => e.type !== 'connector').map((e) => e.id));
  for (const e of elements) {
    if (e.type !== 'connector') continue;
    for (const end of [e.start, e.end]) {
      if (end.elementId && !boxes.has(end.elementId)) { end.elementId = null; end.anchor = null; warn('Detached a connector from a missing shape.'); }
    }
  }
}

/** Every page with its elements (the current page's come from doc.elements). */
export function allPages(doc: FlowDocument): Page[] {
  return doc.pages.map((pg) => (pg.id === doc.activePage ? { ...pg, elements: doc.elements } : pg));
}

export function serializeDocument(doc: FlowDocument): string {
  // the elements are saved inside their pages; the top-level list isn't repeated
  const { elements: _current, ...rest } = doc;
  void _current;
  return JSON.stringify({ ...rest, pages: allPages(doc), format: 'flowsketch', schemaVersion: SCHEMA_VERSION, updatedAt: new Date().toISOString() }, null, 1);
}
