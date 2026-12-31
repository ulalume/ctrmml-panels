/**
 * The audio worklet that renders songs and preview notes with
 * ctrmml_player.wasm. The page posts it commands (player-protocol.ts); see
 * player-engine.ts for what it does with them.
 */

import { PlayerEngine, instantiatePlayer } from './player-engine';
import {
  PLAYER_PROCESSOR_NAME,
  type PlayerCommand,
  type PlayerEvent,
  type PlayerProcessorOptions,
} from './player-protocol';
import { formatError } from '../utils/format-error';

declare const sampleRate: number;
declare const currentFrame: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(
  name: string,
  processor: new (options: { processorOptions: PlayerProcessorOptions }) => AudioWorkletProcessor,
): void;

class PlayerProcessor extends AudioWorkletProcessor {
  /** Null once disposed, or when the player could not be instantiated. */
  private engine: PlayerEngine | null = null;

  constructor(options: { processorOptions: PlayerProcessorOptions }) {
    super();
    const post = (event: PlayerEvent) => this.port.postMessage(event);
    try {
      const player = instantiatePlayer(options.processorOptions.wasm, sampleRate);
      player.player_set_ym2612_chip_type(options.processorOptions.chipType);
      this.engine = new PlayerEngine(player, sampleRate, post);
      post({ type: 'ready' });
    } catch (error) {
      post({ type: 'failed', message: formatError(error) });
    }
    this.port.onmessage = (event: MessageEvent<PlayerCommand>) => {
      if (event.data.type === 'dispose') {
        this.engine = null;
        this.port.onmessage = null;
        this.port.close();
      } else {
        this.engine?.receive(event.data);
      }
    };
  }

  /** False without a player, so the processor can be collected. */
  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    if (!this.engine) return false;
    const output = outputs[0];
    if (output.length > 0) this.engine.render(output[0], output[1], currentFrame);
    return true;
  }
}

registerProcessor(PLAYER_PROCESSOR_NAME, PlayerProcessor);
