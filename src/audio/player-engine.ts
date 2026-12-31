/**
 * The player worklet's work, apart from AudioWorkletProcessor: instantiating
 * ctrmml_player.wasm, applying commands and rendering blocks. Nothing here
 * allocates while a song plays, apart from rare commands and events.
 */

import type { PlayerCommand, PlayerErrorText, PlayerEvent } from './player-protocol';
import { formatError } from '../utils/format-error';

/** The exports of ctrmml_player.wasm. */
export interface PlayerExports {
  memory: WebAssembly.Memory;
  _initialize?(): void;
  player_init(sampleRate: number): number;
  player_inbox(size: number): number;
  player_load(size: number, startTick: number): number;
  player_relink(size: number): number;
  player_stop(): void;
  player_is_playing(): number;
  player_ticks(): number;
  player_set_mute_mask(chipId: number, mask: number): void;
  player_set_ym2612_chip_type(chipType: number): void;
  player_set_stop_at_pcm_end(enabled: number): void;
  player_last_error(): number;
  player_last_error_size(): number;
  player_render(frames: number): number;
  preview_init(sampleRate: number): void;
  preview_load_fm(data: number, length: number): void;
  preview_load_psg(data: number, length: number): void;
  preview_set_mode(mode: number): void;
  preview_note_on(note: number, velocity: number): void;
  preview_note_on_attenuation(note: number, attenuation: number): void;
  preview_note_off(note: number): void;
  preview_all_notes_off(): void;
  preview_set_fm_op_mask(mask: number): void;
  preview_set_mono(mono: number): void;
}

/** Frames between reports while a song plays. */
export const REPORT_FRAMES = 512;

const NO_ROOM = 'not enough memory to play this song';
const ERRNO_BADF = 8;
const ERRNO_NOSYS = 52;

/**
 * Instantiates the player synchronously and initialises it for `sampleRate`;
 * bytes are compiled first. Of WASI it gets a clock stuck at zero and an
 * output that discards text.
 */
export function instantiatePlayer(
  wasm: WebAssembly.Module | BufferSource,
  sampleRate: number,
): PlayerExports {
  const module = wasm instanceof WebAssembly.Module ? wasm : new WebAssembly.Module(wasm);
  let memory: WebAssembly.Memory | null = null;
  const view = () => new DataView(memory!.buffer);
  const wasi: Record<string, (...args: number[]) => number> = {
    clock_time_get(_id, _precision, out) {
      view().setBigUint64(out, 0n, true);
      return 0;
    },
    environ_sizes_get(count, size) {
      view().setUint32(count, 0, true);
      view().setUint32(size, 0, true);
      return 0;
    },
    environ_get: () => 0,
    fd_write(_fd, iovs, count, written) {
      let total = 0;
      for (let i = 0; i < count; i++) total += view().getUint32(iovs + i * 8 + 4, true);
      view().setUint32(written, total, true);
      return 0;
    },
    fd_read: () => ERRNO_BADF,
    fd_seek: () => ERRNO_BADF,
    fd_close: () => ERRNO_BADF,
  };
  const imports: Record<string, Record<string, WebAssembly.ImportValue>> = {};
  for (const entry of WebAssembly.Module.imports(module)) {
    imports[entry.module] ??= {};
    imports[entry.module][entry.name] = wasi[entry.name] ?? (() => ERRNO_NOSYS);
  }
  const player = new WebAssembly.Instance(module, imports).exports as unknown as PlayerExports;
  memory = player.memory;
  player._initialize?.();
  if (player.player_init(sampleRate) !== 1) throw new Error('player_init failed');
  return player;
}

export class PlayerEngine {
  private readonly player: PlayerExports;
  private readonly sampleRate: number;
  private readonly post: (event: PlayerEvent) => void;
  private readonly pending: PlayerCommand[] = [];
  /** The playing song's session; 0 when none plays. */
  private session = 0;
  private sinceReport = 0;
  private failed = false;
  /** One object for every report: postMessage() copies it. */
  private readonly report = { type: 'report', session: 0, frame: 0, ticks: 0 } satisfies PlayerEvent;
  /** Views of the last block player_render() returned. */
  private renderedAt = 0;
  private left = new Float32Array(0);
  private right = new Float32Array(0);

  constructor(player: PlayerExports, sampleRate: number, post: (event: PlayerEvent) => void) {
    this.player = player;
    this.sampleRate = sampleRate;
    this.post = post;
  }

  /** Queues a command for the start of the next block. */
  receive(command: PlayerCommand): void {
    this.pending.push(command);
  }

