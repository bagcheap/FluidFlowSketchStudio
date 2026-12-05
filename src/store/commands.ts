// Editor commands shared by menus, keyboard shortcuts, toolbar and inspector.
import type { Asset, BoxElement, DiagramBrief, ConnectorAnim, ConnectorElement, ContainerElement, DiagramElement, FlowDocument, IconAsset, Point, ShapeAnim, ShapeElement, ShapeKind, ToolStyle } from '../model/types';
import { SCHEMA_VERSION } from '../model/types';
import { cycleFill, DEFAULT_ANIMATION, makeIcon, makeShape, newDocument, newSeed, SHAPE_DEFAULT_SIZE, uid, styleKey, withoutPlaySlot } from '../model/defaults';
import { deleteElements, getElement, mapElements, selectionBounds, useDoc } from './docStore';
import { itemName, type LintIssue } from '../lint/lint';
import { separateBoxes } from '../layout/separate';
import { alignBoxes, canMatchSize, distributeBoxes, matchSizes, spreadOut, type AlignKind, type MatchSizeMode } from '../layout/arrange';
import { CALLOUT_TEXT, type ToolContext, type ToolSession } from '../ai/toolkit';
import { answeredOf, cleanStoredReview, MAX_ANSWER, reviewToMarkdown, type AiReview } from '../ai/review';
import { diffPage } from '../ai/diff';
import { AI_MODELS, MAX_PROMPT_CHARS } from '../ai/describe';
import { pageSnapshot } from '../export/staticExport';
import { useUI } from './uiStore';
import { cameraView, compartmentLayout, contentBounds, hasCamera, playSchedule } from '../engine/render';
import { toAspect } from '../engine/camera';
import { routeArrowsAround } from '../layout/routeArrows';
import { placeLabels } from '../layout/labels';
import { cleanUpLayout as cleanUp } from '../layout/cleanup';
import { fileToAsset } from '../engine/images';
import { downloadBlob, openDocumentFile, pickFile, resetFileHandle, restoreFileFor, safeFileName, saveDocumentFile, saveFileAs } from '../persistence/files';
import { hasSavedReview, loadReview, rememberMermaid, saveReview } from '../persistence/storage';
import { findMatches, replaceAll, replaceOne } from './find';
import { toMermaid } from '../export/mermaidExport';
import { applyCheatsheet, cheatsheetCsv, cheatsheetTable, MAX_SHEET_CHARS, parseCheatsheet, parseSheetTable, sheetArrows, type SheetParse } from '../export/cheatsheet';
import { MAX_XLSX_BYTES, readSheetXlsx, sheetXlsx, XLSX_MIME } from '../export/xlsx';
import { allPages, cleanNote, DocumentError, MAX_PAGES, parseDocument, sanitizeBrief, serializeDocument, SHAPE_KINDS } from '../model/schema';
import { layoutText } from '../engine/text';
import { COMPARTMENTS, geometryFor, LABEL_BELOW, SHAPE_LABELS } from '../engine/shapes';
import { loadIconSet } from '../icons/sets';
import { addToContainer, fitToContents, isContainer, moveElements, parentOf, removeContainer, removeFromContainer, updateMembership, withMembers, wrapInContainer } from './containers';
import { importFiles, slugName, useLibraries } from '../icons/libraries';
import { addConnectedCopy, canQuickConnect, type Side } from './quickConnect';
import { cycleKeyHeld } from '../ui/modifiers';
import * as pages from './pages';
import * as seq from './sequence';
import * as audit from '../lint/playAudit';
import type { AnimIssue } from '../lint/playAudit';
import { removeArrows, type PlaylistReport } from '../model/playlist';
import { looksLikeMermaid, parseMermaid } from '../import/mermaid';
import { buildMermaid } from '../import/mermaidBuild';
import { isSequence, parseSequence } from '../import/mermaidSequence';
import { buildSequence } from '../import/sequenceBuild';
import { autoLayout as layoutDoc } from '../layout/autoLayout';
import { whileBusy } from './busy';
import type { LayoutDir } from '../layout/layered';
import type { FitTarget } from '../layout/fit';
import { colorLabel } from '../ui/colorNames';
import { svgToIcon } from '../icons/svgToIcon';
import { applyEdits, type EditOp, type PageView } from '../ai/edits';
import { applyThemeToDoc, THEMES, themeToolStyle } from './themes';
import { selectSimilar as similarIds, SIMILAR_LABELS, type SimilarBy } from './similar';

const D = () => useDoc.getState();
const U = () => useUI.getState();

// ---- stage geometry (set by the canvas component) ---------------------------
export const stage = { w: 1200, h: 800 };
/** Width of the Icons panel docked on the left (CSS uses the same value). */
export const ICON_PANEL_WIDTH = 290;

export function screenToWorld(sx: number, sy: number) {
  const v = U().view;
  return { x: v.x + sx / v.zoom, y: v.y + sy / v.zoom };
}

export function zoomAt(factor: number, sx = stage.w / 2, sy = stage.h / 2) {
  const v = U().view;
  const z = Math.min(8, Math.max(0.1, v.zoom * factor));
  const wx = v.x + sx / v.zoom, wy = v.y + sy / v.zoom;
  U().setView({ zoom: z, x: wx - sx / z, y: wy - sy / z });
}

/** The part of the stage not covered by the toolbar and inspector (all of it when presenting). */
export function visibleArea(): { top: number; w: number; h: number } {
  const u = U();
  const right = !u.presentation && u.prefs.showInspector && stage.w > 720 ? 310 : 0;
  const top = u.presentation ? 0 : 64;
  return { top, w: stage.w - right, h: stage.h - top };
}

/**
 * Camera moves in the live view: while playing or presenting, a diagram with camera moves on is shown through the
 * camera (the whole picture fitted to the visible area, then each step's shot). Returns the view to draw with, or null
 * when the camera isn't in charge (then the editor's own view is used).
 */
export function liveCameraView(doc: FlowDocument, t: number): { x: number; y: number; zoom: number } | null {
  const u = U();
  if (!(u.playing || u.presentation) || !hasCamera(doc)) return null;
  const { top, w, h } = visibleArea();
  const b = contentBounds(doc);
  if (!b || w < 10 || h < 10) return null;
  const pad = Math.min(40, w * 0.05);
  const base = toAspect({ x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad }, w / h);
  const r = cameraView(doc, t, base, w / h);
  const zoom = w / r.w;
  return { x: r.x, y: r.y - top / zoom, zoom };
}

export function fitRect(r: { x: number; y: number; w: number; h: number } | null, pad = 60, maxZoom = 2) {
  if (!r) { U().setView({ x: -stage.w / 2 + 300, y: -stage.h / 2 + 200, zoom: 1 }); return; }
  // leave room for the floating toolbar and inspector so content isn't hidden under them
  pad = Math.min(pad, stage.w * 0.05 + 8);
  const { top, w: aw, h: ah } = visibleArea();
  const z = Math.min(maxZoom, Math.max(0.1, Math.min((aw - pad * 2) / Math.max(1, r.w), (ah - pad * 2) / Math.max(1, r.h))));
  U().setView({ zoom: z, x: r.x + r.w / 2 - aw / 2 / z, y: r.y + r.h / 2 - (top + ah / 2) / z });
}
export const zoomToFit = () => fitRect(contentBounds(D().doc));
export const zoomToSelection = () => fitRect(selectionBounds(D().doc, U().selection), 80, 4);
export const resetZoom = () => zoomAt(1 / U().view.zoom);

// ---- selection ---------------------------------------------------------------
export function expandGroups(doc: FlowDocument, ids: string[]): string[] {
  const out = new Set(ids);
  for (const id of ids) {
    const e = getElement(doc, id);
    const g = e?.groupIds[e.groupIds.length - 1];
    if (g) for (const o of doc.elements) if (o.groupIds.includes(g)) out.add(o.id);
  }
  return [...out];
}

/** Select similar: add every unlocked item on the page that matches a selected item by `by` to the selection. */
export function selectSimilar(by: SimilarBy) {
  const u = U(), sel = u.selection;
  if (!sel.length) { u.toast('Select an item first'); return; }
  const ids = similarIds(D().doc.elements, sel, by);
  u.setTool('select');
  u.select(ids);
  const added = ids.length - sel.length;
  u.toast(added > 0 ? `${SIMILAR_LABELS[by]}: ${ids.length} items selected` : `${SIMILAR_LABELS[by]}: nothing else matches`);
}

export const selectAll = () => { U().setTool('select'); U().select(D().doc.elements.map((e) => e.id)); };
export const deselect = () => U().select([]);
const selected = () => new Set(U().selection);

export function deleteSelection() {
  const doc = D().doc;
  const locked = doc.elements.filter((e) => selected().has(e.id) && e.locked).map((e) => e.id);
  // deleting a container deletes what is inside it too (Remove container keeps the contents)
  const ids = new Set(withMembers(doc, [...selected()].filter((id) => !locked.includes(id))));
  if (!ids.size) return;
  D().commit((d) => afterDelete(d, deleteElements(d, ids)));
  U().select(locked);
}

/**
 * After arrows were deleted (`before` → `after`): the playlist steps they held close up, as a numbered list does. Labels
 * are text and don't change. Used inside the delete's own commit.
 */
export function afterDelete(before: FlowDocument, after: FlowDocument): FlowDocument {
  const kept = new Set(after.elements.map((e) => e.id));
  const gone = before.elements.filter((e) => e.type === 'connector' && !kept.has(e.id)).map((e) => e.id);
  return gone.length ? { ...after, elements: removeArrows(before.elements, gone) } : after;
}

// ---- clipboard -----------------------------------------------------------------
const CLIP_MIME = 'flowsketch/elements';
let internalClip: string | null = null;
// true once internalClip also reached the system clipboard; then any different system text was copied later
let internalClipShared = false;

/** Copies with fresh ids/seeds, their own groups (never the originals'), unlocked, internal connections remapped. */
/**
 * Copies with fresh ids. Copied arrows leave the play order (they play after it, like any new arrow) unless
 * `keepPlayOrder` (a duplicated page keeps its order).
 */
export function cloneElements(doc: FlowDocument, els: DiagramElement[], dx: number, dy: number, keepPlayOrder = false): DiagramElement[] {
  const idMap = new Map<string, string>();
  const groupMap = new Map<string, string>();
  for (const e of els) idMap.set(e.id, uid());
  return els.map((e) => {
    const n = structuredClone(e) as DiagramElement;
    n.id = idMap.get(e.id)!;
    n.seed = newSeed();
    n.groupIds = n.groupIds.map((g) => { if (!groupMap.has(g)) groupMap.set(g, uid('grp')); return groupMap.get(g)!; });
    n.locked = false;
    if (n.type === 'container') n.members = n.members.flatMap((m) => (idMap.has(m) ? [idMap.get(m)!] : [])); // only members copied along
    if (n.type === 'connector') {
      for (const k of ['start', 'end'] as const) {
        const end = n[k];
        end.x += dx; end.y += dy;
        if (end.elementId) end.elementId = idMap.get(end.elementId) ?? (getElement(doc, end.elementId) ? end.elementId : null);
      }
      n.bends = n.bends.map((b) => ({ x: b.x + dx, y: b.y + dy }));
      // copies never carry playlist numbers (a duplicated page keeps them); each gets a new reference
      delete n.ref;
      if (!keepPlayOrder) delete n.seq;
      if (n.anim?.window) n.anim = withoutPlaySlot(n.anim);
    } else { n.x += dx; n.y += dy; }
    return n;
  });
}

