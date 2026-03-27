import { useState, useRef, useEffect } from 'react';
import { useAudioPipeline } from './useAudioPipeline';
import { usePlayback } from './usePlayback';
import { usePitchDetection } from './usePitchDetection';
import { useReferenceNotes, getMockReferenceNotes } from './useReferenceNotes';
import { useSeparation } from './useSeparation';
import ComparisonDisplay from './ComparisonDisplay';
import { useScoring } from './useScoring';
import ScoreDisplay from './ScoreDisplay';
import PitchTimeline from './PitchTimeline';
import { getReferenceNoteAtTime } from './useReferenceNotes';
import { isPitchHit } from './pitchUtils';
import { PITCH_HIT_CENTS_TOLERANCE, MAX_TRANSPOSE } from './config.js';
import { pitchShiftBuffer } from './pitchShift.js';
import { useRecording } from './useRecording.js';

function SingPage() {
  const audioContextRef = useRef(null);
  const [context, setContext] = useState(null);
  const { fullBuffer, status, error, decodeFile } = useAudioPipeline();
  const { vocalBuffer, instrumentalBuffer: separatedInstrumental, status: sepStatus, error: sepError, progress: sepProgress, separate: runSeparation, saveVocal, loadVocal } = useSeparation();
  const { referenceNotes, status: notesStatus, error: notesError, extractFromBuffer, saveNotes, loadNotes, progress } = useReferenceNotes();

  function getOrCreateContext() {
    if (!audioContextRef.current) {
      audioContextRef.current = new (window.AudioContext || window.webkitAudioContext)();
      setContext(audioContextRef.current);
    }
    return audioContextRef.current;
  }

  function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const ctx = getOrCreateContext();
    decodeFile(file, ctx);
  }

  function handleMicToggle() {
    if (isListening) stopMic();
    else startMic(getOrCreateContext());
  }

  const [transpose, setTranspose] = useState(0); // semitones, negative = lower key
  const transposeFactor = Math.pow(2, transpose / 12);

  const instrumentalBuffer = separatedInstrumental || fullBuffer;
  const notesToUse = referenceNotes.length > 0 ? referenceNotes : (fullBuffer ? getMockReferenceNotes(fullBuffer.duration) : []);
  const transposedNotes = notesToUse.map(n => ({ ...n, frequencyHz: n.frequencyHz * transposeFactor }));

  // Pitch-shifted buffers — recomputed whenever transpose or source buffer changes
  const [pitchedInstrumental, setPitchedInstrumental] = useState(null);
  const [pitchedVocal, setPitchedVocal] = useState(null);

  useEffect(() => {
    if (!instrumentalBuffer) { setPitchedInstrumental(null); return; }
    setPitchedInstrumental(transpose === 0 ? instrumentalBuffer : pitchShiftBuffer(instrumentalBuffer, transpose));
  }, [transpose, instrumentalBuffer]);

  useEffect(() => {
    if (!vocalBuffer) { setPitchedVocal(null); return; }
    setPitchedVocal(transpose === 0 ? vocalBuffer : pitchShiftBuffer(vocalBuffer, transpose));
  }, [transpose, vocalBuffer]);

  const { startRecording, stopAndSave, stopWithoutSave, isRecording, error: recError, destNodeRef } = useRecording();
  const [mixPlayback, setMixPlayback] = useState(true);

  const { play, pause, seek, isPlaying, currentTime, duration } = usePlayback(context, pitchedInstrumental, destNodeRef);
  const [isSeeking, setIsSeeking] = useState(false);
  const [seekValue, setSeekValue] = useState(0);

  const { play: playVocal, pause: pauseVocal, seek: seekVocal, isPlaying: isVocalPlaying, currentTime: vocalCurrentTime, duration: vocalDuration } = usePlayback(context, pitchedVocal);
  const [isVocalSeeking, setIsVocalSeeking] = useState(false);
  const [vocalSeekValue, setVocalSeekValue] = useState(0);
  const { start: startMic, stop: stopMic, isListening, frequency, noteName, error: micError } = usePitchDetection(context);
  const { recordSample, getScores, getSamples, reset: resetScoring, lastScores } = useScoring(transposedNotes);
  const refNoteAtNow = getReferenceNoteAtTime(transposedNotes, currentTime);
  const currentHit = refNoteAtNow && frequency > 0 ? isPitchHit(refNoteAtNow.frequencyHz, frequency, PITCH_HIT_CENTS_TOLERANCE) : false;

  useEffect(() => {
    if (isPlaying && transposedNotes.length > 0) {
      recordSample(currentTime, frequency);
    }
  }, [isPlaying, currentTime, frequency, transposedNotes.length, recordSample]);

  const prevPlayingRef = useRef(false);
  useEffect(() => {
    if (prevPlayingRef.current && !isPlaying) {
      getScores();
    }
    prevPlayingRef.current = isPlaying;
  }, [isPlaying, getScores]);

  // After separation, extract notes from vocals so we only evaluate during vocal segments (not full song)
  const hasAutoExtractedFromVocal = useRef(false);
  useEffect(() => {
    if (sepStatus === 'ready' && vocalBuffer && referenceNotes.length === 0 && !hasAutoExtractedFromVocal.current) {
      hasAutoExtractedFromVocal.current = true;
      extractFromBuffer(vocalBuffer);
    }
  }, [sepStatus, vocalBuffer, referenceNotes.length, extractFromBuffer]);


  let statusMessage = 'Upload an audio file (MP3 or WAV).';
  if (status === 'decoding') statusMessage = 'Decoding audio…';
  else if (status === 'ready') {
    if (sepStatus === 'preparing' || sepStatus === 'loading_model') statusMessage = sepStatus === 'loading_model' ? 'Loading separation model…' : 'Preparing…';
    else if (sepStatus === 'separating') statusMessage = `Separating vocals… ${Math.round(sepProgress * 100)}%`;
    else if (notesStatus === 'loading_model') statusMessage = 'Loading pitch model…';
    else if (notesStatus === 'extracting') statusMessage = `Extracting vocal notes… ${Math.round(progress * 100)}%`;
    else if (notesStatus === 'ready') statusMessage = `Ready. ${referenceNotes.length} reference notes (from audio). Start playback and sing along.`;
    else if (notesStatus === 'error') statusMessage = notesError;
    else if (sepStatus === 'error') statusMessage = sepError;
    else statusMessage = `Ready. Using ${transposedNotes.length} reference notes. Start playback and sing along.`;
  } else if (status === 'error') statusMessage = error;

  return (
    <div className="container">
      <hgroup>
        <h1>Singing Coach</h1>
        <p>Upload a music track to separate vocals and instrumental, then sing along and get feedback on pitch and tempo.</p>
      </hgroup>
      <section>
        <label htmlFor="audio-upload">Upload audio (MP3 or WAV)</label>
        <input
          id="audio-upload"
          type="file"
          accept="audio/mpeg,audio/wav,audio/mp3,.mp3,.wav"
          onChange={handleFileChange}
          disabled={status === 'decoding'}
        />
        <p aria-live="polite">{statusMessage}</p>
      </section>
      <section>
        <h3>Microphone</h3>
        <p>Enable the mic to see your pitch in real time.</p>
        <button type="button" onClick={handleMicToggle}>
          {isListening ? 'Stop microphone' : 'Enable microphone'}
        </button>
        {micError && <p style={{ color: 'var(--pico-del-color)' }}>{micError}</p>}
        {isListening && (
          <p aria-live="polite">
            {frequency > 0 ? (
              <>Your note: <strong>{noteName}</strong> ({frequency.toFixed(1)} Hz)</>
            ) : (
              'Listening… (sing or hum to see pitch)'
            )}
          </p>
        )}
      </section>
      {fullBuffer && transposedNotes.length > 0 && (
        <>
          <p style={{ fontSize: '0.9rem', color: 'var(--pico-muted-color)' }}>
            Pitch is only evaluated during reference (vocal) segments.
          </p>
          <PitchTimeline
            duration={duration}
            referenceNotes={transposedNotes}
            samples={getSamples()}
            currentTime={currentTime}
            isPlaying={isPlaying}
            currentHit={currentHit}
            userFrequency={frequency}
          />
          <ComparisonDisplay
            referenceNotes={transposedNotes}
            currentTime={currentTime}
            userFrequency={frequency}
            isPlaying={isPlaying}
          />
          <ScoreDisplay scores={lastScores} onReset={resetScoring} />
          <p>
            <button type="button" className="secondary" onClick={() => getScores()}>
              Update score now
            </button>
          </p>
        </>
      )}
      {fullBuffer && (
        <section>
          <h3>Playback</h3>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
            {!isPlaying && !isRecording && (
              <button
                type="button"
                style={{ background: '#c62828', borderColor: '#c62828', color: '#fff' }}
                onClick={() => {
                  const ctx = getOrCreateContext();
                  if (!isListening) startMic(ctx);
                  // startRecording sets destNodeRef.current before play() runs,
                  // so usePlayback will connect the source to the recording mix.
                  startRecording(ctx, { mixPlayback });
                  play();
                }}
              >
                ⏺ Record
              </button>
            )}
            {(isPlaying || isRecording) && (
              <button
                type="button"
                onClick={() => {
                  pause();
                  stopAndSave('my-singing.webm');
                }}
              >
                ⏹ Stop &amp; Save
              </button>
            )}
            <span>
              {formatTime(isSeeking ? seekValue : currentTime)} / {formatTime(duration)}
            </span>
            {recError && <span style={{ color: 'var(--pico-del-color)', fontSize: '0.85rem' }}>{recError}</span>}
          </div>
          {!isRecording && (
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem', marginTop: '0.35rem', cursor: 'pointer' }}>
              <input type="checkbox" checked={mixPlayback} onChange={e => setMixPlayback(e.target.checked)} style={{ margin: 0 }} />
              Mix background music into recording
            </label>
          )}
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={0.5}
            value={isSeeking ? seekValue : currentTime}
            style={{ width: '100%', marginTop: '0.25rem' }}
            onPointerDown={() => { setIsSeeking(true); setSeekValue(currentTime); }}
            onChange={(e) => setSeekValue(parseFloat(e.target.value))}
            onPointerUp={(e) => { seek(parseFloat(e.target.value)); setIsSeeking(false); }}
          />
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginTop: '0.75rem', flexWrap: 'wrap' }}>
            <span>Key:</span>
            <button type="button" className="secondary" style={{ padding: '0.25rem 0.6rem' }}
              onClick={() => setTranspose(t => Math.max(-MAX_TRANSPOSE, t - 1))}>−1</button>
            <strong style={{ minWidth: '4rem', textAlign: 'center' }}>
              {transpose === 0 ? 'Original' : `${transpose > 0 ? '+' : ''}${transpose} st`}
            </strong>
            <button type="button" className="secondary" style={{ padding: '0.25rem 0.6rem' }}
              onClick={() => setTranspose(t => Math.min(MAX_TRANSPOSE, t + 1))}>+1</button>
            {transpose !== 0 && (
              <button type="button" className="secondary" style={{ padding: '0.25rem 0.6rem' }}
                onClick={() => setTranspose(0)}>Reset</button>
            )}
          </div>
          <p>
            Reference notes: {transposedNotes.length}
            {referenceNotes.length === 0 ? ' (mock scale)' : vocalBuffer ? ' (from vocals)' : ' (from audio)'}.
            <button type="button" className="secondary" onClick={() => extractFromBuffer(vocalBuffer || fullBuffer)} disabled={notesStatus === 'loading_model' || notesStatus === 'extracting'}>
              {vocalBuffer ? 'Extract notes from vocals (vocal-only evaluation)' : 'Extract notes from audio'}
            </button>
            {!vocalBuffer && fullBuffer && (
              <span style={{ fontSize: '0.85rem', color: 'var(--pico-muted-color)' }}> For vocal-only evaluation, separate vocals first.</span>
            )}
          </p>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '0.25rem' }}>
            <small style={{ color: 'var(--pico-muted-color)', width: '100%' }}>Save / load</small>
            <button type="button" className="secondary" disabled={referenceNotes.length === 0}
              onClick={() => saveNotes()}>
              Notes (.json)
            </button>
            <button type="button" className="secondary" disabled={!vocalBuffer}
              onClick={() => saveVocal()}>
              Vocal (.wav)
            </button>
            <label style={{ cursor: 'pointer' }}>
              <span className="secondary" role="button" style={{
                padding: '0.5rem 1rem',
                border: '1px solid var(--pico-secondary-border)',
                borderRadius: 'var(--pico-border-radius)',
                fontSize: '1rem',
                cursor: 'pointer',
                display: 'inline-block',
              }}>
                Load notes
              </span>
              <input type="file" accept="application/json,.json" style={{ display: 'none' }}
                onChange={(e) => { loadNotes(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            <label style={{ cursor: 'pointer' }}>
              <span className="secondary" role="button" style={{
                padding: '0.5rem 1rem',
                border: '1px solid var(--pico-secondary-border)',
                borderRadius: 'var(--pico-border-radius)',
                fontSize: '1rem',
                cursor: 'pointer',
                display: 'inline-block',
              }}>
                Load vocal
              </span>
              <input type="file" accept="audio/wav,audio/mpeg,.wav,.mp3" style={{ display: 'none' }}
                onChange={(e) => { loadVocal(e.target.files?.[0], getOrCreateContext()); e.target.value = ''; }} />
            </label>
          </div>
          <p>
            Instrumental: {separatedInstrumental ? 'separated (vocals removed)' : 'full track'}.
            <button type="button" className="secondary" onClick={() => runSeparation(fullBuffer, getOrCreateContext())} disabled={sepStatus === 'preparing' || sepStatus === 'loading_model' || sepStatus === 'separating'}>
              {sepStatus === 'separating' ? `Separating… ${Math.round(sepProgress * 100)}%` : 'Separate vocals'}
            </button>
          </p>
        </section>
      )}
      {vocalBuffer && referenceNotes.length > 0 && (
        <section>
          <h3>Vocal Track</h3>
          <p>Listen to the isolated vocals and follow the reference notes.</p>
          <PitchTimeline
            duration={vocalDuration}
            referenceNotes={transposedNotes}
            samples={[]}
            currentTime={vocalCurrentTime}
            isPlaying={isVocalPlaying}
            currentHit={false}
            userFrequency={0}
          />
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '0.5rem' }}>
            <button type="button" onClick={isVocalPlaying ? pauseVocal : playVocal}>
              {isVocalPlaying ? 'Pause' : 'Play vocals'}
            </button>
            <span>
              {formatTime(isVocalSeeking ? vocalSeekValue : vocalCurrentTime)} / {formatTime(vocalDuration)}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={vocalDuration || 0}
            step={0.5}
            value={isVocalSeeking ? vocalSeekValue : vocalCurrentTime}
            style={{ width: '100%', marginTop: '0.25rem' }}
            onPointerDown={() => { setIsVocalSeeking(true); setVocalSeekValue(vocalCurrentTime); }}
            onChange={(e) => setVocalSeekValue(parseFloat(e.target.value))}
            onPointerUp={(e) => { seekVocal(parseFloat(e.target.value)); setIsVocalSeeking(false); }}
          />
        </section>
      )}
    </div>
  );
}

function formatTime(seconds) {
  if (seconds == null || Number.isNaN(seconds)) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export default SingPage;
