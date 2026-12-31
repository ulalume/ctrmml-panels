/** Piano roll: notes as elements over a canvas grid, scrolled natively. */
import '../styles/piano-roll.css';

import type { SongTrackData, TrackData } from '../mml/track-data';
import { APP_THEME_CHANGE_EVENT, themeVar, trackColor } from '../theme/theme';
import { createFrameCoalescer } from '../utils/frame-coalescer';
import {
  DEFAULT_TIME_SIGNATURE,
  docs,
  type TimeSignature,
} from '../wasm/lang-core';
import { beginCanvasFrame } from './canvas';
import { createCodicon } from './codicon';
import { el, setVisible } from './dom';
import {
  drawPitchGrid,
  drawTimeGrid,
  KEY_LABEL_WIDTH,
  NOTE_MAX,
} from './piano-roll-grid';
import { NOTE_ANIMATION_MS } from './note-animation';

/** Pixels per tick. */
const X_SCALE = { initial: 2, min: 0.2, max: 20 };
/** Pixels per semitone. */
const Y_SCALE = { initial: 6, min: 2, max: 24 };
const ZOOM_FACTOR = 1.1;
/** How many passes of its loop a track is drawn for. */
const DISPLAY_LOOP_ITERATIONS = 32;
/** Tracks with these IDs are the channels A-Z, the rest are subroutines. */
const CHANNEL_COUNT = 26;

/** Info passed to `onNoteClick` when the mouse goes down on a note or it is tapped. */
export interface PianoRollNoteClickInfo {
  trackId: number;
  /** The 0-based line and byte column of the note in the source. */
  line: number;
  col: number;
  midiNote: number;
  instrument: number;
}

interface RollTrack extends TrackData {
  /** The events without the rests, which are encoded as note 0, as o1 c is, but
   * have no length. */
  notes: TrackData['events'];
  /** Those the loop repeats. */
  loopNotes: TrackData['events'];
}

/** A note in one pass of its track's loop. */
interface NotePass {
  key: string;
  isRepeat: boolean;
  line: number;
  col: number;
  tick: number;
  ticks: number;
  midiNote: number;
  instrument: number;
}

/**
 * The notes of a track that sound within [from, to], with its loop unrolled.
 * A track's notes follow each other, and none is held over the end of the loop.
 */
function* notesBetween(
  track: RollTrack,
  from: number,
  to: number,
): Generator<NotePass> {
  const { loop_start, loop_length } = track;
  const passAt = (tick: number) =>
    loop_length > 0
      ? Math.max(0, Math.floor((tick - loop_start) / loop_length))
      : 0;
  const last = passAt(to);
  for (let pass = passAt(from); pass <= last; pass++) {
    const notes = pass === 0 ? track.notes : track.loopNotes;
    const offset = pass * loop_length;
    let i = firstEndingAfter(notes, from - offset);
    for (; i < notes.length && notes[i].tick + offset <= to; i++) {
      const { line, col, tick, on_time, note, transpose, instrument } =
        notes[i];
      yield {
        key: `${track.id}:${pass}:${i}`,
        isRepeat: pass > 0,
        line,
        col,
        tick: tick + offset,
        ticks: on_time,
        midiNote: note + transpose,
        instrument,
      };
    }
  }
}

function firstEndingAfter(notes: TrackData['events'], tick: number): number {
  let low = 0;
  let high = notes.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (notes[middle].tick + notes[middle].on_time > tick) high = middle;
    else low = middle + 1;
  }
  return low;
}

function trackLetter(trackId: number): string {
  return String.fromCharCode(65 + trackId);
}

/** The rows the notes span; all of them without notes. */
function rowSpan(notes: TrackData['events']) {
  let highest = 0;
  let lowest = NOTE_MAX;
  for (const { note, transpose } of notes) {
    highest = Math.max(highest, note + transpose);
    lowest = Math.min(lowest, note + transpose);
  }
  if (notes.length === 0) [lowest, highest] = [0, NOTE_MAX];
  return { '--row': NOTE_MAX - highest, '--rows': highest - lowest + 1 };
}

/** Set the numbers the stylesheet places an element by. */
function setVars(element: HTMLElement, vars: Record<string, string | number>) {
  for (const [name, value] of Object.entries(vars)) {
    element.style.setProperty(name, String(value));
  }
}

