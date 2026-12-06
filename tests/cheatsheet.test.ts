import { describe, expect, it } from 'vitest';
import { defaultToolStyle, makeConnector, makeShape, newDocument } from '../src/model/defaults';
import { withRefs } from '../src/model/playlist';
import type { ConnectorElement, FlowDocument } from '../src/model/types';
import { applyCheatsheet, cheatsheetCsv, csvCell, MAX_SHEET_CHARS, parseCheatsheet, parseCsv, sheetSeparator } from '../src/export/cheatsheet';

const ref = (doc: FlowDocument, text: string) => (doc.elements.find((e) => e.type === 'connector' && e.text === text) as ConnectorElement).ref!;
const arrow = (doc: FlowDocument, text: string) => doc.elements.find((e): e is ConnectorElement => e.type === 'connector' && e.text === text)!;

/** Login → Dashboard (step 1), Dashboard → Logout (step 2), Logout → Login (round trip 3 / 5), Login → Logout (out of the order, hidden 7). */
function diagram(): FlowDocument {
  const t = defaultToolStyle('shape:rectangle');
  const a = makeShape('rectangle', 0, 0, 100, 60, t); a.text = 'Login';
  const b = makeShape('rectangle', 300, 0, 100, 60, t); b.text = 'Dashboard';
  const c = makeShape('rectangle', 600, 0, 100, 60, t); c.text = 'Logout';
  const at = (x: { id: string }) => ({ x: 0, y: 0, elementId: x.id });
  const arrows = [
    { ...makeConnector(at(a), at(b), defaultToolStyle('arrow')), text: 'sign in', seq: { on: true, f: [1] } },
    { ...makeConnector(at(b), at(c), defaultToolStyle('arrow')), text: 'sign out', seq: { on: true, f: [2] } },
    { ...makeConnector(at(c), at(a), defaultToolStyle('arrow')), text: 'check', seq: { on: true, f: [3], b: [5] } },
    { ...makeConnector(at(a), at(c), defaultToolStyle('arrow')), text: 'skip', seq: { on: false, f: [7] } },
  ];
  return withRefs({ ...newDocument(), elements: [a, b, c, ...arrows] }) as FlowDocument;
}

describe('CSV cells and parsing', () => {
  it('quotes only what needs it', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a, b')).toBe('"a, b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell(' padded ')).toBe('" padded "');
    expect(csvCell('two\nlines')).toBe('two lines');
  });

  it('keeps text a spreadsheet would run as a formula as plain text', () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('-5')).toBe("'-5");
    expect(csvCell('@cmd')).toBe("'@cmd");
  });

  it('parses quoted fields, doubled quotes, CRLF and LF line ends', () => {
    expect(parseCsv('a,"b,c",d\r\n"x""y",\n')).toEqual([['a', 'b,c', 'd'], ['x"y', '']]);
    expect(parseCsv('"line\nbreak",z')).toEqual([['line\nbreak', 'z']]);
  });
});

describe('sheets saved with other separators', () => {
  it('reads the separator from the first line: commas, semicolons or tabs', () => {
    expect(sheetSeparator('ref,request,response\r\n')).toBe(',');
    expect(sheetSeparator('ref;request;response\r\n')).toBe(';');
    expect(sheetSeparator('ref\trequest\tresponse\r\n')).toBe('\t');
    expect(sheetSeparator('ref,request\n')).toBe(',');
    expect(sheetSeparator('nothing here\n')).toBe(',');
  });

  it('ignores separators inside quoted header text', () => {
    expect(sheetSeparator('"a;b;c;d;e",ref,request,response\n')).toBe(',');
  });

  it('a semicolon sheet (European Excel) applies just like a comma one', () => {
    const doc = diagram();
    const sheet = `\uFEFFref;from;label;to;request;response\r\nA0001;Login;"sign in; then, wait";Dashboard;8.1;\r\n`;
    const p = parseCheatsheet(sheet);
    expect(p.problems).toEqual([]);
    expect(p.rows).toEqual([{ line: 2, ref: 'A0001', request: [8, 1], response: null }]);
    expect(arrow(applyCheatsheet(doc, p.rows).doc, 'sign in').seq).toEqual({ on: true, f: [8, 1] });
  });

  it('a tab-separated sheet (copied out of a spreadsheet) is read too', () => {
    const p = parseCheatsheet('ref\trequest\tresponse\r\na0002\t4\t6\r\n');
    expect(p.problems).toEqual([]);
    expect(p.rows).toEqual([{ line: 2, ref: 'A0002', request: [4], response: [6] }]);
  });

  it('a header with no separator the parser knows is still refused, and says which ones it accepts', () => {
    const p = parseCheatsheet('ref|request|response\nA0001|4|\n');
    expect(p.rows).toEqual([]);
    expect(p.problems[0]).toContain('commas, semicolons or tabs');
  });
});

describe('the cheatsheet export', () => {
  it('writes a byte-order mark, a header and one row per arrow, sorted by reference', () => {
    const doc = diagram();
    const text = cheatsheetCsv(doc);
    expect(text.startsWith('﻿')).toBe(true);
    const rows = parseCsv(text.slice(1).trim());
    expect(rows[0]).toEqual(['ref', 'from', 'label', 'to', 'request', 'response']);
    expect(rows.slice(1).map((r) => r[0])).toEqual(['A0001', 'A0002', 'A0003', 'A0004']);
  });

  it('gives each arrow its ends, label and steps; out-of-order arrows have a blank request', () => {
    const rows = parseCsv(cheatsheetCsv(diagram()).slice(1).trim());
    expect(rows[1]).toEqual(['A0001', 'Login', 'sign in', 'Dashboard', '1', '']);
    expect(rows[2]).toEqual(['A0002', 'Dashboard', 'sign out', 'Logout', '2', '']);
    expect(rows[3]).toEqual(['A0003', 'Logout', 'check', 'Login', '3', '5']);
    expect(rows[4]).toEqual(['A0004', 'Login', 'skip', 'Logout', '', '']);
  });
});

