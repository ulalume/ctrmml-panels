export type TutorialCategory = "Basic Tutorials" | "Advanced Tutorials";

export interface TutorialRef {
  category: TutorialCategory;
  filename: string;
}

/** Filesystem path for a tutorial after import. */
export function tutorialPath(ref: TutorialRef): string {
  return `/${ref.category}/${ref.filename}`;
}

/**
 * The help panel keys that each tutorial explains, not merely uses; the MML
 * files list them in their `Learn:` comments.
 */
const TUTORIALS: Record<TutorialCategory, Record<string, string[]>> = {
  "Basic Tutorials": {
    "01_first_notes.mml": ["__tracks__", "t", "o", "l", "notes"],
    "02_lengths_and_rests.mml": ["l", "r"],
    "03_octaves_and_accidentals.mml": ["o", ">", "<", "+", "-", "="],
    "04_ties_slurs_and_articulation.mml": ["^", "&", "Q", "q"],
    "05_volume_and_pan.mml": ["v", "V", "(", ")", "p"],
    "06_three_part_arrangement.mml": ["__tracks__"],
    "07_psg_and_pitch_macro.mml": ["psg", "@M<num>"],
    "08_chords.mml": ["{", "/"],
    "09_loops_and_loop_point.mml": ["(", "[", "/", "L"],
    "10_macros.mml": ["__tracks__"],
    "11_psg_drum_mode.mml": ["D"],
    "12_fm_lfo.mml": ["lfo", "lforate"],
    "13_key_signatures.mml": ["_{"],
    "14_echo.mml": ["\\", "\\="],
  },
  "Advanced Tutorials": {
    "01_pcm_single_shot.mml": ["pcm"],
    "02_pcm_drum_mode_mdsdrv.mml": ["D", "pcm", "pcmmode"],
    "03_pcm_multichannel_mixing.mml": ["pcmmode"],
    "04_psg_noise_is_not_a_scale.mml": ["mode"],
    "05_fm3_two_layer_split.mml": ["fm3"],
    "06_fm3_four_operator_grid.mml": ["fm3"],
    "07_fm_2op_chord_macro.mml": ["2op"],
    "08_pcm_pitch_control.mml": ["rate=", "pcmrate"],
    "09_pcm_harmony_mdsdrv.mml": ["pcm", "rate=", "pcmrate"],
    "10_fm_register_override.mml": [
      "tl*",
      "dtml*",
      "ksar*",
      "amdr*",
      "sr*",
      "slrr*",
      "fbal",
      "write",
    ],
    "11_independent_channel_loops.mml": ["L"],
  },
};

const CATEGORIES = Object.keys(TUTORIALS) as TutorialCategory[];

/** The tutorials that explain a help panel item, easiest first. */
export function tutorialsFor(key: string): TutorialRef[] {
  return CATEGORIES.flatMap((category) =>
    Object.entries(TUTORIALS[category])
      .filter(([, keys]) => keys.includes(key))
      .map(([filename]) => ({ category, filename })),
  );
}
