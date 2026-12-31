/**
 * The player worklet's node on the shared AudioContext: creating it, posting
 * commands to it in order and passing its events on. Commands that set the
 * preview up are kept, and a new node starts with them, so a node created
 * after them, or after a fault, has the same preview.
 */

import { assetUrl } from '../asset-urls';
import { ym2612ChipType } from '../settings/panel-prefs';
import { formatError } from '../utils/format-error';
import { getSharedAudioContext, peekSharedAudioContext } from './audio-context';
import {
  PLAYER_PROCESSOR_NAME,
  type PlayerCommand,
  type PlayerEvent,
  type PlayerProcessorOptions,
} from './player-protocol';

class PlayerSlot {
  readonly context: AudioContext;
  /** Set once the worklet has instantiated the player. */
  node: AudioWorkletNode | null = null;
  /** Commands posted before then, in order, after the kept preview state. */
  queue: PlayerCommand[] = [];
  /** Rejects when the node cannot be started; the slot is cleared then. */
  readonly ready: Promise<void>;

  constructor(context: AudioContext) {
    this.context = context;
    for (const type of PREVIEW_STATE_ORDER) {
      const command = previewState.get(type);
      if (command) this.queue.push(command);
    }
    this.ready = startNode(this);
    this.ready.catch(() => {
      if (slot === this) slot = null;
    });
  }
}

type PreviewStateCommand = Extract<
  PlayerCommand,
  { type: 'previewInit' | 'previewLoadFm' | 'previewLoadPsg' | 'previewMode' | 'previewOpMask' | 'previewMono' }
>;

/** The synth, its instruments, then its settings. */
const PREVIEW_STATE_ORDER: PreviewStateCommand['type'][] = [
  'previewInit',
  'previewLoadFm',
  'previewLoadPsg',
  'previewMode',
  'previewOpMask',
  'previewMono',
];

let wasmLoad: Promise<ArrayBuffer> | null = null;
let wasmCompile: Promise<WebAssembly.Module> | null = null;
/** Set once a worklet could not take the compiled module but took the bytes. */
let sendBytes = false;
const moduleLoads = new WeakMap<AudioContext, Promise<void>>();
let slot: PlayerSlot | null = null;
let listener: ((event: PlayerEvent) => void) | null = null;
const previewState = new Map<PreviewStateCommand['type'], PreviewStateCommand>();

/** Receives the current node's events, apart from 'ready' and 'failed'. */
export function setPlayerEventListener(fn: (event: PlayerEvent) => void): void {
  listener = fn;
}

/** Fetches ctrmml_player.wasm, once. */
function loadPlayerWasm(): Promise<ArrayBuffer> {
  if (!wasmLoad) {
    const load = (async () => {
      let response: Response;
      try {
        response = await fetch(assetUrl('playerWasm'));
      } catch (error) {
        throw new Error(`Failed to load ctrmml_player.wasm: ${formatError(error)}`);
      }
      if (!response.ok) throw new Error(`Failed to load ctrmml_player.wasm: ${response.status}`);
      return response.arrayBuffer();
    })();
    wasmLoad = load;
    load.catch(() => {
      if (wasmLoad === load) wasmLoad = null;
    });
  }
  return wasmLoad;
}

/** Fetches and compiles ctrmml_player.wasm, once. */
export function compilePlayerWasm(): Promise<WebAssembly.Module> {
  if (!wasmCompile) {
    const compile = loadPlayerWasm().then((bytes) => WebAssembly.compile(bytes));
    wasmCompile = compile;
    compile.catch(() => {
      if (wasmCompile !== compile) return;
      wasmCompile = null;
      // Fetched again next time, in case the bytes were not the module.
      wasmLoad = null;
    });
  }
  return wasmCompile;
}

function addPlayerModule(context: AudioContext): Promise<void> {
  let load = moduleLoads.get(context);
  if (!load) {
    load = context.audioWorklet.addModule(assetUrl('playerWorklet'));
    moduleLoads.set(context, load);
    load.catch(() => moduleLoads.delete(context));
  }
  return load;
}

/** The slot, unless its context has been closed: it is dropped then. */
function liveSlot(): PlayerSlot | null {
  if (slot && slot.context !== peekSharedAudioContext()) dropPlayerNode();
  return slot;
}

/** The slot, created on the shared context if there is none. */
function currentSlot(): PlayerSlot {
  return liveSlot() ?? (slot = new PlayerSlot(getSharedAudioContext()));
}

