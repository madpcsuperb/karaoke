import { isPitchHit } from './pitchUtils';
import { getReferenceNoteAtTime } from './useReferenceNotes';
import { PITCH_HIT_CENTS_TOLERANCE } from './config.js';

/**
 * Live display: expected note at current playback time vs user's pitch, with hit/miss.
 */
function ComparisonDisplay({ referenceNotes, currentTime, userFrequency, isPlaying }) {
  const refNote = getReferenceNoteAtTime(referenceNotes, currentTime);
  const hit = refNote && userFrequency > 0 ? isPitchHit(refNote.frequencyHz, userFrequency, PITCH_HIT_CENTS_TOLERANCE) : null;
  const hasRef = referenceNotes.length > 0;

  if (!hasRef) {
    return (
      <section>
        <h3>Pitch feedback</h3>
        <p>Upload a track and use reference notes to see hit/miss feedback.</p>
      </section>
    );
  }

  const progressWidth = refNote && refNote.endTime > refNote.startTime
    ? Math.min(100, ((currentTime - refNote.startTime) / (refNote.endTime - refNote.startTime)) * 100)
    : 0;

  return (
    <section>
      <h3>Pitch feedback</h3>
      <p aria-live="polite">
        {refNote ? (
          <>
            Expected: <strong>{refNote.noteName}</strong>
            {userFrequency > 0 ? (
              <>
                {' '}
                | Yours: <strong>{userFrequency.toFixed(0)} Hz</strong>
                {hit !== null && (
                  <span style={{ color: hit ? 'var(--pico-ins-color)' : 'var(--pico-del-color)', marginLeft: '0.25rem' }}>
                    {hit ? '✓ Hit' : '✗ Miss'}
                  </span>
                )}
              </>
            ) : (
              ' | Sing to see your note'
            )}
          </>
        ) : (
          <>No reference note at {currentTime.toFixed(1)}s. Play and sing to see feedback.</>
        )}
      </p>
      {isPlaying && refNote && (
        <div style={{ marginTop: '0.5rem', height: '0.5rem', background: 'var(--pico-muted-border-color)', borderRadius: 'var(--pico-border-radius)', overflow: 'hidden' }}>
          <div
            style={{
              height: '100%',
              width: progressWidth + '%',
              background: hit === true ? 'var(--pico-ins-color)' : hit === false ? 'var(--pico-del-color)' : 'var(--pico-muted-border-color)',
              transition: 'width 0.1s',
            }}
            role="progressbar"
            aria-valuenow={currentTime - refNote.startTime}
            aria-valuemin={0}
            aria-valuemax={refNote.endTime - refNote.startTime}
          />
        </div>
      )}
    </section>
  );
}

export default ComparisonDisplay;
