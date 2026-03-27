import { useState } from 'react';
import { BasicPitch, addPitchBendsToNoteEvents, noteFramesToTime, outputToNotesPoly } from '@spotify/basic-pitch';
import { midiToFrequency } from './pitchUtils';

const BASIC_PITCH_SAMPLE_RATE = 22050;

/**
 * Resample and mix to mono for Basic Pitch (expects 22050 Hz mono).
 * @param {AudioBuffer} buffer
 * @returns {Promise<AudioBuffer>}
 */
async function resampleToBasicPitch(buffer) {
  const ctx = new OfflineAudioContext(
    1,
    Math.ceil(buffer.duration * BASIC_PITCH_SAMPLE_RATE),
    BASIC_PITCH_SAMPLE_RATE
  );
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start(0);
  return ctx.startRendering();
}

/**
 * Convert Basic Pitch note events to our reference format.
 * @param {Array<{ startTimeSeconds, durationSeconds, pitchMidi }>} notes
 * @returns {Array<{ startTime, endTime, frequencyHz, noteName, midi }>}
 */
function toReferenceNotes(notes) {
  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  return notes.map((note) => {
    const startTime = note.startTimeSeconds;
    const endTime = note.startTimeSeconds + note.durationSeconds;
    const midi = note.pitchMidi;
    const frequencyHz = midiToFrequency(midi);
    const noteIndex = Math.round(midi) % 12;
    const octave = Math.floor(midi / 12) - 1;
    const noteName = NOTE_NAMES[noteIndex] + octave;
    return { startTime, endTime, frequencyHz, noteName, midi, amplitude: note.amplitude ?? 1 };
  });
}

/**
 * Filter a polyphonic note list down to a strictly monophonic main melody line.
 *
 * Stages:
 *  1. Vocal MIDI range gate (C2–C7).
 *  2. Minimum duration (120 ms): removes transient artifacts and micro-notes.
 *  3. Amplitude threshold (30 % of peak): aggressively drops quiet notes —
 *     harmony and backing vocals typically sit below the lead in level.
 *  4. Strict monophonic selection: loudest-first greedy; any note that shares
 *     ANY time with an already-selected note is discarded entirely.
 *  5. Boundary trim: clip each note's endTime to the next note's startTime so
 *     that zero overlap is guaranteed even at legato boundaries.
 *  6. Drop any notes shortened to < 50 ms by the trim step.
 */
function filterToMainMelody(notes) {
  if (notes.length === 0) return notes;

  // 1. Vocal range gate — C2 (midi 36) to C7 (midi 96)
  let filtered = notes.filter(n => n.midi >= 36 && n.midi <= 96);

  // 2. Minimum duration (120 ms)
  filtered = filtered.filter(n => (n.endTime - n.startTime) >= 0.12);

  if (filtered.length === 0) return filtered;

  // 3. Amplitude threshold: drop notes below 20 % of the loudest note
  const maxAmp = Math.max(...filtered.map(n => n.amplitude ?? 0));
  filtered = filtered.filter(n => (n.amplitude ?? 0) >= maxAmp * 0.20);

  if (filtered.length === 0) return filtered;

  // 4. Strict monophonic — loudest wins, zero overlap tolerance
  const byAmplitude = [...filtered].sort((a, b) => (b.amplitude ?? 0) - (a.amplitude ?? 0));
  const selected = [];
  for (const note of byAmplitude) {
    const overlaps = selected.some(s =>
      note.startTime < s.endTime && note.endTime > s.startTime
    );
    if (!overlaps) selected.push(note);
  }

  // 5. Sort by time, then trim each note's end to the next note's start
  selected.sort((a, b) => a.startTime - b.startTime);
  for (let i = 0; i < selected.length - 1; i++) {
    if (selected[i].endTime > selected[i + 1].startTime) {
      selected[i] = { ...selected[i], endTime: selected[i + 1].startTime };
    }
  }

  // 6. Drop notes that became too short after trimming
  return selected.filter(n => (n.endTime - n.startTime) >= 0.05);
}