/** Brighten an element for two frames; the stylesheet fades it out. */
function flash(element: HTMLElement): void {
  element.classList.add('attack');
  requestAnimationFrame(() =>
    requestAnimationFrame(() => element.classList.remove('attack')),
  );
}

function clamp(value: number, { min, max }: { min: number; max: number }) {
  return Math.min(max, Math.max(min, value));
}

export class PianoRoll {
  /** Called when track visibility changes (for mute sync). */
  onMuteChange: (() => void) | null = null;
  onNoteClick: ((info: PianoRollNoteClickInfo) => void) | null = null;

  private readonly gridCanvas = el('canvas', 'piano-roll-grid');
  private readonly notesEl = el('div', 'piano-roll-notes');
  private readonly cursorEl = el('div', 'piano-roll-cursor');
  private readonly editCursorEl = el('div', 'piano-roll-edit-cursor');
  private readonly sizerEl = el(
    'div',
    'piano-roll-sizer',
    this.gridCanvas,
    this.notesEl,
    this.cursorEl,
    this.editCursorEl,
  );
  private readonly emptyEl = el(
    'div',
    'centered piano-roll-empty',
    'Compile to show piano roll',
  );
  private readonly viewportEl = el('div', 'piano-roll-viewport', this.sizerEl);
  /** The buttons of the channels, for a row of one line. */
  readonly legendEl = el('div', 'piano-roll-legend');
  private readonly followBtnEl = el(
    'button',
    'centered piano-roll-follow-btn',
    createCodicon('keyboard-tab'),
  );

  private ppqn = 0;
  private timeSignature: TimeSignature | null = DEFAULT_TIME_SIGNATURE;
  private tracks: RollTrack[] = [];
  private visibleTracks = new Set<number>();
  /** The length of the roll, loops unrolled. */
  private totalTicks = 0;
  private xScale = X_SCALE.initial;
  private yScale = Y_SCALE.initial;
  private isCentered = false;

  private channelBtns = new Map<number, HTMLButtonElement>();
  private loopMarkerEls: HTMLElement[] = [];
  /** The elements of the notes in view, by note key. */
  private noteEls = new Map<string, HTMLElement>();
  /** The key of the note each track is playing. */
  private sounding = new Map<number, string>();

  private editTick = -1;
  private playbackTick = -1;
  /** Whether the view keeps to the cursors; off once the user scrolls away. */
  private isFollowing = true;

  private readonly redraw = createFrameCoalescer(() => {
    this.renderGrid();
    this.updateNotes();
  });

  constructor(container: HTMLElement) {
    // The scales and the length come with the first data: no size before that.
    setVars(this.sizerEl, {
      '--key-width': `${KEY_LABEL_WIDTH}px`,
      '--rows': NOTE_MAX + 1,
    });
    setVisible(this.cursorEl, false);
    setVisible(this.editCursorEl, false);
    setVisible(this.followBtnEl, false);
    this.followBtnEl.title = 'Follow playback cursor';
    container.append(this.viewportEl, this.emptyEl, this.followBtnEl);

    this.followBtnEl.addEventListener('click', () => {
      this.setFollowing(true);
      this.revealTick(this.playbackTick);
    });
    new ResizeObserver(() => this.redraw.schedule()).observe(this.viewportEl);
    new ResizeObserver(() => this.fitLegend()).observe(this.legendEl);
    this.viewportEl.addEventListener('scroll', () => this.redraw.schedule());
    this.viewportEl.addEventListener('wheel', (e) => this.onWheel(e), {
      passive: false,
    });
    this.viewportEl.addEventListener('pointerdown', (e) =>
      this.onPointerDown(e),
    );
    document.addEventListener(APP_THEME_CHANGE_EVENT, () => {
      for (const [id, button] of this.channelBtns) {
        setVars(button, { '--ch-color': trackColor(id) });
      }
      this.rebuildNotes();
      this.redraw.schedule();
    });
  }

