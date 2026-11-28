// Labels are text (phase 3): what a label says never changes the play order. The numbers that used to live in labels
// are read once, when a Mermaid diagram is imported, and the order is then the arrows' own.
import { beforeEach, describe, expect, it } from 'vitest';
import { applyPlaySteps } from './playHelpers';
import { defaultToolStyle, makeConnector, makeShape, newDocument } from '../src/model/defaults';
import { mapElements, useDoc } from '../src/store/docStore';
import { afterDelete, importMermaid } from '../src/store/commands';
import { readPlaySteps, setPlayOrder, playStepLabels } from '../src/store/sequence';
import { toMermaid } from '../src/export/mermaidExport';
import { checkAnimation } from '../src/lint/playAudit';
import type { ConnectorElement, DiagramElement, FlowDocument } from '../src/model/types';

function chain(labels: string[]) {
  const t = defaultToolStyle('shape:rectangle');
  const s = labels.map((_, i) => makeShape('rectangle', i * 200, 0, 100, 60, t));
  const a = labels.slice(0, -1).map((text, i) => ({ ...makeConnector({ x: 0, y: 0, elementId: s[i].id }, { x: 0, y: 0, elementId: s[i + 1].id }, defaultToolStyle('arrow')), text }) as ConnectorElement);
  const doc: FlowDocument = { ...newDocument(), elements: [...s, ...a] };
  return { doc, ids: a.map((c) => c.id) };
}
const D = () => useDoc.getState();
const text = (d: FlowDocument, id: string) => (d.elements.find((e) => e.id === id) as ConnectorElement).text;

describe('labels are text', () => {
  beforeEach(() => D().load(newDocument()));

  it('typing a number into a label does not move anything in the play order', () => {
    const { doc, ids } = chain(['ask', 'answer', 'done']);
    D().load(applyPlaySteps(doc, [[ids[0]], [ids[1]]]));
    D().commit((d) => mapElements(d, [ids[0]], (e) => ({ ...e, text: '1. ask' }) as DiagramElement));
    D().commit((d) => mapElements(d, [ids[1]], (e) => ({ ...e, text: '5. answer' }) as DiagramElement));
    expect(readPlaySteps(D().doc)).toEqual([[ids[0]], [ids[1]]]);
    expect(text(D().doc, ids[1])).toBe('5. answer'); // the text is kept as typed, even when it disagrees with the order
  });

  it('deleting an arrow in the order closes its step; the labels keep their numbers', () => {
    const { doc, ids } = chain(['a', 'b', 'c', 'd']);
    const d = applyPlaySteps(doc, [[ids[0]], [ids[1]], [ids[2]]]);
    D().load({ ...d, elements: d.elements.map((e) => (e.type === 'connector' && e.id === ids[0] ? { ...e, text: '1. first' } : e)) });
    const before = D().doc;
    const after = { ...before, elements: before.elements.filter((e) => e.id !== ids[1]) };
    const r = afterDelete(before, after);
    expect(readPlaySteps(r)).toEqual([[ids[0]], [ids[2]]]);
    expect(playStepLabels(r).get(ids[2])).toBe('2'); // the gap is closed in the order
    expect(text(r, ids[0])).toBe('1. first'); // and the label is untouched
  });

  it('the audit has no label checks: a number in a label is only text', () => {
    const { doc, ids } = chain(['a', 'b', 'c']);
    const d = applyPlaySteps({ ...doc, elements: doc.elements.map((e) => (e.id === ids[0] ? { ...e, text: '9. weird' } : e)) } as FlowDocument, [[ids[0]], [ids[1]]]);
    expect(checkAnimation(d).map((i) => i.rule)).not.toContain('label-mismatch');
  });

  it('a Mermaid import reads the step numbers once: they become the order, and the labels keep only their words', () => {
    importMermaid('graph LR\n  A -->|1. ask| B\n  B -->|2. answer| C\n  C -->|4a. up| D\n  C -->|4b. down| E');
    const d = D().doc;
    const arrows = d.elements.filter((e): e is ConnectorElement => e.type === 'connector' && !!e.text);
    expect(arrows.map((c) => c.text).sort()).toEqual(['ask', 'answer', 'up', 'down'].sort());
    const byText = (t: string) => arrows.find((c) => c.text === t)!.id;
    expect(readPlaySteps(d)).toEqual([[byText('ask')], [byText('answer')], [byText('up'), byText('down')]]);
  });

  it('a Mermaid import with a single numbered arrow keeps the label and makes no order (one number isn\'t an order)', () => {
    importMermaid('graph LR\n  A -->|1. only| B\n  B --> C');
    const d = D().doc;
    expect(d.elements.some((e) => e.type === 'connector' && e.text === '1. only')).toBe(true);
    expect(readPlaySteps(d)).toEqual([]);
  });

  it('a sequence diagram plays its messages in the order the text gives them', () => {
    const { doc, ids } = chain(['x', 'y', 'z']);
    const r = setPlayOrder(doc, [ids[1], ids[0]], true);
    expect(readPlaySteps(r.doc)).toEqual([[ids[1]], [ids[0]]]);
    expect(readPlaySteps(setPlayOrder(doc, [ids[1], ids[0]]).doc)).toEqual([[ids[0]], [ids[1]]]); // reading order by default
  });

  it('exported Mermaid carries the order in the labels, so importing it again keeps the order', () => {
    const { doc, ids } = chain(['ask', 'answer', 'done']);
    const d = applyPlaySteps(doc, [[ids[0]], [ids[1]]]);
    const mermaid = toMermaid(d);
    expect(mermaid).toContain('1. ask');
    expect(mermaid).toContain('2. answer');
    D().load(newDocument());
    importMermaid(mermaid);
    const back = D().doc;
    const arrows = back.elements.filter((e): e is ConnectorElement => e.type === 'connector' && !!e.text);
    expect(arrows.map((c) => c.text).sort()).toEqual(['answer', 'ask']);
    expect(readPlaySteps(back).map((g) => g.map((id) => arrows.find((c) => c.id === id)!.text))).toEqual([['ask'], ['answer']]);
  });
});
