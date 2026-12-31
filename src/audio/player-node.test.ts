import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayerCommand, PlayerEvent } from './player-protocol';

/** The smallest valid wasm module. */
const WASM = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);

const audio = vi.hoisted(() => ({
  context: null as object | null,
  create(): object {
    return {
      state: 'suspended',
      destination: {},
      audioWorklet: { addModule: async () => {} },
    };
  },
}));

vi.mock('./audio-context', () => ({
  getSharedAudioContext: () => (audio.context ??= audio.create()),
  peekSharedAudioContext: () => audio.context,
}));
vi.mock('../settings/panel-prefs', () => ({ ym2612ChipType: { get: () => 1 } }));

class FakeNode {
  static created: FakeNode[] = [];
  /** Throw on a compiled module, as a browser that cannot clone it does. */
  static refuseModule = false;

  readonly wasm: unknown;
  readonly chipType: number;
  readonly posted: unknown[] = [];
  readonly port = {
    onmessage: null as ((event: { data: PlayerEvent }) => void) | null,
    postMessage: (message: unknown) => void this.posted.push(message),
  };
  onprocessorerror: (() => void) | null = null;
  connected = false;

  constructor(
    _context: unknown,
    _name: string,
    options: { processorOptions: { wasm: unknown; chipType: number } },
  ) {
    if (FakeNode.refuseModule && options.processorOptions.wasm instanceof WebAssembly.Module) {
      throw new DOMException('cannot clone', 'DataCloneError');
    }
    this.wasm = options.processorOptions.wasm;
    this.chipType = options.processorOptions.chipType;
    FakeNode.created.push(this);
  }

  connect(): void {
    this.connected = true;
  }

  disconnect(): void {
    this.connected = false;
  }

  emit(event: PlayerEvent): void {
    this.port.onmessage?.({ data: event });
  }
}

let player: typeof import('./player-node');

beforeEach(async () => {
  vi.resetModules();
  audio.context = null;
  FakeNode.created = [];
  FakeNode.refuseModule = false;
  vi.stubGlobal('AudioWorkletNode', FakeNode);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(WASM)));
  const { setAssetUrls } = await import('../asset-urls');
  setAssetUrls({
    playerWorklet: '/player-worklet.js', playerWasm: '/player.wasm', ym2612Js: '/ym2612.js',
  });
  player = await import('./player-node');
});

/** The node created next, once it exists. */
async function nextNode(): Promise<FakeNode> {
  const count = FakeNode.created.length;
  await vi.waitFor(() => expect(FakeNode.created.length).toBeGreaterThan(count));
  return FakeNode.created[count];
}

/** Starts `node` and waits until the slot has taken it. */
async function ready(node: FakeNode): Promise<void> {
  node.emit({ type: 'ready' });
  await player.ensurePlayerNode();
}

function types(node: FakeNode): string[] {
  return node.posted.map((message) => (message as PlayerCommand).type);
}

const noteOn = (note: number): PlayerCommand => ({ type: 'noteOn', note, velocity: 100 });
const fm = (byte: number): PlayerCommand & { type: 'previewLoadFm' } => ({
  type: 'previewLoadFm',
  data: new Uint8Array([byte]).buffer,
});

