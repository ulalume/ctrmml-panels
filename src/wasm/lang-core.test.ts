// The rules are tested in language-server-ctrmml. These cases hold what the
// callers rely on: result shapes, null results and UTF-16 columns.

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { loadLangCore } from './built-module.test-util';
import {
  buildPreviewMml,
  completionPlan,
  cursorContext,
  extractInstrumentBlock,
  fillMeasureEdit,
  fillMeasurePlan,
  leadingTracks,
  previewNoteAt,
  psgTokens,
  scanTimeSignature,
  transpose,
} from './lang-core';

beforeAll(loadLangCore);

it('is loaded again after a failure', async () => {
  vi.resetModules();
  const { initLangCore } = await import('./lang-core');
  await expect(initLangCore(new Uint8Array())).rejects.toThrow();
  const { loadLangCore: load } = await import('./built-module.test-util');
  await load();
});

const JA = "A 'あ' ";

describe('transpose', () => {
  it('returns the edit in UTF-16 columns', () => {
    const text = `${JA}o4 cd e`;
    const start = text.indexOf('c');
    expect(transpose(text, 0, start, 0, start + 2, true)).toEqual({
      range: { start: { line: 0, character: start }, end: { line: 0, character: start + 2 } },
      new_text: 'c+d+',
    });
  });

  it('is null without notes in the range', () => {
    expect(transpose('A o4 r4 d', 0, 5, 0, 7, false)).toBeNull();
  });
});

it.each([
  ['A o4 cdefg', { numerator: 4, denominator: 4 }],
  ['#timesig 3/4 ; pref\nA c', { numerator: 3, denominator: 4 }],
  ['#timesig no\nA c', null],
])('reads the time signature of %j', (text, expected) => {
  expect(scanTimeSignature(text)).toEqual(expected);
});

describe('measures', () => {
  const PPQN = 48;
  const fill = (text: string, tick: number) =>
    fillMeasureEdit(text, 0, text.length, tick, PPQN)!;

  it('are filled at the position', () => {
    const text = `${JA}c1 |`;
    const end = { line: 0, character: text.length };
    expect(fill(text, 192).edit).toEqual({ range: { start: end, end }, new_text: 'r1 |' });
    expect(fill(`${JA}c4`, 48).edit.new_text).toBe('r2. |');
    expect(fill(`${JA}c1`, 192).edit.new_text).toBe(' |');
  });

  it.each([
    ['A c4 |', 0, true],
    ['@1 psg 15>0:10', 0, false],
    ['#title x', 0, false],
    ['#timesig no\nA c4', 1, false],
  ])('can be filled in %j, line %i: %j', (text, line, expected) => {
    const end = text.split('\n')[line].length;
    expect(fillMeasurePlan(text, line, end) !== null).toBe(expected);
    if (!expected) expect(fillMeasureEdit(text, line, end, 0, PPQN)).toBeNull();
  });
});

describe('notes', () => {
  it('are found as they are typed after Japanese text', () => {
    const text = `${JA}o4 cd+`;
    const hit = previewNoteAt(text, 0, text.length - 1, '+')!;
    expect(hit.midi).toBe(previewNoteAt('A o4 cd+', 0, 7, '+')!.midi);
    expect(text.slice(hit.pulse_start, hit.pulse_end)).toBe('d+');
    expect(previewNoteAt('A o4 c ; d', 0, 9, 'd')).toBeNull();
  });

  it('have the context before the position', () => {
    const text = "J 'あ' 'mode 1' c";
    expect(cursorContext(text, 0, text.length)).toMatchObject({ tracks: [9], noise_mode: 1 });
    expect(cursorContext(`#title x\n${text}`, 0, 8)).toBeNull();
  });
});

it('completes every chord on a root in braces', () => {
  const plan = completionPlan('{c', 0, 2, { chord_stack_mode: 'stack_up' });
  const items = 'done' in plan ? plan.done.items : [];
  expect(items.map(({ label, insert }) => `${label} ${insert.text}`)).toEqual([
    'C5 c/g}', 'C2 c/d}', 'C3 c/e}', 'C4 c/f}', 'C6 c/a}', 'C7 c/b}',
    'Chord (3 notes) c/e/g}', 'Chord (4 notes) c/e/g/b}',
    'Cm c/e-/g}', 'Cdim c/e-/g-}', 'Caug c/e/g+}', 'Csus2 c/d/g}', 'Csus4 c/f/g}', 'C4th c/f/b-}',
    'CM7 c/e/g/b}', 'C7 c/e/g/b-}', 'Cm7 c/e-/g/b-}', 'CmM7 c/e-/g/b}', 'Cm7b5 c/e-/g-/b-}',
    'Cdim7 c/e-/g-/a}', 'C6 c/e/g/a}', 'Cadd9 c/e/g/>d}', 'C4th c/f/b-/>e-}',
  ]);
});

describe('tracks and instruments', () => {
  const TEXT = '#platform megadrive\n@3 psg 15>0:10 | 8 / 2\nGH @3 c\n';

  it('lists the tracks of a selector', () => {
    expect(leadingTracks('A*12 c')).toEqual([
      { track_id: 0, start: 0, end: 1 },
      { track_id: 12, start: 1, end: 4 },
    ]);
    expect(leadingTracks('  c')).toEqual([]);
  });

  it('extracts a definition and builds its preview', () => {
    const block = extractInstrumentBlock(TEXT, 1, 'psg')!;
    expect(block).toEqual({
      instrument_number: 3,
      instrument_type: 'psg',
      mml_text: TEXT.split('\n')[1],
      start_line: 1,
      end_line: 1,
    });
    expect(buildPreviewMml(TEXT, block, 'G')).toContain(`${block.mml_text}\n\nG @3`);
    expect(extractInstrumentBlock(TEXT, 1, 'fm')).toBeNull();
    expect(extractInstrumentBlock(TEXT, 2, 'psg')).toBeNull();
  });

  it('finds the definition around a line, whatever the line ends', () => {
    const body = ' 31 0 0 15 0 20 0 1 0 0\n'.repeat(4);
    const text = `${TEXT}@4 fm 7 0\n${body}A c\n`;
    for (const source of [text, text.replaceAll('\n', '\r\n')]) {
      expect(extractInstrumentBlock(source, 3, 'fm')).toMatchObject({
        instrument_number: 4,
        mml_text: `@4 fm 7 0\n${body}`.trimEnd(),
        start_line: 3,
        end_line: 7,
      });
    }
    expect(extractInstrumentBlock(text, 5, 'psg')).toBeNull();
  });

  it('reads the tokens of an envelope', () => {
    const range = (line: number, start: number, end: number) => ({
      start: { line, character: start },
      end: { line, character: end },
    });
    expect(psgTokens('@3 psg l:2 15>0 8 ; あ\n | x /')).toEqual([
      { kind: 'default_length', length: 2, range: range(0, 7, 10) },
      { kind: 'volume', value: 15, target: 0, length: 16, range: range(0, 11, 15) },
      { kind: 'volume', value: 8, target: 8, length: 2, range: range(0, 16, 17) },
      { kind: 'loop', range: range(1, 1, 2) },
      { kind: 'unknown', range: range(1, 3, 4) },
      { kind: 'sustain', range: range(1, 5, 6) },
    ]);
    expect(psgTokens('@1 fm')).toBeNull();
  });
});