  /** Set track data (call after compile). A null signature draws no measures. */
  setData(
    data: SongTrackData,
    timeSignature: TimeSignature | null = DEFAULT_TIME_SIGNATURE,
  ): void {
    this.visibleTracks = this.visibleTracksFor(data);
    this.tracks = data.tracks
      .filter((track) => track.id < CHANNEL_COUNT)
      .map((track) => {
        const notes = track.events.filter(
          ({ note, on_time }) => note !== 0 || on_time > 0,
        );
        const loopNotes = notes.filter((note) => note.tick >= track.loop_start);
        return { ...track, notes, loopNotes };
      });
    this.ppqn = data.ppqn;
    this.timeSignature = timeSignature;
    this.sounding.clear();

    this.applyScale();
    this.setTotalTicks(
      Math.max(
        0,
        ...this.tracks.map(({ length, loop_start, loop_length }) =>
          Math.max(length, loop_start + loop_length * DISPLAY_LOOP_ITERATIONS),
        ),
      ),
    );
    this.rebuildLegend();
    this.rebuildNotes();
    this.redraw.schedule();
    setVisible(this.emptyEl, this.tracks.length === 0);

    if (!this.isCentered) {
      this.isCentered = true;
      const contentHeight = (NOTE_MAX + 1) * this.yScale;
      this.viewportEl.scrollTop =
        (contentHeight - this.viewportEl.clientHeight) / 2;
    }
  }

  /** Dim the roll while its data is out of date. */
  setStale(stale: boolean): void {
    this.viewportEl.style.opacity = stale ? '0.4' : '';
  }

  setEditorTick(tick: number, opts?: { autoScroll?: boolean }): void {
    if (this.editTick === tick) return;
    this.editTick = tick;
    this.placeCursor(this.editCursorEl, tick);
    if (opts?.autoScroll) this.revealTick(tick);
  }

  clearEditorTick(): void {
    this.setEditorTick(-1);
  }

  /** Light the notes at `tick`; the cursor is at `position`, between ticks. */
  setPlaybackTick(tick: number, position = tick): void {
    if (tick > this.totalTicks) this.setTotalTicks(tick + 1000);
    this.placeCursor(this.cursorEl, position);
    this.revealTick(position);
    if (this.playbackTick === tick) return;
    this.playbackTick = tick;
    this.lightNotes(tick);
  }

  clearPlayback(): void {
    this.playbackTick = -1;
    this.placeCursor(this.cursorEl, -1);
    this.setFollowing(true);
    this.sounding.clear();
    for (const lit of [
      ...this.noteEls.values(),
      ...this.channelBtns.values(),
    ]) {
      lit.classList.remove('playing', 'attack');
    }
  }

  /** Get the set of currently visible (unmuted) track IDs. */
  getVisibleTracks(): ReadonlySet<number> {
    return this.visibleTracks;
  }

  /** The tracks setData(data) shows: new ones, and known ones shown now. */
  visibleTracksFor(data: SongTrackData): Set<number> {
    const isKnown = (id: number) =>
      this.tracks.some((track) => track.id === id);
    return new Set(
      data.tracks
        .map((track) => track.id)
        .filter(
          (id) =>
            id < CHANNEL_COUNT && (!isKnown(id) || this.visibleTracks.has(id)),
        ),
    );
  }

  private placeCursor(cursor: HTMLElement, tick: number): void {
    setVisible(cursor, tick >= 0);
    setVars(cursor, { '--tick': tick });
  }

  private setTotalTicks(ticks: number): void {
    this.totalTicks = ticks;
    setVars(this.sizerEl, { '--total-ticks': ticks });
  }

  private applyScale(): void {
    setVars(this.sizerEl, {
      '--x-scale': `${this.xScale}px`,
      '--y-scale': `${this.yScale}px`,
    });
  }

  private rebuildLegend(): void {
    const descriptions = docs().channel_descriptions;
    this.channelBtns.clear();
    for (const { id } of this.tracks) {
      const button = el(
        'button',
        'piano-roll-ch-btn',
        el('span', 'ch-letter', trackLetter(id)),
      );
      if (descriptions[id]) {
        button.title = descriptions[id];
        button.append(el('span', 'ch-desc', descriptions[id]));
      }
      button.classList.toggle('active', this.visibleTracks.has(id));
      setVars(button, { '--ch-color': trackColor(id) });
      button.addEventListener('click', () => {
        if (!this.visibleTracks.delete(id)) this.visibleTracks.add(id);
        button.classList.toggle('active', this.visibleTracks.has(id));
        this.rebuildNotes();
        this.onMuteChange?.();
      });
      this.channelBtns.set(id, button);
    }
    this.legendEl.replaceChildren(...this.channelBtns.values());
    this.fitLegend();
  }

