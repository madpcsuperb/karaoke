/**
 * Pitch-shift an AudioBuffer by N semitones without changing tempo.
 * Uses OLA (Overlap-Add) granular synthesis with a Hanning window.
 *
 * How it works:
 *   - Splits the input into overlapping grains
 *   - For pitch UP: input read-head advances faster than output write-head
 *     (covers more source content per output frame → higher pitch)
 *   - For pitch DOWN: input read-head advances slower
 *   - Grains are windowed and overlap-added to reconstruct the output
 *
 * Quality note: OLA produces some "phasiness" on tonal content.
 * Acceptable for vocal practice at ±12 semitones.
 */
export function pitchShiftBuffer(audioBuffer, semitones) {
  if (semitones === 0) return audioBuffer;

  const rate = Math.pow(2, semitones / 12);
  const numCh = audioBuffer.numberOfChannels;
  const sr = audioBuffer.sampleRate;
  const inputLen = audioBuffer.length;

  // 50 ms grains, 75% overlap — reduces grain-boundary artifacts
  const GRAIN = Math.round(sr * 0.05);
  const HOP_OUT = Math.round(GRAIN * 0.25);  // output advances by this each step
  const HOP_IN  = Math.round(HOP_OUT * rate); // input advances faster (up) or slower (down)

  // Hanning window
  const win = new Float32Array(GRAIN);
  for (let i = 0; i < GRAIN; i++) {
    win[i] = 0.5 * (1 - Math.cos(2 * Math.PI * i / (GRAIN - 1)));
  }

  const outputChannels = Array.from({ length: numCh }, () => new Float32Array(inputLen));
  const normSum = new Float32Array(inputLen);

  let inPos  = 0;
  let outPos = 0;

  while (outPos + GRAIN <= inputLen && inPos + GRAIN <= inputLen) {
    for (let ch = 0; ch < numCh; ch++) {
      const inData  = audioBuffer.getChannelData(ch);
      const outData = outputChannels[ch];
      for (let i = 0; i < GRAIN; i++) {
        outData[outPos + i] += inData[inPos + i] * win[i];
      }
    }
    for (let i = 0; i < GRAIN; i++) {
      normSum[outPos + i] += win[i];
    }
    outPos += HOP_OUT;
    inPos  += HOP_IN;
  }

  // Normalise by the accumulated window sum so amplitude stays even
  for (let ch = 0; ch < numCh; ch++) {
    const outData = outputChannels[ch];
    for (let i = 0; i < inputLen; i++) {
      if (normSum[i] > 1e-6) outData[i] /= normSum[i];
    }
  }

  const result = new AudioBuffer({ numberOfChannels: numCh, length: inputLen, sampleRate: sr });
  for (let ch = 0; ch < numCh; ch++) {
    result.copyToChannel(outputChannels[ch], ch);
  }
  return result;
}
