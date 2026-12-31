import { SAMPLE_RATE } from './timing';

interface AudioContextDiagnostic {
  id: number;
  createdAt: number;
  closedAt: number | null;
  state: string;
  sampleRate: number;
}

interface AudioPlaybackDiagnostic {
  /** Whether the player worklet is running. */
  worklet: boolean;
  /** Whether a song plays. */
  playing: boolean;
  /** The frame the worklet renders next; -1 without a worklet. */
  frame: number;
  /** The frame being heard; -1 without a worklet. */
  heardFrame: number;
  /** The song's last reported position. */
  lastReport: { frame: number; ticks: number } | null;
}

interface AudioDebugHook extends Readonly<AudioPlaybackDiagnostic> {
  readonly current: AudioContextDiagnostic | null;
  readonly contexts: readonly AudioContextDiagnostic[];
  /** baseLatency + outputLatency of the current context. */
  readonly latencyMs: number | null;
}

declare global {
  interface Window {
    __megammlAudioDebug?: AudioDebugHook;
  }
}

interface AudioContextRecord {
  id: number;
  createdAt: number;
  closedAt: number | null;
  context: AudioContext;
}

let sharedContext: AudioContext | null = null;
const contextRecords: AudioContextRecord[] = [];
let playbackDiagnostic = (): AudioPlaybackDiagnostic => ({
  worklet: false,
  playing: false,
  frame: -1,
  heardFrame: -1,
  lastReport: null,
});

function diagnostic({ context, ...record }: AudioContextRecord): AudioContextDiagnostic {
  return { ...record, state: context.state, sampleRate: context.sampleRate };
}

/** For support in production: values are read on demand only. */
const debugHook: AudioDebugHook = {
  get current() {
    const record = contextRecords.find(({ context }) => context === sharedContext);
    return record ? diagnostic(record) : null;
  },
  get contexts() {
    return contextRecords.map(diagnostic);
  },
  get latencyMs() {
    const context = peekSharedAudioContext();
    if (!context) return null;
    return ((context.baseLatency ?? 0) + (context.outputLatency ?? 0)) * 1000;
  },
  get worklet() {
    return playbackDiagnostic().worklet;
  },
  get playing() {
    return playbackDiagnostic().playing;
  },
  get frame() {
    return playbackDiagnostic().frame;
  },
  get heardFrame() {
    return playbackDiagnostic().heardFrame;
  },
  get lastReport() {
    return playbackDiagnostic().lastReport;
  },
};

if (typeof window !== 'undefined') window.__megammlAudioDebug = debugHook;

/** Where the debug hook gets the player's part from. */
export function setPlaybackDiagnostic(read: () => AudioPlaybackDiagnostic): void {
  playbackDiagnostic = read;
}

/** Plays through the ringer switch on an iPhone, where the Audio Session API exists. */
function usePlaybackAudioSession(): void {
  if (typeof navigator === 'undefined') return;
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (!session) return;
  try {
    session.type = 'playback';
  } catch {
    // The session keeps its default type.
  }
}

export function getSharedAudioContext(): AudioContext {
  if (sharedContext && sharedContext.state !== 'closed') return sharedContext;

  usePlaybackAudioSession();
  sharedContext = new AudioContext({ sampleRate: SAMPLE_RATE });
  contextRecords.push({
    id: contextRecords.length + 1,
    createdAt: Date.now(),
    closedAt: null,
    context: sharedContext,
  });
  return sharedContext;
}

export function peekSharedAudioContext(): AudioContext | null {
  return sharedContext?.state === 'closed' ? null : sharedContext;
}

export async function resumeSharedAudioContext(): Promise<AudioContext> {
  const context = getSharedAudioContext();
  if (context.state !== 'running') await context.resume();
  return context;
}

export async function suspendSharedAudioContext(): Promise<void> {
  const context = peekSharedAudioContext();
  if (!context || context.state === 'suspended') return;
  try {
    await context.suspend();
  } catch {
    // A pagehide handler must never leak browser lifecycle errors.
  }
}

export async function closeSharedAudioContext(): Promise<void> {
  const context = sharedContext;
  if (!context) return;
  sharedContext = null;
  try {
    if (context.state !== 'closed') await context.close();
  } catch {
    // Closing an already-torn-down platform context is harmless.
  }
  const record = contextRecords.find((entry) => entry.context === context);
  if (record) record.closedAt = Date.now();
}
