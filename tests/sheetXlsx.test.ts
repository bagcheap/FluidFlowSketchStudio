import { describe, expect, it } from 'vitest';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { defaultToolStyle, makeConnector, makeShape, newDocument } from '../src/model/defaults';
import { withRefs } from '../src/model/playlist';
import type { FlowDocument } from '../src/model/types';
import { applyCheatsheet, cheatsheetTable, parseSheetTable } from '../src/export/cheatsheet';
import { MAX_XLSX_BYTES, readSheetXlsx, sheetXlsx } from '../src/export/xlsx';

/** Login → Dashboard as 1.10 (a sub-step of 10), Dashboard → Login as 2 with reply 4, one out of the order. */
function diagram(): FlowDocument {
  const t = defaultToolStyle('shape:rectangle');
  const a = makeShape('rectangle', 0, 0, 100, 60, t); a.text = 'Login';
  const b = makeShape('rectangle', 300, 0, 100, 60, t); b.text = 'Dashboard';
  const at = (x: { id: string }) => ({ x: 0, y: 0, elementId: x.id });
  const arrows = [
    { ...makeConnector(at(a), at(b), defaultToolStyle('arrow')), text: 'sign in', seq: { on: true, f: [1, 10] } },
    { ...makeConnector(at(b), at(a), defaultToolStyle('arrow')), text: 'a < b & "c" \'d\'\nline two', seq: { on: true, f: [2], b: [4] } },
    { ...makeConnector(at(a), at(b), defaultToolStyle('arrow')), text: '=SUM(1,2)', seq: { on: false, f: [9] } },
  ];
  return withRefs({ ...newDocument(), elements: [a, b, ...arrows] }) as FlowDocument;
}

/** A ZIP of text parts, as the bytes a workbook would be. */
const zipOf = (parts: Record<string, string>) => new Uint8Array(zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(v)]))));
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const workbook = `<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId7"/></sheets></workbook>`;
const rels = `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId7" Type="${REL}/worksheet" Target="/xl/worksheets/sheet1.xml"/></Relationships>`;

describe('the workbook we write', () => {
  it('is a ZIP of the parts a workbook needs, with one sheet named Play order', () => {
    const files = unzipSync(new Uint8Array(sheetXlsx(cheatsheetTable(diagram()))));
    expect(Object.keys(files).sort()).toEqual(['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml']);
    const wb = new TextDecoder().decode(files['xl/workbook.xml']);
    expect(wb).toContain('name="Play order"');
  });

  it('freezes the header row, bolds it, and keeps the two step columns as text', () => {
    const files = unzipSync(new Uint8Array(sheetXlsx(cheatsheetTable(diagram()))));
    const sheet = new TextDecoder().decode(files['xl/worksheets/sheet1.xml']);
    expect(sheet).toContain('<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>');
    expect(sheet).toContain('<c r="A1" s="1" t="inlineStr"><is><t xml:space="preserve">ref</t></is></c>');
    expect(sheet).toMatch(/<c r="E2" s="2" t="inlineStr"><is><t xml:space="preserve">1\.10<\/t><\/is><\/c>/);
    const styles = new TextDecoder().decode(files['xl/styles.xml']);
    expect(styles).toContain('numFmtId="49"');
  });
});

describe('the workbook round trip', () => {
  it('reads back exactly the rows it was written from', () => {
    const table = cheatsheetTable(diagram());
    const read = readSheetXlsx(new Uint8Array(sheetXlsx(table)));
    expect('table' in read).toBe(true);
    expect((read as { table: string[][] }).table).toEqual(table);
  });

  it('keeps a sub-step of 10 exactly (1.10 is not read as 1.1)', () => {
    const table = (readSheetXlsx(new Uint8Array(sheetXlsx(cheatsheetTable(diagram())))) as { table: string[][] }).table;
    const row = table.find((r) => r[2] === 'sign in')!;
    expect(row[4]).toBe('1.10');
    const parsed = parseSheetTable(table);
    expect(parsed.problems).toEqual([]);
    expect(parsed.rows.find((r) => r.request && r.request.join('.') === '1.10')).toBeTruthy();
    expect(applyCheatsheet(diagram(), parsed.rows).changed).toBe(0);
  });

  it('keeps text that a spreadsheet would run as a formula as plain text, and cleans line breaks', () => {
    const table = cheatsheetTable(diagram());
    expect(table.some((r) => r[2] === '=SUM(1,2)')).toBe(true);
    expect(table.some((r) => r[2] === 'a < b & "c" \'d\' line two')).toBe(true);
    const read = (readSheetXlsx(new Uint8Array(sheetXlsx(table))) as { table: string[][] }).table;
    expect(read).toEqual(table);
  });
});

