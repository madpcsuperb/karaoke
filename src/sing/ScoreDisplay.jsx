function ScoreDisplay({ scores, onReset }) {
  if (!scores || scores.samplesCount === 0) {
    return (
      <section>
        <h3>Score</h3>
        <p>Play the track and sing with the mic on to get a pitch and tempo score.</p>
      </section>
    );
  }

  return (
    <section>
      <h3>Score</h3>
      <div style={{ display: 'flex', gap: '2rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <div>
          <strong>Pitch</strong>
          <p style={{ fontSize: '1.5rem', margin: 0 }}>{scores.pitchPercent.toFixed(0)}%</p>
          <small>{scores.samplesCount} samples</small>
        </div>
        <div>
          <strong>Tempo</strong>
          <p style={{ fontSize: '1.5rem', margin: 0 }}>{scores.tempoPercent.toFixed(0)}%</p>
          <small>Notes hit: {scores.noteHits} / {scores.totalNotes}</small>
        </div>
        {onReset && (
          <button type="button" className="secondary" onClick={onReset}>
            Reset score
          </button>
        )}
      </div>
    </section>
  );
}

export default ScoreDisplay;
