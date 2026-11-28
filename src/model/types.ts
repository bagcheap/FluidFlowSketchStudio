// FlowSketch document model. Everything here is plain JSON-serialisable data.
// Animation NEVER mutates these values; see engine/render.ts.

export type Point = { x: number; y: number };

export type ShapeKind =
  | 'rectangle' | 'roundRect' | 'ellipse' | 'diamond' | 'parallelogram' | 'hexagon'
  | 'triangle' | 'pill' | 'cloud' | 'cylinder' | 'document' | 'speech' | 'sticky'
  | 'trapezoid' | 'octagon' | 'star'
  // notation shapes (schema v16): UML, ER (entity-relationship), BPMN
  | 'umlClass' | 'umlActor' | 'umlPackage' | 'umlComponent' | 'note'
  | 'erEntity'
  | 'bpmnStart' | 'bpmnEnd' | 'bpmnIntermediate' | 'bpmnGateway' | 'bpmnParallel' | 'bpmnData';

export type FillStyle = 'none' | 'solid' | 'hachure' | 'cross-hatch';
export type StrokeStyle = 'solid' | 'dashed' | 'dotted';
export type FontFamily = 'hand' | 'sans' | 'serif' | 'mono';

export interface Style {
  stroke: string;
  fill: string;
  fillStyle: FillStyle;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
  opacity: number; // 0..1
  roughness: number; // 0 precise .. 3 very sketchy (static, NOT animated)
  cornerRadius: number;
  shadow: boolean;
}

export interface TextStyle {
  fontFamily: FontFamily;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  color: string;
  align: 'left' | 'center' | 'right';
  vAlign: 'top' | 'middle' | 'bottom';
  padding: number;
  lineHeight: number;
}

export type ShapeAnimMode = 'off' | 'float' | 'wobble' | 'boil' | 'sway' | 'combined';
export type TextMotion = 'follow' | 'stable' | 'independent';

export interface ShapeAnim {
  mode: ShapeAnimMode;
  intensity: number; // squiggle 0..10 (master multiplier; 0 = perfectly still)
  amplitude: number; // px translation at intensity 2
  speed: number; // cycles per second (approx; snapped to loop for seamlessness)
  rotation: number; // degrees at intensity 2
  deform: number; // px outline deformation at intensity 2
  smoothness: number; // 0..1 (higher = fewer, broader waves)
  phase: number; // 0..1 offset
  delay: number; // seconds before motion fades in
  textMotion: TextMotion;
}

export type FlowMode = 'none' | 'drawOn' | 'travel' | 'dash' | 'pulse';

export interface ConnectorAnim {
  mode: FlowMode;
  speed: number; // trips per second (snapped to loop when seamless)
  direction: 'forward' | 'reverse' | 'roundTrip'; // roundTrip: travelling highlight goes out, then comes back
  highlightColor: string;
  returnColor: string; // roundTrip: highlight colour on the way back
  turnPause: number; // roundTrip: fraction of each round trip spent waiting at the far end
  highlightLength: number; // px
  highlightOpacity: number;
  highlightWidth: number; // px the highlight is thicker than the arrow's line (schema v17; before: always 1.5)
  segments: number; // simultaneous travelling segments
  roundCaps: boolean;
  glow: boolean;
  drawFraction: number; // drawOn: fraction of cycle spent drawing
  pauseFraction: number; // drawOn: fraction of cycle paused between loops
  erase: boolean; // drawOn: erase from tail instead of vanishing
  delay: number; // seconds
  arrowPulse: boolean;
  /** Legacy (schema v19 and older): play windows. Converted to arrow playlist numbers on open; never written any more. */
  window?: [number, number];
}

export type CaptionSize = 'small' | 'medium' | 'large';

export interface AnimationSettings {
  enabled: boolean;
  animateShapes: boolean;
  animateConnectors: boolean;
  duration: number; // seconds per loop
  loop: boolean;
  seamless: boolean; // snap all frequencies to integer cycles per loop
  playbackSpeed: number;
  synchronize: boolean; // all objects share phase
  randomizePhases: boolean;
  reducedMotion: boolean;
  intensityScale: number; // global squiggle multiplier 0..2
  speedScale: number; // global shape speed multiplier
  arrowSpeedScale: number;
  captions?: boolean; // arrows playing in order: the playing step's arrow labels as a subtitle (schema v12)
  stepFocus?: boolean; // arrows playing in order: the playing step's shapes glow, the rest dims (schema v12)
  camera?: boolean; // arrows playing in order: the view zooms to each step (or group of nearby steps), then back to the whole picture (schema v13)
  stepPause?: number; // arrows playing in order: seconds between one step and the next (schema v18; unset = 0.35)
  captionSize?: CaptionSize; // step captions: text size (schema v18; unset = medium)
  captionPosition?: 'bottom' | 'top'; // step captions: where the subtitle bar sits (schema v18; unset = bottom)
  shape: ShapeAnim; // document defaults
  connector: ConnectorAnim;
}