  /** Leaves out the names of the channels where they do not all fit. */
  private fitLegend(): void {
    const { classList } = this.legendEl;
    classList.remove('compact');
    const { scrollWidth, clientWidth } = this.legendEl;
    classList.toggle('compact', scrollWidth > clientWidth);
  }

  private shownTracks(): RollTrack[] {
    return this.tracks.filter((track) => this.visibleTracks.has(track.id));
  }

  private rebuildNotes(): void {
    this.notesEl.replaceChildren();
    this.noteEls.clear();
    this.updateNotes();
    this.rebuildLoopMarkers();
  }

  /** Add the notes that came into view and drop those that left it. */
  private updateNotes(): void {
    const { scrollLeft, scrollTop, clientWidth, clientHeight } =
      this.viewportEl;
    const from = (scrollLeft - KEY_LABEL_WIDTH) / this.xScale;
    const to = (scrollLeft + clientWidth) / this.xScale;
    const highest = Math.ceil(NOTE_MAX - scrollTop / this.yScale) + 1;
    const lowest =
      Math.floor(NOTE_MAX - (scrollTop + clientHeight) / this.yScale) - 1;

    const gone = new Map(this.noteEls);
    for (const track of this.shownTracks()) {
      for (const pass of notesBetween(track, from, to)) {
        if (pass.tick >= this.totalTicks) break;
        if (pass.midiNote < lowest || pass.midiNote > highest) continue;
        if (!gone.delete(pass.key)) this.addNote(track.id, pass);
      }
    }
    for (const [key, note] of gone) {
      note.remove();
      this.noteEls.delete(key);
    }
  }

  private addNote(
    trackId: number,
    { key, isRepeat, line, col, tick, ticks, midiNote, instrument }: NotePass,
  ): void {
    const note = el('div', 'piano-roll-note');
    note.classList.toggle('repeat', isRepeat);
    note.classList.toggle('playing', this.sounding.get(trackId) === key);
    note.style.background = trackColor(trackId);
    setVars(note, {
      '--tick': tick,
      '--ticks': ticks,
      '--row': NOTE_MAX - midiNote,
    });
    const press = (): void => {
      // Reading the layout restarts a flash that playback has running.
      note.classList.remove('attack');
      void note.offsetWidth;
      note.classList.add('attack');
      setTimeout(() => note.classList.remove('attack'), NOTE_ANIMATION_MS);
      this.onNoteClick?.({ trackId, line, col, midiNote, instrument });
    };
    // A finger or a pen may start to scroll, so only its tap counts.
    let isTap = false;
    note.addEventListener('pointerdown', ({ pointerType, button }) => {
      isTap = pointerType !== 'mouse';
      if (!isTap && button === 0) press();
    });
    note.addEventListener('click', () => {
      if (isTap) press();
    });
    this.notesEl.append(note);
    this.noteEls.set(key, note);
  }

  private rebuildLoopMarkers(): void {
    for (const marker of this.loopMarkerEls) marker.remove();
    this.loopMarkerEls = [];
    for (const track of this.shownTracks()) {
      const { id, loop_start, loop_length } = track;
      if (loop_length <= 0) continue;
      const rows = rowSpan(track.loopNotes);
      for (const [edge, tick, text] of [
        ['loop-start', loop_start, 'loop'],
        ['loop-end', loop_start + loop_length, 'loop end'],
      ] as const) {
        const label = `${trackLetter(id)} ${text}`;
        const marker = el(
          'div',
          `piano-roll-loop-marker ${edge}`,
          el('span', 'piano-roll-loop-label', label),
        );
        marker.style.color = trackColor(id);
        setVars(marker, { '--tick': tick, ...rows });
        this.loopMarkerEls.push(marker);
      }
    }
    this.sizerEl.append(...this.loopMarkerEls);
  }

