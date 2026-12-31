/**
 * Song playback and preview audio through the player worklet: the page
 * compiles and posts commands, the worklet renders. Song positions come back
 * as reports on the audio context's frame timeline, which also times the
 * preview notes; both are shown at the frame being heard.
 */

import { ym2612ChipType, type Ym2612ChipType } from '../settings/panel-prefs';
import {
  closeSharedAudioContext,
  peekSharedAudioContext,
  resumeSharedAudioContext,
  setPlaybackDiagnostic,
  suspendSharedAudioContext,
} from './audio-context';
import { audibleFrame } from './audible-frame';
import {
  compilePlayerWasm,
  dropPlayerNode,
  ensurePlayerNode,
  playerContext,
  postPlayerCommand,
  setPlayerEventListener,
} from './player-node';
import type { PlayerErrorText, PlayerEvent } from './player-protocol';
import { TickTimeline } from './tick-timeline';

export interface PlayRequest {
  /** A packed song (compiler.compileSong()); handed over to the worklet. */
  song: ArrayBuffer;
  startTick: number;
  /** Mute mask per chip id. */
  muteMasks?: ReadonlyMap<number, number>;
  /** Finish once a PCM sample has played to its end. */
  stopAtPcmEnd?: boolean;
  /** Gets the song's ticks, and its position between them, for each animation frame. */
  onTick?: (ticks: number, position: number) => void;
  /** Gets the error text when the song stops by itself; empty unless it failed. */
  onFinish?: (error: string) => void;
}

/** A song from startAudio() until it stops. */
interface Song {
  /** Names the song in the worklet's events; never 0. */
  id: number;
  /** Set once the worklet plays it. */
  loaded: boolean;
  onTick?: PlayRequest['onTick'];
  onFinish?: (error: string) => void;
  resolve: () => void;
  reject: (error: unknown) => void;
}

let current: Song | null = null;
let lastSongId = 0;
let onError: ((message: string) => void) | null = null;
let frameRequest = 0;
const timeline = new TickTimeline();

/** `callback` gets the message of each audio engine fault. */
export function setErrorCallback(callback: (message: string) => void): void {
  onError = callback;
}

function errorText(error: PlayerErrorText): string {
  return typeof error === 'string' ? error : new TextDecoder().decode(error);
}

/** The frame the next block the worklet renders starts at; -1 without a worklet. */
function renderFrame(): number {
  const context = playerContext();
  return context ? Math.round(context.currentTime * context.sampleRate) : -1;
}

/** The frame being heard at `nowMs`, by default now; -1 without a worklet. */
function heardFrame(nowMs?: number): number {
  const context = playerContext();
  return context ? audibleFrame(context, nowMs) : -1;
}

/**
 * Settles the start of `song`: resolved without `error`, rejected with it.
 * Only the first call counts.
 */
function settle(song: Song, error?: unknown): void {
  if (error === undefined) song.resolve();
  else song.reject(error);
}

/**
 * Plays `request.song`; its load is posted before this returns. Resolves once
 * the worklet plays it, or when a stop or another start comes first; rejects
 * when audio output or the song cannot be started.
 */
export function startAudio(request: PlayRequest): Promise<void> {
  stopAudio();
  return new Promise<void>((resolve, reject) => {
    const song: Song = {
      id: ++lastSongId,
      loaded: false,
      onTick: request.onTick,
      onFinish: request.onFinish,
      resolve,
      reject,
    };
    current = song;
    postPlayerCommand({
      type: 'load',
      session: song.id,
      song: request.song,
      startTick: request.startTick,
      muteMasks: [...(request.muteMasks ?? [])],
      stopAtPcmEnd: request.stopAtPcmEnd ?? false,
    });
    ensurePreviewAudio().catch((error: unknown) => {
      if (current !== song || song.loaded) return;
      current = null;
      settle(song, error);
    });
  });
}

/** Stops the song, if one plays or is starting; a pending start resolves. */
export function stopAudio(): void {
  const song = current;
  current = null;
  if (song) {
    postPlayerCommand({ type: 'stop' });
    settle(song);
  }
  stopReporting();
  timeline.clear();
}

/**
 * Swaps the playing song for `song` where it is, keeping its sounding notes.
 * The player ignores it when nothing plays.
 */
export function relink(song: ArrayBuffer): void {
  postPlayerCommand({ type: 'relink', song });
}

