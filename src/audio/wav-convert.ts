/** WAV conversion engine using Web Audio API. No external dependencies. */
import { getSharedAudioContext } from './audio-context';

export interface WavConvertSettings {
  stereoMode: 'mix' | 'left' | 'right';
  sampleRate: number;
}

/** Rate 0 means "keep the master's original sample rate" (no resampling). */
export const RATE_ORIGINAL = 0;

export const PRESET_RATES = [
  { rate: RATE_ORIGINAL, label: 'Original', driver: '' },
  { rate: 17500, label: '17,500 Hz', driver: 'mdsdrv pcmmode=2' },
  { rate: 14000, label: '14,000 Hz', driver: 'XGM' },
  { rate: 13300, label: '13,300 Hz', driver: 'XGM2' },
  { rate: 13000, label: '13,000 Hz', driver: 'mdsdrv pcmmode=3' },
  { rate: 6650, label: '6,650 Hz', driver: 'XGM2 half-rate' },
] as const;

export const DEFAULT_SETTINGS: WavConvertSettings = {
  stereoMode: 'mix',
  sampleRate: 17500,
};

/** The settings an imported WAV starts with: only a rate above the default one is changed. */
export function defaultSettingsFor(wav: ArrayBuffer): WavConvertSettings {
  const info = parseWavInfo(wav);
  const keepRate = info !== null && info.sampleRate <= DEFAULT_SETTINGS.sampleRate;
  return { ...DEFAULT_SETTINGS, sampleRate: keepRate ? RATE_ORIGINAL : DEFAULT_SETTINGS.sampleRate };
}

interface WavInfo {
  sampleRate: number;
  channels: number;
  bitDepth: number;
  /** Where the samples start. */
  dataStart: number;
  /** Bytes of samples. */
  dataSize: number;
}

/** Read the format and the length of a WAV; null when it is none. */
export function parseWavInfo(data: ArrayBuffer): WavInfo | null {
  if (data.byteLength < 44) return null;
  const view = new DataView(data);
  if (view.getUint32(0) !== 0x52494646) return null; // "RIFF"
  if (view.getUint32(8) !== 0x57415645) return null; // "WAVE"

  let format: Pick<WavInfo, 'channels' | 'sampleRate' | 'bitDepth'> | undefined;
  let samples: Pick<WavInfo, 'dataStart' | 'dataSize'> | undefined;
  let offset = 12;
  while (offset + 8 <= data.byteLength) {
    const chunkId = view.getUint32(offset);
    const chunkSize = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (chunkId === 0x666d7420 && start + 16 <= data.byteLength) {
      // "fmt "
      format ??= {
        channels: view.getUint16(start + 2, true),
        sampleRate: view.getUint32(start + 4, true),
        bitDepth: view.getUint16(start + 14, true),
      };
    } else if (chunkId === 0x64617461) {
      // "data"; a streamed file states more than it has.
      samples ??= {
        dataStart: start,
        dataSize: Math.min(chunkSize, data.byteLength - start),
      };
    }
    offset = start + chunkSize + (chunkSize % 2);
  }
  return format ? { ...format, ...(samples ?? { dataStart: 0, dataSize: 0 }) } : null;
}

/** The samples of the first channel, from -1 to 1, of a WAV of 8 or 16 bits. */
export function readWavSamples(data: ArrayBuffer): Float32Array {
  const info = parseWavInfo(data);
  if (!info || (info.bitDepth !== 8 && info.bitDepth !== 16)) return new Float32Array(0);
  const { bitDepth, channels, dataStart, dataSize } = info;
  const step = (bitDepth / 8) * channels;
  const view = new DataView(data);
  return Float32Array.from({ length: Math.floor(dataSize / step) }, (_, i) => {
    const at = dataStart + i * step;
    return bitDepth === 8 ? view.getUint8(at) / 128 - 1 : view.getInt16(at, true) / 32768;
  });
}

/**
 * Convert any WAV to a mono 8-bit WAV at the target rate. One that already is
 * comes back as the same buffer.
 */
export async function convertWav(
  masterData: ArrayBuffer,
  settings: WavConvertSettings,
): Promise<ArrayBuffer> {
  // Read native sample rate from WAV header BEFORE decoding
  // (decodeAudioData always resamples to AudioContext rate, losing precision)
  const sourceInfo = parseWavInfo(masterData);

  // Resolve target rate (0 = keep original)
  const nativeRate = sourceInfo?.sampleRate ?? 0;
  const targetRate = settings.sampleRate === RATE_ORIGINAL
    ? nativeRate
    : settings.sampleRate;

  // If master is already mono 8-bit at the target rate, return as-is
  // (avoids lossy round-trip through AudioContext resampling)
  if (sourceInfo &&
      sourceInfo.channels === 1 &&
      sourceInfo.bitDepth === 8 &&
      sourceInfo.sampleRate === targetRate) {
    return masterData;
  }

  // Decode source WAV using a shared AudioContext (reused across calls)
  const decodeCtx = getSharedAudioContext();
  const decoded = await decodeCtx.decodeAudioData(masterData.slice(0));

  // Extract mono samples based on stereo mode
  const mono = extractMono(decoded, settings.stereoMode);

  // If AudioContext rate matches target, skip resampling
  if (decoded.sampleRate === targetRate) {
    return encodeWavUint8(mono, targetRate);
  }

  // Resample to target rate using OfflineAudioContext
  const outputLength = Math.ceil((mono.length / decoded.sampleRate) * targetRate);
  if (outputLength === 0) return encodeWavUint8(new Float32Array(0), targetRate);

  const offline = new OfflineAudioContext(1, outputLength, targetRate);
  const buf = offline.createBuffer(1, mono.length, decoded.sampleRate);
  buf.getChannelData(0).set(mono);
  const src = offline.createBufferSource();
  src.buffer = buf;
  src.connect(offline.destination);
  src.start(0);
  const rendered = await offline.startRendering();

  return encodeWavUint8(rendered.getChannelData(0), targetRate);
}

/** Extract mono Float32 samples from an AudioBuffer. */
function extractMono(buf: AudioBuffer, mode: 'mix' | 'left' | 'right'): Float32Array {
  if (buf.numberOfChannels === 1 || mode === 'left') {
    return buf.getChannelData(0);
  }
  if (mode === 'right') {
    return buf.getChannelData(Math.min(1, buf.numberOfChannels - 1));
  }
  // mix: average all channels
  const length = buf.length;
  const mixed = new Float32Array(length);
  const numCh = buf.numberOfChannels;
  for (let ch = 0; ch < numCh; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      mixed[i] += data[i];
    }
  }
  const scale = 1 / numCh;
  for (let i = 0; i < length; i++) {
    mixed[i] *= scale;
  }
  return mixed;
}

/** Encode mono Float32 samples to unsigned 8-bit PCM RIFF WAV. */
function encodeWavUint8(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const numSamples = samples.length;
  const dataSize = numSamples; // 8-bit = 1 byte per sample
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  // RIFF header
  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, 'WAVE');

  // fmt chunk
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);       // chunk size
  view.setUint16(20, 1, true);        // PCM format
  view.setUint16(22, 1, true);        // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate, true); // byte rate (1 byte × sampleRate)
  view.setUint16(32, 1, true);        // block align (1 byte)
  view.setUint16(34, 8, true);        // bits per sample

  // data chunk
  writeString(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  // Convert float [-1,1] to unsigned 8-bit [0,255], center at 128
  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setUint8(offset, ((s + 1) * 0.5 * 255) | 0);
    offset++;
  }

  return buffer;
}

function writeString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}