/**
 * Hook: extract reference notes from an audio buffer using Basic Pitch.
 * @returns { referenceNotes, status, error, extractFromBuffer, progress }
 * status: 'idle' | 'loading_model' | 'extracting' | 'ready' | 'error'
 */
export function useReferenceNotes() {
  const [referenceNotes, setReferenceNotes] = useState([]);
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState(null);
  const [progress, setProgress] = useState(0);

  async function extractFromBuffer(buffer) {
    if (!buffer) return;
    setStatus('loading_model');
    setError(null);
    setReferenceNotes([]);
    setProgress(0);

    const modelPath = `${import.meta.env.BASE_URL || '/'}model/model.json`;

    try {
      const basicPitch = new BasicPitch(modelPath);
      await basicPitch.model; // ensure model is loaded
      setStatus('extracting');

      const resampled = await resampleToBasicPitch(buffer);
      const frames = [];
      const onsets = [];
      const contours = [];

      await basicPitch.evaluateModel(
        resampled,
        (f, o, c) => {
          frames.push(...f);
          onsets.push(...o);
          contours.push(...c);
        },
        (p) => setProgress(p)
      );

      const notesWithBends = addPitchBendsToNoteEvents(
        contours,
        outputToNotesPoly(frames, onsets, 0.25, 0.25, 5)
      );
      const notesInTime = noteFramesToTime(notesWithBends);
      const refs = filterToMainMelody(toReferenceNotes(notesInTime));
      setReferenceNotes(refs);
      setStatus('ready');
    } catch (e) {
      setError(e.message || 'Failed to extract notes');
      setStatus('error');
    }
  }

  function saveNotes(filename = 'reference-notes.json') {
    if (!referenceNotes.length) return;
    const blob = new Blob([JSON.stringify(referenceNotes, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function loadNotes(file) {
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      const notes = JSON.parse(text);
      if (
        !Array.isArray(notes) ||
        !notes.every(n =>
          typeof n.startTime === 'number' &&
          typeof n.endTime === 'number' &&
          typeof n.frequencyHz === 'number' &&
          typeof n.noteName === 'string'
        )
      ) {
        setError('Invalid notes file — expected array of {startTime, endTime, frequencyHz, noteName}');
        return;
      }
      setReferenceNotes(notes);
      setStatus('ready');
    } catch (e) {
      setError(e.message || 'Failed to load notes file');
    }
  }

  function reset() {
    setReferenceNotes([]);
    setStatus('idle');
    setError(null);
    setProgress(0);
  }

  return { referenceNotes, status, error, extractFromBuffer, saveNotes, loadNotes, progress, reset };
}

/**
 * Mock reference notes for testing (e.g. when separation isn't ready).
 * Simple scale C4 to C5, 0.5s per note.
 */
/**
 * Find the reference note that covers the given time, or the nearest one.
 */
export function getReferenceNoteAtTime(notes, time) {
  if (!notes?.length || time == null) return null;
  for (const note of notes) {
    if (time >= note.startTime && time <= note.endTime) return note;
  }
  let nearest = notes[0];
  let minDist = Math.abs(time - (nearest.startTime + nearest.endTime) / 2);
  for (const note of notes) {
    const mid = (note.startTime + note.endTime) / 2;
    const dist = Math.abs(time - mid);
    if (dist < minDist) {
      minDist = dist;
      nearest = note;
    }
  }
  return nearest;
}

export function getMockReferenceNotes(duration = 10) {
  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const midiStart = 60; // C4
  const notes = [];
  let t = 0;
  for (let i = 0; t < duration; i++) {
    const midi = midiStart + (i % 12);
    const startTime = t;
    t += 0.5;
    const endTime = t;
    notes.push({
      startTime,
      endTime,
      frequencyHz: midiToFrequency(midi),
      noteName: NOTE_NAMES[midi % 12] + (Math.floor(midi / 12) - 1),
      midi,
    });
  }
  return notes;
}