describe('reading a sheet back', () => {
  it('round-trips: the exported sheet applied to the same steps changes nothing', () => {
    const doc = diagram();
    const parsed = parseCheatsheet(cheatsheetCsv(doc));
    expect(parsed.problems).toEqual([]);
    const r = applyCheatsheet(doc, parsed.rows);
    expect(r.problems).toEqual([]);
    expect(r.changed).toBe(0);
    expect(r.doc).toBe(doc);
  });

  it('restores steps that were cleared, matched by reference even when labels change', () => {
    const doc = diagram();
    const cleared: FlowDocument = { ...doc, elements: doc.elements.map((e) => (e.type === 'connector' ? { ...e, seq: undefined } : e)) };
    // the sheet is edited in a spreadsheet: labels change, references do not
    const sheet = cheatsheetCsv(doc).replace('sign in', 'LOG IN NOW');
    const r = applyCheatsheet(cleared, parseCheatsheet(sheet).rows);
    expect(r.problems).toEqual([]);
    expect(r.changed).toBe(3); // A0004 has no steps to restore (its blank request leaves it alone)
    expect(arrow(r.doc, 'sign in').seq).toEqual({ on: true, f: [1] });
    expect(arrow(r.doc, 'check').seq).toEqual({ on: true, f: [3], b: [5] });
    expect(cheatsheetCsv(r.doc)).toBe(cheatsheetCsv(doc));
  });

  it('a blank request takes an arrow out of the order and keeps its numbers hidden', () => {
    const doc = diagram();
    const sheet = 'ref,request,response\r\n' + `${ref(doc, 'sign in')},,\r\n`;
    const r = applyCheatsheet(doc, parseCheatsheet(sheet).rows);
    expect(r.problems).toEqual([]);
    expect(arrow(r.doc, 'sign in').seq).toEqual({ on: false, f: [1] });
    expect(cheatsheetCsv(r.doc)).toContain('A0001,Login,sign in,Dashboard,,');
  });

  it('a request puts an out-of-order arrow back in, with its response when one is given', () => {
    const doc = diagram();
    const sheet = `ref,request,response\r\n${ref(doc, 'skip')},6,8\r\n`;
    const r = applyCheatsheet(doc, parseCheatsheet(sheet).rows);
    expect(arrow(r.doc, 'skip').seq).toEqual({ on: true, f: [6], b: [8] });
  });

  it('accepts a sheet with a byte-order mark, CRLF, lower-case references and sub-steps', () => {
    const doc = diagram();
    const sheet = `﻿Ref,Request,Response\r\na0001,8.1,\r\n`;
    const p = parseCheatsheet(sheet);
    expect(p.problems).toEqual([]);
    expect(p.rows).toEqual([{ line: 2, ref: 'A0001', request: [8, 1], response: null }]);
    expect(arrow(applyCheatsheet(doc, p.rows).doc, 'sign in').seq).toEqual({ on: true, f: [8, 1] });
  });

  it('reports every kind of bad row with its line, and changes nothing', () => {
    const doc = diagram();
    const cases: [string, RegExp][] = [
      ['ref,request,response\nhello,1,', /not an arrow reference/],
      ['ref,request,response\nA0001,x,', /request "x" is not a step/],
      ['ref,request,response\nA0001,1,y', /response "y" is not a step/],
      ['ref,request,response\nA0001,3,2', /must come after its request/],
      ['ref,request,response\nA0001,,4', /has a response step but no request step/],
      ['ref,request,response\nA0001,1,\nA0001,2,', /listed twice/],
      ['ref,request\nA0001,1', /needs the columns ref, request and response/],
    ];
    for (const [sheet, message] of cases) {
      const p = parseCheatsheet(sheet);
      expect(p.problems.join(' ')).toMatch(message);
    }
    // a reference that is well formed but not on this page
    const unknown = applyCheatsheet(doc, parseCheatsheet('ref,request,response\nA9999,1,').rows);
    expect(unknown.problems[0]).toMatch(/A9999 is not an arrow on this page/);
    expect(unknown.doc).toBe(doc);
  });

  it('refuses a locked arrow that would change, and leaves the diagram as it was', () => {
    const doc = diagram();
    const locked: FlowDocument = { ...doc, elements: doc.elements.map((e) => (e.type === 'connector' && e.text === 'sign in' ? { ...e, locked: true } : e)) };
    const sheet = `ref,request,response\n${ref(doc, 'sign in')},2,\n`;
    const r = applyCheatsheet(locked, parseCheatsheet(sheet).rows);
    expect(r.problems[0]).toMatch(/is locked/);
    expect(r.doc).toBe(locked);
  });

  it('is all or nothing: one bad row stops the good ones from being applied', () => {
    const doc = diagram();
    const sheet = `ref,request,response\n${ref(doc, 'sign in')},5,\nA9999,1,\n`;
    const r = applyCheatsheet(doc, parseCheatsheet(sheet).rows);
    expect(r.problems.length).toBe(1);
    expect(r.doc).toBe(doc);
    expect(r.changed).toBe(0);
  });

  it('refuses files that are far too large', () => {
    const p = parseCheatsheet('ref,request,response\n' + 'x'.repeat(MAX_SHEET_CHARS));
    expect(p.problems[0]).toMatch(/too large/);
    expect(p.rows).toEqual([]);
  });
});
