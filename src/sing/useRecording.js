import { useState, useRef } from 'react';

/**
 * Hook: record microphone input (+ optionally background music) via MediaRecorder.
 *
 * Audio chain:
 *   mic → GainNode → DynamicsCompressor ──┐
 *                                          ├→ MediaStreamDestination → MediaRecorder
 *   usePlayback (optional) ───────────────┘
 *
 * Usage:
 *   const { startRecording, stopAndSave, stopWithoutSave, isRecording, error, destNodeRef } = useRecording();
 *
 *   // Pass destNodeRef to usePlayback so it also routes audio into the recording mix:
 *   usePlayback(context, buffer, destNodeRef);
 *
 *   // Start recording (mixPlayback=true requires destNodeRef to have been used in usePlayback):
 *   startRecording(audioContext, { mixPlayback: true });
 *
 * destNodeRef.current is null when not recording; usePlayback checks it at play-time.
 */
export function useRecording() {
  const [isRecording, setIsRecording] = useState(false);
  const [error, setError] = useState(null);
  const recorderRef   = useRef(null);
  const chunksRef     = useRef([]);
  const rawStreamRef  = useRef(null);
  const nodesRef      = useRef(null); // { gainNode, compressor, dest }

  /**
   * Exposed so usePlayback can connect its source node here for mixed recording.
   * Is null when not recording; set before play() is called.
   */
  const destNodeRef = useRef(null);

  async function startRecording(audioContext, { mixPlayback = false } = {}) {
    setError(null);
    chunksRef.current = [];
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          sampleRate: audioContext?.sampleRate ?? 44100,
        },
      });
      rawStreamRef.current = stream;

      let recordStream = stream;

      if (audioContext) {
        // ── Pre-gain ──────────────────────────────────────────────────
        const gainNode = audioContext.createGain();
        gainNode.gain.value = 1.8;

        // ── Dynamics compressor ───────────────────────────────────────
        const compressor = audioContext.createDynamicsCompressor();
        compressor.threshold.value = -24;
        compressor.knee.value      = 10;
        compressor.ratio.value     = 8;
        compressor.attack.value    = 0.003;
        compressor.release.value   = 0.2;

        // ── Recording mix destination ─────────────────────────────────
        const dest = audioContext.createMediaStreamDestination();

        // mic chain → dest
        const micSource = audioContext.createMediaStreamSource(stream);
        micSource.connect(gainNode);
        gainNode.connect(compressor);
        compressor.connect(dest);

        nodesRef.current  = { gainNode, compressor, dest, micSource };
        // Expose dest so usePlayback can also connect to it
        destNodeRef.current = mixPlayback ? dest : null;
        recordStream = dest.stream;
      }

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';

      const recorder = new MediaRecorder(recordStream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.start(100);
      setIsRecording(true);
    } catch (e) {
      setError(e.message || 'Could not access microphone for recording');
    }
  }

  function _cleanup() {
    destNodeRef.current = null; // signal usePlayback to stop routing here
    if (rawStreamRef.current) {
      rawStreamRef.current.getTracks().forEach(t => t.stop());
      rawStreamRef.current = null;
    }
    if (nodesRef.current) {
      try { nodesRef.current.micSource.disconnect(); } catch (_) {}
      try { nodesRef.current.gainNode.disconnect(); } catch (_) {}
      try { nodesRef.current.compressor.disconnect(); } catch (_) {}
      nodesRef.current = null;
    }
    recorderRef.current = null;
    setIsRecording(false);
  }

  function stopAndSave(filename = 'my-singing.webm') {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href     = url;
      a.download = filename.replace(/\.[^.]+$/, '') + '.webm';
      a.click();
      URL.revokeObjectURL(url);
      chunksRef.current = [];
      _cleanup();
    };
    recorder.stop();
  }

  function stopWithoutSave() {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;
    recorder.onstop = () => { chunksRef.current = []; _cleanup(); };
    recorder.stop();
  }

  return { startRecording, stopAndSave, stopWithoutSave, isRecording, error, destNodeRef };
}
