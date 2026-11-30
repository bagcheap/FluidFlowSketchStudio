import { describe, expect, it } from 'vitest';
import { defaultToolStyle } from '../src/model/defaults';
import type { TextElement } from '../src/model/types';
import { fitShapeToText, fitTextHeight } from '../src/store/commands';
import { layoutText } from '../src/engine/text';

const box = (text: string, w: number, h: number): TextElement => ({
  id: 't1', type: 'text', x: 0, y: 0, w, h, rotation: 0, locked: false, groupIds: [], seed: 1,
  style: defaultToolStyle('text').style ?? ({} as TextElement['style']), text,
  textStyle: { ...defaultToolStyle('text').textStyle },
} as TextElement);

describe('a text box keeps the width it was given', () => {
  it('editing keeps its width; the height follows the wrapped text', () => {
    const long = 'RFC 8693 token exchange (2nd outbound step): client_id/secret of External Client App + subject_token = OBO token';
    const e = fitTextHeight(box(long, 226, 40)) as TextElement;
    expect(e.w).toBe(226);
    const pad = e.textStyle.padding;
    expect(e.h).toBeGreaterThan(40);
    expect(e.h).toBeCloseTo(Math.ceil(layoutText(long, e.textStyle, 226 - pad * 2 + 1).height + pad * 2), 0);
  });

  it('a new text box still starts at its natural width (fitShapeToText, as before)', () => {
    const e = fitShapeToText(box('short', 20, 20)) as TextElement;
    expect(e.w).toBeGreaterThan(20);
  });
});