export type HeadKind = 'none' | 'arrow' | 'triangle' | 'dot' | 'bar'
  // crow's-foot ends for ER relationships (schema v16)
  | 'erOne' | 'erOnlyOne' | 'erZeroOne' | 'erMany' | 'erOneMany' | 'erZeroMany';
export type Routing = 'straight' | 'curved' | 'elbow';

export interface Endpoint {
  x: number; // world position used when unattached
  y: number;
  elementId?: string | null;
  // normalised local anchor (0..1) in the target's box; null = auto (aim at the other end)
  anchor?: Point | null;
}

interface ElementBase {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number; // degrees
  locked: boolean;
  groupIds: string[];
  seed: number; // stable seed for sketch + motion
  style: Style;
  text: string;
  textStyle: TextStyle;
  /** Interactive player: clicking this item goes to the page with this id (schema v14). */
  link?: string;
  /** Interactive player: plain-text note shown when pointing at this item (schema v14). */
  note?: string;
}

export interface ShapeElement extends ElementBase {
  type: 'shape';
  shape: ShapeKind;
  flipX: boolean;
  flipY: boolean;
  anim?: Partial<ShapeAnim>;
}

export interface TextElement extends ElementBase {
  type: 'text';
  anim?: Partial<ShapeAnim>;
}

export interface FreehandElement extends ElementBase {
  type: 'freehand';
  points: [number, number][]; // normalised 0..1 within box
  highlighter: boolean;
  anim?: Partial<ShapeAnim>;
}

export interface ImageElement extends ElementBase {
  type: 'image';
  assetId: string;
  anim?: Partial<ShapeAnim>;
}

/**
 * A playlist key: a step number, then optional sub-levels. [8] is step 8, [8, 1] is sub-step 8.1 (after 8, before 9).
 * Keys compare lexicographically; equal keys play together. See docs/design/play-order.md.
 */
export type SeqKey = number[];

/** An arrow's place in the playlist: request (f), response (b, round trips only), and whether it is in the playlist. */
export interface ArrowSeq { f?: SeqKey; b?: SeqKey; on: boolean }

export interface ConnectorElement extends ElementBase {
  type: 'connector';
  /** Stable arrow reference, e.g. A0023 (unique per document, never reused). Maintenance and future cheatsheets. */
  ref?: string;
  /** Playlist numbers (request and response). Absent = unnumbered: it keeps its own animation. */
  seq?: ArrowSeq;
  start: Endpoint;
  end: Endpoint;
  bends: Point[]; // world-space user control points
  routing: Routing;
  curvature: number; // for curved routing without bends (-1..1)
  elbowRadius: number; // elbow routing: corner rounding in px (0 = sharp 90° corners)
  headSize?: number; // arrowhead size as a multiple of the usual size for this line width (1 = usual; unset = 1)
  bar?: boolean; // a sequence-diagram activation bar: drawn as an outlined bar along the path (both ends on one participant)
  startHead: HeadKind;
  endHead: HeadKind;
  labelPos: number; // 0..1 along path
  labelOffset: number; // px perpendicular
  labelWidth?: number; // px; the label wraps to this width (its height follows the text). Unset = fits the text
  anim?: Partial<ConnectorAnim>;
}

/** An icon placed on the canvas. Its vector data lives once per document in FlowDocument.icons. */
export interface IconElement extends ElementBase {
  type: 'icon';
  iconId: string; // key into FlowDocument.icons, e.g. "tabler:database"
  sketch: boolean; // draw one-colour icons hand-drawn (Rough.js) instead of crisp
  labelPos: 'below' | 'right' | 'none'; // where the text label sits
  frame: 'none' | 'circle' | 'square'; // optional background drawn behind the icon (style.fill / style.stroke)
  anim?: Partial<ShapeAnim>;
}

/**
 * A titled frame around other elements (Visio/draw.io style). Members move with it; elements moved, drawn or
 * pasted inside join it, moved outside leave it; it grows to fit its members. Its title is the element's text.
 */
export interface ContainerElement extends ElementBase {
  type: 'container';
  members: string[]; // ids of the elements directly inside (each element belongs to at most one container)
  anim?: Partial<ShapeAnim>;
}

export type BoxElement = ShapeElement | TextElement | FreehandElement | ImageElement | IconElement | ContainerElement;
export type DiagramElement = BoxElement | ConnectorElement;

export interface Asset {
  id: string;
  mime: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';
  dataUrl: string;
  width: number;
  height: number;
}

