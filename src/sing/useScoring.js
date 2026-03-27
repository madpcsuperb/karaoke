import { useRef, useState } from 'react';
import { isPitchHit } from './pitchUtils';
import { getReferenceNoteAtTime } from './useReferenceNotes';
import { PITCH_HIT_CENTS_TOLERANCE } from './config.js';

/**
 * Hook: accumulate pitch/tempo samples during playback and compute scores.
 * Call recordSample(currentTime, userFrequency) each frame or interval.
 * getScores() returns { pitchPercent, tempoPercent, samplesCount }.
 */
export function useScoring(referenceNotes) {
  const samplesRef = useRef([]);
  const [lastScores, setLastScores] = useState(null);

  const SAMPLE_INTERVAL = 0.1; // record at most every 100ms
  const lastTimeRef = useRef(-1);

  function recordSample(currentTime, userFrequency) {
    if (!referenceNotes?.length) return;
    const timeBucket = Math.floor(currentTime / SAMPLE_INTERVAL) * SAMPLE_INTERVAL;
    if (timeBucket <= lastTimeRef.current) return;
    lastTimeRef.current = timeBucket;
    const refNote = getReferenceNoteAtTime(referenceNotes, currentTime);
    if (!refNote || userFrequency <= 0) return;
    const hit = isPitchHit(refNote.frequencyHz, userFrequency, PITCH_HIT_CENTS_TOLERANCE);
    const noteIndex = referenceNotes.indexOf(refNote);
    samplesRef.current.push({
      time: currentTime,
      noteIndex,
      refHz: refNote.frequencyHz,
      userHz: userFrequency,
      hit,
    });
  }

  function getScores() {
    const samples = samplesRef.current;
    if (!samples.length || !referenceNotes?.length) {
      return { pitchPercent: 0, tempoPercent: 0, samplesCount: 0, noteHits: 0, totalNotes: referenceNotes?.length || 0 };
    }
    const pitchPercent = (samples.filter((s) => s.hit).length / samples.length) * 100;
    const notesWithHit = new Set(samples.filter((s) => s.hit).map((s) => s.noteIndex));
    const totalNotes = referenceNotes.length;
    const tempoPercent = totalNotes > 0 ? (notesWithHit.size / totalNotes) * 100 : 0;
    const result = {
      pitchPercent,
      tempoPercent,
      samplesCount: samples.length,
      noteHits: notesWithHit.size,
      totalNotes,
    };
    setLastScores(result);
    return result;
  }

  function reset() {
    samplesRef.current = [];
    lastTimeRef.current = -1;
    setLastScores(null);
  }

  function getSamples() {
    return [...samplesRef.current];
  }

  return { recordSample, getScores, getSamples, reset, lastScores };
}
