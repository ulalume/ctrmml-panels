/** What a compiled song plays. */

export interface TrackEvent {
  tick: number;
  note: number;
  on_time: number;
  volume: number;
  transpose: number;
  instrument: number;
  /** 0-based, `col` in bytes: the note, or the call of the macro it is in. */
  line: number;
  col: number;
}

export interface TrackData {
  id: number;
  length: number;
  loop_start: number;
  loop_length: number;
  events: TrackEvent[];
}

export interface SongTrackData {
  ppqn: number;
  tracks: TrackData[];
}
