import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AudibleClock } from './audible-frame';
import type { PlayerCommand, PlayerEvent } from './player-protocol';

const node = vi.hoisted(() => ({
  posted: [] as PlayerCommand[],
  listener: null as ((event: PlayerEvent) => void) | null,
  ready: Promise.resolve(),
  context: null as AudibleClock | null,
  dropped: 0,
  /** What became of the audio context, and after which command. */
  output: [] as string[],
}));
const saveChipType = vi.hoisted(() => vi.fn());

vi.mock('./player-node', () => ({
  compilePlayerWasm: async () => {},
  dropPlayerNode: () => void node.dropped++,
  ensurePlayerNode: () => node.ready,
  playerContext: () => node.context,
  postPlayerCommand: (command: PlayerCommand) => void node.posted.push(command),
  setPlayerEventListener: (fn: (event: PlayerEvent) => void) => {
    node.listener = fn;
  },
}));
vi.mock('./audio-context', () => ({
  closeSharedAudioContext: async () =>
    void node.output.push(`closed after ${node.posted.at(-1)?.type}`),
  peekSharedAudioContext: () => null,
  resumeSharedAudioContext: async () => {},
  setPlaybackDiagnostic: () => {},
  suspendSharedAudioContext: async () =>
    void node.output.push(`suspended after ${node.posted.at(-1)?.type}`),
}));
vi.mock('../settings/panel-prefs', () => ({ ym2612ChipType: { set: saveChipType } }));

let playback: typeof import('./playback');

beforeEach(async () => {
  vi.resetModules();
  vi.useRealTimers();
  node.posted = [];
  node.ready = Promise.resolve();
  node.context = null;
  node.dropped = 0;
  node.output = [];
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
    setTimeout(() => callback(performance.now()), 16));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  playback = await import('./playback');
});

function emit(event: PlayerEvent): void {
  node.listener!(event);
}

function song(byte: number): ArrayBuffer {
  return new Uint8Array([byte]).buffer;
}

/** The session of the load posted `index`th. */
function session(index = 0): number {
  const loads = node.posted.filter((command) => command.type === 'load');
  return (loads[index] as { session: number }).session;
}

/** Whether a song plays or is starting, which stopAudio() then stops. */
function stopPostsStop(): boolean {
  const before = node.posted.length;
  playback.stopAudio();
  return node.posted.slice(before).some((command) => command.type === 'stop');
}

function settled(promise: Promise<unknown>): { done: boolean } {
  const state = { done: false };
  promise.then(
    () => (state.done = true),
    () => (state.done = true),
  );
  return state;
}

describe('startAudio', () => {
  it('posts the load at once and resolves once the worklet plays it', async () => {
    const started = settled(
      playback.startAudio({
        song: song(1),
        startTick: 96,
        muteMasks: new Map([[0, 5]]),
        stopAtPcmEnd: true,
      }),
    );
    expect(node.posted).toEqual([
      { type: 'load', session: session(), song: song(1), startTick: 96, muteMasks: [[0, 5]], stopAtPcmEnd: true },
    ]);
    await Promise.resolve();
    expect(started.done).toBe(false);

    emit({ type: 'loaded', session: session(), frame: 0, ticks: 0 });
    await vi.waitFor(() => expect(started.done).toBe(true));
    expect(stopPostsStop()).toBe(true);
  });

  it('resolves a start another start supersedes, and ignores its events', async () => {
    const onFinishA = vi.fn();
    const first = playback.startAudio({ song: song(1), startTick: 0, onFinish: onFinishA });
    const second = settled(playback.startAudio({ song: song(2), startTick: 0 }));
    await first;
    expect(node.posted.map((command) => command.type)).toEqual(['load', 'stop', 'load']);

    emit({ type: 'loaded', session: session(0), frame: 0, ticks: 0 });
    emit({ type: 'ended', session: session(0), error: '' });
    await Promise.resolve();
    expect(second.done).toBe(false);
    expect(onFinishA).not.toHaveBeenCalled();

    emit({ type: 'loaded', session: session(1), frame: 0, ticks: 0 });
    await vi.waitFor(() => expect(second.done).toBe(true));
  });

  it('resolves when stopped while the song loads', async () => {
    const onTick = vi.fn();
    const started = playback.startAudio({ song: song(1), startTick: 0, onTick });
    playback.stopAudio();
    await started;

    expect(node.posted.map((command) => command.type)).toEqual(['load', 'stop']);
    vi.useFakeTimers();
    emit({ type: 'loaded', session: session(), frame: 0, ticks: 10 });
    vi.advanceTimersByTime(100);
    expect(onTick).not.toHaveBeenCalled();
  });

  it('posts relinks and mute masks given while the song loads after its load', () => {
    void playback.startAudio({ song: song(1), startTick: 0 });
    playback.relink(song(2));
    playback.setMuteMask(1, 3);

    expect(node.posted).toEqual([
      expect.objectContaining({ type: 'load' }),
      { type: 'relink', song: song(2) },
      { type: 'muteMask', chip: 1, mask: 3 },
    ]);
  });

  it('rejects when the song cannot be loaded', async () => {
    const started = playback.startAudio({ song: song(1), startTick: 0 });
    emit({ type: 'loadFailed', session: session(), error: new TextEncoder().encode('no room') });

    await expect(started).rejects.toThrow('no room');
    expect(stopPostsStop()).toBe(false);
  });

  it('rejects when audio output cannot start', async () => {
    node.ready = Promise.reject(new Error('AudioWorklet is not available.'));
    node.ready.catch(() => {});

    await expect(playback.startAudio({ song: song(1), startTick: 0 })).rejects.toThrow(
      'AudioWorklet is not available.',
    );
    expect(stopPostsStop()).toBe(false);
  });
});