describe('player node', () => {
  it('is created by the first command, which waits with later ones until it starts', async () => {
    player.postPlayerCommand(noteOn(60));
    player.postPlayerCommand({ type: 'noteOff', note: 60 });
    const node = await nextNode();
    expect(node.posted).toEqual([]);
    expect(node.connected).toBe(true);

    await ready(node);
    expect(node.posted).toEqual([noteOn(60), { type: 'noteOff', note: 60 }]);

    player.postPlayerCommand({ type: 'allNotesOff' });
    expect(types(node)).toEqual(['noteOn', 'noteOff', 'allNotesOff']);
    expect(node.chipType).toBe(1);
  });

  it('keeps preview state without creating a node', async () => {
    player.setPreviewState({ type: 'previewInit' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(audio.context).toBeNull();
    expect(FakeNode.created).toEqual([]);
  });

  it('posts preview state in order with the commands held while the node starts', async () => {
    player.setPreviewState({ type: 'previewInit' });
    player.setPreviewState(fm(1));
    player.postPlayerCommand(noteOn(60));
    player.setPreviewState(fm(2));
    player.postPlayerCommand(noteOn(62));
    const node = await nextNode();
    await ready(node);

    expect(types(node)).toEqual(['previewInit', 'previewLoadFm', 'noteOn', 'previewLoadFm', 'noteOn']);
    const loads = node.posted.filter((m) => (m as PlayerCommand).type === 'previewLoadFm');
    expect(loads.map((m) => [...new Uint8Array((m as { data: ArrayBuffer }).data)])).toEqual([[1], [2]]);
  });

  it('starts a node created after a fault with the kept preview state', async () => {
    player.setPreviewState({ type: 'previewInit' });
    player.setPreviewState(fm(1));
    player.setPreviewState({ type: 'previewMode', mode: 0 });
    player.setPreviewState({ type: 'previewMono', mono: true });
    player.postPlayerCommand(noteOn(60));
    const first = await nextNode();
    await ready(first);
    player.setPreviewState(fm(2));

    player.dropPlayerNode();
    player.postPlayerCommand(noteOn(64));
    const second = await nextNode();
    await ready(second);

    expect(types(second)).toEqual(['previewInit', 'previewLoadFm', 'previewMode', 'previewMono', 'noteOn']);
    expect([...new Uint8Array((second.posted[1] as { data: ArrayBuffer }).data)]).toEqual([2]);
  });

  it('has a dropped node free its player', async () => {
    player.postPlayerCommand(noteOn(60));
    const node = await nextNode();
    await ready(node);

    player.dropPlayerNode();

    expect(node.posted.at(-1)).toEqual({ type: 'dispose' });
    expect(node.connected).toBe(false);
    expect(node.port.onmessage).toBeNull();
    expect(player.playerContext()).toBeNull();
  });

  it('disposes a node dropped while it starts, without the held commands', async () => {
    player.postPlayerCommand(noteOn(60));
    const started = player.ensurePlayerNode();
    const node = await nextNode();

    player.dropPlayerNode();
    node.emit({ type: 'ready' });

    await expect(started).rejects.toThrow('Audio output was closed.');
    expect(node.posted).toEqual([{ type: 'dispose' }]);
  });

  it('passes the compiled module to the node', async () => {
    player.postPlayerCommand(noteOn(60));
    const node = await nextNode();
    expect(node.wasm).toBeInstanceOf(WebAssembly.Module);
  });

  it('passes the bytes when the node cannot take the module, and from then on', async () => {
    FakeNode.refuseModule = true;
    player.postPlayerCommand(noteOn(60));
    const first = await nextNode();
    expect(first.wasm).toBeInstanceOf(ArrayBuffer);
    await ready(first);
    expect(first.posted).toEqual([noteOn(60)]);

    FakeNode.refuseModule = false;
    player.dropPlayerNode();
    player.postPlayerCommand(noteOn(62));
    const second = await nextNode();
    expect(second.wasm).toBeInstanceOf(ArrayBuffer);
  });

  it('passes the bytes when the processor fails to start with the module', async () => {
    player.postPlayerCommand(noteOn(60));
    const first = await nextNode();
    expect(first.wasm).toBeInstanceOf(WebAssembly.Module);
    first.onprocessorerror?.();

    const second = await nextNode();
    expect(second.wasm).toBeInstanceOf(ArrayBuffer);
    expect(first.posted).toEqual([{ type: 'dispose' }]);
    await ready(second);
    expect(second.posted).toEqual([noteOn(60)]);
  });

  it('clears a node that cannot start, and the next command starts another', async () => {
    player.postPlayerCommand(noteOn(60));
    const started = player.ensurePlayerNode();
    (await nextNode()).emit({ type: 'failed', message: 'no memory' });
    (await nextNode()).emit({ type: 'failed', message: 'no memory' });
    await expect(started).rejects.toThrow('Audio engine failed to start: no memory');

    player.postPlayerCommand(noteOn(62));
    const node = await nextNode();
    await ready(node);
    expect(node.posted).toEqual([noteOn(62)]);
  });

  it('passes the events of the current node on', async () => {
    const events: PlayerEvent[] = [];
    player.setPlayerEventListener((event) => events.push(event));
    player.postPlayerCommand(noteOn(60));
    const node = await nextNode();
    await ready(node);

    node.emit({ type: 'report', session: 1, frame: 512, ticks: 3 });
    node.onprocessorerror?.();

    expect(events).toEqual([
      { type: 'report', session: 1, frame: 512, ticks: 3 },
      { type: 'fault', message: 'processor error' },
    ]);
  });
});