export function copySelection() {
  const doc = D().doc;
  const ids = new Set(withMembers(doc, selected())); // a container is copied with its contents
  const els = doc.elements.filter((e) => ids.has(e.id));
  if (!els.length) return false;
  const assets = Object.fromEntries(els.filter((e) => e.type === 'image').map((e) => [(e as { assetId: string }).assetId, doc.assets[(e as { assetId: string }).assetId]]));
  const icons = Object.fromEntries(els.flatMap((e) => (e.type === 'icon' && doc.icons[e.iconId] ? [[e.iconId, doc.icons[e.iconId]]] : [])));
  internalClip = JSON.stringify({ type: CLIP_MIME, elements: els, assets, icons });
  internalClipShared = false;
  navigator.clipboard?.writeText(internalClip).then(() => { internalClipShared = true; }, () => undefined);
  return true;
}

export function cutSelection() { if (copySelection()) deleteSelection(); }

export async function paste(text?: string) {
  let raw = text ?? internalClip;
  if (!text) {
    try { const t = await navigator.clipboard?.readText(); if (t && t.includes(CLIP_MIME)) raw = t; else if (t && (!internalClip || internalClipShared)) return pastePlainText(t); } catch { /* permission denied: use internal */ }
  }
  if (!raw) return;
  let data: { type?: string; elements?: unknown[]; assets?: Record<string, unknown>; icons?: Record<string, unknown> };
  try { data = JSON.parse(raw); } catch { return pastePlainText(raw); }
  if (data.type !== CLIP_MIME || !Array.isArray(data.elements)) return pastePlainText(raw);
  // run through the same sanitiser as files
  const { doc: parsed } = parseDocument({ format: 'flowsketch', schemaVersion: SCHEMA_VERSION, elements: data.elements, assets: data.assets ?? {}, icons: data.icons ?? {} });
  const doc = D().doc;
  const clones = cloneElements(doc, parsed.elements, 24, 24);
  const top = topLevel(clones);
  D().commit((d) => updateMembership({ ...d, assets: { ...d.assets, ...parsed.assets }, icons: { ...parsed.icons, ...d.icons }, elements: [...d.elements, ...clones] }, top));
  U().setTool('select');
  U().select(top);
}

function pastePlainText(t: string) {
  if (looksLikeMermaid(t) && importMermaid(t)) return; // flowchart text becomes a diagram
  const c = screenToWorld(stage.w / 2, stage.h / 2);
  const ts = U().toolStyle('text');
  const lay = layoutText(t.slice(0, 2000), ts.textStyle, null);
  const el: DiagramElement = { id: uid(), type: 'text', x: c.x - lay.width / 2, y: c.y, w: lay.width + 8, h: lay.height + 4, rotation: 0, locked: false, groupIds: [], seed: newSeed(), style: { ...ts.style }, text: t.slice(0, 2000), textStyle: { ...ts.textStyle, padding: 2 } };
  D().commit((d) => ({ ...d, elements: [...d.elements, el] }));
  U().select([el.id]);
}

export function duplicateSelection() {
  const doc = D().doc;
  const ids = new Set(withMembers(doc, selected()));
  const els = doc.elements.filter((e) => ids.has(e.id));
  if (!els.length) return;
  const clones = cloneElements(doc, els, 20, 20);
  const top = topLevel(clones);
  D().commit((d) => updateMembership({ ...d, elements: [...d.elements, ...clones] }, top));
  U().select(top);
}

/** The elements of a set that are not inside a container of the same set (what to select after a paste). */
function topLevel(els: DiagramElement[]): string[] {
  const inside = new Set(els.flatMap((e) => (e.type === 'container' ? e.members : [])));
  return els.filter((e) => !inside.has(e.id)).map((e) => e.id);
}

// ---- style --------------------------------------------------------------------
export function styleOf(e: DiagramElement): ToolStyle {
  const s: ToolStyle = { style: { ...e.style }, textStyle: { ...e.textStyle } };
  if (e.type === 'connector') { s.routing = e.routing; s.curvature = e.curvature; s.elbowRadius = e.elbowRadius ?? 0; s.headSize = e.headSize ?? 1; s.startHead = e.startHead; s.endHead = e.endHead; if (e.anim) s.connectorAnim = withoutPlaySlot(e.anim); }
  else if (e.anim) s.shapeAnim = { ...e.anim };
  return s;
}

export function copyStyle() {
  const e = getElement(D().doc, U().selection[0]);
  if (e) { U().setCopiedStyle(styleOf(e)); U().toast('Style copied'); }
}

export function applyStyle(ids: string[], s: ToolStyle) {
  D().commit((d) => mapElements(d, ids, (e) => {
    if (e.locked) return e;
    if (e.type === 'connector') return { ...e, style: { ...s.style, fillStyle: 'none' }, textStyle: { ...s.textStyle }, ...(s.routing ? { routing: s.routing } : {}), ...(s.curvature !== undefined ? { curvature: s.curvature } : {}), ...(s.elbowRadius !== undefined ? { elbowRadius: s.elbowRadius } : {}), ...(s.headSize !== undefined ? { headSize: s.headSize } : {}), ...(s.endHead ? { endHead: s.endHead, startHead: s.startHead ?? 'none' } : {}), ...(s.connectorAnim ? { anim: withoutPlaySlot(s.connectorAnim) } : {}) }; // each arrow keeps its own place in the play order
    return { ...e, style: { ...s.style }, textStyle: { ...s.textStyle, ...(e.type === 'text' ? { padding: e.textStyle.padding } : {}) }, ...(s.shapeAnim ? { anim: { ...s.shapeAnim } } : {}) } as DiagramElement;
  }));
}

export function pasteStyle() {
  const s = U().copiedStyle;
  if (!s) { U().toast('Copy a style first (Edit ▸ Copy style)'); return; }
  applyStyle(U().selection, s);
}

/** Make the selected object's look the default for its tool. */
/** The remembered-style key of the tool that draws this kind of element. */
export function toolKeyFor(e: DiagramElement): string | null {
  return e.type === 'icon' ? 'icon' : e.type === 'container' ? 'container' : e.type === 'shape' ? styleKey('shape', e.shape) : e.type === 'connector' ? (e.endHead === 'none' && e.startHead === 'none' ? 'line' : 'arrow') : e.type === 'freehand' ? (e.highlighter ? 'highlighter' : 'freehand') : e.type === 'text' ? 'text' : null;
}

/** Copy style changes made on selected objects into their tools' defaults (Excalidraw-like "current item style"). */
export function rememberSelectionStyle(ids: string[]) {
  if (!U().prefs.selectionUpdatesDefaults) return;
  const doc = D().doc;
  const done = new Set<string>();
  for (const id of ids) {
    const e = getElement(doc, id);
    const key = e && toolKeyFor(e);
    if (!e || !key || done.has(key)) continue;
    done.add(key);
    const cur = U().toolStyle(key);
    U().setToolStyle(key, { ...cur, style: { ...e.style }, textStyle: { ...e.textStyle, ...(e.type === 'connector' ? {} : { padding: cur.textStyle.padding }) } });
  }
}

export function applySelectionStyleToDefaults() {
  const e = getElement(D().doc, U().selection[0]);
  if (!e) return;
  const key = toolKeyFor(e);
  if (!key) return;
  U().setToolStyle(key, styleOf(e));
  U().toast(`Saved as the default style for new ${toolName(key)} drawings`, 'success');
}

/** "shape:roundRect" → "rounded rectangle", "arrow" → "arrow" */
export const toolName = (key: string) => (key.startsWith('shape:') ? (SHAPE_LABELS[key.slice(6) as ShapeKind] ?? key.slice(6)).toLowerCase() : key.startsWith('seq:') ? `sequence ${key.slice(4)}` : key);

/** Forget a tool's remembered style, so new drawings use the original style again. */
export function resetToolStyle(key: string) {
  const { [key]: _gone, ...rest } = U().prefs.toolStyles;
  U().updatePrefs({ toolStyles: rest });
  U().toast(`New ${toolName(key)} drawings use the original style again`, 'success');
}

/** Reset the default style of the tool that draws the selected object. */
export function resetSelectionToolStyle() {
  const e = getElement(D().doc, U().selection[0]);
  const key = e && toolKeyFor(e);
  if (key) resetToolStyle(key);
}

/** Forget every tool's remembered style (objects already drawn don't change). */
export async function resetAllToolStyles() {
  if (!(await U().ask('Reset the default style of every tool to the original? Objects you already drew keep their style.', 'Reset all'))) return;
  U().updatePrefs({ toolStyles: {}, sharedStyle: null });
  U().toast('All tools use their original styles again', 'success');
}

// ---- arrange ------------------------------------------------------------------
export function groupSelection() {
  const ids = selected();
  if (ids.size < 2) return;
  const g = uid('grp');
  D().commit((d) => mapElements(d, ids, (e) => ({ ...e, groupIds: [...e.groupIds, g] })));
}
export function ungroupSelection() {
  const ids = selected();
  D().commit((d) => mapElements(d, ids, (e) => (e.groupIds.length ? { ...e, groupIds: e.groupIds.slice(0, -1) } : e)));
}
export function toggleLock() {
  const ids = selected();
  const doc = D().doc;
  const anyUnlocked = doc.elements.some((e) => ids.has(e.id) && !e.locked);
  D().commit((d) => mapElements(d, ids, (e) => ({ ...e, locked: anyUnlocked })));
}
export function unlockAll() { D().commit((d) => ({ ...d, elements: d.elements.map((e) => (e.locked ? { ...e, locked: false } : e)) })); }

export function reorder(kind: 'front' | 'back' | 'forward' | 'backward') {
  const ids = selected();
  if (!ids.size) return;
  D().commit((d) => {
    const els = [...d.elements];
    if (kind === 'front') return { ...d, elements: [...els.filter((e) => !ids.has(e.id)), ...els.filter((e) => ids.has(e.id))] };
    if (kind === 'back') return { ...d, elements: [...els.filter((e) => ids.has(e.id)), ...els.filter((e) => !ids.has(e.id))] };
    if (kind === 'forward') {
      for (let i = els.length - 2; i >= 0; i--) if (ids.has(els[i].id) && !ids.has(els[i + 1].id)) [els[i], els[i + 1]] = [els[i + 1], els[i]];
    } else {
      for (let i = 1; i < els.length; i++) if (ids.has(els[i].id) && !ids.has(els[i - 1].id)) [els[i], els[i - 1]] = [els[i - 1], els[i]];
    }
    return { ...d, elements: els };
  });
}