describe('reading a workbook saved by a spreadsheet', () => {
  /** Shared strings (one with rich-text runs and a phonetic run, which must be left out), a number cell, and an absolute sheet path. */
  const shared = `<sst xmlns="${NS}"><si><t>ref</t></si><si><t>from</t></si><si><t>label</t></si><si><t>to</t></si><si><t>request</t></si><si><r><t>res</t></r><rPh sb="0" eb="1"><t>X</t></rPh><r><t>ponse</t></r></si><si><t>A0001</t></si><si><t>Login</t></si><si><t>sign in</t></si><si><t>Dashboard</t></si></sst>`;
  const sheet = `<worksheet xmlns="${NS}"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>4</v></c><c r="F1" t="s"><v>5</v></c></row><row r="2"><c r="A2" t="s"><v>6</v></c><c r="B2" t="s"><v>7</v></c><c r="C2" t="s"><v>8</v></c><c r="D2" t="s"><v>9</v></c><c r="E2"><v>1.1</v></c></row></sheetData></worksheet>`;

  it('reads shared strings (rich text joined, phonetic runs left out) and number cells as their text', () => {
    const read = readSheetXlsx(zipOf({ 'xl/workbook.xml': workbook, 'xl/_rels/workbook.xml.rels': rels, 'xl/sharedStrings.xml': shared, 'xl/worksheets/sheet1.xml': sheet }));
    expect(read).toEqual({ table: [['ref', 'from', 'label', 'to', 'request', 'response'], ['A0001', 'Login', 'sign in', 'Dashboard', '1.1', '']] });
    expect(parseSheetTable((read as { table: string[][] }).table).rows).toEqual([{ line: 2, ref: 'A0001', request: [1, 1], response: null }]);
  });

  it('reads inline strings and a relative sheet target', () => {
    const inline = `<worksheet xmlns="${NS}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>ref</t></is></c><c r="B1" t="inlineStr"><is><t>request</t></is></c><c r="C1" t="inlineStr"><is><t>response</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>A0002</t></is></c><c r="B2" t="inlineStr"><is><t>4</t></is></c></row></sheetData></worksheet>`;
    const relRel = rels.replace('/xl/worksheets/sheet1.xml', 'worksheets/sheet1.xml');
    const read = readSheetXlsx(zipOf({ 'xl/workbook.xml': workbook, 'xl/_rels/workbook.xml.rels': relRel, 'xl/worksheets/sheet1.xml': inline }));
    expect(read).toEqual({ table: [['ref', 'request', 'response'], ['A0002', '4', '']] });
  });
});

describe('refusing what is not a play-order workbook', () => {
  it('bytes that are not a ZIP, and a document declaring a DOCTYPE', () => {
    expect(readSheetXlsx(new Uint8Array([1, 2, 3]))).toEqual({ problem: expect.stringContaining('Excel .xlsx') });
    const hostile = `<!DOCTYPE worksheet [<!ENTITY x "boom">]><worksheet xmlns="${NS}"><sheetData/></worksheet>`;
    const read = readSheetXlsx(zipOf({ 'xl/workbook.xml': workbook, 'xl/_rels/workbook.xml.rels': rels, 'xl/worksheets/sheet1.xml': hostile }));
    expect(read).toEqual({ problem: expect.stringContaining('Excel .xlsx') });
  });

  it('a workbook with no sheet, or a sheet its relationships do not point at', () => {
    expect(readSheetXlsx(zipOf({ 'xl/workbook.xml': `<workbook xmlns="${NS}"><sheets/></workbook>` }))).toEqual({ problem: 'That workbook has no sheet in it.' });
    expect(readSheetXlsx(zipOf({ 'xl/workbook.xml': workbook, 'xl/_rels/workbook.xml.rels': rels }))).toEqual({ problem: 'That workbook has no first sheet in it.' });
  });

  it('a file larger than the limit, without reading it', () => {
    expect(readSheetXlsx(new Uint8Array(MAX_XLSX_BYTES + 1))).toEqual({ problem: 'That workbook is too large to be a play-order sheet.' });
  });

  it('a part that unpacks far beyond its size (a zip bomb) is refused', () => {
    const bomb = `<worksheet xmlns="${NS}"><sheetData/><!--${' '.repeat(3 * 1024 * 1024)}--></worksheet>`;
    const read = readSheetXlsx(zipOf({ 'xl/workbook.xml': workbook, 'xl/_rels/workbook.xml.rels': rels, 'xl/worksheets/sheet1.xml': bomb }));
    expect(read).toEqual({ problem: expect.stringContaining('too large') });
  });
});