/**
 * Resolves once the node on the shared context, created if there is none, has
 * instantiated the player. Rejects when the worklet cannot be loaded or the
 * player cannot be instantiated.
 */
export function ensurePlayerNode(): Promise<void> {
  return currentSlot().ready;
}

async function startNode(target: PlayerSlot): Promise<void> {
  const context = target.context;
  if (!context.audioWorklet) {
    throw new Error(
      'AudioWorklet is not available. A secure context (HTTPS or localhost) is required.',
    );
  }
  const [bytes, module] = await Promise.all([
    loadPlayerWasm(),
    compilePlayerWasm(),
    addPlayerModule(context),
  ]);
  if (slot !== target) throw closedError();

  let node: AudioWorkletNode;
  if (sendBytes) {
    node = await startProcessor(target, bytes);
  } else {
    try {
      node = await startProcessor(target, module);
    } catch {
      // The worklet may not take a compiled module: it compiles the bytes.
      if (slot !== target) throw closedError();
      node = await startProcessor(target, bytes);
      sendBytes = true;
    }
  }
  if (slot !== target) {
    retire(node);
    throw closedError();
  }

  for (const command of target.queue) postTo(node, command);
  target.queue = [];
  target.node = node;
}

/**
 * A node whose processor instantiates the player from `wasm`, once it has.
 * Rejects when the node cannot be created or the player not instantiated.
 */
async function startProcessor(
  target: PlayerSlot,
  wasm: PlayerProcessorOptions['wasm'],
): Promise<AudioWorkletNode> {
  const context = target.context;
  const processorOptions: PlayerProcessorOptions = { wasm, chipType: ym2612ChipType.get() };
  const node = new AudioWorkletNode(context, PLAYER_PROCESSOR_NAME, {
    numberOfInputs: 0,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    processorOptions,
  });
  let started = false;
  try {
    await new Promise<void>((resolve, reject) => {
      node.port.onmessage = (event: MessageEvent<PlayerEvent>) => {
        const data = event.data;
        if (data.type === 'ready') {
          resolve();
        } else if (data.type === 'failed') {
          reject(new Error(`Audio engine failed to start: ${data.message}`));
        } else if (slot === target) {
          listener?.(data);
        }
      };
      node.onprocessorerror = () => {
        if (!started) reject(new Error('Audio engine failed to start.'));
        else if (slot === target) listener?.({ type: 'fault', message: 'processor error' });
      };
      node.connect(context.destination);
    });
  } catch (error) {
    retire(node);
    throw error;
  }
  started = true;
  return node;
}

function closedError(): Error {
  return new Error('Audio output was closed.');
}

/** Disconnects `node` and has its processor free the player and end. */
function retire(node: AudioWorkletNode): void {
  node.port.onmessage = null;
  node.onprocessorerror = null;
  node.port.postMessage({ type: 'dispose' } satisfies PlayerCommand);
  node.disconnect();
}

/** Retires the node; the next command creates a fresh one. */
export function dropPlayerNode(): void {
  const dropped = slot;
  slot = null;
  if (dropped?.node) retire(dropped.node);
}

/** The node's context while it has a working node, for its clock. */
export function playerContext(): AudioContext | null {
  if (!slot?.node || slot.context !== peekSharedAudioContext()) return null;
  return slot.context;
}

function postTo(node: AudioWorkletNode, command: PlayerCommand): void {
  switch (command.type) {
    case 'load':
    case 'relink':
      node.port.postMessage(command, [command.song]);
      return;
    case 'previewLoadFm':
    case 'previewLoadPsg': {
      // The kept command keeps its bytes: the node is given a copy.
      const data = command.data.slice(0);
      node.port.postMessage({ ...command, data }, [data]);
      return;
    }
    default:
      node.port.postMessage(command);
  }
}

function send(target: PlayerSlot, command: PlayerCommand): void {
  if (target.node) postTo(target.node, command);
  else target.queue.push(command);
}

/**
 * Posts `command` to the node, in order with every other command. A node is
 * created if there is none; commands are held while it starts.
 */
export function postPlayerCommand(command: PlayerCommand): void {
  send(currentSlot(), command);
}

/**
 * Keeps a preview setting, which a new node starts with, and posts it like
 * postPlayerCommand() if there is a node.
 */
export function setPreviewState(command: PreviewStateCommand): void {
  if (command.type === 'previewInit') previewState.clear();
  previewState.set(command.type, command);
  const target = liveSlot();
  if (target) send(target, command);
}
