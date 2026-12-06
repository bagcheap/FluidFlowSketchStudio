// The play-order cheatsheet: a CSV with one row per arrow on the current page, for a spreadsheet. Arrows are matched
// by their reference (A0023), never by label, so the labels can be edited freely. Import sets each arrow's request and
// response steps from the sheet; it is all or nothing: any row that cannot be applied cancels the whole import.
// Pure: nothing here touches the editor or the store. See docs/design/play-order.md (phase 5).
import { REF_RE, cmpKey, keyText, parseKey, refable } from '../model/playlist';
import type { ArrowSeq, ConnectorElement, DiagramElement, Endpoint, FlowDocument, SeqKey } from '../model/types';

export const CHEATSHEET_COLUMNS = ['ref', 'from', 'label', 'to', 'request', 'response'] as const;
/** Largest sheet read (characters) and most rows. */
export const MAX_SHEET_CHARS = 1_000_000;
export const MAX_SHEET_ROWS = 5_000;

/** A cell's text without line breaks or control characters (both sheet formats). */
export function cleanCell(value: string): string {
  return value.replace(/\r\n?|\n/g, ' ').replace(/[\u0000-\u0008\u000a-\u001f]/g, ' ');
}

/** One cell as CSV: quoted when it needs it, and text a spreadsheet would run as a formula is kept as plain text. */
export function csvCell(value: string): string {
  let s = cleanCell(value);
  if (/^[=+\-@\t]/.test(s)) s = `'${s}`;
  return /[",]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

export type SheetSeparator = ',' | ';' | '\t';

/**
 * The separator a sheet uses, read from its first line: the one that appears most there outside quotes. A comma when
 * unsure. Semicolons come from spreadsheets saved in many European locales, tabs from copying cells out of one.
 */
export function sheetSeparator(text: string): SheetSeparator {
  const counts: Record<SheetSeparator, number> = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (ch === '\n' || ch === '\r') break;
    else if (!quoted && (ch === ',' || ch === ';' || ch === '\t')) counts[ch]++;
  }
  let best: SheetSeparator = ',';
  for (const s of [';', '\t'] as const) if (counts[s] > counts[best]) best = s;
  return best;
}

/** RFC 4180-style parsing: quoted fields (with "" for a quote), the separator (a comma by default), CRLF or LF line ends. */
export function parseCsv(text: string, sep: SheetSeparator = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** The label of whatever an arrow end is attached to ('' when it is free or the element has no text). */
function endText(els: Map<string, DiagramElement>, end: Endpoint): string {
  const e = end.elementId ? els.get(end.elementId) : undefined;
  return e?.text ?? '';
}

/** The arrows the sheet lists: those on this page with a reference (lifelines and activation bars have none). */
export function sheetArrows(doc: FlowDocument): ConnectorElement[] {
  return doc.elements
    .filter((e): e is ConnectorElement => e.type === 'connector' && refable(e) && !!e.ref && REF_RE.test(e.ref))
    .sort((a, b) => (a.ref! < b.ref! ? -1 : a.ref! > b.ref! ? 1 : 0));
}

/** The cheatsheet for this page as rows of plain text: the header, then one row per arrow. Both formats write these. */
export function cheatsheetTable(doc: FlowDocument): string[][] {
  const els = new Map(doc.elements.map((e) => [e.id, e]));
  const lines = sheetArrows(doc).map((c) => [
    c.ref!,
    cleanCell(endText(els, c.start)),
    cleanCell(c.text ?? ''),
    cleanCell(endText(els, c.end)),
    c.seq?.on && c.seq.f ? keyText(c.seq.f) : '', // blank = not in the play order
    c.seq?.on && c.seq.b ? keyText(c.seq.b) : '',
  ]);
  return [[...CHEATSHEET_COLUMNS], ...lines];
}

/** The cheatsheet for this page as CSV text (UTF-8 with a byte-order mark, so spreadsheets read accents right). */
export function cheatsheetCsv(doc: FlowDocument): string {
  return `﻿${cheatsheetTable(doc).map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** One sheet row that makes sense on its own (the file is checked before anything is changed). */
export interface SheetRow { line: number; ref: string; request: SeqKey | null; response: SeqKey | null }
export interface SheetParse { rows: SheetRow[]; problems: string[] }

const BAD = 'bad';
/** A step cell: blank = null (out of the order), a step like 4 or 8.1, or BAD. */
function readStep(text: string): SeqKey | null | typeof BAD {
  if (!text.trim()) return null;
  return parseKey(text) ?? BAD;
}

/** Read a CSV sheet (any of the separators). Problems are reported with line numbers. */
export function parseCheatsheet(input: string): SheetParse {
  if (input.length > MAX_SHEET_CHARS) return { rows: [], problems: ['That file is too large to be a play-order sheet.'] };
  return parseSheetTable(parseCsv(input.replace(/^﻿/, ''), sheetSeparator(input)));
}

/** Read a sheet's rows (CSV or workbook): header first (ref, request and response must be there), then one row per arrow. */
export function parseSheetTable(table: string[][]): SheetParse {
  if (table.length > MAX_SHEET_ROWS + 1) return { rows: [], problems: [`That sheet has more than ${MAX_SHEET_ROWS} rows.`] };
  const head = (table[0] ?? []).map((h) => h.trim().toLowerCase());
  const cRef = head.indexOf('ref');
  const cReq = head.indexOf('request');
  const cRes = head.indexOf('response');
  if (cRef < 0 || cReq < 0 || cRes < 0) {
    return { rows: [], problems: ['The first row needs the columns ref, request and response, separated by commas, semicolons or tabs (export a sheet to get them).'] };
  }
  const rows: SheetRow[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  table.forEach((cells, i) => {
    if (i === 0 || cells.every((c) => !c.trim())) return;
    const line = i + 1;
    const ref = (cells[cRef] ?? '').trim().toUpperCase();
    if (!REF_RE.test(ref)) { problems.push(`Line ${line}: "${(cells[cRef] ?? '').trim()}" is not an arrow reference such as A0023.`); return; }
    if (seen.has(ref)) { problems.push(`Line ${line}: ${ref} is listed twice.`); return; }
    seen.add(ref);
    const request = readStep(cells[cReq] ?? '');
    const response = readStep(cells[cRes] ?? '');
    if (request === BAD) { problems.push(`Line ${line}: request "${(cells[cReq] ?? '').trim()}" is not a step such as 4 or 8.1.`); return; }
    if (response === BAD) { problems.push(`Line ${line}: response "${(cells[cRes] ?? '').trim()}" is not a step such as 4 or 8.1.`); return; }
    if (request === null && response !== null) { problems.push(`Line ${line}: ${ref} has a response step but no request step.`); return; }
    if (request && response && cmpKey(response, request) <= 0) {
      problems.push(`Line ${line}: ${ref}'s response (${keyText(response)}) must come after its request (${keyText(request)}).`);
      return;
    }
    rows.push({ line, ref, request, response });
  });
  return { rows, problems };
}

