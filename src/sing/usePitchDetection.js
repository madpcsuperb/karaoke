import { useState, useEffect, useRef } from 'react';
import { detectPitchYIN, frequencyToNoteName } from './pitchUtils';

/**
 * Hook: microphone -> real-time pitch (frequency and note name).
 * Pass an AudioContext to start(ctx) so it works before context state has updated.
 * @param {AudioContext|null} context
 * @returns { { start, stop, isListening, frequency, noteName, error } }
 */
export function usePitchDetection(context) {
  const [isListening, setIsListening] = useState(false);
  const [frequency, setFrequency] = useState(0);
  const [noteName, setNoteName] = useState(null);
  const [error, setError] = useState(null);
  const streamRef = useRef(null);
  const sourceRef = useRef(null);
  const analyserRef = useRef(null);
  const contextRef = useRef(null);
  const rafRef = useRef(null);
  const bufferRef = useRef(null);

  if (context) contextRef.current = context;

  useEffect(() => {
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  async function start(audioContext) {
    const ctx = audioContext || contextRef.current;
    if (!ctx) {
      setError('Audio context not ready');
      return;
    }
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const source = ctx.createMediaStreamSource(stream);
      sourceRef.current = source;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      analyser.smoothingTimeConstant = 0; // YIN works on raw time-domain data; smoothing here hurts accuracy
      analyser.minDecibels = -80;
      analyser.maxDecibels = -10;
      source.connect(analyser);
      analyserRef.current = analyser;
      bufferRef.current = new Float32Array(analyser.fftSize);
      setIsListening(true);

      function tick() {
        if (!analyserRef.current || !bufferRef.current) return;
        const analyserNode = analyserRef.current;
        analyserNode.getFloatTimeDomainData(bufferRef.current);
        const sampleRate = ctx.sampleRate;
        const freq = detectPitchYIN(bufferRef.current, sampleRate, 80, 1200);
        setFrequency(freq);
        setNoteName(freq > 0 ? frequencyToNoteName(freq) : null);
        rafRef.current = requestAnimationFrame(tick);
      }
      rafRef.current = requestAnimationFrame(tick);
    } catch (e) {
      setError(e.message || 'Microphone access failed');
    }
  }

  function stop() {
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (sourceRef.current && analyserRef.current) {
      try {
        sourceRef.current.disconnect();
      } catch (_) {}
      sourceRef.current = null;
      analyserRef.current = null;
    }
    bufferRef.current = null;
    setIsListening(false);
    setFrequency(0);
    setNoteName(null);
  }

  return { start, stop, isListening, frequency, noteName, error };
}
