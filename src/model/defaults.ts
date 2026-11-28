import type {
  AnimationSettings, ConnectorAnim, ConnectorElement, DiagramElement, FlowDocument, IconElement, ShapeAnim,
  ShapeElement, ShapeKind, Style, TextElement, TextStyle, ToolStyle, Endpoint,
} from './types';
import { SCHEMA_VERSION } from './types';

export function uid(prefix = 'el'): string {
  const r = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
    : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${r}`;
}

export function newSeed(): number {
  return Math.floor(Math.random() * 2 ** 31) + 1;
}

export const DEFAULT_STYLE: Style = {
  stroke: '#1e1e2e',
  fill: '#e7e3ff',
  fillStyle: 'solid',
  strokeWidth: 2,
  strokeStyle: 'solid',
  opacity: 1,
  roughness: 1,
  cornerRadius: 14,
  shadow: false,
};

export const DEFAULT_TEXT: TextStyle = {
  fontFamily: 'hand',
  fontSize: 20,
  bold: false,
  italic: false,
  color: '#1e1e2e',
  align: 'center',
  vAlign: 'middle',
  padding: 10,
  lineHeight: 1.25,
};

export const DEFAULT_SHAPE_ANIM: ShapeAnim = {
  mode: 'combined',
  intensity: 2,
  amplitude: 1.6,
  speed: 0.35,
  rotation: 0.5,
  deform: 1.4,
  smoothness: 0.6,
  phase: 0,
  delay: 0,
  textMotion: 'follow',
};

export const DEFAULT_CONNECTOR_ANIM: ConnectorAnim = {
  mode: 'travel',
  speed: 0.5,
  direction: 'forward',
  highlightColor: '#3b82f6',
  returnColor: '#ec4899',
  turnPause: 0.1,
  highlightLength: 36,
  highlightOpacity: 1,
  highlightWidth: 1.5,
  segments: 1,
  roundCaps: true,
  glow: true,
  drawFraction: 0.55,
  pauseFraction: 0.2,
  erase: false,
  delay: 0,
  arrowPulse: false,
};

export const DEFAULT_ANIMATION: AnimationSettings = {
  enabled: true,
  animateShapes: true,
  animateConnectors: true,
  duration: 4,
  loop: true,
  seamless: true,
  playbackSpeed: 1,
  synchronize: false,
  randomizePhases: true,
  reducedMotion: false,
  intensityScale: 1,
  speedScale: 1,
  arrowSpeedScale: 1,
  captions: false,
  stepFocus: false,
  camera: false,
  shape: DEFAULT_SHAPE_ANIM,
  connector: DEFAULT_CONNECTOR_ANIM,
};

export const SHAPE_DEFAULT_SIZE: Partial<Record<ShapeKind, [number, number]>> = {
  ellipse: [140, 90],
  diamond: [150, 110],
  triangle: [130, 110],
  hexagon: [150, 96],
  cloud: [170, 110],
  cylinder: [110, 130],
  sticky: [150, 150],
  star: [120, 120],
  octagon: [120, 120],
  pill: [170, 64],
  umlClass: [200, 130], erEntity: [200, 120], umlActor: [48, 90], umlPackage: [180, 120], umlComponent: [180, 80], note: [160, 100],
  bpmnStart: [44, 44], bpmnEnd: [44, 44], bpmnIntermediate: [44, 44], bpmnGateway: [60, 60], bpmnParallel: [60, 60], bpmnData: [44, 56],
};

/** Starter text for new compartment shapes: sections are separated by a line of "--". */
export const SHAPE_STARTER_TEXT: Partial<Record<ShapeKind, string>> = {
  umlClass: 'ClassName\n--\n+ attribute: Type\n--\n+ operation(): Type',
  erEntity: 'Entity\n--\nPK id\nname',
};

export function newDocument(title = 'Untitled diagram'): FlowDocument {
  const now = new Date().toISOString();
  const page = uid('page');
  return {
    format: 'flowsketch',
    schemaVersion: SCHEMA_VERSION,
    id: uid('doc'),
    title,
    createdAt: now,
    updatedAt: now,
    canvas: { background: '#fbfaf7', grid: 'dots', gridSize: 20, lineJumps: true },
    // new diagrams start with still shapes (arrows still animate); pick a shape animation to bring them to life.
    // Files are read against DEFAULT_ANIMATION, so existing diagrams keep theirs.
    animation: { ...structuredClone(DEFAULT_ANIMATION), shape: { ...DEFAULT_ANIMATION.shape, mode: 'off' } },
    elements: [],
    pages: [{ id: page, name: 'Page 1', elements: [] }],
    activePage: page,
    assets: {},
    icons: {},
    exportPrefs: { gifWidth: 1280, gifFps: 15, padding: 40 },
  };
}

export function baseFields(tool: ToolStyle) {
  return {
    id: uid(),
    rotation: 0,
    locked: false,
    groupIds: [] as string[],
    seed: newSeed(),
    style: { ...tool.style },
    text: '',
    textStyle: { ...tool.textStyle },
  };
}

export function makeShape(kind: ShapeKind, x: number, y: number, w: number, h: number, tool: ToolStyle): ShapeElement {
  return {
    ...baseFields(tool), type: 'shape', shape: kind, x, y, w, h, flipX: false, flipY: false,
    text: SHAPE_STARTER_TEXT[kind] ?? '',
    ...(tool.shapeAnim && Object.keys(tool.shapeAnim).length ? { anim: { ...tool.shapeAnim } } : {}),
  };
}

export function makeText(x: number, y: number, text: string, tool: ToolStyle): TextElement {
  return {
    ...baseFields(tool), type: 'text', x, y, w: 40, h: tool.textStyle.fontSize * 1.4, text,
    textStyle: { ...tool.textStyle, padding: 2 },
  };
}

export function makeConnector(start: Endpoint, end: Endpoint, tool: ToolStyle): ConnectorElement {
  return {
    ...baseFields(tool), type: 'connector', x: 0, y: 0, w: 0, h: 0,
    style: { ...tool.style, fillStyle: 'none' },
    start, end, bends: [], routing: tool.routing ?? 'straight', curvature: tool.curvature ?? 0, elbowRadius: tool.elbowRadius ?? 0, ...(tool.headSize && tool.headSize !== 1 ? { headSize: tool.headSize } : {}),
    startHead: tool.startHead ?? 'none', endHead: tool.endHead ?? 'arrow',
    labelPos: 0.5, labelOffset: 0,
    textStyle: { ...tool.textStyle, fontSize: Math.max(12, tool.textStyle.fontSize - 4), padding: 4 },
    ...(tool.connectorAnim && Object.keys(withoutPlaySlot(tool.connectorAnim)).length ? { anim: withoutPlaySlot(tool.connectorAnim) } : {}),
  };
}

/** An arrow's animation without a legacy play window (`window`, schema v19 and older): a style or a copy never carries one. */
export function withoutPlaySlot<T extends { window?: unknown }>(a: T): Omit<T, 'window'> {
  const { window: _w, ...rest } = a;
  void _w;
  return rest;
}

export function makeIcon(iconId: string, x: number, y: number, size: number, tool: ToolStyle): IconElement {
  return {
    ...baseFields(tool), type: 'icon', iconId, x, y, w: size, h: size,
    sketch: false, labelPos: 'below', frame: 'none',
    textStyle: { ...tool.textStyle, padding: 2 },
    ...(tool.shapeAnim && Object.keys(tool.shapeAnim).length ? { anim: { ...tool.shapeAnim } } : {}),
  };
}

export const isConnector = (e: DiagramElement): e is ConnectorElement => e.type === 'connector';

// ---- Tool defaults ---------------------------------------------------------

export type ToolId =
  | 'select' | 'hand' | 'shape' | 'arrow' | 'line' | 'freehand' | 'highlighter'
  | 'text' | 'image' | 'eraser' | 'painter' | 'seq';

/** The sequence-diagram tools (toolbar ▸ Sequence). Notes use the sticky-note shape tool. */
export type SeqKind = 'participant' | 'actor' | 'message' | 'reply' | 'self' | 'activation' | 'frame';

/** The remembered style each sequence tool draws with: participants and actors share the box tools' styles. */
export function seqStyleKey(k: SeqKind): string {
  return k === 'participant' ? 'shape:rectangle' : k === 'actor' ? 'shape:pill' : k === 'reply' ? 'seq:reply' : k === 'frame' ? 'seq:frame' : k === 'activation' ? 'seq:bar' : 'arrow';
}

/** Key under which a tool's style is remembered (shape tools remember per shape kind). */
export function styleKey(tool: ToolId, shape: ShapeKind, seq: SeqKind = 'participant'): string {
  return tool === 'shape' ? `shape:${shape}` : tool === 'seq' ? seqStyleKey(seq) : tool;
}

export function defaultToolStyle(key: string): ToolStyle {
  const s: ToolStyle = { style: { ...DEFAULT_STYLE }, textStyle: { ...DEFAULT_TEXT } };
  if (key === 'arrow') {
    s.style = { ...s.style, fill: 'transparent', fillStyle: 'none', stroke: '#4b5563' };
    s.routing = 'elbow'; s.endHead = 'arrow'; s.startHead = 'none'; // right-angled, like Visio and draw.io
  } else if (key === 'line') {
    s.style = { ...s.style, fill: 'transparent', fillStyle: 'none' };
    s.routing = 'straight'; s.endHead = 'none'; s.startHead = 'none';
    s.connectorAnim = { mode: 'none' };
  } else if (key === 'freehand') {
    s.style = { ...s.style, fillStyle: 'none', strokeWidth: 3 };
  } else if (key === 'highlighter') {
    s.style = { ...s.style, fillStyle: 'none', stroke: '#facc15', strokeWidth: 18, opacity: 0.45 };
    s.shapeAnim = { mode: 'off' };
  } else if (key === 'seq:reply') {
    // a sequence-diagram reply: the arrow look, dashed
    s.style = { ...s.style, fill: 'transparent', fillStyle: 'none', stroke: '#4b5563', strokeStyle: 'dashed' };
    s.routing = 'straight'; s.endHead = 'arrow'; s.startHead = 'none';
  } else if (key === 'seq:bar') {
    // an activation bar: white with a thin dark outline
    s.style = { ...s.style, stroke: '#1e1e2e', fill: '#ffffff', fillStyle: 'solid', strokeWidth: 1.5, strokeStyle: 'solid', roughness: 0 };
    s.connectorAnim = { mode: 'none' };
  } else if (key === 'seq:frame') {
    // a sequence-diagram block (loop, alt, opt…): a see-through dashed frame with a small title
    s.style = { ...s.style, stroke: '#343a40', fill: 'transparent', fillStyle: 'none', strokeWidth: 1.5, strokeStyle: 'dashed', cornerRadius: 0 };
    s.textStyle = { ...s.textStyle, fontSize: 14, bold: false, align: 'left', vAlign: 'middle', padding: 10 };
  } else if (key === 'container') {
    s.style = { ...s.style, stroke: '#343a40', fill: '#f8f9fa', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'dashed', cornerRadius: 0 };
    s.textStyle = { ...s.textStyle, fontSize: 18, bold: false, align: 'left', vAlign: 'middle', padding: 12 };
  } else if (key === 'icon') {
    s.style = { ...s.style, stroke: '#1e1e2e', fill: '#ffffff', fillStyle: 'solid', strokeWidth: 1.5 };
    s.textStyle = { ...s.textStyle, fontSize: 15, vAlign: 'top' };
  } else if (key === 'text') {
    s.style = { ...s.style, fillStyle: 'none' };
    s.textStyle = { ...s.textStyle, align: 'left', vAlign: 'top' };
  } else if (key === 'shape:diamond') {
    s.style = { ...s.style, fill: '#fff4c2', cornerRadius: 6 };
  } else if (key === 'shape:ellipse') {
    s.style = { ...s.style, fill: '#d9ecff' };
  } else if (key === 'shape:sticky') {
    s.style = { ...s.style, fill: '#fde68a', cornerRadius: 2, shadow: true };
  } else if (key === 'shape:rectangle') {
    s.style = { ...s.style, cornerRadius: 0, fill: '#ffffff' };
  } else if (key === 'shape:cylinder') {
    s.style = { ...s.style, fill: '#d6f5df' };
  } else if (key === 'shape:umlClass' || key === 'shape:erEntity' || key === 'shape:umlComponent' || key === 'shape:umlPackage') {
    // technical boxes: square corners, white, tidy text
    s.style = { ...s.style, cornerRadius: 0, fill: key === 'shape:erEntity' ? '#e7f5ff' : '#ffffff', roughness: 0.7 };
    s.textStyle = { ...s.textStyle, fontSize: 16, align: key === 'shape:umlPackage' ? 'center' : s.textStyle.align, padding: 8 };
  } else if (key === 'shape:note' || key === 'shape:bpmnData') {
    s.style = { ...s.style, fill: '#fff9db', cornerRadius: 0 };
    s.textStyle = { ...s.textStyle, fontSize: 15 };
  } else if (key === 'shape:umlActor') {
    s.style = { ...s.style, fill: '#ffffff' };
    s.textStyle = { ...s.textStyle, fontSize: 15 };
  } else if (key === 'shape:bpmnStart' || key === 'shape:bpmnIntermediate') {
    s.style = { ...s.style, fill: key === 'shape:bpmnStart' ? '#d3f9d8' : '#fff3bf', strokeWidth: 2 };
    s.textStyle = { ...s.textStyle, fontSize: 14 };
  } else if (key === 'shape:bpmnEnd') {
    s.style = { ...s.style, fill: '#ffe3e3', strokeWidth: 3 };
    s.textStyle = { ...s.textStyle, fontSize: 14 };
  } else if (key === 'shape:bpmnGateway' || key === 'shape:bpmnParallel') {
    s.style = { ...s.style, fill: '#fff4c2' };
    s.textStyle = { ...s.textStyle, fontSize: 14 };
  }
  return s;
}

// Colour grids: 10 hues (red → pink) in rows of increasing strength, plus neutrals.
export const HUES = {
  tint: ['#ffe3e3', '#ffe8cc', '#fff3bf', '#d3f9d8', '#c3fae8', '#c5f6fa', '#d0ebff', '#dbe4ff', '#e5dbff', '#ffdeeb'],
  light: ['#ffa8a8', '#ffc078', '#ffe066', '#8ce99a', '#63e6be', '#66d9e8', '#74c0fc', '#91a7ff', '#b197fc', '#faa2c1'],
  bold: ['#fa5252', '#fd7e14', '#fab005', '#40c057', '#12b886', '#15aabf', '#228be6', '#4c6ef5', '#7950f2', '#e64980'],
  deep: ['#c92a2a', '#d9480f', '#e67700', '#2b8a3e', '#087f5b', '#0b7285', '#1864ab', '#364fc7', '#5f3dc4', '#a61e4d'],
};
/**
 * The next fill in the palette's hue order, staying in the same strength row (Pale yellow → Pale green, …,
 * Pale pink → Pale red). Anything that isn't a palette hue (white, greys, custom colours, no fill) starts at Pale red.
 */
export function nextFillColor(c: string): string {
  const lc = c.toLowerCase();
  for (const row of Object.values(HUES)) {
    const i = row.indexOf(lc);
    if (i >= 0) return row[(i + 1) % row.length];
  }
  return HUES.tint[0];
}

/** A tool style with its fill moved to the next palette hue (and a solid fill if it had none). */
export function cycleFill(ts: ToolStyle): ToolStyle {
  return { ...ts, style: { ...ts.style, fill: nextFillColor(ts.style.fill), fillStyle: ts.style.fillStyle === 'none' ? 'solid' : ts.style.fillStyle } };
}

export const PALETTE_STROKE = ['#1e1e2e', '#343a40', '#495057', '#868e96', '#adb5bd', '#dee2e6', '#ffffff', '#4b5563', '#7048e8', '#c2255c', ...HUES.deep, ...HUES.bold, ...HUES.light];
export const PALETTE_FILL = ['transparent', '#ffffff', '#f8f9fa', '#e9ecef', '#ced4da', '#868e96', '#495057', '#1e1e2e', '#e7e3ff', '#fde68a', ...HUES.tint, ...HUES.light, ...HUES.bold, ...HUES.deep];
export const HIGHLIGHT_COLORS = ['#3b82f6', '#22c55e', '#f59e0b', '#ec4899', '#8b5cf6', '#ef4444', '#06b6d4'];