const boxesSel = () => D().doc.elements.filter((e): e is BoxElement => selected().has(e.id) && e.type !== 'connector' && !e.locked);

export function align(kind: AlignKind) {
  const els = boxesSel();
  if (els.length < 2) return;
  D().commit((d) => alignBoxes(d, els.map((e) => e.id), kind));
}

export type { MatchSizeMode } from '../layout/arrange';
export { matchSizes } from '../layout/arrange';

/** Match size: the selection takes the size of the first selected shape (the reference). One undo step. */
export function matchSize(mode: MatchSizeMode) {
  const doc = D().doc;
  const sel = U().selection.map((id) => getElement(doc, id)).filter((e): e is DiagramElement => !!e && e.type !== 'connector');
  const ref = sel[0];
  const rest = sel.slice(1).filter(canMatchSize);
  if (!ref || !rest.length) { U().toast('Select the shape to match first, then the shapes to resize'); return; }
  D().commit((d) => matchSizes(d, ref.id, rest.map((e) => e.id), mode, U().prefs.matchSizeKeepsProportions));
}

/**
 * AI edits: apply checked edit operations (from the Change this page dialog) to the current page as one undo step,
 * select what was added or changed, and say how it went. Returns how many were applied.
 */
export function applyAiEdits(view: PageView, ops: EditOp[]): number {
  if (!ops.length) return 0;
  const u = U();
  const r = applyEdits(D().doc, view, ops, {
    shape: (k) => u.toolStyle(styleKey('shape', k)), arrow: u.toolStyle('arrow'), container: u.toolStyle('container'), fit: fitShapeToText,
  });
  const done = ops.length - r.skipped;
  if (!done) { u.toast('None of those changes could be made (the items may have changed or be locked)', 'error'); return 0; }
  D().commit(() => r.doc);
  u.setTool('select');
  u.select(r.touched);
  u.toast(`Made ${done} change${done === 1 ? '' : 's'}${r.skipped ? ` (${r.skipped} skipped: items locked or gone)` : ''}`, 'success');
  return done;
}

/**
 * Text to diagram: read a Mermaid flowchart and add it, laid out (in `dir`, else the text's own direction) and
 * centred in the view, as one undo step. Returns false if nothing could be read.
 */
export function importMermaid(text: string, dir?: LayoutDir): boolean {
  rememberMermaid(text); // offered again next time Diagram from text opens
  if (isSequence(text)) return importSequence(text);
  const g = parseMermaid(text.slice(0, 200_000));
  if (!g.nodes.length) { U().toast('No flowchart found in that text', 'error'); return false; }
  const u = U();
  const r = buildMermaid(D().doc, g, {
    shape: (k) => u.toolStyle(styleKey('shape', k)), arrow: u.toolStyle('arrow'), line: u.toolStyle('line'),
    container: u.toolStyle('container'), fit: fitShapeToText,
  }, dir ?? g.dir, screenToWorld(stage.w / 2, stage.h / 2));
  // arrows whose labels start with step numbers ("1.", "2.", "4a."…) play in that order; the numbers move into the play order
  const before = D().doc;
  D().commit(() => seq.orderFromPrefixes(before, r.doc));
  u.setTool('select');
  u.select(r.ids);
  // a diagram bigger than the view: zoom out (never in) so all of it shows
  const b = selectionBounds(D().doc, r.ids);
  if (b && (b.w * u.view.zoom > stage.w - 380 || b.h * u.view.zoom > stage.h - 160)) fitRect(b, 60, u.view.zoom);
  const what = `Added ${r.shapes} shape${r.shapes === 1 ? '' : 's'} and ${r.arrows} arrow${r.arrows === 1 ? '' : 's'}`;
  u.toast(g.warnings.length ? `${what}. Skipped: ${g.warnings.slice(0, 2).join('; ')}${g.warnings.length > 2 ? ' …' : ''}` : what);
  return true;
}

/** A Mermaid sequence diagram: participants with lifelines, messages, notes and block frames. One undo step. */
function importSequence(text: string): boolean {
  const g = parseSequence(text.slice(0, 200_000));
  if (!g.participants.length) { U().toast('No participants found in that sequence diagram', 'error'); return false; }
  const u = U();
  const r = buildSequence(D().doc, g, {
    shape: (k) => u.toolStyle(styleKey('shape', k)), arrow: u.toolStyle('arrow'), line: u.toolStyle('line'),
    container: u.toolStyle('container'), bar: u.toolStyle('seq:bar'), fit: fitShapeToText,
  }, screenToWorld(stage.w / 2, stage.h / 2));
  // its messages play one after another, in order
  const ordered = seq.setPlayOrder(r.doc, r.messageIds, true); // a sequence's messages play in the order the text gives them
  D().commit(() => fitLoopToPlay(ordered.doc));
  u.setTool('select');
  u.select(r.ids);
  const b = selectionBounds(D().doc, r.ids);
  if (b && (b.w * u.view.zoom > stage.w - 380 || b.h * u.view.zoom > stage.h - 160)) fitRect(b, 60, u.view.zoom);
  const what = `Added ${r.participants} participant${r.participants === 1 ? '' : 's'} and ${r.messages} message${r.messages === 1 ? '' : 's'}`;
  u.toast(g.warnings.length ? `${what}. Skipped: ${g.warnings.slice(0, 2).join('; ')}${g.warnings.length > 2 ? ' …' : ''}` : what);
  return true;
}

const fitLoopToPlay = seq.fitLoopToPlay;

/**
 * Animation ▸ Play messages in order: the selected arrows (or every sequence-diagram message on the page) light up
 * one after another, top to bottom. The loop gets longer if needed. One undo step.
 */
export function playMessagesInOrder() {
  const doc = D().doc;
  const picked = U().selection.map((id) => getElement(doc, id)).filter((e): e is ConnectorElement => e?.type === 'connector' && !e.bar);
  const ids = (picked.length ? picked : seq.messagesOf(doc)).map((c) => c.id);
  if (!ids.length) { U().toast('Select some arrows, or add a sequence diagram, first'); return; }
  const before = doc.animation.duration;
  const r = seq.setPlayOrder(doc, ids);
  D().commit(() => fitLoopToPlay(r.doc));
  const after = D().doc.animation.duration;
  U().toast(`${r.steps} arrow${r.steps === 1 ? '' : 's'} now play one after another${after !== before ? ` (loop is now ${after} s)` : ''}`);
}

/** Animation ▸ Play arrows together: undo "in order" for the selected arrows (or all on the page). */
export function playArrowsTogether() {
  const doc = D().doc;
  const sel = U().selection.filter((id) => getElement(doc, id)?.type === 'connector');
  const ids = sel.length ? sel : doc.elements.filter((e) => e.type === 'connector').map((e) => e.id);
  D().commit((d) => seq.clearPlayOrder(d, ids));
}

/** Animation ▸ Set play order: click arrows in turn to number them (numbered badges show the order). Esc / Done ends it. */
export function startPlayOrder() {
  const u = U();
  u.setTool('select');
  u.select([]);
  u.setPlayOrderMode(true);
}

export function endPlayOrder() {
  U().setPlayOrderMode(false);
}

/** In "Set play order": an arrow becomes the next step (Shift: the same step as the last one), or leaves the order. */
export function playOrderClick(id: string, together: boolean) {
  const doc = D().doc;
  const c = getElement(doc, id);
  if (!c || c.type !== 'connector' || c.bar || c.locked) return;
  const r = seq.togglePlay(doc, id, together);
  if (r.error) { U().toast(r.error, 'error'); return; }
  D().commit(() => fitLoopToPlay(r.doc));
}

/** Animation ▸ Check animation: the page's playlist and arrow animation, with fixes. */
export function openAnimCheck() {
  U().openDialog('animCheck');
}

/** Fix one problem the check lists. One undo step. */
export function fixAnimationProblem(issue: AnimIssue) {
  D().commit((d) => audit.fixAnimation(d, issue.rule, issue.ids));
  U().toast(issue.fix ? `Done: ${issue.fix.toLowerCase()}` : 'Done', 'success');
}

/** Fix every problem that has a one-click fix, on this page. One undo step. */
export function fixAllAnimationProblems() {
  let fixed = 0, left = 0;
  D().commit((d) => { const r = audit.fixAllAnimation(d); fixed = r.fixed; left = r.left; return r.doc; });
  U().toast(left ? `Fixed what could be fixed; ${left} problem${left === 1 ? '' : 's'} left to check by hand` : fixed ? 'Fixed' : 'Nothing to fix', left ? 'info' : 'success');
}

/** The selected arrows go into the play order, or out of it (its numbers are kept). One undo step. */
export function setInOrderSelection(on: boolean) {
  const ids = U().selection.filter((id) => getElement(D().doc, id)?.type === 'connector');
  if (!ids.length) return;
  D().commit((d) => seq.setInOrder(d, ids, on));
}

/**
 * The Inspector's step field for an arrow: its request ("F") or its response ("B") step, typed as a number such as 4 or
 * 8.1 (empty: out of the order). Returns false, with a message, when the step can't be set. One undo step.
 */
export function setArrowStep(id: string, leg: 'f' | 'b', text: string): boolean {
  const r = seq.setStep(D().doc, id, leg, text);
  if (r.error) { U().toast(r.error, 'error'); return false; }
  D().commit(() => r.doc);
  return true;
}

/** The F/B boxes are drawn only at or above this zoom (they would crowd each other when zoomed out). */
export const SEQ_BOX_MIN_ZOOM = 0.6;
/** Turning the boxes on zooms to at least this, centred on the selection (or the page when nothing is selected). */
const SEQ_BOX_OPEN_ZOOM = 0.8;

/**
 * Animation ▸ Show play order on arrows: the F and B boxes on the canvas (a view aid: nothing is saved). Turning them on
 * zooms in so they show, centred on the selection, or on the page's content when nothing is selected.
 */
export function toggleSequenceBoxes() {
  const on = !U().seqBoxes;
  U().setSeqBoxes(on);
  if (!on) return;
  const doc = D().doc, sel = U().selection;
  const b = (sel.length && selectionBounds(doc, sel)) || contentBounds(doc);
  if (!b || !stage.w || !stage.h) return;
  const z = Math.max(U().view.zoom, SEQ_BOX_OPEN_ZOOM);
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  U().setView({ zoom: z, x: cx - stage.w / (2 * z), y: cy - stage.h / (2 * z) });
}

/** Give a round trip its response step (the first step after the request that nothing uses). One undo step. */
export function addResponseStep(id: string) {
  const r = seq.addResponse(D().doc, id);
  if (r.error) { U().toast(r.error, 'error'); return; }
  D().commit(() => r.doc);
}

