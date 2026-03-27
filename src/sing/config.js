/**
 * Config for singing coach.
 * PITCH_HIT_CENTS_TOLERANCE: ±N cents counts as "on pitch" (e.g. 50 = half semitone).
 * SEPARATION_MAX_SECONDS: max length (seconds) to process for vocal separation (longer = slower).
 * TIMELINE_PX_PER_SEC: horizontal zoom — pixels per second of audio (higher = more spread out).
 * TIMELINE_MIDI_PAD: semitones of padding above/below the pitch range (higher = more vertical room).
 * TIMELINE_HEIGHT_PX: canvas height in pixels.
 */
export const PITCH_HIT_CENTS_TOLERANCE = 70;
export const SEPARATION_MAX_SECONDS = 600; // 10 minutes; increase for full-song separation
export const TIMELINE_PX_PER_SEC = 400;    // pixels per second — increase to spread notes further apart horizontally
export const TIMELINE_MIDI_PAD = 2;        // semitones above/below note range — keep tight so notes fill the height
export const TIMELINE_HEIGHT_PX = 320;     // canvas height in pixels — taller = more vertical space per semitone
export const MAX_TRANSPOSE = 12;           // max semitones up or down
