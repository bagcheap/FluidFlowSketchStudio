import { describe, expect, it } from 'vitest';
import { applyPlaySteps } from './playHelpers';
import { makeLookup, playSchedule, renderDocumentAtTime } from '../src/engine/render';
import { connectorPath } from '../src/engine/connectors';
import { resolveConnectorAnim } from '../src/engine/animation';
import { defaultToolStyle, makeConnector, makeShape, newDocument } from '../src/model/defaults';
import { parseDocument, serializeDocument } from '../src/model/schema';
import { afterDelete, clearAllPlayOrder, importMermaid, playInLabelOrder, playOrderClick } from '../src/store/commands';
import { useDoc } from '../src/store/docStore';
import { keysOfGroups, labelStep, labelSteps, playStepLabels, readPlaySteps, togglePlay, writeKeys } from '../src/store/sequence';
import type { ConnectorElement, FlowDocument } from '../src/model/types';

const HL = '#3b82f6';
function fourArrows() {
  const t = defaultToolStyle('shape:rectangle');
  const shapes = [0, 1, 2, 3, 4].map((i) => makeShape('rectangle', i * 200, 0, 100, 60, t));
  const arrows = [0, 1, 2, 3].map((i) => makeConnector({ x: 0, y: 0, elementId: shapes[i].id }, { x: 0, y: 0, elementId: shapes[i + 1].id }, defaultToolStyle('arrow')));
  const doc: FlowDocument = { ...newDocument(), elements: [...shapes, ...arrows] };
  return { doc, ids: arrows.map((a) => a.id) };
}
const lit = (doc: FlowDocument, id: string, t: number) =>
  renderDocumentAtTime(doc, t).items.find((i) => i.id === id)!.parts.some((p) => p.k === 'line' && (p as { color: string }).color === HL);
const seqOf = (doc: FlowDocument, id: string) => (doc.elements.find((e) => e.id === id) as ConnectorElement).seq;