/** In "Set play order": start again, with every arrow animating all the time. */
export function clearAllPlayOrder() {
  D().commit((d) => seq.writeKeys(d, new Map(), { reset: true }));
}

/**
 * Arrange ▸ Route arrows around shapes: the selected arrows (or every arrow on the page) become elbow arrows with
 * waypoints that keep clear of every shape, and arrows sharing a side of a shape spread along it. One undo step.
 */
export function routeArrows() {
  void whileBusy(() => {
    const doc = D().doc;
    const sel = U().selection.filter((id) => getElement(doc, id)?.type === 'connector');
    const ids = sel.length ? sel : doc.elements.filter((e) => e.type === 'connector').map((e) => e.id);
    const r = routeArrowsAround(doc, ids);
    if (!r.routed) { U().toast('No arrows between two shapes to route', 'error'); return; }
    D().commit(() => placeLabels(r.doc, ids).doc); // labels move to clear spots beside their new routes
    const skipped = ids.length - r.routed;
    U().toast(`Routed ${r.routed} arrow${r.routed === 1 ? '' : 's'} around shapes${skipped ? ` (${skipped} left as they were: not between two shapes, locked or no way through)` : ''}. Reset route on an arrow undoes its route.`);
  });
}

/** Arrange ▸ Spread out: push everything apart by 25 % (crowded pages), re-route the elbow arrows and tidy the labels. One undo step. */
export function spreadOutPage(factor = 1.25) {
  void whileBusy(() => {
    const doc = D().doc;
    if (!doc.elements.some((e) => e.type !== 'connector')) return;
    let d = spreadOut(doc, factor);
    const elbows = d.elements.filter((e) => e.type === 'connector' && e.routing === 'elbow' && !e.locked).map((e) => e.id);
    if (elbows.length) d = routeArrowsAround(d, elbows).doc;
    d = placeLabels(d, []).doc;
    D().commit(() => d);
    U().toast('Spread out: everything has 25 % more room. Undo takes it back.', 'success');
  });
}

/** Arrange ▸ Tidy arrow labels: move the labels of the selected arrows (or all) beside their arrows, clear of shapes, other labels and lines. */
export function tidyLabels() {
  void whileBusy(() => {
    const doc = D().doc;
    const sel = U().selection.filter((id) => getElement(doc, id)?.type === 'connector');
    const r = placeLabels(doc, sel);
    if (!r.moved) { U().toast('The arrow labels are already clear'); return; }
    D().commit(() => r.doc);
    U().toast(`Moved ${r.moved} arrow label${r.moved === 1 ? '' : 's'} to clearer spots`, 'success');
  });
}

/** Arrange ▸ Clean up layout: the whole page, without re-laying it out. Overlapping shapes move apart, arrows that run through shapes are routed around them, and arrow labels are tidied. One undo step. */
export function cleanUpLayout() {
  void whileBusy(() => {
    const doc = D().doc;
    const r = cleanUp(doc);
    if (r.doc === doc) { U().toast('The layout is already clean'); return; }
    D().commit(() => r.doc);
    const parts: string[] = [];
    if (r.separated) parts.push(`moved ${r.separated} shape${r.separated === 1 ? '' : 's'} apart`);
    if (r.routed) parts.push(`routed ${r.routed} arrow${r.routed === 1 ? '' : 's'} around shapes`);
    if (r.labelsMoved) parts.push(`moved ${r.labelsMoved} label${r.labelsMoved === 1 ? '' : 's'}`);
    U().toast(`Cleaned up the layout: ${parts.join(', ')}. Undo takes it back.`, 'success');
  });
}

/** Auto-layout the selection (2+ items), or the whole diagram: in one direction, or folded to fit a page shape. One undo step. */
export function autoLayout(dir: LayoutDir | FitTarget) {
  void whileBusy(() => {
    const doc = D().doc;
    const sel = U().selection.filter((id) => getElement(doc, id)?.type !== 'connector');
    const ids = sel.length >= 2 ? withMembers(doc, sel) : undefined;
    const next = layoutDoc(doc, dir, ids);
    if (next === doc) { U().toast('Nothing to lay out: add some shapes first'); return; }
    D().commit(() => next);
  });
}

export function distribute(axis: 'h' | 'v') {
  const els = boxesSel();
  if (els.length < 3) return;
  D().commit((d) => distributeBoxes(d, els.map((e) => e.id), axis));
}

export function flip(axis: 'h' | 'v') {
  D().commit((d) => mapElements(d, selected(), (e) => {
    if (e.locked) return e;
    if (e.type === 'shape') return axis === 'h' ? { ...e, flipX: !e.flipX } : { ...e, flipY: !e.flipY };
    if (e.type === 'freehand') return { ...e, points: e.points.map(([x, y]) => (axis === 'h' ? [1 - x, y] : [x, 1 - y]) as [number, number]) };
    return e;
  }));
}

export function nudge(dx: number, dy: number) {
  const top = [...selected()];
  if (!top.length) return;
  D().commit((d) => updateMembership(moveElements(d, new Set(withMembers(d, top)), dx, dy), top), 'nudge');
}

// ---- containers ----------------------------------------------------------------------
/** Wrap the selection in a container and start editing its title. */
export function addContainer() {
  const doc = D().doc;
  const ids = U().selection.filter((id) => !getElement(doc, id)?.locked);
  if (!ids.length) { U().toast('Select the shapes to put in a container first'); return; }
  // Cmd (Ctrl on Windows/Linux) held while choosing Add container: the next fill colour, remembered
  const ts = cycleKeyHeld() ? cycleFill(U().toolStyle('container')) : U().toolStyle('container');
  const r = wrapInContainer(doc, ids, ts);
  if (!r) return;
  if (cycleKeyHeld()) { U().setToolStyle('container', ts); U().toast(`Fill: ${colorLabel(ts.style.fill)}`); }
  D().commit(() => r.doc);
  U().setTool('select');
  U().select([r.id]);
  U().setEditing(r.id); // type the title straight away
}

/**
 * Quick-connect from the selected shape: add a connected copy of it on `side` (Cmd/Ctrl+Arrow, or a click on a
 * quick-connect handle) and select the copy, so typing (Enter) labels it. One undo step.
 */
export function quickConnect(side: Side, srcId?: string, kind?: ShapeKind) {
  const u = U();
  const id = srcId ?? (u.selection.length === 1 ? u.selection[0] : undefined);
  const doc = D().doc;
  if (!id || !canQuickConnect(getElement(doc, id))) return;
  const make = kind ? { kind, tool: u.toolStyle(styleKey('shape', kind)) } : null;
  const r = addConnectedCopy(doc, id, u.toolStyle('arrow'), { side, make });
  if (kind) u.updatePrefs({ recentQuickShapes: [kind, ...u.prefs.recentQuickShapes.filter((k) => k !== kind && SHAPE_KINDS.includes(k))].slice(0, 4) });
  if (!r) return;
  D().commit(() => r.doc);
  u.setTool('select');
  u.select([r.id]);
  revealElement(r.id);
}

/** Pan (without zooming) just enough to bring an element on screen. */
export function revealElement(id: string) {
  const el = getElement(D().doc, id);
  if (!el || el.type === 'connector') return;
  revealBox(el.x, el.y, el.w, el.h);
}

/** Pan so the point (document coordinates) is in the middle of the stage, at the current zoom. */
export function centerOn(p: Point) {
  const z = U().view.zoom;
  U().setView({ x: p.x - stage.w / (2 * z), y: p.y - stage.h / (2 * z) });
}

/** Pan so the box (document coordinates) is in view, with a margin. Used for elements and for arrows' midpoints. */
export function revealBox(bx: number, by: number, bw: number, bh: number) {
  const v = U().view, m = 40 / v.zoom;
  const vw = stage.w / v.zoom, vh = stage.h / v.zoom;
  let x = v.x, y = v.y;
  if (bx - m < x) x = bx - m; else if (bx + bw + m > x + vw) x = bx + bw + m - vw;
  if (by - m < y) y = by - m; else if (by + bh + m > y + vh) y = by + bh + m - vh;
  if (x !== v.x || y !== v.y) U().setView({ x, y });
}

/** Remove the selected containers, keeping what was inside them. */
export function removeSelectedContainers() {
  const cs = U().selection.filter((id) => isContainer(getElement(D().doc, id)));
  if (!cs.length) return;
  const members = cs.flatMap((id) => (getElement(D().doc, id) as ContainerElement).members);
  D().commit((d) => cs.reduce((acc, id) => removeContainer(acc, id), d));
  U().select(members);
}

/** Right-click: put the selected element into a container it touches or lies in (see containerChoices). One undo step. */
export function addSelectedToContainer(containerId: string) {
  const id = U().selection[0];
  if (!id || U().selection.length !== 1) return;
  const doc = D().doc;
  const next = addToContainer(doc, id, containerId);
  if (next === doc) return;
  D().commit((d) => addToContainer(d, id, containerId));
  U().toast(`Added to ${itemName(next, getElement(next, containerId))}`, 'success');
}

/** Right-click: take the selected element out of the container it sits in. One undo step. */
export function removeSelectedFromContainer() {
  const id = U().selection[0];
  if (!id || U().selection.length !== 1) return;
  const doc = D().doc;
  const from = parentOf(doc, id);
  if (!from) return;
  D().commit((d) => removeFromContainer(d, id));
  U().toast(`Removed from ${itemName(doc, from)}`, 'success');
}

/** Resize the selected containers to fit their contents exactly. */
export function fitSelectedContainers() {
  const cs = U().selection.filter((id) => isContainer(getElement(D().doc, id)));
  if (cs.length) D().commit((d) => cs.reduce((acc, id) => fitToContents(acc, id), d));
}

// ---- connectors -------------------------------------------------------------------
/** Reverse arrows: start and end trade places (heads stay at the ends, so each arrow now points the other way). */
export function swapDirection(ids: string[] = U().selection) {
  D().commit((d) => mapElements(d, ids, (e) => (e.type !== 'connector' || e.locked ? e : {
    // same route and label spot, travelled the other way; `|| 0` keeps a flipped 0 from becoming -0
    ...e, start: e.end, end: e.start, bends: [...e.bends].reverse(),
    curvature: -e.curvature || 0, labelPos: 1 - e.labelPos, labelOffset: -e.labelOffset || 0,
  })));
}

// ---- insertion ------------------------------------------------------------------
export function insertShapeAtCenter(kind: ShapeKind) {
  const c = screenToWorld(stage.w / 2, stage.h / 2);
  const ts = U().toolStyle(styleKey('shape', kind));
  const [w, h] = SHAPE_DEFAULT_SIZE[kind] ?? [160, 80];
  const el = makeShape(kind, c.x - w / 2, c.y - h / 2, w, h, ts);
  D().commit((d) => ({ ...d, elements: [...d.elements, el] }));
  U().setTool('select', kind);
  U().select([el.id]);
}