  /**
   * Applies the queued commands, then renders one block into `left` and
   * `right`, which start at the context's `frame`.
   */
  render(left: Float32Array, right: Float32Array | undefined, frame: number): void {
    if (this.failed) {
      left.fill(0);
      right?.fill(0);
      return;
    }
    try {
      for (let i = 0; i < this.pending.length; i++) this.apply(this.pending[i], frame);
      this.pending.length = 0;
      this.renderBlock(left, right, frame);
    } catch (error) {
      this.failed = true;
      this.pending.length = 0;
      left.fill(0);
      right?.fill(0);
      this.post({ type: 'fault', message: formatError(error) });
    }
  }

  private renderBlock(left: Float32Array, right: Float32Array | undefined, frame: number): void {
    const player = this.player;
    const frames = left.length;
    const at = player.player_render(frames);
    if (!at) throw new Error(`cannot render ${frames} frames at once`);
    // The memory never grows, so views into it stay valid.
    if (at !== this.renderedAt || frames !== this.left.length) {
      this.left = new Float32Array(player.memory.buffer, at, frames);
      this.right = new Float32Array(player.memory.buffer, at + frames * 4, frames);
      this.renderedAt = at;
    }
    left.set(this.left);
    right?.set(this.right);

    if (this.session === 0) return;
    if (!player.player_is_playing()) {
      this.end(this.lastError());
      return;
    }
    this.sinceReport += frames;
    if (this.sinceReport >= REPORT_FRAMES) {
      this.sinceReport = 0;
      this.report.session = this.session;
      this.report.frame = frame + frames;
      this.report.ticks = player.player_ticks();
      this.post(this.report);
    }
  }

  private apply(command: PlayerCommand, frame: number): void {
    const player = this.player;
    switch (command.type) {
      case 'load': {
        this.session = 0;
        if (!this.toInbox(command.song)) {
          player.player_stop();
          this.post({ type: 'loadFailed', session: command.session, error: NO_ROOM });
          return;
        }
        if (player.player_load(command.song.byteLength, command.startTick) !== 0) {
          this.post({ type: 'loadFailed', session: command.session, error: this.lastError() });
          return;
        }
        for (const [chip, mask] of command.muteMasks) player.player_set_mute_mask(chip, mask);
        player.player_set_stop_at_pcm_end(command.stopAtPcmEnd ? 1 : 0);
        this.session = command.session;
        this.sinceReport = 0;
        this.post({ type: 'loaded', session: this.session, frame, ticks: player.player_ticks() });
        return;
      }
      case 'relink': {
        // A song that cannot be swapped in stops playback, with the reason.
        if (!this.toInbox(command.song)) {
          if (this.session !== 0) {
            player.player_stop();
            this.end(NO_ROOM);
          }
          return;
        }
        if (player.player_relink(command.song.byteLength) !== 0 && this.session !== 0) {
          player.player_stop();
          this.end(this.lastError());
        }
        return;
      }
      case 'stop':
        player.player_stop();
        this.session = 0;
        return;
      case 'muteMask':
        player.player_set_mute_mask(command.chip, command.mask);
        return;
      case 'chipType':
        player.player_set_ym2612_chip_type(command.chipType);
        return;
      case 'previewInit':
        player.preview_init(this.sampleRate);
        return;
      case 'previewLoadFm': {
        const at = this.toInbox(command.data);
        if (at) player.preview_load_fm(at, command.data.byteLength);
        return;
      }
      case 'previewLoadPsg': {
        const at = this.toInbox(command.data);
        if (at) player.preview_load_psg(at, command.data.byteLength);
        return;
      }
      case 'previewMode':
        player.preview_set_mode(command.mode);
        return;
      case 'previewOpMask':
        player.preview_set_fm_op_mask(command.mask);
        return;
      case 'previewMono':
        player.preview_set_mono(command.mono ? 1 : 0);
        return;
      case 'noteOn':
        player.preview_note_on(command.note, command.velocity);
        return;
      case 'noteOnAttenuation':
        player.preview_note_on_attenuation(command.note, command.attenuation);
        return;
      case 'noteOff':
        player.preview_note_off(command.note);
        return;
      case 'allNotesOff':
        player.preview_all_notes_off();
        return;
    }
  }

  /** Copies `data` into the player's inbox; its address, or 0 if there is no room. */
  private toInbox(data: ArrayBuffer): number {
    const at = this.player.player_inbox(data.byteLength);
    if (at) new Uint8Array(this.player.memory.buffer, at, data.byteLength).set(new Uint8Array(data));
    return at;
  }

  private lastError(): PlayerErrorText {
    const player = this.player;
    const at = player.player_last_error();
    return new Uint8Array(player.memory.buffer, at, player.player_last_error_size()).slice();
  }

  private end(error: PlayerErrorText): void {
    this.post({ type: 'ended', session: this.session, error });
    this.session = 0;
  }
}