export interface CanvasSettings {
  background: string;
  grid: 'none' | 'dots' | 'lines';
  gridSize: number;
  /** Where arrows cross, the upper one hops over the lower (schema v15; new diagrams on, older files off). */
  lineJumps?: boolean;
}

export interface ExportPrefs {
  gifWidth: number;
  gifFps: number;
  padding: number;
}

export const SCHEMA_VERSION = 20; // v2: icons (IconElement + FlowDocument.icons) · v3: gradient paints and bbox in icon parts · v4: containers · v5: round-trip arrow highlights · v6: rounded elbows (elbowRadius); curved arrows with no curve became straight · v7: pages (tabs) and sequence-diagram anchors beyond the box · v8: activation bars (ConnectorElement.bar) · v9: arrow play windows (message-by-message playback) · v10: arrow label width (labelWidth) · v11: arrowhead size (headSize) · v12: step captions and step focus (animation.captions / stepFocus) · v13: camera moves (animation.camera) · v14: page links and hover notes on items (link / note) · v15: line jumps (canvas.lineJumps) · v16: UML, ER and BPMN shapes and crow's-foot arrowheads · v17: highlight thickness (ConnectorAnim.highlightWidth) · v18: pause between steps and caption size/position (animation.stepPause / captionSize / captionPosition) · v19: diagram brief for AI review (FlowDocument.brief) · v20: arrow playlist numbers as metadata (ConnectorElement.seq and ref, FlowDocument.arrowCounter; play windows and label numbers are converted on open)

/**
 * One drawable piece of an icon: plain path data plus paint, in the icon's own units (w × h).
 * Icons are converted from SVG to these on import; nothing else from the SVG is kept.
 */
/** A gradient fill (linear or radial), kept as data and drawn by FlowSketch itself. */
export interface IconGradient {
  type: 'linear' | 'radial';
  bbox: boolean; // coordinates are fractions of the part's bounding box (SVG's default "objectBoundingBox")
  x1: number; y1: number; x2: number; y2: number; // linear
  cx: number; cy: number; r: number; fx: number; fy: number; // radial
  stops: { offset: number; color: string; opacity: number }[];
  m?: [number, number, number, number, number, number]; // gradientTransform
}

/** A paint: a colour, 'currentColor' (follows the element's colour), a gradient, or null for none. */
export type IconPaint = string | IconGradient | null;

export interface IconPart {
  d: string;
  fill: IconPaint;
  stroke: IconPaint;
  bbox?: [number, number, number, number]; // x, y, w, h of the path in its own units (for bounding-box gradients)
  strokeWidth: number;
  linecap: 'butt' | 'round' | 'square';
  linejoin: 'miter' | 'round' | 'bevel';
  evenodd: boolean;
  opacity: number;
  m?: [number, number, number, number, number, number]; // SVG transform matrix (a b c d e f)
}

export interface IconAsset {
  id: string; // "<set>:<name>"
  name: string;
  set: string; // human-readable set name, e.g. "Tabler Icons"
  license: string; // SPDX id, e.g. "MIT"
  w: number; // viewBox width
  h: number;
  parts: IconPart[];
  mono: boolean; // every colour is currentColor/none: the icon can be recoloured and sketched
}

/** One page (tab) of a document. The current page's elements live in FlowDocument.elements; its entry here is kept empty. */
export interface Page { id: string; name: string; elements: DiagramElement[] }

export interface FlowDocument {
  format: 'flowsketch';
  /** The next arrow reference number to hand out (A0001 is 1). Never goes back. */
  arrowCounter?: number;
  schemaVersion: number;
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  canvas: CanvasSettings;
  animation: AnimationSettings;
  elements: DiagramElement[]; // the current page's elements; array order = z-order (last on top)
  pages: Page[]; // every page in tab order (the current page's `elements` are in FlowDocument.elements)
  activePage: string; // id of the current page
  assets: Record<string, Asset>;
  icons: Record<string, IconAsset>; // vector data of the icons used in this document
  toolDefaults?: Record<string, ToolStyle>;
  exportPrefs: ExportPrefs;
  /** What the diagram is about, for AI review (optional; plain text, each ≤ BRIEF_MAX). */
  brief?: DiagramBrief;
}

export interface DiagramBrief { about: string; domain: string; audience: string; assumptions: string; focus: string }

// Remembered per-tool configuration
export interface ToolStyle {
  style: Style;
  textStyle: TextStyle;
  shapeAnim?: Partial<ShapeAnim>;
  connectorAnim?: Partial<ConnectorAnim>;
  routing?: Routing;
  curvature?: number; // connector tools: curve of new curved arrows
  elbowRadius?: number; // connector tools: corner rounding of new elbow arrows
  headSize?: number; // connector tools: arrowhead size of new arrows (multiple of the usual size)
  startHead?: HeadKind;
  endHead?: HeadKind;
}
