// Tool / interaction / selection / viewport / playback / preference state.
// Preferences (including remembered per-tool styles) persist in localStorage.
import type { PlaylistReport } from '../model/playlist';
import type { AiReview } from '../ai/review';
import type { PageDiff } from '../ai/diff';
import { create } from 'zustand';
import type { FlowDocument, ShapeKind, ToolStyle } from '../model/types';
import { defaultToolStyle, styleKey, type SeqKind, type ToolId } from '../model/defaults';
import { sanitizeToolStyle, SHAPE_KINDS } from '../model/schema';

export type Theme = 'light' | 'dark' | 'system';
export type DialogId =
  | null | 'gif' | 'image' | 'svg' | 'video' | 'animation' | 'shortcuts' | 'help' | 'templates'
  | 'prefs' | 'docprops' | 'recent' | 'about' | 'shapes' | 'whatsnew' | 'iconlibs' | 'mermaid' | 'ai' | 'aiEdit' | 'aiReview' | 'animCheck';

export interface Prefs {
  toolStyles: Record<string, ToolStyle>;
  sharedStyles: boolean;
  sharedStyle: ToolStyle | null;
  continuousDrawing: boolean;
  theme: Theme;
  snapToGrid: boolean;
  smartGuides: boolean;
  showInspector: boolean;
  showTimeline: boolean;
  recentColors: string[];
  suspendWhileDragging: boolean;
  autoplay: boolean;
  selectionUpdatesDefaults: boolean;
  showIconPanel: boolean; // the Icons panel docked on the left
  recentIcons: string[]; // "<set>:<name>", most recent first
  hiddenIconSets: string[]; // built-in icon sets switched off in Manage icon libraries
  recentQuickShapes: ShapeKind[]; // shapes picked in the quick-connect picker, most recent first
  matchSizeKeepsProportions: boolean; // Match size ▸ Width/Height also scales the other side
}

const PREFS_KEY = 'flowsketch.prefs.v1';

const DEFAULT_PREFS: Prefs = {
  toolStyles: {},
  sharedStyles: false,
  sharedStyle: null,
  continuousDrawing: true,
  theme: 'system',
  snapToGrid: false,
  smartGuides: true,
  showInspector: true,
  showTimeline: true,
  recentColors: [],
  suspendWhileDragging: true,
  autoplay: true,
  selectionUpdatesDefaults: true,
  showIconPanel: false,
  recentIcons: [],
  hiddenIconSets: [],
  recentQuickShapes: [],
  matchSizeKeepsProportions: false,
};

const HEX_COLOR = /^#[0-9a-f]{3,8}$/i;
const strings = (v: unknown, max: number, ok: (s: string) => boolean = () => true) =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s.length <= 200 && ok(s)).slice(0, max) : null;

/**
 * Saved preferences, validated like a file: each setting must have the right type (else its default is used),
 * lists are trimmed, and remembered tool styles go through the same checks as styles in a diagram.
 */
export function sanitizePrefs(v: unknown): Prefs {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return DEFAULT_PREFS;
  const o = v as Record<string, unknown>;
  const out: Prefs = { ...DEFAULT_PREFS };
  for (const k of Object.keys(DEFAULT_PREFS) as (keyof Prefs)[]) {
    if (typeof DEFAULT_PREFS[k] === 'boolean' && typeof o[k] === 'boolean') (out as unknown as Record<string, unknown>)[k] = o[k];
  }
  if (o.theme === 'light' || o.theme === 'dark' || o.theme === 'system') out.theme = o.theme;
  out.recentColors = strings(o.recentColors, 8, (s) => HEX_COLOR.test(s)) ?? [];
  out.recentIcons = strings(o.recentIcons, 15, (s) => /^[\w.-]+:[\w.-]+$/.test(s)) ?? [];
  out.hiddenIconSets = strings(o.hiddenIconSets, 100) ?? [];
  out.recentQuickShapes = (strings(o.recentQuickShapes, 4, (s) => (SHAPE_KINDS as readonly string[]).includes(s)) ?? []) as ShapeKind[];
  if (o.toolStyles && typeof o.toolStyles === 'object' && !Array.isArray(o.toolStyles)) {
    const ts: Record<string, ToolStyle> = {};
    for (const [key, val] of Object.entries(o.toolStyles as Record<string, unknown>).slice(0, 100)) {
      if (/^[\w:-]{1,40}$/.test(key) && key !== '__proto__') ts[key] = sanitizeToolStyle(val, defaultToolStyle(key));
    }
    out.toolStyles = ts;
  }
  out.sharedStyle = o.sharedStyle ? sanitizeToolStyle(o.sharedStyle, defaultToolStyle('shape:rectangle')) : null;
  return out;
}

function loadPrefs(): Prefs {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(PREFS_KEY) : null;
    if (!raw) return DEFAULT_PREFS;
    return sanitizePrefs(JSON.parse(raw));
  } catch { return DEFAULT_PREFS; }
}

export interface Viewport { x: number; y: number; zoom: number }

