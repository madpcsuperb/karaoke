import { useState, useRef } from 'react';
import * as ort from 'onnxruntime-web';
import { DemucsProcessor, CONSTANTS } from 'demucs-web';
import { SEPARATION_MAX_SECONDS } from './config.js';

// Point ONNX Runtime at CDN for WASM files (Vite/served app often returns HTML for WASM paths)
if (typeof ort.env !== 'undefined' && ort.env.wasm) {
  ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.24.3/dist/';
}

const DEMUCS_SAMPLE_RATE = CONSTANTS.SAMPLE_RATE;

/**
 * Resample and convert to stereo 44100 for Demucs.
 * @param {AudioBuffer} buffer
 * @returns {{ left: Float32Array, right: Float32Array }}
 */
async function prepareForDemucs(buffer) {
  const length = Math.min(
    Math.ceil(buffer.duration * DEMUCS_SAMPLE_RATE),
    DEMUCS_SAMPLE_RATE * SEPARATION_MAX_SECONDS
  );
  const ctx = new OfflineAudioContext(2, length, DEMUCS_SAMPLE_RATE);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start(0);
  const rendered = await ctx.startRendering();
  const left = rendered.getChannelData(0);
  const right = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : left;
  return { left, right };
}

/**
 * Build an AudioBuffer from stereo Float32Arrays.
 */
function buffersToAudioBuffer(context, left, right) {
  const length = left.length;
  const buf = context.createBuffer(2, length, DEMUCS_SAMPLE_RATE);
  buf.copyToChannel(left, 0);
  buf.copyToChannel(right, 1);
  return buf;
}

/**
 * Hook: run Demucs source separation on an audio buffer.
 * Returns vocal and instrumental (drums + bass + other) buffers.
 * Requires COOP/COEP headers for SharedArrayBuffer (e.g. in dev with Vite config).
 */
export function useSeparation() {
  const [vocalBuffer, setVocalBuffer] = useState(null);
  const [instrumentalBuffer, setInstrumentalBuffer] = useState(null);
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState(null);
  const [progress, setProgress] = useState(0);
  const processorRef = useRef(null);

  async function separate(audioBuffer, context) {
    if (!audioBuffer || !context) return;
    setStatus('preparing');
    setError(null);
    setVocalBuffer(null);
    setInstrumentalBuffer(null);
    setProgress(0);

    try {
      const { left, right } = await prepareForDemucs(audioBuffer);

      setStatus('loading_model');
      if (!processorRef.current) {
        processorRef.current = new DemucsProcessor({
          ort,
          onProgress: (p) => setProgress(p.progress),
          onLog: () => {},
        });
        await processorRef.current.loadModel(CONSTANTS.DEFAULT_MODEL_URL);
      }

      setStatus('separating');
      setProgress(0);
      const result = await processorRef.current.separate(left, right);

      const len = result.vocals.left.length;
      const instLeft = new Float32Array(len);
      const instRight = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        instLeft[i] = result.drums.left[i] + result.bass.left[i] + result.other.left[i];
        instRight[i] = result.drums.right[i] + result.bass.right[i] + result.other.right[i];
      }

      const vocalBuf = buffersToAudioBuffer(context, result.vocals.left, result.vocals.right);
      const instBuf = buffersToAudioBuffer(context, instLeft, instRight);
      setVocalBuffer(vocalBuf);
      setInstrumentalBuffer(instBuf);
      setStatus('ready');
    } catch (e) {
      setError(e.message || 'Separation failed');
      setStatus('error');
    }
  }

  function saveVocal(filename = 'vocal.wav') {
    if (!vocalBuffer) return;
    const wav = audioBufferToWav(vocalBuffer);
    const blob = new Blob([wav], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function loadVocal(file, context) {
    if (!file || !context) return;
    setError(null);
    try {
      const arrayBuffer = await file.arrayBuffer();
      const audioBuffer = await context.decodeAudioData(arrayBuffer);
      setVocalBuffer(audioBuffer);
      setStatus('ready');
    } catch (e) {
      setError(e.message || 'Failed to load vocal file');
    }
  }

  function reset() {
    setVocalBuffer(null);
    setInstrumentalBuffer(null);
    setStatus('idle');
    setError(null);
    setProgress(0);
  }

  return { vocalBuffer, instrumentalBuffer, status, error, progress, separate, saveVocal, loadVocal, reset };
}

/**
 * Encode an AudioBuffer as a 16-bit WAV ArrayBuffer.
 */
function audioBufferToWav(audioBuffer) {
  const numChannels = audioBuffer.numberOfChannels;
  const sampleRate = audioBuffer.sampleRate;
  const length = audioBuffer.length;
  const bytesPerSample = 2; // 16-bit
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);                          // chunk size
  view.setUint16(20, 1, true);                           // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);     // byte rate
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);                          // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, audioBuffer.getChannelData(ch)[i]));
      view.setInt16(offset, sample * 0x7fff, true);
      offset += 2;
    }
  }
  return buf;
}