export async function insertImage(file?: File, at?: { x: number; y: number }) {
  const f = file ?? (await pickFile('image/png,image/jpeg,image/gif,image/webp'));
  if (!f) return;
  try {
    placeImageAsset(await fileToAsset(f), at);
  } catch (e) { U().toast((e as Error).message || 'Could not insert the image.', 'error'); }
}

/** Add a raster picture to the document as an image element, at `at` or in the middle of the view. */
function placeImageAsset(asset: Asset, at?: { x: number; y: number }, maxSize = 480) {
  const scale = Math.min(1, maxSize / Math.max(asset.width, asset.height));
  const w = asset.width * scale, h = asset.height * scale;
  const c = at ?? screenToWorld(stage.w / 2, stage.h / 2);
  const ts = U().toolStyle('image');
  const el: DiagramElement = { id: uid(), type: 'image', assetId: asset.id, x: c.x - w / 2, y: c.y - h / 2, w, h, rotation: 0, locked: false, groupIds: [], seed: newSeed(), style: { ...ts.style }, text: '', textStyle: { ...ts.textStyle }, anim: { mode: 'float' } };
  D().commit((d) => ({ ...d, assets: { ...d.assets, [asset.id]: asset }, elements: [...d.elements, el] }));
  U().setTool('select');
  U().select([el.id]);
}

/** Open the right-click menu from the keyboard: at the selection, or in the middle of the canvas. */
export function openContextMenuAtSelection() {
  const r = document.querySelector('[data-testid=stage]')?.getBoundingClientRect();
  if (!r) return;
  const b = selectionBounds(D().doc, U().selection);
  const v = U().view;
  const x = b ? (b.x + b.w / 2 - v.x) * v.zoom : stage.w / 2, y = b ? (b.y + b.h / 2 - v.y) * v.zoom : stage.h / 2;
  U().setContextMenu({ x: r.left + Math.max(0, Math.min(stage.w, x)), y: r.top + Math.max(0, Math.min(stage.h, y)) });
}

export const toggleIconPanel = () => U().updatePrefs({ showIconPanel: !U().prefs.showIconPanel });

/** Size of a newly placed icon (world units). */
export const ICON_SIZE = 56;

/** Place an icon from a set or library: at `at` (a drop point) or in the middle of the visible canvas. */
export async function insertIcon(setId: string, name: string, at?: { x: number; y: number }) {
  try {
    const set = await loadIconSet(setId);
    // keep clear of the Icons panel on the left when placing in the middle
    const c = at ?? screenToWorld((stage.w + (U().prefs.showIconPanel ? ICON_PANEL_WIDTH : 0)) / 2, stage.h / 2);
    const picture = set.picture?.(name);
    if (picture) {
      // pictures in your libraries become images; a fresh asset id keeps documents independent of the library
      placeImageAsset({ ...picture, id: uid('asset') }, c, 160);
    } else {
      const icon = set.icon(name);
      if (!icon) { U().toast(`The icon “${name}” could not be loaded.`, 'error'); return; }
      placeIcon(icon, c);
    }
    U().pushRecentIcon(`${setId}:${name}`);
  } catch (e) { U().toast((e as Error).message || 'Could not load the icon.', 'error'); }
}

/** SVG files dropped on the canvas become icons in this diagram (converted to plain shapes; not added to a library). */
export async function dropSvgIcons(files: File[], at: { x: number; y: number }) {
  const failed: string[] = [];
  let placed = 0;
  for (const f of files) {
    try {
      const name = slugName(f.name);
      placeIcon(svgToIcon(await f.text(), { id: `file:${name}-${uid('')}`, name, set: 'Imported SVG', license: '' }), { x: at.x + placed * (ICON_SIZE + 24), y: at.y });
      placed++;
    } catch (e) { failed.push(`${f.name}: ${(e as Error).message}`); }
  }
  if (failed.length) U().toast(failed.length === 1 ? failed[0] : `${failed.length} SVG files could not be used as icons.`, 'error');
}

/** A .flowsketchlib (or other icon files) dropped on the canvas: add as a new library and show it. */
export async function importIconLibraryFiles(files: File[]) {
  const r = await importFiles(files);
  if (!r.items.length) { U().toast(r.skipped[0] ? `No icons added: ${r.skipped[0]}` : 'No icons found in those files.', 'error'); return; }
  const lib = await useLibraries.getState().add(r.items, { name: r.libraryName ?? 'My icons', vendor: r.vendor });
  U().updatePrefs({ showIconPanel: true });
  U().toast(`Added ${r.items.length.toLocaleString()} icons to the library “${lib.name}”.`, 'success');
}

/** Add an icon (already converted and validated) to the document, centred on `c`. */
export function placeIcon(icon: IconAsset, c: { x: number; y: number }) {
  const el = makeIcon(icon.id, c.x - ICON_SIZE / 2, c.y - ICON_SIZE / 2, ICON_SIZE, U().toolStyle('icon'));
  D().commit((d) => updateMembership({ ...d, icons: { ...d.icons, [icon.id]: d.icons[icon.id] ?? icon }, elements: [...d.elements, el] }, [el.id]));
  U().setTool('select');
  U().select([el.id]);
}

/** A text box keeps the width it was given and grows or shrinks in height to fit its wrapped text. */
export function fitTextHeight(e: DiagramElement): DiagramElement {
  if (e.type !== 'text') return e;
  const pad = e.textStyle.padding;
  const lay = layoutText(e.text || ' ', e.textStyle, Math.max(8, e.w - pad * 2) + 1);
  return { ...e, h: Math.ceil(lay.height + pad * 2) };
}

/** Grow a shape so its label fits (auto expansion). */
export function fitShapeToText(e: DiagramElement): DiagramElement {
  if (e.type === 'text') {
    const lay = layoutText(e.text || ' ', e.textStyle, null);
    return { ...e, w: Math.max(10, lay.width + e.textStyle.padding * 2 + 4), h: lay.height + e.textStyle.padding * 2 };
  }
  if (e.type !== 'shape' || !e.text || LABEL_BELOW.has(e.shape)) return e; // a label underneath never makes the shape grow
  if (COMPARTMENTS.has(e.shape)) {
    // compartments: wide enough for the longest line, tall enough for every section
    const pad = e.textStyle.padding;
    const longest = Math.max(0, ...e.text.split('\n').map((l) => layoutText(l, { ...e.textStyle, bold: true }, null).width));
    const w = Math.max(e.w, Math.ceil(longest + pad * 2 + 2));
    const cs = compartmentLayout({ ...e, w, h: 0 });
    const need = cs.reduce((t, c) => t + c.h, 0);
    return { ...e, w, x: e.x - (w - e.w) / 2, h: Math.max(e.h, Math.ceil(need)) };
  }
  let out: ShapeElement = e;
  const pad = e.textStyle.padding;
  // widen first if a single word can't fit (avoid breaking words mid-way)
  const longest = Math.max(0, ...e.text.split(/\s+/).map((w) => layoutText(w, e.textStyle, null).width));
  let g = geometryFor(out);
  if (longest > g.textBox.w - pad * 2) {
    const wr = e.w / Math.max(1, g.textBox.w);
    const nw = Math.ceil((longest + pad * 2 + 2) * wr);
    out = { ...out, w: nw, x: out.x - (nw - out.w) / 2 };
    g = geometryFor(out);
  }
  const lay = layoutText(e.text, e.textStyle, Math.max(8, g.textBox.w - pad * 2) + 1);
  const need = lay.height + pad * 2;
  if (need <= g.textBox.h + 0.5) return out;
  const ratio = out.h / Math.max(1, g.textBox.h);
  return { ...out, h: Math.ceil(need * ratio) };
}

// ---- animation commands -------------------------------------------------------------
export const SHAPE_PRESETS: Record<string, Partial<ShapeAnim>> = {
  'Calm (barely alive)': { mode: 'combined', intensity: 1 },
  'Gentle float': { mode: 'float', intensity: 2 },
  'Organic wobble': { mode: 'wobble', intensity: 3 },
  'Sketch boil': { mode: 'boil', intensity: 2 },
  'Soft sway': { mode: 'sway', intensity: 3 },
  'Lively': { mode: 'combined', intensity: 5, speed: 0.6 },
  'Still': { mode: 'off' },
};
export const ARROW_PRESETS: Record<string, Partial<ConnectorAnim>> = {
  'Travelling highlight': { mode: 'travel' },
  'Draw on': { mode: 'drawOn' },
  'Marching dashes': { mode: 'dash' },
  'Pulse': { mode: 'pulse' },
  'Static': { mode: 'none' },
};

export function applyAnimToSelection(shape?: Partial<ShapeAnim>, conn?: Partial<ConnectorAnim>) {
  const ids = U().selection;
  if (!ids.length) { U().toast('Select objects first'); return; }
  D().commit((d) => mapElements(d, ids, (e) => {
    if (e.locked) return e;
    if (e.type === 'connector') return conn ? { ...e, anim: { ...e.anim, ...conn } } : e;
    return shape ? { ...e, anim: { ...e.anim, ...shape } } : e;
  }));
}

export function resetAnimSelected() {
  D().commit((d) => mapElements(d, U().selection, (e) => { if (e.locked || !('anim' in e) || !e.anim) return e; const { anim: _a, ...rest } = e; return rest as DiagramElement; }));
}

export function resetDocAnimation() {
  D().commit((d) => ({ ...d, animation: structuredClone(DEFAULT_ANIMATION) }));
}

export function setAnimation(patch: Partial<FlowDocument['animation']>, key = 'anim-settings') {
  D().commit((d) => {
    const next = { ...d, animation: { ...d.animation, ...patch } };
    // camera moves add time to the play order (moving in, between shots and back out), and the arrow speed sets
    // how long each step takes: fit the loop to it
    const retime = (['camera', 'arrowSpeedScale', 'stepPause'] as const).some((k) => k in patch && patch[k] !== d.animation[k]);
    return retime && playSchedule(next).steps.length ? fitLoopToPlay(next) : next;
  }, key);
}

/**
 * Apply a diagram theme (Inspector ▸ Theme, View ▸ Diagram theme): the whole diagram, every page, recoloured as one
 * undo step; every drawing tool's remembered colours follow, so new shapes, arrows and text match.
 */
export function applyTheme(id: string) {
  const t = THEMES.find((x) => x.id === id);
  if (!t) return;
  D().commit((d) => applyThemeToDoc(d, t));
  const u = U();
  const keys = [...SHAPE_KINDS.map((k) => `shape:${k}`), 'arrow', 'line', 'text', 'container', 'pen', 'icon', 'seq:reply', 'seq:bar', 'seq:frame'];
  for (const key of keys) u.setToolStyle(key, themeToolStyle(key, u.toolStyle(key), t));
  u.toast(`Theme: ${t.name} (Undo to go back)`, 'success');
}

