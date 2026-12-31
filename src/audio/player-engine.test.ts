import { describe, expect, it } from 'vitest';
import { PlayerEngine, REPORT_FRAMES, type PlayerExports } from './player-engine';
import type { PlayerCommand, PlayerEvent } from './player-protocol';

const BLOCK = 128;
const OUTPUT_AT = 1024;
const ERROR_AT = 8192;
const INBOX_AT = 16384;

/** A player that records its calls and renders the block number as samples. */
function fakePlayer() {
  const memory = new WebAssembly.Memory({ initial: 1 });
  const calls: string[] = [];
  const state = {
    playing: false,
    ticks: 0,
    loadResult: 0,
    relinkResult: 0,
    inboxRoom: true,
    error: '',
    throwOnRender: false,
    blocks: 0,
  };
  const setError = (text: string) => {
    state.error = text;
    new Uint8Array(memory.buffer, ERROR_AT, text.length).set(new TextEncoder().encode(text));
  };
  const player: PlayerExports = {
    memory,
    player_init: () => 1,
    player_inbox: () => (state.inboxRoom ? INBOX_AT : 0),
    player_load: (size, tick) => {
      calls.push(`load ${size} ${tick}`);
      state.playing = state.loadResult === 0;
      return state.loadResult;
    },
    player_relink: (size) => {
      calls.push(`relink ${size}`);
      return state.relinkResult;
    },
    player_stop: () => {
      calls.push('stop');
      state.playing = false;
    },
    player_is_playing: () => (state.playing ? 1 : 0),
    player_ticks: () => state.ticks,
    player_set_mute_mask: (chip, mask) => void calls.push(`mute ${chip} ${mask}`),
    player_set_ym2612_chip_type: (type) => void calls.push(`chip ${type}`),
    player_set_stop_at_pcm_end: (on) => void calls.push(`pcm end ${on}`),
    player_last_error: () => ERROR_AT,
    player_last_error_size: () => state.error.length,
    player_render: (frames) => {
      if (state.throwOnRender) throw new Error('unreachable');
      calls.push('render');
      state.blocks++;
      new Float32Array(memory.buffer, OUTPUT_AT, frames * 2).fill(state.blocks);
      if (state.playing) state.ticks += 10;
      return OUTPUT_AT;
    },
    preview_init: (rate) => void calls.push(`preview init ${rate}`),
    preview_load_fm: (at, length) =>
      void calls.push(`fm ${[...new Uint8Array(memory.buffer, at, length)].join(',')}`),
    preview_load_psg: (_at, length) => void calls.push(`psg ${length}`),
    preview_set_mode: (mode) => void calls.push(`mode ${mode}`),
    preview_note_on: (note, velocity) => void calls.push(`on ${note} ${velocity}`),
    preview_note_on_attenuation: (note, tl) => void calls.push(`on tl ${note} ${tl}`),
    preview_note_off: (note) => void calls.push(`off ${note}`),
    preview_all_notes_off: () => void calls.push('all off'),
    preview_set_fm_op_mask: (mask) => void calls.push(`op mask ${mask}`),
    preview_set_mono: (mono) => void calls.push(`mono ${mono}`),
  };
  return { player, calls, state, setError };
}

function setup() {
  const fake = fakePlayer();
  const events: PlayerEvent[] = [];
  const engine = new PlayerEngine(fake.player, 44_100, (event) => events.push(structuredClone(event)));
  const left = new Float32Array(BLOCK);
  const right = new Float32Array(BLOCK);
  let frame = 0;
  const render = (blocks = 1) => {
    for (let i = 0; i < blocks; i++) {
      engine.render(left, right, frame);
      frame += BLOCK;
    }
  };
  return { ...fake, engine, events, left, right, render };
}

function loadCommand(session = 3): PlayerCommand {
  return {
    type: 'load',
    session,
    song: new Uint8Array([1, 2, 3]).buffer,
    startTick: 96,
    muteMasks: [[0, 5], [1, 2]],
    stopAtPcmEnd: true,
  };
}