  private renderGrid(): void {
    // The canvas sticks to the view inside the scrolled content, so the
    // stylesheet cannot give it the size of the view.
    const { width, height } = this.viewportEl.getBoundingClientRect();
    this.gridCanvas.style.width = `${Math.floor(width)}px`;
    this.gridCanvas.style.height = `${Math.floor(height)}px`;
    const frame = beginCanvasFrame(this.gridCanvas);
    if (!frame) return;
    frame.ctx.fillStyle = themeVar('--piano-roll-grid-bg');
    frame.ctx.fillRect(0, 0, frame.width, frame.height);
    if (this.tracks.length === 0) return;

    const { scrollLeft, scrollTop } = this.viewportEl;
    const { xScale, yScale, ppqn, timeSignature, totalTicks } = this;
    const view = { xScale, yScale, scrollLeft, scrollTop };
    drawPitchGrid(frame, view);
    drawTimeGrid(frame, view, ppqn, timeSignature, totalTicks);
  }

  /** Light the notes sounding at `tick` and their channels; flash new ones. */
  private lightNotes(tick: number): void {
    const before = this.sounding;
    this.sounding = new Map();
    for (const track of this.shownTracks()) {
      for (const { key } of notesBetween(track, tick, tick)) {
        this.sounding.set(track.id, key);
      }
    }
    for (const [id, button] of this.channelBtns) {
      const ended = before.get(id);
      const started = this.sounding.get(id);
      if (started === ended) continue;
      button.classList.toggle('playing', started !== undefined);
      if (ended) this.noteEls.get(ended)?.classList.remove('playing');
      if (!started) continue;
      flash(button);
      const note = this.noteEls.get(started);
      if (note) {
        note.classList.add('playing');
        flash(note);
      }
    }
  }

  private onWheel(e: WheelEvent): void {
    if (e.ctrlKey || e.metaKey) this.zoom(e);
    // Trackpads drift sideways on a vertical swipe, so only a mostly
    // horizontal one leaves the playback cursor.
    if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      this.stopFollowing();
    }
  }

  /** Zoom in time, or in pitch with Shift, around the pointer. */
  private zoom(e: WheelEvent): void {
    e.preventDefault();
    // With Shift some systems turn a mouse wheel sideways.
    const factor =
      (e.deltaY || e.deltaX) < 0 ? ZOOM_FACTOR : 1 / ZOOM_FACTOR;
    const { left, top } = this.viewportEl.getBoundingClientRect();
    const { scrollLeft, scrollTop } = this.viewportEl;
    if (e.shiftKey) {
      const before = this.yScale;
      const y = e.clientY - top;
      this.yScale = clamp(before * factor, Y_SCALE);
      this.applyScale();
      this.viewportEl.scrollTop = (scrollTop + y) * (this.yScale / before) - y;
    } else {
      const before = this.xScale;
      const x = e.clientX - left - KEY_LABEL_WIDTH;
      this.xScale = clamp(before * factor, X_SCALE);
      this.applyScale();
      this.viewportEl.scrollLeft =
        (scrollLeft + x) * (this.xScale / before) - x;
    }
    this.redraw.schedule();
  }

  private onPointerDown(e: PointerEvent): void {
    const { offsetHeight, clientHeight } = this.viewportEl;
    const { bottom } = this.viewportEl.getBoundingClientRect();
    const scrollbarHeight = offsetHeight - clientHeight;
    if (scrollbarHeight > 0 && e.clientY >= bottom - scrollbarHeight) {
      this.stopFollowing();
    }
  }

  private stopFollowing(): void {
    if (this.playbackTick >= 0) this.setFollowing(false);
  }

  private setFollowing(following: boolean): void {
    this.isFollowing = following;
    setVisible(this.followBtnEl, !following);
  }

  private revealTick(tick: number): void {
    if (!this.isFollowing) return;
    const { scrollLeft, clientWidth } = this.viewportEl;
    const width = clientWidth - KEY_LABEL_WIDTH;
    const x = tick * this.xScale;
    if (x < scrollLeft || x > scrollLeft + width * 0.8) {
      this.viewportEl.scrollLeft = x - width * 0.2;
    }
  }
}
