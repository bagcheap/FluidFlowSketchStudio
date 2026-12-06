// The play-order sheet as an Excel workbook (.xlsx), written and read by hand with fflate (no spreadsheet library).
// Every cell is stored as text, so step numbers such as 1.10 stay exactly as typed (a CSV re-saved by a spreadsheet
// can turn them into 1.1). The first row is bold and frozen. Reading takes the first sheet only, treats every cell as
// text, and refuses files that declare a DOCTYPE (an XML feature a play-order sheet never needs) or that unpack too far.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { cleanCell, MAX_SHEET_CHARS, MAX_SHEET_ROWS } from './cheatsheet';

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** Largest workbook read, and the most it may unpack to (checked from the ZIP headers before anything is inflated). */
export const MAX_XLSX_BYTES = 2 * 1024 * 1024;
const MAX_PART_BYTES = 8 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 16 * 1024 * 1024;
/** Real workbooks pack to about 10 to 1; a part that claims far more is treated as a zip bomb. */
const MAX_RATIO = 200;

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const WIDTHS = [12, 28, 44, 28, 12, 12];

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;
const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
const WORKBOOK_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
// style 0 plain, 1 bold (header), 2 text format "@" (step cells: anything typed there stays text)
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="${NS}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

const escapeXml = (s: string) => cleanCell(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const colName = (i: number) => {
  let n = i + 1, out = '';
  while (n > 0) { const m = (n - 1) % 26; out = String.fromCharCode(65 + m) + out; n = Math.floor((n - 1) / 26); }
  return out;
};

function sheetXml(table: string[][]): string {
  const cols = WIDTHS.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const rows = table.map((cells, r) => {
    const body = cells.map((value, c) => {
      if (value === '') return '';
      const style = r === 0 ? 1 : c >= 4 ? 2 : 0; // header bold; the two step columns are text
      return `<c r="${colName(c)}${r + 1}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
    }).join('');
    return `<row r="${r + 1}">${body}</row>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${NS}" xmlns:r="${REL_NS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${cols}</cols><sheetData>${rows}</sheetData></worksheet>`;
}

/** The sheet rows as an .xlsx file (a ZIP of XML parts). */
export function sheetXlsx(table: string[][], sheetName = 'Play order'): Uint8Array<ArrayBuffer> {
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="${NS}" xmlns:r="${REL_NS}"><sheets><sheet name="${escapeXml(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  return zipSync({
    '[Content_Types].xml': strToU8(CONTENT_TYPES),
    '_rels/.rels': strToU8(ROOT_RELS),
    'xl/workbook.xml': strToU8(workbook),
    'xl/_rels/workbook.xml.rels': strToU8(WORKBOOK_RELS),
    'xl/styles.xml': strToU8(STYLES),
    'xl/worksheets/sheet1.xml': strToU8(sheetXml(table)),
  }, { level: 6 }).slice(); // a plain copy, which a Blob accepts
}

// ---- reading ----

/** The text of an element's own <t> runs, leaving out phonetic (rPh) runs. */
function richText(el: Element): string {
  let out = '';
  for (const t of Array.from(el.getElementsByTagNameNS('*', 't'))) {
    let phonetic = false;
    for (let p: Node | null = t.parentNode; p && p !== el; p = p.parentNode) {
      if ((p as Element).localName === 'rPh') { phonetic = true; break; }
    }
    if (!phonetic) out += t.textContent ?? '';
  }
  return out;
}

const childOf = (el: Element, local: string): Element | undefined =>
  Array.from(el.getElementsByTagNameNS('*', local)).find((e) => e.parentNode === el);

/** A column's index from its letters: A = 0, Z = 25, AA = 26. */
function colIndex(letters: string): number {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** A parsed XML part, or null when it is not well-formed. Refuses DOCTYPE declarations before parsing anything. */
function xmlPart(bytes: Uint8Array | undefined): Document | null {
  if (!bytes) return null;
  const text = strFromU8(bytes);
  if (/<!DOCTYPE/i.test(text)) throw new Error('doctype');
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  return doc.getElementsByTagName('parsererror').length ? null : doc;
}

export type XlsxRead = { table: string[][] } | { problem: string };

/**
 * Read the first sheet of an .xlsx file as rows of text (the header first). Anything unexpected gives a problem
 * message rather than an exception; the file itself is never trusted beyond its cell text.
 */
export function readSheetXlsx(bytes: Uint8Array): XlsxRead {
  if (bytes.length > MAX_XLSX_BYTES) return { problem: 'That workbook is too large to be a play-order sheet.' };
  const bad = 'That file could not be read as a play-order sheet (it must be an Excel .xlsx workbook).';
  let refused = '';
  let total = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        if (refused) return false;
        const wanted = f.name === 'xl/workbook.xml' || f.name === 'xl/_rels/workbook.xml.rels' || f.name === 'xl/sharedStrings.xml' || /^xl\/worksheets\/[^/]+\.xml$/.test(f.name);
        if (!wanted) return false;
        if (f.originalSize > MAX_PART_BYTES || (f.originalSize > 1024 * 1024 && f.originalSize > f.size * MAX_RATIO)) { refused = 'a part unpacks too far'; return false; }
        total += f.originalSize;
        if (total > MAX_UNPACKED_BYTES) { refused = 'it unpacks too far'; return false; }
        return true;
      },
    });
  } catch {
    return { problem: bad };
  }
  if (refused) return { problem: `That workbook is too large to be a play-order sheet (${refused}).` };
  try {
    const wb = xmlPart(files['xl/workbook.xml']);
    const sheetEl = wb?.getElementsByTagNameNS('*', 'sheet')[0];
    if (!sheetEl) return { problem: 'That workbook has no sheet in it.' };
    const rid = sheetEl.getAttributeNS(REL_NS, 'id') || sheetEl.getAttribute('r:id') || '';
    const rels = xmlPart(files['xl/_rels/workbook.xml.rels']);
    const rel = Array.from(rels?.getElementsByTagNameNS('*', 'Relationship') ?? []).find((r) => r.getAttribute('Id') === rid);
    const target = rel?.getAttribute('Target') ?? '';
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
    const sheetBytes = files[path];
    if (!sheetBytes) return { problem: 'That workbook has no first sheet in it.' };

    const sst = xmlPart(files['xl/sharedStrings.xml']);
    const shared = Array.from(sst?.getElementsByTagNameNS('*', 'si') ?? [], (si) => richText(si));
    const sheet = xmlPart(sheetBytes);
    if (!sheet) return { problem: bad };

    const rows: string[][] = [];
    let chars = 0;
    for (const row of Array.from(sheet.getElementsByTagNameNS('*', 'row'))) {
      const rn = Number(row.getAttribute('r')) || rows.length + 1;
      if (rn < 1 || rn > MAX_SHEET_ROWS + 1) return { problem: `That sheet has more than ${MAX_SHEET_ROWS} rows.` };
      const cells: string[] = rows[rn - 1] ?? [];
      for (const c of Array.from(row.getElementsByTagNameNS('*', 'c'))) {
        const m = /^([A-Z]{1,3})\d+$/.exec(c.getAttribute('r') ?? '');
        const ci = m ? colIndex(m[1]) : cells.length;
        if (ci < 0 || ci > 255) continue;
        const type = c.getAttribute('t') ?? 'n';
        let value: string;
        if (type === 'inlineStr') {
          const is = childOf(c, 'is');
          value = is ? richText(is) : '';
        } else {
          const v = childOf(c, 'v')?.textContent ?? '';
          if (type === 's') {
            const i = Number(v);
            value = Number.isInteger(i) && i >= 0 && i < shared.length ? shared[i] : '';
          } else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
          else value = v; // numbers, text formulas' results, errors and dates: their text
        }
        chars += value.length;
        if (chars > MAX_SHEET_CHARS) return { problem: 'That sheet is too large to be a play-order sheet.' };
        cells[ci] = value;
      }
      rows[rn - 1] = cells;
    }
    // a rectangular table: the writer leaves out empty cells at the end of a row
    const width = Math.max(0, ...rows.map((r) => r?.length ?? 0));
    const table: string[][] = [];
    for (let i = 0; i < rows.length; i++) table.push(Array.from({ length: width }, (_, c) => rows[i]?.[c] ?? ''));
    return { table };
  } catch {
    return { problem: bad };
  }
}