export interface Toast { id: number; kind: 'info' | 'error' | 'success'; text: string; action?: { label: string; run: () => void } }

interface UIState {
  tool: ToolId;
  shapeKind: ShapeKind;
  seqKind: SeqKind; // which sequence-diagram tool is picked while tool is 'seq'
  selection: string[];
  view: Viewport;
  editingId: string | null;
  /** Text that replaces the label when editing starts by typing on a selected shape (null: edit the existing label). */
  editSeed: string | null;
  playing: boolean;
  time: number;
  dialog: DialogId;
  /** What opening the file converted to the playlist numbers (schema v20); Check animation shows it. */
  playlistReport: PlaylistReport | null;
  presentation: boolean;
  copiedStyle: ToolStyle | null;
  prefs: Prefs;
  toasts: Toast[];
  hint: string | null;
  menuOpen: string | null;
  reducedMotionOS: boolean;
  confirmReq: { message: string; ok: string; alt?: string; title?: string; resolve: (v: Choice) => void } | null;
  welcomeDismissed: boolean;
  contextMenu: { x: number; y: number; pageId?: string } | null; // right-click menu position (screen px); pageId: a page tab's menu
  playOrderMode: boolean; // "Set play order": clicking arrows numbers them
  /** Animation ▸ Show play order on arrows: an F (and B) box on each arrow, typed into to set its steps (session only) */
  seqBoxes: boolean;
  /** Find and replace bar (⌘F): null when closed. `index` is the current match (-1: none yet, Enter goes to the first). */
  find: FindState | null;
  review: boolean; // the Review panel (lint) is open
  aiReview: AiReview | null; // the last review by Claude (this session only; shown for its own page)
  agentOpen: boolean; // the Edit with Claude (agent) panel
  agentSeed: string; // text to start its request box with (e.g. a review finding to fix)
  agentFixing: number[]; // indices of Claude's review findings the agent was opened to fix (marked fixed on Apply)
  agentFromReview: boolean; // the Review panel was open when the agent opened: it comes back when the agent closes
  agentMode: 'edit' | 'look'; // Edit with Claude, or Improve the look (layout only, judged by the layout score)
  draft: { doc: FlowDocument; diff: PageDiff; original?: boolean } | null; // an AI draft shown on the canvas instead of the document (original: show the document instead, for before/after)
  reviewHidden: string[]; // lint issues hidden this session (LintIssue.key)
}

export interface FindState { query: string; replace: string; matchCase: boolean; allPages: boolean; showReplace: boolean; index: number }

interface UIActions {
  setTool(tool: ToolId, shape?: ShapeKind, seq?: SeqKind): void;
  select(ids: string[]): void;
  setView(v: Partial<Viewport>): void;
  setEditing(id: string | null, seed?: string): void;
  setPlaying(p: boolean): void;
  setFind(f: Partial<FindState> | null): void;
  setReview(open: boolean): void;
  setAiReview(r: AiReview | null): void;
  setAgent(open: boolean, seed?: string, fixing?: number[], fromReview?: boolean, mode?: 'edit' | 'look'): void;
  setDraft(d: { doc: FlowDocument; diff: PageDiff; original?: boolean } | null): void;
  setReviewHidden(keys: string[]): void;
  setTime(t: number): void;
  openDialog(d: DialogId): void;
  setPlaylistReport(r: PlaylistReport | null): void;
  setPresentation(p: boolean): void;
  setCopiedStyle(s: ToolStyle | null): void;
  updatePrefs(p: Partial<Prefs>): void;
  toolStyle(key?: string): ToolStyle;
  setToolStyle(key: string, s: ToolStyle): void;
  pushRecentColor(c: string): void;
  pushRecentIcon(key: string): void;
  toast(text: string, kind?: Toast['kind'], action?: Toast['action']): void;
  dismissToast(id: number): void;
  setHint(h: string | null): void;
  setMenuOpen(m: string | null): void;
  setContextMenu(at: { x: number; y: number; pageId?: string } | null): void;
  setPlayOrderMode(on: boolean): void;
  setSeqBoxes(on: boolean): void;
  /** In-app confirmation (native confirm() is unavailable in sandboxed hosts). */
  ask(message: string, ok?: string): Promise<boolean>;
  /** In-app question with a third choice (e.g. Save / Don't save / Cancel): resolves 'ok', 'alt' or 'cancel'. */
  choose(message: string, ok: string, alt: string, title?: string): Promise<Choice>;
}

/** The answer to an in-app question: the main button, the alternative (if offered), or Cancel. */
export type Choice = 'ok' | 'alt' | 'cancel';

let toastId = 0;