describe('a playing song', () => {
  async function play(request: Partial<Parameters<typeof playback.startAudio>[0]> = {}) {
    const started = playback.startAudio({ song: song(1), startTick: 0, ...request });
    emit({ type: 'loaded', session: session(), frame: 0, ticks: 0 });
    await started;
  }

  it('reports its ticks at the output frame', async () => {
    vi.useFakeTimers();
    const onTick = vi.fn();
    await play({ onTick });
    emit({ type: 'report', session: session(), frame: 512, ticks: 24 });
    node.context = { currentTime: 1, sampleRate: 44_100 };

    vi.advanceTimersByTime(20);

    expect(onTick).toHaveBeenLastCalledWith(24, expect.any(Number));
  });

  it('reports the ticks of the frame being heard, behind the output latency', async () => {
    vi.useFakeTimers();
    const onTick = vi.fn();
    await play({ onTick });
    emit({ type: 'report', session: session(), frame: 22_050, ticks: 24 });
    emit({ type: 'report', session: session(), frame: 44_100, ticks: 48 });
    node.context = { currentTime: 1, sampleRate: 44_100, outputLatency: 0.25 };

    vi.advanceTimersByTime(20);
    expect(onTick).toHaveBeenLastCalledWith(24, expect.closeTo(36));

    node.context = { currentTime: 1, sampleRate: 44_100 };
    vi.advanceTimersByTime(20);
    expect(onTick).toHaveBeenLastCalledWith(48, expect.closeTo(48));
  });

  it('reports the ticks at the output timestamp', async () => {
    vi.useFakeTimers();
    const onTick = vi.fn();
    await play({ onTick });
    emit({ type: 'report', session: session(), frame: 22_050, ticks: 24 });
    emit({ type: 'report', session: session(), frame: 44_100, ticks: 48 });
    node.context = {
      currentTime: 1,
      sampleRate: 44_100,
      getOutputTimestamp: () => ({ contextTime: 0.5, performanceTime: performance.now() }),
    };

    vi.advanceTimersByTime(20);
    expect(onTick).toHaveBeenLastCalledWith(24, expect.any(Number));
  });

  it('finishes with the error text when it ends by itself', async () => {
    const onFinish = vi.fn();
    await play({ onFinish });

    emit({ type: 'ended', session: session(), error: new TextEncoder().encode('PSG panning') });

    expect(onFinish).toHaveBeenCalledWith('PSG panning');
    expect(stopPostsStop()).toBe(false);
  });

  it('reports a fault to the error callback and drops the node', async () => {
    const onError = vi.fn();
    const onFinish = vi.fn();
    playback.setErrorCallback(onError);
    await play({ onFinish });

    emit({ type: 'fault', message: 'unreachable' });

    expect(node.dropped).toBe(1);
    expect(onError).toHaveBeenCalledWith('Playback stopped: audio engine error (unreachable).');
    expect(onFinish).not.toHaveBeenCalled();
    expect(stopPostsStop()).toBe(false);
  });

  it('rejects the start of a song a fault interrupts while it loads', async () => {
    const onError = vi.fn();
    playback.setErrorCallback(onError);
    const started = playback.startAudio({ song: song(1), startTick: 0 });

    emit({ type: 'fault', message: 'unreachable' });

    await expect(started).rejects.toThrow('Playback stopped: audio engine error (unreachable).');
    expect(onError).not.toHaveBeenCalled();
  });

  describe('when the page is hidden', () => {
    let hide: (event: { persisted: boolean }) => void;

    beforeEach(async () => {
      vi.stubGlobal('document', { addEventListener: () => {} });
      vi.stubGlobal('addEventListener', (_type: string, listener: typeof hide) => {
        hide = listener;
      });
      vi.resetModules();
      playback = await import('./playback');
    });
    afterEach(() => void vi.unstubAllGlobals());

    it('finishes, and the output is suspended, if the page may come back', async () => {
      const onFinish = vi.fn();
      await play({ onFinish });
      hide({ persisted: true });
      expect(onFinish).toHaveBeenCalledWith('');
      expect(node.output).toEqual(['suspended after stop']);
      expect(node.dropped).toBe(0);
      expect(stopPostsStop()).toBe(false);
    });

    it('does not keep the output running when its onFinish fails', async () => {
      await play({ onFinish: () => { throw new Error('no UI'); } });
      expect(() => hide({ persisted: true })).toThrow('no UI');
      expect(node.output).toEqual(['suspended after stop']);
    });

    it('stops, and the node and the output are closed, if the page is gone', async () => {
      const onFinish = vi.fn();
      await play({ onFinish });
      hide({ persisted: false });
      expect(onFinish).not.toHaveBeenCalled();
      expect(node.dropped).toBe(1);
      expect(node.output).toEqual(['closed after stop']);
    });
  });
});

it('saves the chip type and posts it', () => {
  playback.setChipType(1);
  expect(saveChipType).toHaveBeenCalledExactlyOnceWith(1);
  expect(node.posted).toEqual([{ type: 'chipType', chipType: 1 }]);
});

describe('preview frames', () => {
  it('are -1 without a worklet', () => {
    expect(playback.previewWriteFrame()).toBe(-1);
    expect(playback.previewPlayedFrame()).toBe(-1);
  });

  it('write at the current frame and play at the frame being heard', () => {
    node.context = { currentTime: 1, sampleRate: 44_100, baseLatency: 0.05, outputLatency: 0.2 };
    expect(playback.previewWriteFrame()).toBe(44_100);
    expect(playback.previewPlayedFrame()).toBe(33_075);
  });
});