/** Set the mute mask for a sound chip; the player ignores it when nothing plays. */
export function setMuteMask(chipId: number, mask: number): void {
  postPlayerCommand({ type: 'muteMask', chip: chipId, mask });
}

/** Saves the YM2612 chip type and applies it to songs and preview notes. */
export function setChipType(chipType: Ym2612ChipType): void {
  ym2612ChipType.set(chipType);
  postPlayerCommand({ type: 'chipType', chipType });
}

function finishSong(song: Song, error: string): void {
  current = null;
  stopReporting();
  song.onFinish?.(error);
}

function handleFault(message: string): void {
  console.error(`Audio render fault; stopping playback: ${message}`);
  // The worklet stays silent after a fault; the next command builds a new one.
  dropPlayerNode();
  const song = current;
  current = null;
  stopReporting();
  timeline.clear();
  const detail = `Playback stopped: audio engine error (${message}).`;
  if (song && !song.loaded) {
    settle(song, new Error(detail));
    return;
  }
  onError?.(detail);
}

function handlePlayerEvent(event: PlayerEvent): void {
  const song = current;
  switch (event.type) {
    case 'loaded':
      if (song?.id !== event.session || song.loaded) return;
      song.loaded = true;
      timeline.add(event.frame, event.ticks);
      settle(song);
      frameRequest = requestAnimationFrame(reportPosition);
      return;
    case 'loadFailed':
      if (song?.id !== event.session) return;
      current = null;
      settle(song, new Error(errorText(event.error)));
      return;
    case 'report':
      if (song?.id === event.session) timeline.add(event.frame, event.ticks);
      return;
    case 'ended':
      if (song?.id === event.session) finishSong(song, errorText(event.error));
      return;
    case 'fault':
      handleFault(event.message);
      return;
  }
}

setPlayerEventListener(handlePlayerEvent);

function reportPosition(nowMs: number): void {
  if (!current) return;
  const frame = heardFrame(nowMs);
  const ticks = timeline.ticksAt(frame);
  if (ticks > 0) current.onTick?.(ticks, timeline.positionAt(frame));
  frameRequest = requestAnimationFrame(reportPosition);
}

function stopReporting(): void {
  cancelAnimationFrame(frameRequest);
}

/** Fetch and compile the player ahead of the first user gesture. */
export async function startPreview(): Promise<void> {
  await compilePlayerWasm();
}

/**
 * Start audio output: creates the node, if there is none, and resumes the
 * context, which needs a user gesture.
 */
export async function ensurePreviewAudio(): Promise<void> {
  await Promise.all([resumeSharedAudioContext(), ensurePlayerNode()]);
}

/** Start it on every gesture, as not each of them may. */
export function startAudioOnGestures(): void {
  for (const gesture of ['pointerdown', 'keydown', 'click']) {
    window.addEventListener(gesture, () => {
      ensurePreviewAudio().catch(() => {});
    });
  }
}

/**
 * The frame the next block the worklet renders starts at: a preview note
 * given now sounds from there at the earliest. -1 while there is no worklet.
 */
export function previewWriteFrame(): number {
  return renderFrame();
}

/**
 * The frame being heard now, on the timeline of previewWriteFrame(): a note
 * written at a frame is heard once this reaches it. -1 while there is no
 * worklet.
 */
export function previewPlayedFrame(): number {
  return heardFrame();
}

/** A page kept in the back/forward cache only stops its song. */
function handlePagehide({ persisted }: PageTransitionEvent): void {
  try {
    if (!persisted) {
      stopAudio();
      dropPlayerNode();
    } else if (current?.loaded) {
      postPlayerCommand({ type: 'stop' });
      finishSong(current, '');
    }
  } finally {
    void (persisted ? suspendSharedAudioContext() : closeSharedAudioContext());
  }
}

if (typeof document !== 'undefined') {
  window.addEventListener('pagehide', handlePagehide);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const context = peekSharedAudioContext();
    if (context && context.state !== 'running') {
      void resumeSharedAudioContext().catch(() => {});
    }
  });
}

setPlaybackDiagnostic(() => ({
  worklet: playerContext() !== null,
  playing: current?.loaded ?? false,
  frame: renderFrame(),
  heardFrame: heardFrame(),
  lastReport: timeline.latest(),
}));
