import { useState, useEffect, useRef } from 'react';

/**
 * Hook: play/pause an AudioBuffer and track currentTime.
 * All callbacks read from refs so they stay correct when memoized by React Compiler.
 * Pitch shifting is handled upstream (see pitchShift.js) — this hook always plays at rate 1.
 */
export function usePlayback(context, buffer, extraDestRef) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);

  const contextRef = useRef(context);
  const bufferRef  = useRef(buffer);
  const durationRef = useRef(0);
  const isPlayingRef = useRef(false);

  contextRef.current  = context;
  bufferRef.current   = buffer;
  durationRef.current = buffer ? buffer.duration : 0;

  const startTimeRef = useRef(null); // null = not started (avoids 0-sentinel bug)
  const offsetRef    = useRef(0);
  const sourceRef    = useRef(null);
  const rafRef       = useRef(null);

  const duration = buffer ? buffer.duration : 0;

  const updateTimeRef    = useRef(null);
  const startPlaybackRef = useRef(null);

  function stopSource() {
    if (sourceRef.current) {
      sourceRef.current.onended = null; // prevent stale onended after intentional stop
      try { sourceRef.current.stop(); } catch (_) {}
      sourceRef.current = null;
    }
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }

  updateTimeRef.current = function updateTime() {
    const ctx = contextRef.current;
    if (!ctx || startTimeRef.current === null) return;
    const t = offsetRef.current + (ctx.currentTime - startTimeRef.current);
    const dur = durationRef.current;
    if (t >= dur) {
      setCurrentTime(dur);
      stopSource();
      setIsPlaying(false);
      isPlayingRef.current = false;
      offsetRef.current = dur;
      return;
    }
    setCurrentTime(t);
    rafRef.current = requestAnimationFrame(() => updateTimeRef.current?.());
  };

  startPlaybackRef.current = function startPlayback() {
    const ctx = contextRef.current;
    const buf = bufferRef.current;
    if (!ctx || !buf) return;
    stopSource();
    const source = ctx.createBufferSource();
    source.buffer = buf;
    source.connect(ctx.destination);
    if (extraDestRef?.current) source.connect(extraDestRef.current);
    source.start(0, offsetRef.current);
    sourceRef.current = source;
    startTimeRef.current = ctx.currentTime;
    setIsPlaying(true);
    isPlayingRef.current = true;
    rafRef.current = requestAnimationFrame(() => updateTimeRef.current?.());
    source.onended = () => {
      sourceRef.current = null;
      setIsPlaying(false);
      isPlayingRef.current = false;
      offsetRef.current = durationRef.current;
      setCurrentTime(durationRef.current);
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  };

  function play()  { startPlaybackRef.current?.(); }

  function pause() {
    const ctx = contextRef.current;
    const buf = bufferRef.current;
    if (!ctx || !buf || !isPlayingRef.current) return;
    offsetRef.current = Math.min(
      offsetRef.current + (ctx.currentTime - startTimeRef.current),
      durationRef.current
    );
    setCurrentTime(offsetRef.current);
    stopSource();
    setIsPlaying(false);
    isPlayingRef.current = false;
  }

  function seek(t) {
    const clamped = Math.max(0, Math.min(t, durationRef.current));
    offsetRef.current = clamped;
    setCurrentTime(clamped);
    if (isPlayingRef.current) {
      stopSource();
      startPlaybackRef.current?.();
    }
  }

  // When buffer swaps (e.g. new pitch-shifted buffer arrives) restart from same position if playing
  useEffect(() => {
    if (!buffer) {
      stopSource();
      setIsPlaying(false);
      isPlayingRef.current = false;
      setCurrentTime(0);
      offsetRef.current = 0;
      startTimeRef.current = null;
    } else if (isPlayingRef.current) {
      const ctx = contextRef.current;
      if (ctx && startTimeRef.current !== null) {
        offsetRef.current = Math.min(
          offsetRef.current + (ctx.currentTime - startTimeRef.current),
          buffer.duration
        );
      }
      stopSource();
      startPlaybackRef.current?.();
    }
  }, [buffer]);

  useEffect(() => {
    return () => stopSource();
  }, []);

  return { play, pause, seek, isPlaying, currentTime, duration };
}
