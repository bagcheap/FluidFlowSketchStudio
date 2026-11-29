// Inspector ▸ Play order: whether the selected arrows are in the play order, and for one arrow its steps: the request
// (F, when it plays) and the response (B, for a round trip). Typing a step moves the other steps to make room, or closes
// the gap it leaves (store/sequence `setStep`).
import { useEffect, useState } from 'react';
import type { ConnectorElement } from '../model/types';
import { keyText } from '../model/playlist';
import { resolveConnectorAnim } from '../engine/animation';
import { useDoc } from '../store/docStore';
import * as cmd from '../store/commands';
import { Row, Section, Toggle } from './controls';

/** A step typed into a field; it commits on Enter or when the field loses focus, and shows the document's step otherwise. */
function StepField({ label, value, onCommit, hint, placeholder }: { label: string; value: string; onCommit: (text: string) => boolean; hint?: string; placeholder?: string }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => {
    if (text.trim() === value) return;
    if (!onCommit(text)) setText(value); // refused: show the step that is there
  };
  return (
    <Row label={label} hint={hint}>
      <input
        className="step-field"
        aria-label={label}
        value={text}
        placeholder={placeholder ?? 'out'}
        inputMode="decimal"
        size={6}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); (e.target as HTMLInputElement).blur(); } }}
      />
    </Row>
  );
}

export function PlayOrderSection({ arrows }: { arrows: ConnectorElement[] }) {
  const inOrder = arrows.filter((c) => !!c.seq?.on && !!c.seq.f);
  const one = arrows.length === 1 ? arrows[0] : null;
  const held = one?.seq && !one.seq.on ? one.seq : null; // taken out of the order, its step kept
  const docAnim = useDoc((s) => s.doc.animation);
  // a round trip is the animation's direction, whatever the arrowheads are
  const roundTrip = !!one && resolveConnectorAnim(docAnim, one).direction === 'roundTrip';
  const step = one?.seq?.f ? keyText(one.seq.f) : '';
  const response = one?.seq?.b ? keyText(one.seq.b) : '';
  return (
    <Section title="Play order" defaultOpen={!!one?.seq?.f || inOrder.length > 0}>
      <Toggle
        label="In the play order"
        checked={inOrder.length === arrows.length && arrows.length > 0}
        onChange={(v) => cmd.setInOrderSelection(v)}
        hint="In the play order, an arrow lights up in its step, one after another. Turning an arrow's animation off takes it out (its step is kept)."
      />
      {one && (
        <>
          <StepField
            label="Step"
            value={step}
            placeholder="out"
            hint="The step it lights up in (4, or 8.1 for a sub-step). Arrows with the same step light up together. Moving a step makes room for it, or closes the gap it leaves."
            onCommit={(text) => cmd.setArrowStep(one.id, 'f', text)}
          />
          {roundTrip && (
            <>
              <StepField
                label="Response"
                value={response}
                placeholder="none"
                hint="The step the response (the way back) lights up in, in the response colour. It plays after the request, and the arrowhead stays at the target."
                onCommit={(text) => cmd.setArrowStep(one.id, 'b', text)}
              />
              {one.seq?.f && !one.seq.b && <button className="btn small" onClick={() => cmd.addResponseStep(one.id)}>Add a response step</button>}
              {one.seq?.b && <button className="btn small" onClick={() => cmd.setArrowStep(one.id, 'b', '')}>Remove the response step</button>}
            </>
          )}
          {held && <p className="note">Out of the play order, so it keeps its step ({keyText(held.f!)}) and animates on its own. Tick “In the play order” to use it again.</p>}
        </>
      )}
      {!one && arrows.length > 1 && <p className="note">{inOrder.length} of {arrows.length} arrows are in the play order. Select one arrow to see and set its step.</p>}
    </Section>
  );
}
