/** The chip channels tracks A to P sound on, and the masks that mute them. */

/** The chip ids of the player. */
const SN76496 = 0x00;
const YM2612 = 0x02;

const fm = (...channels: number[]) => ({
  chipId: YM2612,
  bits: channels.reduce((bits, channel) => bits | (1 << channel), 0),
});
const psg = (channel: number) => ({ chipId: SN76496, bits: 1 << channel });

/** By track ID; bit 6 of the YM2612 is the DAC, which takes the place of FM6. */
const TRACK_CHANNELS = [
  fm(0), // A
  fm(1), // B
  fm(2), // C
  fm(3), // D
  fm(4), // E
  fm(5, 6), // F
  psg(0), // G
  psg(1), // H
  psg(2), // I
  psg(3), // J (noise)
  fm(5, 6), // K (PCM2)
  fm(5, 6), // L (PCM3)
  fm(2), // M to P (FM3 special mode)
  fm(2),
  fm(2),
  fm(2),
];

/** A mute mask per chip ID: a channel is silent if all its tracks are hidden. */
export function computeMuteMasks(
  visibleTracks: ReadonlySet<number>,
): Map<number, number> {
  const masks = new Map([
    [YM2612, 0b1111111],
    [SN76496, 0b1111],
  ]);
  TRACK_CHANNELS.forEach(({ chipId, bits }, trackId) => {
    if (visibleTracks.has(trackId)) {
      masks.set(chipId, masks.get(chipId)! & ~bits);
    }
  });
  return masks;
}