export interface SheetApply { doc: FlowDocument; changed: number; problems: string[] }

const sameSeq = (a: ArrowSeq | undefined, b: ArrowSeq | undefined): boolean =>
  !!a === !!b && (!a || (a.on === b!.on && keyText(a.f ?? []) === keyText(b!.f ?? []) && keyText(a.b ?? []) === keyText(b!.b ?? [])));

/**
 * Apply sheet rows to this page's arrows. A blank request takes the arrow out of the play order (its numbers stay,
 * hidden, as the Inspector does); a request puts it in, with the response if one is given. Nothing shifts: the steps
 * are exactly what the sheet says. If any row cannot be applied, the document comes back unchanged with the problems.
 */
export function applyCheatsheet(doc: FlowDocument, rows: SheetRow[]): SheetApply {
  const byRef = new Map(sheetArrows(doc).map((c) => [c.ref!, c]));
  const problems: string[] = [];
  const updates = new Map<string, ArrowSeq | undefined>();
  for (const row of rows) {
    const c = byRef.get(row.ref);
    if (!c) { problems.push(`Line ${row.line}: ${row.ref} is not an arrow on this page.`); continue; }
    let seq: ArrowSeq | undefined;
    if (row.request === null) {
      // out of the order: keep the numbers, hidden; an arrow that is already out (or has none) stays as it is
      seq = c.seq?.on ? { ...c.seq, on: false } : c.seq;
    } else {
      seq = { on: true, f: row.request, ...(row.response ? { b: row.response } : {}) };
    }
    if (sameSeq(seq, c.seq)) continue;
    if (c.locked) { problems.push(`Line ${row.line}: ${row.ref} is locked; unlock it to change its steps.`); continue; }
    updates.set(c.id, seq);
  }
  if (problems.length) return { doc, changed: 0, problems };
  if (!updates.size) return { doc, changed: 0, problems };
  const elements = doc.elements.map((e) => (updates.has(e.id) ? { ...(e as ConnectorElement), seq: updates.get(e.id) } as DiagramElement : e));
  return { doc: { ...doc, elements }, changed: updates.size, problems };
}
