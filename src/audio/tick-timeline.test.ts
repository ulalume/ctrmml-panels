import { describe, expect, it } from 'vitest';
import { TickTimeline } from './tick-timeline';

describe('TickTimeline', () => {
  it('is 0 with no entries', () => {
    const timeline = new TickTimeline();
    expect(timeline.ticksAt(1000)).toBe(0);
    expect(timeline.latest()).toBeNull();
  });

  it('gives the ticks of the last entry at or before a frame', () => {
    const timeline = new TickTimeline();
    timeline.add(1000, 96);
    timeline.add(1512, 100);
    timeline.add(2024, 104);

    expect(timeline.ticksAt(1000)).toBe(96);
    expect(timeline.ticksAt(1511)).toBe(96);
    expect(timeline.ticksAt(1512)).toBe(100);
    expect(timeline.ticksAt(2023)).toBe(100);
    expect(timeline.ticksAt(5000)).toBe(104);
    expect(timeline.latest()).toEqual({ frame: 2024, ticks: 104 });
  });

  it('gives the first entry\'s ticks before it, the start of the song', () => {
    const timeline = new TickTimeline();
    timeline.add(1000, 960);
    timeline.add(1512, 970);
    expect(timeline.ticksAt(400)).toBe(960);
  });

  it('moves evenly between the uneven steps of the player', () => {
    const timeline = new TickTimeline();
    const step = 13 / 16; // ticks for each of the player's 60 updates a second
    for (let frame = 0; frame <= 44_100 * 4; frame += 512) {
      timeline.add(frame, Math.floor(Math.floor(frame / 735) * step));
    }
    const positions = Array.from({ length: 120 }, (_, i) => timeline.positionAt((60 + i) * 735));
    const steps = positions.slice(1).map((position, i) => position - positions[i]);
    expect(Math.min(...steps)).toBeGreaterThan(step * 0.9);
    expect(Math.max(...steps)).toBeLessThan(step * 1.1);
    positions.forEach((position, i) => {
      expect(Math.abs(position - timeline.ticksAt((60 + i) * 735))).toBeLessThan(1.5);
    });
  });

  it('has the position of the first entry before it, and follows the last one', () => {
    const timeline = new TickTimeline();
    expect(timeline.positionAt(400)).toBe(0);
    timeline.add(1000, 960);
    expect(timeline.positionAt(5000)).toBe(960);
    timeline.add(1512, 970);
    expect(timeline.positionAt(400)).toBeCloseTo(960);
    expect(timeline.positionAt(1256)).toBeCloseTo(965);
    expect(timeline.positionAt(2024)).toBeCloseTo(980);
  });

  it('starts over when cleared', () => {
    const timeline = new TickTimeline();
    timeline.add(1000, 96);
    timeline.clear();
    expect(timeline.ticksAt(1000)).toBe(0);
    timeline.add(9000, 4);
    expect(timeline.ticksAt(9000)).toBe(4);
  });

  it('keeps answering for recent frames while old entries are dropped', () => {
    const timeline = new TickTimeline();
    for (let i = 0; i < 10_000; i++) timeline.add(i * 512, i);
    expect(timeline.ticksAt(9_999 * 512)).toBe(9_999);
    expect(timeline.ticksAt(9_500 * 512 + 100)).toBe(9_500);
    expect(timeline.latest()).toEqual({ frame: 9_999 * 512, ticks: 9_999 });
  });
});
