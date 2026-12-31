import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installYm2612 } from './built-module.test-util';
import { FULL_SCALE, HANDLE_NONE, type EnvelopeSlot } from './ym2612-eg';
import { loadYm2612Module, type FmOperator, type Ym2612Module } from './ym2612-module';

const PITCH = { fnum: 644, block: 4 };
/** A note whose key scale is not that of `PITCH`. */
const HIGHER = { fnum: 700, block: 5 };

const operator = (
  [ar, dr, sr, rr, sl, tl]: number[], ssg: Partial<FmOperator> = {},
): FmOperator => ({
  attack_rate: ar, decay_rate: dr, sustain_rate: sr, release_rate: rr,
  sustain_level: sl, total_level: tl, key_scale: 1, multiple: 1, detune: 0,
  ssg_type_envelope_control: 0, ssg_enable: false,
  amplitude_modulation_enable: false, ...ssg,
});
const OPS = {
  ordinary: operator([20, 12, 9, 7, 4, 10]),
  steep: operator([31, 31, 20, 15, 13, 0]),
  'very long': operator([31, 31, 4, 7, 0, 0]),
  silent: operator([31, 31, 9, 7, 0, 120]),
  'cut short': operator([10, 31, 31, 15, 1, 0]),
};
const OP = OPS.ordinary;

let eg: Ym2612Module;
let slot: EnvelopeSlot;

beforeAll(async () => {
  installYm2612();
  eg = await loadYm2612Module();
});
beforeEach(() => {
  slot = new eg.EnvelopeSlot();
  eg.beginEnvelopeFrame();
});
afterEach(() => slot.delete());

function setUp(op = OP) {
  slot.set(op, PITCH, 0);
  return slot.curve();
}

const plot = (spanMs: number) => ({ min: { x: 5, y: 10 }, max: { x: 405, y: 110 }, spanMs });

/** One line of JSON, numbers to three decimals. */
const line = (value: unknown) =>
  JSON.stringify(value, (_key, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v));

it.each([
  [0, ['attack_rate', 'total_level']],
  [1, ['decay_rate', 'sustain_level']],
  [2, ['sustain_rate']],
  [3, ['release_rate']],
  [HANDLE_NONE, []],
])('names the registers handle %i sets', (handle, keys) => {
  expect(eg.handleKeys(handle)).toEqual(keys);
});

describe.each(Object.entries(OPS))('the %s curve', (_name, op) => {
  it('is decoded, with its cursor and its handles', () => {
    const curve = setUp(op);
    const cursors = [[5, -1], [100, 5], [300, 150]].map(([on, off]) =>
      line(slot.cursor(HIGHER, on, off, curve.spanMs)),
    );
    const handles = slot.handles(plot(curve.spanMs)).map(line);
    expect({ curve: line(curve), cursors, handles }).toMatchSnapshot();
  });
});

describe('a curve', () => {
  it('has the levels of its registers', () => {
    const { peakOut, sustainOut, spanMs, warning } = setUp();
    expect([peakOut, sustainOut, warning]).toEqual([10 * 8, 10 * 8 + 4 * 32, '']);
    expect(spanMs).toBeGreaterThan(0);
  });

  it('follows the SSG-EG switch and type', () => {
    const vertices = [{}, { ssg_enable: true }, { ssg_enable: true, ssg_type_envelope_control: 2 }]
      .map((ssg) => {
        setUp({ ...OP, ...ssg });
        const { warning, spanMs } = setUp({ ...OP, ...ssg });
        expect(warning).toMatch('ssg_enable' in ssg ? /SSG-EG/ : /^$/);
        return line([...slot.heldTrace(spanMs, spanMs).vertices]);
      });
    expect(new Set(vertices).size).toBe(3);
  });
});

