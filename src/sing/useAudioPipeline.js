import { useState } from 'react';

/**
 * Decode an audio file to an AudioBuffer using the given context.
 * @param {File} file
 * @param {AudioContext} context
 * @returns {Promise<AudioBuffer>}
 */
export async function decodeAudioFile(file, context) {
  const arrayBuffer = await file.arrayBuffer();
  return context.decodeAudioData(arrayBuffer);
}

/**
 * Hook: file upload -> decode -> AudioBuffer.
 * Returns { fullBuffer, status, error, decodeFile }.
 * status: 'idle' | 'decoding' | 'ready' | 'error'
 */
export function useAudioPipeline() {
  const [fullBuffer, setFullBuffer] = useState(null);
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState(null);

  async function decodeFile(file, context) {
    if (!file || !context) return;
    setStatus('decoding');
    setError(null);
    setFullBuffer(null);
    try {
      const buffer = await decodeAudioFile(file, context);
      setFullBuffer(buffer);
      setStatus('ready');
    } catch (e) {
      setError(e.message || 'Decode failed');
      setStatus('error');
    }
  }

  function reset() {
    setFullBuffer(null);
    setStatus('idle');
    setError(null);
  }

  return { fullBuffer, status, error, decodeFile, reset };
}