/** One-click shape motion levels: the document's default shape motion plus the global strength and speed. */
export const MOTION_LEVELS = {
  still: null,
  calm: { intensityScale: 0.5, speedScale: 0.7 },
  natural: { intensityScale: 1, speedScale: 1 },
  lively: { intensityScale: 1.8, speedScale: 1.4 },
} as const;
export type MotionLevel = keyof typeof MOTION_LEVELS;

/** Which level the document's settings match, or null (set by hand). */
export function motionLevelOf(a: FlowDocument['animation']): MotionLevel | null {
  if (a.shape.mode === 'off') return 'still';
  for (const [k, v] of Object.entries(MOTION_LEVELS)) {
    if (v && Math.abs(a.intensityScale - v.intensityScale) < 0.01 && Math.abs(a.speedScale - v.speedScale) < 0.01) return k as MotionLevel;
  }
  return null;
}

/**
 * Shape motion for the whole diagram in one click: Still turns the default shape motion off; the others turn it on
 * (combined organic motion, unless another style is already chosen) and set the global strength and speed. Shapes
 * with their own motion setting keep it (e.g. sequence-diagram participants stay still). One undo step.
 */
export function setMotionLevel(level: MotionLevel) {
  const a = D().doc.animation;
  const v = MOTION_LEVELS[level];
  if (!v) { setAnimation({ shape: { ...a.shape, mode: 'off' } }, 'motion-level'); return; }
  setAnimation({ shape: { ...a.shape, mode: a.shape.mode === 'off' ? 'combined' : a.shape.mode }, ...v }, 'motion-level');
}

/** Arrow-highlight settings that "all arrows" controls set for every arrow at once. */
export const GLOBAL_ARROW_KEYS = ['highlightWidth', 'highlightColor', 'returnColor', 'segments', 'highlightLength', 'highlightOpacity', 'glow', 'turnPause'] as const;
export type GlobalArrowKey = (typeof GLOBAL_ARROW_KEYS)[number];

/**
 * Set an arrow-highlight setting for every arrow: the document default changes, and that setting is removed from
 * every (unlocked) arrow on every page that had its own value, so all of them follow it; the arrow tools' remembered
 * styles forget it too, so new arrows follow it. Other per-arrow settings (and lifelines' "no animation") stay.
 * One undo step (rapid slider changes coalesce); the play-order loop is refitted when timing changes.
 */
export function setGlobalArrow(patch: Partial<Pick<ConnectorAnim, GlobalArrowKey>>) {
  const keys = Object.keys(patch) as GlobalArrowKey[];
  if (!keys.length) return;
  const strip = (els: DiagramElement[]) => els.map((e) => {
    if (e.type !== 'connector' || e.locked || !e.anim || !keys.some((k) => k in e.anim!)) return e;
    const anim = { ...e.anim };
    for (const k of keys) delete anim[k];
    const { anim: _old, ...rest } = e;
    return (Object.keys(anim).length ? { ...rest, anim } : rest) as ConnectorElement;
  });
  D().commit((d) => {
    const next = { ...d, animation: { ...d.animation, connector: { ...d.animation.connector, ...patch } }, elements: strip(d.elements), pages: d.pages.map((p) => ({ ...p, elements: strip(p.elements) })) };
    return (patch.segments !== undefined || patch.highlightLength !== undefined || patch.turnPause !== undefined) && playSchedule(next).steps.length ? fitLoopToPlay(next) : next;
  }, `global-arrow:${keys.join()}`);
  // new arrows follow too: tool styles stop remembering these settings
  const u = U();
  for (const [key, ts] of Object.entries(u.prefs.toolStyles)) {
    if (!ts.connectorAnim || !keys.some((k) => k in ts.connectorAnim!)) continue;
    const ca = { ...ts.connectorAnim };
    for (const k of keys) delete ca[k];
    u.setToolStyle(key, { ...ts, connectorAnim: ca });
  }
}


// ---- playback --------------------------------------------------------------------
export function togglePlay() {
  const u = U();
  const doc = D().doc;
  if (!u.playing && !doc.animation.loop && u.time >= doc.animation.duration - 1e-3) u.setTime(0);
  u.setPlaying(!u.playing);
}
export const restart = () => { U().setTime(0); U().setPlaying(true); };
export const stop = () => { U().setPlaying(false); U().setTime(0); };

// ---- documents ----------------------------------------------------------------------
export async function confirmDiscard(): Promise<boolean> {
  if (!D().dirty || !D().doc.elements.length) return true;
  return U().ask('This diagram has changes that are not saved to a file (it is autosaved in this browser and stays in Recent documents). Replace it?', 'Replace');
}

/**
 * File ▸ Close: with changes not saved to a file, ask Save / Don't save / Cancel (Save that is cancelled or fails
 * keeps the diagram open); then start a blank diagram. Returns whether it closed.
 */
export async function closeDiagram(): Promise<boolean> {
  const d = D();
  const hasContent = pages.allPages(d.doc).some((p) => p.elements.length);
  if (d.dirty && hasContent) {
    const title = d.doc.title || 'Untitled diagram';
    const answer = await U().choose(`Do you want to save the changes to “${title}” before closing it?`, 'Save', "Don't save", 'Close diagram');
    if (answer === 'cancel') return false;
    if (answer === 'ok' && !(await save())) return false;
  }
  blankDiagram();
  return true;
}

export async function newDiagram() {
  if (!(await confirmDiscard())) return;
  blankDiagram();
}

/** Replace the diagram with a blank one (no welcome card), forgetting the file it came from. */
function blankDiagram() {
  resetFileHandle();
  D().load(newDocument());
  useUI.setState({ welcomeDismissed: true }); // the user asked for a blank canvas
  U().select([]);
  U().setTime(0);
  fitRect(null);
}

export function loadDocument(doc: FlowDocument, fileName: string | null = null, dirty = false) {
  void restoreFileFor(doc.id, doc.title); // Save writes back to the file this diagram last came from or went to, if known
  D().load(doc, { fileName, dirty });
  U().select([]);
  U().setTime(0);
  requestAnimationFrame(() => zoomToFit());
}

export async function openFile() {
  if (!(await confirmDiscard())) return;
  try {
    const r = await openDocumentFile();
    if (!r) return;
    loadDocument(r.doc, r.name, r.format !== 'flowsketch');
    openedToast(r);
  } catch (e) {
    U().toast(e instanceof DocumentError ? e.message : 'Could not open that file.', 'error', { label: 'Try again', run: () => void openFile() });
  }
}

/** Save (or Save as). Returns true when the diagram was written to a file (false if cancelled or it failed). */
export async function save(saveAs = false): Promise<boolean> {
  try {
    const name = await saveDocumentFile(D().doc, saveAs);
    if (name) { D().markSaved(name); U().toast(`Saved ${name}`, 'success'); return true; }
  } catch (e) { U().toast(`Save failed: ${(e as Error).message}`, 'error'); }
  return false;
}

export function renameDocument(title?: string) {
  if (title === undefined) { (document.querySelector('.doc-title') as HTMLInputElement | null)?.select(); return; }
  const t = title;
  if (t && t.trim()) D().commit((d) => ({ ...d, title: t.trim().slice(0, 200) }), 'title');
}

export function duplicateDocument() {
  const src = D().doc;
  const { doc } = parseDocument(serializeDocument(src));
  const copy = { ...doc, id: uid('doc'), title: `${src.title} (copy)`, createdAt: new Date().toISOString() };
  resetFileHandle();
  D().load(copy, { dirty: true });
  U().toast('Duplicated into a new document');
}

// ---- pages (tabs) ----------------------------------------------------------------------------------------------

/** Each page remembers where you were looking (this session only). */
const pageViews = new Map<string, { x: number; y: number; zoom: number }>();

/** Run a page change: remember this page's view, apply `change` (undoable or not), restore or fit the new page's view. */
function changePage(change: (d: FlowDocument) => FlowDocument, undoable: boolean) {
  const u = U();
  const before = D().doc;
  pageViews.set(before.activePage, { ...u.view });
  if (undoable) D().commit(change); else D().replace(change);
  const after = D().doc;
  if (after.activePage === before.activePage) return;
  u.setEditing(null);
  u.select([]);
  const v = pageViews.get(after.activePage);
  if (v) u.setView(v);
  else if (after.elements.length) zoomToFit();
  else u.setView({ x: -stage.w / 2 + 300, y: -stage.h / 2 + 200, zoom: 1 });
}

export const goToPage = (id: string) => changePage((d) => pages.switchPage(d, id), false);
export const nextPage = (by: 1 | -1) => {
  const d = D().doc, i = d.pages.findIndex((p) => p.id === d.activePage);
  const p = d.pages[(i + by + d.pages.length) % d.pages.length];
  if (p) goToPage(p.id);
};
export function newPage() {
  if (D().doc.pages.length >= MAX_PAGES) { U().toast(`A document can have up to ${MAX_PAGES} pages`); return; }
  changePage((d) => pages.addPage(d), true);
}
export function duplicatePage(id = D().doc.activePage) {
  if (D().doc.pages.length >= MAX_PAGES) { U().toast(`A document can have up to ${MAX_PAGES} pages`); return; }
  changePage((d) => pages.duplicatePage(d, id, (els) => cloneElements(d, els, 0, 0, true)), true);
}
export async function deletePage(id = D().doc.activePage) {
  const d = D().doc;
  const p = pages.allPages(d).find((x) => x.id === id);
  if (!p || d.pages.length <= 1) return;
  if (p.elements.length && !(await U().ask(`Delete the page "${p.name}" and everything on it?`, 'Delete page'))) return;
  changePage((doc) => pages.deletePage(doc, id), true);
}
export const renamePage = (id: string, name: string) => D().commit((d) => pages.renamePage(d, id, name));
export const movePage = (id: string, by: -1 | 1) => D().commit((d) => pages.movePage(d, id, by));

// ---- interactive player: page links and hover notes ------------------------------------------------------------

/** Clicking these items in the HTML player goes to page `pageId` (null: no link). One undo step. */
export function setLink(ids: string[], pageId: string | null) {
  const want = new Set(ids);
  D().commit((d) => ({
    ...d,
    elements: d.elements.map((e) => {
      if (!want.has(e.id)) return e;
      if (pageId && pageId !== d.activePage && d.pages.some((p) => p.id === pageId)) return { ...e, link: pageId };
      const { link: _l, ...rest } = e;
      void _l;
      return rest as typeof e;
    }),
  }));
}

/** The note the HTML player shows when pointing at these items (empty: none). Typing coalesces into one undo step. */
export function setNote(ids: string[], note: string) {
  const want = new Set(ids);
  const n = cleanNote(note);
  D().commit((d) => ({
    ...d,
    elements: d.elements.map((e) => {
      if (!want.has(e.id)) return e;
      if (n.trim()) return { ...e, note: n };
      const { note: _n, ...rest } = e;
      void _n;
      return rest as typeof e;
    }),
  }), `note:${ids.join()}`);
}