export const useUI = create<UIState & UIActions>((set, get) => ({
  tool: 'select',
  shapeKind: 'roundRect',
  seqKind: 'participant',
  selection: [],
  view: { x: -80, y: -60, zoom: 1 },
  editingId: null,
  editSeed: null,
  playing: false,
  time: 0,
  dialog: null,
  playlistReport: null,
  presentation: false,
  copiedStyle: null,
  prefs: loadPrefs(),
  toasts: [],
  hint: null,
  menuOpen: null,
  confirmReq: null,
  welcomeDismissed: false,
  contextMenu: null,
  playOrderMode: false,
  seqBoxes: false,
  find: null,
  review: false,
  aiReview: null,
  agentOpen: false,
  agentSeed: '',
  agentFixing: [],
  agentFromReview: false,
  agentMode: 'edit',
  draft: null,
  reviewHidden: [],
  reducedMotionOS: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,

  setTool(tool, shape, seq) { set((s) => ({ tool, shapeKind: shape ?? s.shapeKind, seqKind: seq ?? s.seqKind, selection: tool === 'select' ? s.selection : [], editingId: null, welcomeDismissed: s.welcomeDismissed || (tool !== 'select' && tool !== 'hand') })); },
  select(ids) { set({ selection: [...new Set(ids)] }); },
  setView(v) { set((s) => ({ view: { ...s.view, ...v, zoom: Math.min(8, Math.max(0.1, v.zoom ?? s.view.zoom)) } })); },
  setEditing(id, seed) { set({ editingId: id, editSeed: id ? seed ?? null : null }); },
  setPlaying(p) { set({ playing: p }); },
  setTime(t) { set({ time: t }); },
  openDialog(d) { set({ dialog: d, menuOpen: null }); },
  setPlaylistReport(r) { set({ playlistReport: r }); },
  setPresentation(p) { set({ presentation: p }); },
  setCopiedStyle(s) { set({ copiedStyle: s }); },
  updatePrefs(p) {
    const prefs = { ...get().prefs, ...p };
    set({ prefs });
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* storage full or disabled */ }
  },
  toolStyle(key) {
    const s = get();
    const k = key ?? styleKey(s.tool, s.shapeKind, s.seqKind);
    const own = s.prefs.toolStyles[k] ?? defaultToolStyle(k);
    if (s.prefs.sharedStyles && s.prefs.sharedStyle && (k.startsWith('shape:') || k === 'text')) {
      return { ...own, style: { ...s.prefs.sharedStyle.style }, textStyle: { ...s.prefs.sharedStyle.textStyle } };
    }
    return own;
  },
  setToolStyle(key, ts) {
    const p = get().prefs;
    if (p.sharedStyles && (key.startsWith('shape:') || key === 'text')) get().updatePrefs({ sharedStyle: ts, toolStyles: { ...p.toolStyles, [key]: ts } });
    else get().updatePrefs({ toolStyles: { ...p.toolStyles, [key]: ts } });
  },
  pushRecentColor(c) {
    const rc = [c, ...get().prefs.recentColors.filter((x) => x !== c)].slice(0, 8);
    get().updatePrefs({ recentColors: rc });
  },
  pushRecentIcon(key) {
    get().updatePrefs({ recentIcons: [key, ...get().prefs.recentIcons.filter((x) => x !== key)].slice(0, 15) });
  },
  toast(text, kind = 'info', action) {
    const id = ++toastId;
    set((s) => ({ toasts: [...s.toasts, { id, kind, text, action }].slice(-4) }));
    setTimeout(() => get().dismissToast(id), kind === 'error' ? 9000 : 4000);
  },
  dismissToast(id) { set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })); },
  setHint(h) { set({ hint: h }); },
  setMenuOpen(m) { set({ menuOpen: m }); },
  setContextMenu(at) { set({ contextMenu: at, menuOpen: null }); },
  setPlayOrderMode(on) { set({ playOrderMode: on }); },
  setSeqBoxes(on) { set({ seqBoxes: on }); },
  setReview(open) { set({ review: open }); },
  setAiReview(r) { set({ aiReview: r }); },
  setAgent(open, seed, fixing, fromReview, mode) { set({ agentOpen: open, agentSeed: seed ?? '', agentFixing: open ? fixing ?? [] : [], agentFromReview: open ? !!fromReview : false, agentMode: open ? mode ?? 'edit' : 'edit', ...(open ? {} : { draft: null }) }); },
  setDraft(d) { set({ draft: d }); },
  setReviewHidden(keys) { set({ reviewHidden: keys.slice(-500) }); },
  setFind(f) { set((s) => ({ find: f === null ? null : { ...(s.find ?? { query: '', replace: '', matchCase: false, allPages: true, showReplace: false, index: -1 }), ...f } })); },
  ask(message, ok = 'Continue') {
    get().confirmReq?.resolve('cancel');
    return new Promise<boolean>((resolve) => set({ confirmReq: { message, ok, resolve: (v) => { set({ confirmReq: null }); resolve(v === 'ok'); } }, menuOpen: null }));
  },
  choose(message, ok, alt, title) {
    get().confirmReq?.resolve('cancel');
    return new Promise<Choice>((resolve) => set({ confirmReq: { message, ok, alt, title, resolve: (v) => { set({ confirmReq: null }); resolve(v); } }, menuOpen: null }));
  },
}));

export const currentStyleKey = () => { const s = useUI.getState(); return styleKey(s.tool, s.shapeKind, s.seqKind); };