describe('PlayerEngine', () => {
  it('applies queued commands in order before rendering the block', () => {
    const { engine, calls, render, left, right } = setup();
    engine.receive({ type: 'previewInit' });
    engine.receive({ type: 'previewLoadFm', data: new Uint8Array([9, 8, 7]).buffer });
    engine.receive({ type: 'noteOn', note: 60, velocity: 100 });
    engine.receive({ type: 'noteOff', note: 60 });
    expect(calls).toEqual([]);

    render();

    expect(calls).toEqual(['preview init 44100', 'fm 9,8,7', 'on 60 100', 'off 60', 'render']);
    expect([left[0], left[BLOCK - 1], right[0], right[BLOCK - 1]]).toEqual([1, 1, 1, 1]);
    render();
    expect(calls.slice(5)).toEqual(['render']);
  });

  it('loads a song with its mute masks and PCM end, then reports it', () => {
    const { engine, calls, events, render } = setup();
    engine.receive(loadCommand());
    render();

    expect(calls).toEqual(['load 3 96', 'mute 0 5', 'mute 1 2', 'pcm end 1', 'render']);
    expect(events).toEqual([{ type: 'loaded', session: 3, frame: 0, ticks: 0 }]);
  });

  it('reports every REPORT_FRAMES frames while the song plays, and nothing once stopped', () => {
    const { engine, events, render } = setup();
    engine.receive(loadCommand());
    render(REPORT_FRAMES / BLOCK * 2);

    expect(events.slice(1)).toEqual([
      { type: 'report', session: 3, frame: REPORT_FRAMES, ticks: 40 },
      { type: 'report', session: 3, frame: REPORT_FRAMES * 2, ticks: 80 },
    ]);

    engine.receive({ type: 'stop' });
    render(REPORT_FRAMES / BLOCK * 2);
    expect(events).toHaveLength(3);
  });

  it('ends the song once with the player\'s error text', () => {
    const { engine, events, render, state, setError } = setup();
    engine.receive(loadCommand());
    render();
    state.playing = false;
    setError('Panning is not supported');
    render(3);

    const ended = events.filter((e) => e.type === 'ended');
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({ session: 3 });
    expect(new TextDecoder().decode((ended[0] as { error: Uint8Array }).error)).toBe('Panning is not supported');
  });

  it('reports a failed load and plays nothing', () => {
    const { engine, events, render, state, setError } = setup();
    state.loadResult = 1;
    setError('not enough memory to play this song');
    engine.receive(loadCommand());
    render(REPORT_FRAMES / BLOCK);

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'loadFailed', session: 3 });
    expect(new TextDecoder().decode((events[0] as { error: Uint8Array }).error)).toBe(
      'not enough memory to play this song',
    );
  });

  it('reports a song with no room in the inbox as a failed load', () => {
    const { engine, events, calls, render, state } = setup();
    state.inboxRoom = false;
    engine.receive(loadCommand());
    render();

    expect(calls).not.toContain('load 3 96');
    expect(events).toEqual([
      { type: 'loadFailed', session: 3, error: 'not enough memory to play this song' },
    ]);
  });

  it('stops a song whose relink fails, with the reason', () => {
    const { engine, events, calls, render, state, setError } = setup();
    engine.receive(loadCommand());
    render();
    state.relinkResult = 1;
    setError('relink failed');
    engine.receive({ type: 'relink', song: new Uint8Array(5).buffer });
    render();

    expect(calls).toContain('relink 5');
    expect(calls).toContain('stop');
    const ended = events.filter((e) => e.type === 'ended');
    expect(ended).toHaveLength(1);
    expect(new TextDecoder().decode((ended[0] as { error: Uint8Array }).error)).toBe('relink failed');
  });

  it('relinks without events when nothing plays', () => {
    const { engine, events, render, state } = setup();
    state.relinkResult = 1;
    engine.receive({ type: 'relink', song: new Uint8Array(5).buffer });
    render();
    expect(events).toEqual([]);
  });

  it('stops for good after a fault, rendering silence', () => {
    const { engine, events, calls, render, left, state } = setup();
    engine.receive(loadCommand());
    render();
    state.throwOnRender = true;
    render();
    state.throwOnRender = false;
    engine.receive({ type: 'noteOn', note: 60, velocity: 1 });
    render(2);

    expect(events.filter((e) => e.type === 'fault')).toEqual([{ type: 'fault', message: 'unreachable' }]);
    expect(left.every((sample) => sample === 0)).toBe(true);
    expect(calls).not.toContain('on 60 1');
  });
});