/** View ▸ Line jumps: where arrows cross, the upper one hops over the lower (this diagram). One undo step. */
export function toggleLineJumps() {
  D().commit((d) => ({ ...d, canvas: { ...d.canvas, lineJumps: !d.canvas.lineJumps } }));
}

// ---- find and replace ------------------------------------------------------------------------------------------

/** The matches for the find bar as it is now. */
export function currentMatches() {
  const f = U().find;
  return f ? findMatches(D().doc, f.query, f) : [];
}

/** ⌘F: open the find bar (with the replace row when asked), or focus it if it is open. */
export function openFind(replace = false) {
  const u = U();
  u.setFind(u.find ? { showReplace: u.find.showReplace || replace } : { showReplace: replace, index: -1 });
  requestAnimationFrame(() => (document.querySelector('.find-bar input') as HTMLInputElement | null)?.select());
}
export const closeFind = () => U().setFind(null);

/** Show match k: its page, selected, and scrolled into view. */
export function goToMatch(k: number) {
  const ms = currentMatches();
  if (!ms.length) return;
  const i = ((k % ms.length) + ms.length) % ms.length, m = ms[i];
  U().setFind({ index: i });
  if (m.pageId !== D().doc.activePage) goToPage(m.pageId);
  U().setTool('select');
  U().select([m.id]);
  const b = selectionBounds(D().doc, [m.id]);
  if (b) {
    const v = U().view, vw = stage.w / v.zoom, vh = stage.h / v.zoom, pad = 80 / v.zoom;
    if (b.x < v.x + pad || b.y < v.y + pad || b.x + b.w > v.x + vw - pad || b.y + b.h > v.y + vh - pad) {
      // centre it if it is off screen (keeping the zoom)
      U().setView({ x: b.x + b.w / 2 - vw / 2, y: b.y + b.h / 2 - vh / 2 });
    }
  }
}
export const findNext = (dir: 1 | -1 = 1) => { const i = U().find?.index ?? -1; goToMatch(i < 0 ? (dir > 0 ? 0 : -1) : i + dir); };

/** Replace the current match, then go on to the next. One undo step. */
export function replaceCurrent() {
  const f = U().find, ms = currentMatches();
  if (!f || !ms.length) return;
  const m = ms[Math.min(Math.max(0, f.index), ms.length - 1)];
  const next = replaceOne(D().doc, m, f.query, f.replace, f.matchCase);
  if (!next) { U().toast('That item is locked, so its text was not changed.', 'info'); findNext(1); return; }
  D().commit(() => next);
  if (currentMatches().length) goToMatch(Math.max(0, f.index)); // the next match now has this index
}

/** Replace every match (this page or all pages). One undo step. */
export function replaceAllMatches() {
  const f = U().find;
  if (!f || !f.query) return;
  const r = replaceAll(D().doc, f.query, f.replace, f);
  if (r.count) D().commit(() => r.doc);
  const lockedNote = r.locked ? ` (${r.locked} in locked items left as they were)` : '';
  U().toast(r.count ? `Replaced ${r.count} match${r.count === 1 ? '' : 'es'}${lockedNote}` : `Nothing replaced${lockedNote}`, r.count ? 'success' : 'info');
  U().setFind({ index: -1 });
}

/** What opening a file says: a converted draw.io / Excalidraw file says so (and that Save makes a .flowsketch copy). */
export function openedToast(r: { doc: FlowDocument; warnings: string[]; format: string; playlist?: PlaylistReport }) {
  if (r.format !== 'flowsketch') {
    const n = r.doc.pages.length;
    U().toast(`Imported “${r.doc.title}” from ${r.format}${n > 1 ? ` (${n} pages)` : ''}. Save keeps it as a FlowSketch file; the original isn't changed.${r.warnings.length ? ` ${r.warnings.length} thing(s) couldn't be brought over, e.g. ${r.warnings[0]}` : ''}`, r.warnings.length ? 'info' : 'success');
    return;
  }
  const pl = r.playlist;
  U().setPlaylistReport(pl ?? null);
  const parts = [`Opened “${r.doc.title}”`];
  if (pl) parts.push(`converted the play order to arrow numbers (${pl.refs} arrow${pl.refs === 1 ? '' : 's'}${pl.stripped.length ? `, ${pl.stripped.length} label number${pl.stripped.length === 1 ? '' : 's'} removed` : ''})`);
  if (pl?.conflicts.length) parts.push(`${pl.conflicts.length} to check (Animation ▸ Check animation)`);
  if (r.warnings.length) parts.push(`${r.warnings.length} repair${r.warnings.length === 1 ? '' : 's'}: ${r.warnings[0]}`);
  U().toast(parts.join(' · '), r.warnings.length || pl?.conflicts.length ? 'info' : 'success');
}

// ---- export: Mermaid -------------------------------------------------------------------------------------------

/** Export ▸ Mermaid flowchart: this page as Mermaid text, saved as a .mmd file or copied to the clipboard. */
export async function exportMermaid(copy: boolean) {
  const text = toMermaid(D().doc);
  if (!D().doc.elements.some((e) => e.type === 'shape' || e.type === 'icon' || e.type === 'image')) { U().toast('Nothing on this page to write as a Mermaid flowchart (it needs shapes)', 'error'); return; }
  if (copy) {
    try { await navigator.clipboard.writeText(text); U().toast('Copied this page as Mermaid text', 'success'); }
    catch { U().toast("Couldn't copy to the clipboard here; use Export ▸ Mermaid flowchart (.mmd) instead", 'error'); }
    return;
  }
  downloadBlob(new Blob([text], { type: 'text/plain' }), safeFileName(D().doc.title, 'mmd'));
}

// ---- Play-order cheatsheet (CSV) -------------------------------------------------------------------------------------

/** Export ▸ Play-order cheatsheet (CSV) or Play-order sheet (Excel): this page's arrows, one row each, matched later by their reference. */
export function exportCheatsheet(format: 'csv' | 'xlsx' = 'csv') {
  const doc = D().doc;
  if (!sheetArrows(doc).length) { U().toast('No arrows on this page to list', 'error'); return; }
  const page = doc.pages.find((p) => p.id === doc.activePage)?.name || 'page';
  const name = safeFileName(`${doc.title || 'diagram'} - ${page} play order`, format);
  if (format === 'xlsx') downloadBlob(new Blob([sheetXlsx(cheatsheetTable(doc))], { type: XLSX_MIME }), name);
  else downloadBlob(new Blob([cheatsheetCsv(doc)], { type: 'text/csv;charset=utf-8' }), name);
}

/**
 * Animation ▸ Import play order from a sheet: read a CSV or Excel workbook exported from this page and set the request
 * and response steps it names, matched by arrow reference (labels are ignored). All or nothing: any problem leaves the
 * diagram as it was.
 */
export async function importCheatsheet() {
  let file: File | null;
  try { file = await pickFile(`.csv,.xlsx,text/csv,${XLSX_MIME}`); } catch { return; }
  if (!file) return;
  let parsed: SheetParse;
  if (/\.xlsx$/i.test(file.name)) {
    if (file.size > MAX_XLSX_BYTES) { U().toast('That workbook is too large to be a play-order sheet', 'error'); return; }
    const read = readSheetXlsx(new Uint8Array(await file.arrayBuffer()));
    if ('problem' in read) { U().toast(`Nothing changed. ${read.problem}`, 'error'); return; }
    parsed = parseSheetTable(read.table);
  } else {
    if (file.size > MAX_SHEET_CHARS * 4) { U().toast('That file is too large to be a play-order sheet', 'error'); return; }
    parsed = parseCheatsheet(await file.text());
  }
  const check = applyCheatsheet(D().doc, parsed.rows); // against the page as it is now, after the read
  const problems = [...parsed.problems, ...check.problems];
  if (problems.length) {
    const more = problems.length > 3 ? ` (and ${problems.length - 3} more)` : '';
    U().toast(`Nothing changed. ${problems.slice(0, 3).join(' ')}${more}`, 'error');
    return;
  }
  if (!check.changed) { U().toast('The play order already matches that sheet', 'info'); return; }
  D().commit((d) => applyCheatsheet(d, parsed.rows).doc);
  U().toast(`Play order updated for ${check.changed} arrow${check.changed === 1 ? '' : 's'} from the sheet`, 'success');
}

// ---- Review (lint) ---------------------------------------------------------------------------------------------------

/** View ▸ Review diagram: open or close the Review panel. */
export function toggleReview(open = !U().review) {
  U().setReview(open);
}

/** Select an issue's items and bring them into view (zooming out if they don't fit). */
export const focusIssue = (issue: LintIssue) => focusItems(issue.ids);

/** Select these items (those still on the page) and bring them into view, zooming out only if they don't fit. */
export function focusItems(want: string[]) {
  const doc = D().doc;
  const ids = want.filter((id) => getElement(doc, id));
  if (!ids.length) return;
  U().setTool('select');
  U().select(ids);
  const b = selectionBounds(doc, ids);
  if (!b) return;
  // already in clear view: leave the view alone; otherwise centre it, keeping the zoom unless it doesn't fit
  const v = U().view, { top, w, h } = visibleArea(), pad = 60 / v.zoom;
  const x0 = v.x, y0 = v.y + top / v.zoom, x1 = x0 + w / v.zoom, y1 = y0 + h / v.zoom;
  if (b.x >= x0 + pad && b.y >= y0 + pad && b.x + b.w <= x1 - pad && b.y + b.h <= y1 - pad) return;
  fitRect(b, 80, v.zoom);
}

/** The one-click remedy offered with an issue. One undo step (as the matching command). */
export function fixLintIssue(issue: LintIssue) {
  const doc = D().doc;
  switch (issue.fix?.kind) {
    case 'routeArrows': {
      const arrows = issue.ids.filter((id) => getElement(doc, id)?.type === 'connector');
      const r = routeArrowsAround(doc, arrows);
      if (!r.routed) { U().toast('That arrow can’t be routed around shapes (it needs a shape at each end, and nothing locked)', 'error'); return; }
      D().commit(() => r.doc);
      U().toast(`Routed ${r.routed} arrow${r.routed === 1 ? '' : 's'} around shapes`, 'success');
      return;
    }
    case 'separate': {
      const r = separateBoxes(doc, issue.ids[0], issue.ids[1]);
      if (!r) { U().toast('There’s no free spot nearby to move it to', 'error'); return; }
      // it joins or leaves containers like a dragged shape, and its elbow arrows find a fresh way round
      const elbows = r.doc.elements.filter((c) => c.type === 'connector' && c.routing === 'elbow' && !c.locked && (c.start.elementId === r.moved || c.end.elementId === r.moved)).map((c) => c.id);
      D().commit(() => { const d = updateMembership(r.doc, [r.moved]); return elbows.length ? routeArrowsAround(d, elbows, { keepAnchors: true }).doc : d; });
      U().select([r.moved]);
      U().toast(`Moved ${itemName(doc, getElement(doc, r.moved))} clear`, 'success');
      return;
    }
    case 'delete': {
      U().select(issue.ids.filter((id) => getElement(doc, id)));
      deleteSelection();
      return;
    }
  }
}

/** Hide an issue for this session (it comes back if the items change so the issue is different). */
export function hideIssue(key: string) {
  U().setReviewHidden([...U().reviewHidden.filter((k) => k !== key), key]);
}
export const showHiddenIssues = () => U().setReviewHidden([]);

/** What the AI tool kit needs from the editor: the tools' default styles, and pictures of a draft page. */
export function toolContext(): ToolContext {
  const u = U();
  return {
    styles: { shape: (k) => u.toolStyle(styleKey('shape', k)), arrow: u.toolStyle('arrow'), container: u.toolStyle('container'), fit: fitShapeToText },
    snapshot: pageSnapshot,
    // callout text boxes: the text tool's font, small and grey, measured with the real font
    callout: (() => {
      const base = u.toolStyle('text').textStyle;
      const text = { ...CALLOUT_TEXT, fontFamily: base.fontFamily };
      return { text, measure: (s: string, w: number) => { const l = layoutText(s, text, w - 2 * text.padding); return { w: Math.ceil(Math.min(w, l.width + 2 * text.padding + 2)), h: Math.ceil(l.height + 2 * text.padding) }; } };
    })(),
  };
}

/**
 * Put a tool session's draft into the editor as one undo step (when it changed anything). Refused (false) if the
 * document was edited, or the page switched, since the session started, so nothing made meanwhile is overwritten.
 */
export function applyToolSession(s: ToolSession): boolean {
  if (!s.changes || D().doc !== s.original) return false;
  D().commit(() => s.doc);
  return true;
}

/** Save the diagram brief (Review with Claude) in the document; typing coalesces into one undo step. */
export function setBrief(b: DiagramBrief) {
  const next = sanitizeBrief(b);
  const cur = D().doc.brief;
  if (JSON.stringify(next ?? null) === JSON.stringify(cur ?? null)) return;
  D().commit((d) => { const { brief: _old, ...rest } = d; void _old; return next ? { ...rest, brief: next } : rest; }, 'brief');
}

let answerTimer = 0; // saves answers a moment after typing stops

/** Show a finished review by Claude in the Review panel. */
export function showAiReview(r: AiReview) {
  window.clearTimeout(answerTimer); // answers typed for the old review were sent with this one
  U().setAiReview(r);
  U().setReview(true);
  keepReview(r);
}

/** Save a review (and its fixed marks) on this computer, so Show last review can bring it back later. */
function keepReview(r: AiReview) {
  saveReview(r).catch(() => { /* storage unavailable: the review still shows for this session */ });
}

/** Whether this page has a review by Claude that Show last review can bring back. */
export function hasLastReview(): boolean {
  const d = D().doc, r = U().aiReview;
  return (!!r && r.docId === d.id && r.pageId === d.activePage) || hasSavedReview(d.id, d.activePage);
}

/** Claude's last review of this page: the one shown this session, else the saved one (checked again), else null. */
export async function lastReviewForPage(): Promise<AiReview | null> {
  const d = D().doc, cur = U().aiReview;
  if (cur && cur.docId === d.id && cur.pageId === d.activePage) return cur;
  try { return cleanStoredReview(await loadReview(d.id, d.activePage), d.id, d.activePage, new Set(d.elements.map((e) => e.id))); } catch { return null; }
}

/** Your answer to one of Claude's questions: kept with the review (saved a moment after typing stops). */
export function answerQuestion(i: number, text: string) {
  const r = U().aiReview;
  if (!r || i < 0 || i >= r.questions.length) return;
  const answers = r.questions.map((_, k) => (k === i ? text.slice(0, MAX_ANSWER) : r.answers?.[k] ?? ''));
  const next = { ...r, answers };
  U().setAiReview(next);
  window.clearTimeout(answerTimer);
  // save what is current then (never an older review over a newer one: a new review may have arrived meanwhile)
  answerTimer = window.setTimeout(() => { const cur = U().aiReview; if (cur && cur.docId === next.docId && cur.pageId === next.pageId && cur.at === next.at) keepReview(cur); }, 400);
}

/** AI ▸ Review this page ▸ Show last review: bring back Claude's last review of this page, with what was fixed. */
export async function showLastReview(): Promise<void> {
  const r = await lastReviewForPage();
  if (!r) { U().toast('There is no review of this page yet. Use AI ▸ Review this page ▸ Run review…', 'info'); return; }
  if (U().agentOpen) closeAgent();
  U().setAiReview(r);
  U().setReview(true);
}

/** Save Claude's review of this page as Markdown notes, in a file the user chooses. */
export async function saveAiReview() {
  const r = U().aiReview, doc = D().doc;
  if (!r) return;
  const page = allPages(doc).find((p) => p.id === r.pageId);
  const md = reviewToMarkdown(r, {
    title: doc.title, page: page?.name ?? '', brief: doc.brief ?? null,
    nameOf: (id) => { const e = getElement(doc, id); return e ? itemName(doc, e) : null; },
    modelLabel: AI_MODELS.find((m) => m.id === r.model)?.label.replace(/ \(.*\)$/, '') ?? r.model,
    when: new Date(r.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }),
  });
  try {
    if (await saveFileAs(new Blob([md], { type: 'text/markdown' }), safeFileName(`${doc.title || 'Diagram'} review`, 'md'), { description: 'Markdown notes', mime: 'text/markdown', ext: 'md' })) U().toast('Review notes saved', 'success');
  } catch (e) {
    U().toast(`Couldn't save the review notes: ${(e as Error)?.message ?? e}`, 'error');
  }
}

