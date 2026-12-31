import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeAudioContext {
  state = 'suspended';
  sampleRate = 44_100;
  baseLatency = 0.01;
  outputLatency = 0.02;
  /** The audio session's type when the context was created. */
  sessionType = (navigator as { audioSession?: { type: string } }).audioSession?.type;
  async resume() { this.state = 'running'; }
  async suspend() { this.state = 'suspended'; }
  async close() { this.state = 'closed'; }
}

let audioContext: typeof import('./audio-context');

beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('window', { addEventListener: () => {} });
  audioContext = await import('./audio-context');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('getSharedAudioContext', () => {
  it('sets the audio session to playback before it creates the context', () => {
    const session = { type: 'auto' };
    vi.stubGlobal('navigator', { audioSession: session });

    const context = audioContext.getSharedAudioContext() as unknown as FakeAudioContext;

    expect(context.sessionType).toBe('playback');
  });

  it('creates the context without an audio session', () => {
    vi.stubGlobal('navigator', {});

    expect(audioContext.getSharedAudioContext()).toBeInstanceOf(FakeAudioContext);
  });
});

describe('the debug hook', () => {
  const hook = () => window.__megammlAudioDebug!;

  it('is empty before there is a context or a player', () => {
    expect({ ...hook() }).toEqual({
      current: null, contexts: [], latencyMs: null,
      worklet: false, playing: false, frame: -1, heardFrame: -1, lastReport: null,
    });
  });

  it('follows the contexts', async () => {
    await audioContext.resumeSharedAudioContext();
    const first = { id: 1, state: 'running', sampleRate: 44_100, closedAt: null };
    expect(hook().current).toMatchObject(first);
    expect(hook().latencyMs).toBeCloseTo(30);

    await audioContext.suspendSharedAudioContext();
    expect(hook().current).toMatchObject({ ...first, state: 'suspended' });

    await audioContext.closeSharedAudioContext();
    expect(hook().current).toBeNull();
    expect(audioContext.peekSharedAudioContext()).toBeNull();
    audioContext.getSharedAudioContext();
    expect(hook().contexts).toMatchObject([
      { id: 1, state: 'closed', closedAt: expect.any(Number) },
      { id: 2, state: 'suspended', closedAt: null },
    ]);
  });
});