describe('set play order', () => {
  it('clicks build steps; Shift joins the last step; clicking a playing arrow again takes it out', () => {
    const { doc, ids } = fourArrows();
    const click = (d: FlowDocument, i: number, together = false) => togglePlay(d, ids[i], together).doc;
    let d = click(doc, 0);
    d = click(d, 1);
    d = click(d, 2, true);
    expect(readPlaySteps(d)).toEqual([[ids[0]], [ids[1], ids[2]]]);
    d = click(d, 3);
    expect(readPlaySteps(d)).toEqual([[ids[0]], [ids[1], ids[2]], [ids[3]]]);
    d = click(d, 0); // out: later steps move up
    expect(readPlaySteps(d)).toEqual([[ids[1], ids[2]], [ids[3]]]);
    expect(seqOf(d, ids[0])?.on).toBe(false); // its number is kept, hidden
    d = click(d, 1);
    d = click(d, 2); // the step empties and the one after it moves up
    expect(readPlaySteps(d)).toEqual([[ids[3]]]);
    expect(togglePlay(doc, ids[0], true).doc.elements.find((e) => e.id === ids[0])).toMatchObject({ seq: { on: true, f: [1] } }); // Shift on the first click starts the order
  });

  it('deleting an arrow in the order closes its step up, whatever its label says (a message with no number)', () => {
    const { doc, ids } = fourArrows();
    const d = applyPlaySteps(doc, [[ids[0]], [ids[1]], [ids[2]], [ids[3]]]);
    const after = { ...d, elements: d.elements.filter((e) => e.id !== ids[1]) };
    const r = afterDelete(d, after);
    expect(readPlaySteps(r.doc)).toEqual([[ids[0]], [ids[2]], [ids[3]]]);
    expect(playStepLabels(r.doc).get(ids[3])).toBe('3'); // no gap at 2
  });

  it('the order is stored in the arrows and read back exactly (also from a saved file)', () => {
    const { doc, ids } = fourArrows();
    const steps = [[ids[2]], [ids[0], ids[3]], [ids[1]]];
    const d = applyPlaySteps(doc, steps);
    expect(readPlaySteps(d)).toEqual(steps);
    expect(readPlaySteps(parseDocument(serializeDocument(d)).doc)).toEqual(steps);
  });

  it('plays in that order; arrows in one step light up together', () => {
    const { doc, ids } = fourArrows();
    const d = { ...applyPlaySteps(doc, [[ids[2]], [ids[0], ids[3]], [ids[1]]]), animation: { ...doc.animation, duration: 6, loop: true, seamless: true } };
    const at = (f: number) => ids.map((id) => lit(d, id, 6 * f));
    expect(at(0.15)).toEqual([false, false, true, false]); // step 1
    expect(at(0.48)).toEqual([true, false, false, true]); // step 2: two together
    expect(at(0.8)).toEqual([false, true, false, false]); // step 3
  });

  it('arrows outside the playlist keep their own animation; an arrow whose animation is off stays still; clearing takes every arrow out', () => {
    const { doc, ids } = fourArrows();
    const d = applyPlaySteps(doc, [[ids[0]], [ids[1]]]);
    const { win, steps } = playSchedule(d);
    expect(steps.map((g) => g.ids)).toEqual([[ids[0]], [ids[1]]]); // only the playlist's arrows play in steps
    expect(win.has(ids[2])).toBe(false);
    const L = d.animation.duration;
    expect(Array.from({ length: 40 }, (_, k) => lit(d, ids[2], (k / 40) * L)).some(Boolean)).toBe(true); // it loops on its own
    const still = { ...d, elements: d.elements.map((e) => (e.id === ids[1] ? { ...e, anim: { mode: 'none' as const } } : e)) } as FlowDocument;
    for (let k = 0; k < 40; k++) expect(lit(still, ids[1], (k / 40) * L)).toBe(false); // animation off: never lights up
    expect([0.5, 1, 1.5, 2].some((t) => lit(doc, ids[2], t))).toBe(true); // without an order it animates as usual
    const cleared = applyPlaySteps(d, []);
    expect(ids.every((id) => !seqOf(cleared, id))).toBe(true);
  });

  it('a hidden arrow (taken out of the playlist) stays still and keeps its number', () => {
    const { doc, ids } = fourArrows();
    const d = applyPlaySteps(doc, [[ids[0]], [ids[1]]]);
    const hidden = togglePlay(d, ids[0], false).doc;
    expect(seqOf(hidden, ids[0])).toMatchObject({ on: false, f: [1] });
    expect(playSchedule(hidden).win.has(ids[0])).toBe(false);
    expect(readPlaySteps(hidden)).toEqual([[ids[1]]]);
  });

  it('clicking arrows in the editor builds the order, one undo step each, and sets the loop length', () => {
    const { doc, ids } = fourArrows();
    useDoc.getState().replace(() => ({ ...doc, animation: { ...doc.animation, duration: 2 } }));
    playOrderClick(ids[3], false);
    playOrderClick(ids[1], false);
    playOrderClick(ids[0], true);
    expect(readPlaySteps(useDoc.getState().doc)).toEqual([[ids[3]], [ids[0], ids[1]]]); // within a step: document order (they play together)
    const now = useDoc.getState().doc;
    expect(now.animation.duration).toBeCloseTo(Math.ceil(playSchedule(now).seconds * 10) / 10, 5); // the loop fits the steps
    useDoc.getState().undo();
    expect(readPlaySteps(useDoc.getState().doc)).toEqual([[ids[3]], [ids[1]]]);
    clearAllPlayOrder();
    expect(readPlaySteps(useDoc.getState().doc)).toEqual([]);
  });

  it('every arrow moves at the same speed, however long it is; more arrows make a longer loop', () => {
    const t = defaultToolStyle('shape:rectangle');
    const a = makeShape('rectangle', 0, 0, 80, 60, t), b = makeShape('rectangle', 160, 0, 80, 60, t), c = makeShape('rectangle', 900, 0, 80, 60, t);
    const short = makeConnector({ x: 0, y: 0, elementId: a.id }, { x: 0, y: 0, elementId: b.id }, defaultToolStyle('arrow'));
    const long = makeConnector({ x: 0, y: 0, elementId: b.id }, { x: 0, y: 0, elementId: c.id }, defaultToolStyle('arrow'));
    const base: FlowDocument = { ...newDocument(), elements: [a, b, c, short, long] };
    const d = applyPlaySteps(base, [[short.id], [long.id]]);
    const s = playSchedule(d);
    const lookup = makeLookup(d, null);
    const travel = (id: string) => { const c = d.elements.find((e) => e.id === id) as ConnectorElement; const len = connectorPath(c, lookup).length; return len + Math.min(resolveConnectorAnim(d.animation, c).highlightLength, len); };
    const speed = (id: string) => { const [x, y] = s.win.get(id)!; return travel(id) / ((y - x) * s.seconds); };
    expect(speed(long.id) / speed(short.id)).toBeCloseTo(1, 6);
    const dur = (id: string) => { const [x, y] = s.win.get(id)!; return y - x; };
    expect(dur(long.id) / dur(short.id)).toBeGreaterThan(3);
    expect(playSchedule(applyPlaySteps({ ...base, elements: [...base.elements, { ...short, id: 'extra' }] }, [[short.id], [long.id], ['extra']])).seconds).toBeGreaterThan(s.seconds);
  });

  it('two-headed arrows play out and back; one-headed ones the way they point', () => {
    const { doc, ids } = fourArrows();
    const both = doc.elements.map((e) => (e.id === ids[1] ? { ...(e as ConnectorElement), startHead: 'arrow' as const } : e));
    const d = applyPlaySteps({ ...doc, elements: both }, [[ids[0]], [ids[1]]]);
    const dir = (id: string) => (d.elements.find((e) => e.id === id) as ConnectorElement).anim?.direction;
    expect(dir(ids[1])).toBe('roundTrip');
    expect(dir(ids[0]) ?? 'forward').toBe('forward');
  });

  it('imported two-headed arrows play out and back (flowchart <-->, sequence <<->>)', () => {
    const conns = () => useDoc.getState().doc.elements.filter((e): e is ConnectorElement => e.type === 'connector' && !!e.text);
    useDoc.getState().replace((d) => ({ ...d, elements: [] }));
    importMermaid('graph LR\n  A <-->|both| B\n  B -->|one| C');
    const f = conns();
    expect(f.find((c) => c.text === 'both')!.anim?.direction).toBe('roundTrip');
    expect(f.find((c) => c.text === 'one')!.anim?.direction ?? 'forward').not.toBe('roundTrip');
    useDoc.getState().replace((d) => ({ ...d, elements: [] }));
    importMermaid('sequenceDiagram\n  A<<->>B: sync\n  A->>B: call');
    const q = conns();
    expect(q.find((c) => c.text === 'sync')!.anim?.direction).toBe('roundTrip');
    expect(q.find((c) => c.text === 'call')!.anim?.direction ?? 'forward').toBe('forward');
  });

  it('reads step numbers at the start of labels', () => {
    expect(labelStep('1. Access Portal')).toEqual({ n: 1, sub: '', depth: 0, path: '' });
    expect(labelStep('8a. Live MS Graph')).toEqual({ n: 8, sub: 'a', depth: 0, path: '' });
    expect(labelStep('  12B) Thing')).toEqual({ n: 12, sub: 'b', depth: 0, path: '' });
    expect(labelStep('3: call')).toEqual({ n: 3, sub: '', depth: 0, path: '' });
    expect(labelStep('4 - go')).toEqual({ n: 4, sub: '', depth: 0, path: '' });
    expect(labelStep('7')).toEqual({ n: 7, sub: '', depth: 0, path: '' });
    expect(labelStep('8a.1. Query & Enforce SPO ACLs')).toEqual({ n: 8, sub: 'a', depth: 1, path: '.1' });
    expect(labelStep('4.2.1 deeper')).toEqual({ n: 4, sub: '', depth: 2, path: '.2.1' });
    for (const t of ['2FA check', 'v2 API', 'Login', '', '1234. too long', '4ab. two letters']) expect(labelStep(t), t).toBeNull();
  });

  it('label order: numbers in order, same number with letters together; an unnumbered arrow follows the one before it', () => {
    const { doc, ids } = fourArrows();
    const named = ['6b. later', '4a. first', 'not numbered', '6a. later too'];
    const d = { ...doc, elements: doc.elements.map((e) => { const i = ids.indexOf(e.id); return i < 0 ? e : { ...e, text: named[i] }; }) } as FlowDocument;
    // step 4: 4a; then the unnumbered arrow out of the shape 4a leads into (a sub-step of 4); step 6: 6a and 6b together
    expect(labelSteps(d)).toEqual([[ids[1]], [ids[2]], [ids[3], ids[0]]]);
    const keys = writeKeys(d, keysOfGroups(d, labelSteps(d)), { reset: true, travel: true });
    expect(playStepLabels(keys)).toEqual(new Map([[ids[1], '4'], [ids[2], '4.1'], [ids[0], '6a'], [ids[3], '6b']]));
  });

  it('badges name arrows that share a step with letters', () => {
    const { doc, ids } = fourArrows();
    const d = writeKeys(doc, new Map([[ids[0], [4]], [ids[1], [4]], [ids[2], [4]], [ids[3], [5]]]), { reset: true });
    expect(playStepLabels(d)).toEqual(new Map([[ids[0], '4a'], [ids[1], '4b'], [ids[2], '4c'], [ids[3], '5']]));
  });

  it('Play in label order, and imported flowcharts with numbered labels, play 1, 2, 3, 4a+4b, 5', () => {
    useDoc.getState().replace((d) => ({ ...d, elements: [] }));
    importMermaid('graph LR\n  A -->|1. one| B\n  B -->|2. two| C\n  C -->|3. three| D\n  D -->|4a. left| E\n  D -->|4b. right| F\n  E -->|5. five| G\n  G --> H');
    const doc = useDoc.getState().doc;
    const byText = (t: string) => doc.elements.find((e) => e.type === 'connector' && e.text === t)!.id;
    const plain = doc.elements.find((e) => e.type === 'connector' && !e.text) as ConnectorElement;
    // the unnumbered G --> H follows step 5 (which leads into G)
    const want = [[byText('1. one')], [byText('2. two')], [byText('3. three')], [byText('4a. left'), byText('4b. right')], [byText('5. five')], [plain.id]];
    expect(readPlaySteps(doc)).toEqual(want); // ordered on import
    clearAllPlayOrder();
    expect(readPlaySteps(useDoc.getState().doc)).toEqual([]);
    playInLabelOrder();
    expect(readPlaySteps(useDoc.getState().doc)).toEqual(want);
    useDoc.getState().replace((d) => ({ ...d, elements: [] }));
    importMermaid('graph LR\n  A -->|1. only| B\n  B --> C');
    expect(readPlaySteps(useDoc.getState().doc)).toEqual([]); // fewer than two numbered arrows: no order
  });

  it('unnumbered arrows fanning out after a numbered one play together right after it; one with nothing leading in joins last (rule 1)', () => {
    useDoc.getState().replace((d) => ({ ...d, elements: [] }));
    importMermaid('flowchart LR\n  U <-->|1. Ask| A\n  A <-->|2a. Query| G\n  A <-->|2b. Query| S\n  G -->|Enforces ACLs| P & Q & R\n  P --> Z\n  X -->|Unrelated| Y\n  A -->|3. Answer| U');
    const doc = useDoc.getState().doc;
    const conns = doc.elements.filter((e): e is ConnectorElement => e.type === 'connector');
    const by = (t: string) => conns.filter((c) => c.text === t).map((c) => c.id);
    const name = (id: string) => (doc.elements.find((e) => e.id === id) as { text: string }).text;
    const pz = conns.find((c) => !c.text)!.id; // P --> Z follows the fan-out in turn
    const lone = by('Unrelated')[0];
    expect(readPlaySteps(doc)).toEqual([by('1. Ask'), [...by('2a. Query'), ...by('2b. Query')], by('Enforces ACLs'), [pz], by('3. Answer'), [lone]]);
    expect(name(lone)).toBe('Unrelated');
    expect(seqOf(doc, lone)).toMatchObject({ on: true });
    const hl = (id: string, t: number) => {
      const c = conns.find((x) => x.id === id)!;
      const colour = resolveConnectorAnim(doc.animation, c).highlightColor;
      return renderDocumentAtTime(doc, t).items.find((i) => i.id === id)!.parts.some((p) => p.k === 'line' && (p as { color: string }).color === colour);
    };
    const L = doc.animation.duration;
    expect(Array.from({ length: 40 }, (_, k) => hl(lone, (k / 40) * L)).some(Boolean)).toBe(true); // it animates on its own
    const { win } = playSchedule(doc);
    expect(win.get(lone)![0]).toBeGreaterThan(win.get(by('3. Answer')[0])![0]); // it plays last
    const fan = by('Enforces ACLs');
    expect(new Set(fan.map((id) => win.get(id)![0])).size).toBe(1);
    expect(win.get(fan[0])![0]).toBeGreaterThan(win.get(by('2a. Query')[0])![0]);
    expect(win.get(fan[0])![0]).toBeLessThan(win.get(by('3. Answer')[0])![0]);
  });

  it('dotted sub-steps (8a.1, 8a.2…) play together after step 8 and before 9', () => {
    useDoc.getState().replace((d) => ({ ...d, elements: [] }));
    importMermaid('flowchart LR\n  A -->|7. seven| B\n  B <-->|8a. Graph| G\n  G <-->|8a.2. OneDrive| OD\n  G <-->|8a.1. SPO| SPO\n  B <-->|8b. SNOW| S\n  G <-->|8a.10. Tenth| X\n  B -->|9. nine| A');
    const doc = useDoc.getState().doc;
    const txt = (id: string) => (doc.elements.find((e) => e.id === id) as { text: string }).text;
    expect(readPlaySteps(doc).map((g) => g.map(txt).sort())).toEqual([['7. seven'], ['8a. Graph', '8b. SNOW'], ['8a.1. SPO', '8a.10. Tenth', '8a.2. OneDrive'], ['9. nine']]);
  });
});