describe('a held note', () => {
  it('traces the envelope through its phases', () => {
    const { spanMs, peakOut } = setUp();
    const { vertices, runs } = slot.heldTrace(spanMs, Infinity);
    expect(runs.map(({ key }) => key)).toEqual(['attack_rate', 'decay_rate', 'sustain_rate']);
    expect(runs[0].first).toBe(0);
    expect((runs[2].first + runs[2].count) * 2).toBe(vertices.length);
    expect([...vertices.slice(0, 2)]).toEqual([0, FULL_SCALE]);
    expect(vertices[runs[1].first * 2 + 1]).toBe(peakOut);
    expect(vertices[vertices.length - 2]).toBeLessThanOrEqual(spanMs);
  });

  it('is traced on its own curve once a frame has built it', () => {
    const { spanMs } = setUp();
    eg.beginEnvelopeFrame();
    const other = new eg.EnvelopeSlot();
    other.set(OP, PITCH, 0);
    expect(slot.heldTrace(spanMs, spanMs, HIGHER).vertices).toHaveLength(0);
    expect(slot.cursor(HIGHER, 10, -1, spanMs)).toMatchObject({ ms: 10, sharesReference: false });
    expect(slot.heldTrace(spanMs, spanMs, HIGHER).vertices.length).toBeGreaterThan(2);
    // One frame builds one curve, over all slots.
    expect(other.cursor(HIGHER, 10, -1, spanMs)).toBeNull();
    other.delete();
  });

  it('is gone once it has faded out after the release', () => {
    const { spanMs } = setUp();
    expect(slot.cursor(PITCH, 60_000, 50_000, spanMs)).toMatchObject({
      sharesReference: true, fade: 0, finished: true,
    });
    expect(slot.releaseTrace(spanMs, 0, 0, Infinity, PITCH).length).toBeGreaterThan(2);
    expect(eg.voiceExpired(-1)).toBe(false);
    expect(eg.voiceExpired(1e6)).toBe(true);
  });

  it('is released from the level and the place it had', () => {
    const { spanMs } = setUp();
    const { releaseFromMs, releaseOriginMs, ms } = slot.cursor(PITCH, 300, 150, spanMs)!;
    const release = slot.releaseTrace(spanMs, releaseFromMs, releaseOriginMs, ms, PITCH);
    expect([release[0], release.at(-2)]).toEqual([150, 300]);
    const [level] = release.slice(1);
    const held = slot.heldTrace(spanMs, 150, PITCH).vertices;
    expect(held.at(-1)).toBeCloseTo(level, 0);
  });
});

describe('handles', () => {
  it('are found, held and dragged where they are drawn', () => {
    const { spanMs } = setUp();
    const handles = slot.handles(plot(spanMs));
    expect(handles.map(({ shown }) => shown)).toEqual([true, true, true, true]);
    handles.forEach(({ x, y }, handle) => expect(slot.nearest(x, y)).toBe(handle));
    expect(slot.nearest(399, 11)).toBe(HANDLE_NONE);
    expect(slot.grab(HANDLE_NONE)).toBe(false);
    expect(slot.grab(1)).toBe(true);
    expect(slot.drag(0, 0)).toEqual({});

    const values = slot.drag(40, 20);
    expect(values.sustain_level).toBeGreaterThan(OP.sustain_level);
    for (const key of Object.keys(values)) expect(eg.handleKeys(1)).toContain(key);
  });

  it('are absent until they are laid out', () => {
    setUp();
    expect(slot.nearest(8, 18)).toBe(HANDLE_NONE);
    expect(slot.grab(0)).toBe(false);
  });
});

it('is read from the heap after it has grown', () => {
  const { spanMs } = setUp();
  const before = [...slot.heldTrace(spanMs, spanMs).vertices];
  const { buffer } = eg.HEAPU8;
  eg._free(eg._malloc(buffer.byteLength));
  expect(eg.HEAPU8.buffer).not.toBe(buffer);
  expect([...slot.heldTrace(spanMs, spanMs).vertices]).toEqual(before);
});