// ---- Edit with Claude (agent) ----------------------------------------------------------------------------------------

/** Open the agent panel (the Review panel steps aside), optionally with a request to start from. */
export function openAgent(seed = '', fixing: number[] = [], mode: 'edit' | 'look' = 'edit') {
  U().setAgent(true, seed, fixing, U().review, mode);
  U().setReview(false);
  U().setTool('select');
  U().select([]);
}

/** Close the agent panel; the draft (if any) is dropped and the document shows again. */
export function closeAgent() {
  const back = U().agentFromReview;
  U().setAgent(false);
  if (back) U().setReview(true); // back to the review list, to deal with the rest
}

/** Mark Claude's review findings (by index) as fixed or not (session only, like the review). */
export function markFindings(indices: number[], fixed: boolean) {
  const r = U().aiReview;
  if (!r) return;
  const set = new Set(r.fixed ?? []);
  for (const i of indices) if (i >= 0 && i < r.findings.length) { if (fixed) set.add(i); else set.delete(i); }
  const next = { ...r, fixed: [...set].sort((a, b) => a - b) };
  U().setAiReview(next);
  keepReview(next);
}

/** Open Edit with Claude to fix the given findings of Claude's review (one or several, as one request). */
export function fixFindings(indices: number[]) {
  const r = U().aiReview;
  if (!r) return;
  const chosen = indices.filter((i) => i >= 0 && i < r.findings.length);
  if (!chosen.length) return;
  openAgent(fixFindingsRequest(chosen.map((i) => r.findings[i])), chosen);
}

/**
 * Show an agent's draft on the canvas, with what it added, removed and changed outlined. Shown from the moment the agent
 * starts (even before it changes anything), so the document can't be edited underneath it.
 */
export function showDraft(s: ToolSession) {
  U().setDraft({ doc: s.doc, diff: diffPage(s.original, s.doc) });
}

/** Before/after: show the document as it was (true) or Claude's draft (false) on the canvas. */
export function showOriginal(on: boolean) {
  const d = U().draft;
  if (d && !!d.original !== on) U().setDraft({ ...d, original: on });
}

/** The request Improve the look starts with (the user can change it before Run). */
export const LOOK_REQUEST = 'Tidy up the layout: line up rows and columns, even out the spacing, give similar shapes the same size, move shapes that overlap or crowd each other apart, and route arrows around shapes. Keep the content, colours and play order as they are.';

/** AI ▸ Improve the look…: Edit with Claude in layout mode, judged by the layout score. */
export function improveLook() {
  openAgent(LOOK_REQUEST, [], 'look');
}

/** Put the agent's draft into the document as one undo step. False (with a message) if the document changed meanwhile. */
export function applyAgentDraft(s: ToolSession): boolean {
  if (!s.changes) return false;
  if (!applyToolSession(s)) {
    U().toast('The diagram changed while Claude was working, so the draft wasn’t applied. Run the request again.', 'error');
    return false;
  }
  const d = diffPage(s.original, s.doc);
  U().setDraft(null);
  if (U().agentFixing.length) markFindings(U().agentFixing, true);
  U().select(d.added.length ? d.added : d.changed.map((c) => c.id));
  U().toast(`Applied ${d.lines.length} change${d.lines.length === 1 ? '' : 's'} (one Undo takes them all back)`, 'success');
  return true;
}

/** Bring an item of the draft (or the document) into view. */
export function showDraftItem(id: string) {
  const d = U().draft?.doc ?? D().doc;
  const b = selectionBounds(d, [id]);
  if (!b) return;
  const v = U().view, { top, w, h } = visibleArea(), pad = 60 / v.zoom;
  const x0 = v.x, y0 = v.y + top / v.zoom;
  if (b.x >= x0 + pad && b.y >= y0 + pad && b.x + b.w <= x0 + w / v.zoom - pad && b.y + b.h <= y0 + h / v.zoom - pad) return;
  fitRect(b, 80, v.zoom);
}

type FindingLike = { title: string; explanation: string; suggestion: string; ids: string[] };

/** One finding as text for the agent's request. */
function findingText(f: FindingLike): string {
  const doc = D().doc;
  const items = f.ids.map((id) => getElement(doc, id)).filter((e): e is DiagramElement => !!e).map((e) => itemName(doc, e));
  return [`${f.title}.`, f.explanation, f.suggestion ? `Suggested change: ${f.suggestion}` : '', items.length ? `It concerns: ${items.join(', ')}.` : ''].filter(Boolean).join('\n');
}

/** A request for the agent that fixes one of Claude's review findings. */
export function fixFindingRequest(f: FindingLike): string {
  return `Fix this problem found in a review: ${findingText(f)}`;
}

/** A request for the agent that fixes one or several of Claude's review findings together (capped to fit the box). */
export function fixFindingsRequest(fs: FindingLike[]): string {
  const base = fs.length === 1 ? fixFindingRequest(fs[0])
    : [`Fix these ${fs.length} problems found in a review. Deal with each one; they may affect each other.`, ...fs.map((f, i) => `${i + 1}. ${findingText(f)}`)].join('\n\n');
  // the author's answers to the review's questions say what they intend: Claude should follow them
  const qa = answeredOf(U().aiReview);
  const extra = qa.length ? `\n\nThe author answered the review's questions:\n${qa.map((x) => `- Q: ${x.q}\n  A: ${x.a}`).join('\n')}` : '';
  return (base + extra).slice(0, MAX_PROMPT_CHARS);
}
