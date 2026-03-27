/**
 * YIN pitch detection on Float32Array of time-domain samples.
 * Returns fundamental frequency in Hz, or 0 if confidence is too low.
 *
 * Why YIN over plain autocorrelation:
 *   - Uses a cumulative mean normalized difference function (CMNDF) which
 *     explicitly suppresses the lag=0 and sub-harmonic peaks that cause
 *     plain autocorrelation to report pitch one or two octaves too low.
 *   - Parabolic interpolation gives sub-sample lag accuracy.
 *   - The threshold controls the confidence/accuracy tradeoff (0.1–0.2 works well).
 */
export function detectPitchYIN(samples, sampleRate, minFreq = 80, maxFreq = 1200, threshold = 0.15) {
  const N = samples.length;
  const maxLag = Math.floor(sampleRate / minFreq);
  const minLag = Math.ceil(sampleRate / maxFreq);
  if (minLag >= maxLag || maxLag > N / 2) return 0;

  // Step 1: squared difference function d(τ)
  const diff = new Float32Array(maxLag + 1);
  for (let tau = 1; tau <= maxLag; tau++) {
    let sum = 0;
    const limit = N - maxLag;
    for (let i = 0; i < limit; i++) {
      const delta = samples[i] - samples[i + tau];
      sum += delta * delta;
    }
    diff[tau] = sum;
  }

  // Step 2: cumulative mean normalized difference function (CMNDF)
  const cmndf = new Float32Array(maxLag + 1);
  cmndf[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= maxLag; tau++) {
    runningSum += diff[tau];
    cmndf[tau] = runningSum > 0 ? (diff[tau] * tau) / runningSum : 1;
  }

  // Step 3: find first local minimum of CMNDF below threshold
  let bestTau = -1;
  for (let tau = minLag; tau <= maxLag - 1; tau++) {
    if (cmndf[tau] < threshold && cmndf[tau] <= cmndf[tau + 1]) {
      bestTau = tau;
      break;
    }
  }
  // Fall back to global minimum if no threshold crossing
  if (bestTau === -1) {
    let minVal = Infinity;
    for (let tau = minLag; tau <= maxLag; tau++) {
      if (cmndf[tau] < minVal) { minVal = cmndf[tau]; bestTau = tau; }
    }
    if (minVal > 0.5) return 0; // not confident enough
  }

  // Step 4: parabolic interpolation for sub-sample accuracy
  if (bestTau > minLag && bestTau < maxLag) {
    const s0 = cmndf[bestTau - 1], s1 = cmndf[bestTau], s2 = cmndf[bestTau + 1];
    const denom = 2 * (2 * s1 - s0 - s2);
    if (denom !== 0) bestTau += (s2 - s0) / denom;
  }

  return sampleRate / bestTau;
}

/** @deprecated use detectPitchYIN */
export function detectPitchAutocorr(samples, sampleRate, minFreq = 80, maxFreq = 400) {
  return detectPitchYIN(samples, sampleRate, minFreq, maxFreq);
}

/**
 * Convert frequency in Hz to MIDI note number (69 = A4 = 440 Hz).
 */
export function frequencyToMidi(freq) {
  if (!freq || freq <= 0) return null;
  return 69 + 12 * Math.log2(freq / 440);
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/**
 * Convert frequency to note name (e.g. "A4").
 */
export function frequencyToNoteName(freq) {
  const midi = frequencyToMidi(freq);
  if (midi == null) return null;
  const noteIndex = Math.round(midi) % 12;
  const octave = Math.floor(midi / 12) - 1;
  return NOTE_NAMES[noteIndex] + octave;
}

/**
 * Convert MIDI note to frequency in Hz.
 */
export function midiToFrequency(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Cents difference between two frequencies (positive = second is higher).
 */
export function centsBetween(freq1, freq2) {
  if (!freq1 || !freq2 || freq1 <= 0 || freq2 <= 0) return null;
  return 1200 * Math.log2(freq2 / freq1);
}

import { PITCH_HIT_CENTS_TOLERANCE } from './config.js';

/**
 * Check if user pitch is within tolerance of reference (e.g. ±50 cents).
 */
export function isPitchHit(referenceHz, userHz, toleranceCents = PITCH_HIT_CENTS_TOLERANCE) {
  const cents = centsBetween(referenceHz, userHz);
  if (cents == null) return false;
  return Math.abs(cents) <= toleranceCents;
}
