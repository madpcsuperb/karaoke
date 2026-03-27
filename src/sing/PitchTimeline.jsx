import { useEffect, useRef } from 'react';
import { frequencyToMidi } from './pitchUtils';
import { PITCH_HIT_CENTS_TOLERANCE, TIMELINE_PX_PER_SEC, TIMELINE_MIDI_PAD, TIMELINE_HEIGHT_PX } from './config.js';

const PLAYHEAD_RATIO = 0.25;
const LABEL_W = 44;
const NATURAL_NOTES = new Set([0, 2, 4, 5, 7, 9, 11]); // C D E F G A B
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// Distinct hue per pitch class — same note name = same color across octaves
function noteHue(midi) {
  return (((Math.round(midi) % 12) + 12) % 12) * 30; // 0, 30, 60 … 330
}

function PitchTimeline({ duration, referenceNotes, samples, currentTime, isPlaying, currentHit, userFrequency }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !duration || duration <= 0 || !referenceNotes?.length) return;

    const W = canvas.clientWidth || 800;
    const H = canvas.clientHeight || TIMELINE_HEIGHT_PX;
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;

    const ctx = canvas.getContext('2d');
    const PAD = 8;
    const playheadX = LABEL_W + (W - LABEL_W) * PLAYHEAD_RATIO;

    // ── Y-axis mapping ──────────────────────────────────────────────
    const midis = referenceNotes.map(n => frequencyToMidi(n.frequencyHz)).filter(Boolean);
    if (!midis.length) return;
    const minMidi = Math.floor(Math.min(...midis)) - TIMELINE_MIDI_PAD;
    const maxMidi = Math.ceil(Math.max(...midis))  + TIMELINE_MIDI_PAD;
    const midiSpan = maxMidi - minMidi || 1;

    const midiToY  = (m) => PAD + (1 - (m - minMidi) / midiSpan) * (H - PAD * 2);
    const freqToY  = (hz) => { const m = frequencyToMidi(hz); return m ? midiToY(m) : H / 2; };
    const timeToX  = (t) => playheadX + (t - currentTime) * TIMELINE_PX_PER_SEC;
    const rowHeight = (H - PAD * 2) / midiSpan; // pixels per semitone

    // ── Background ──────────────────────────────────────────────────
    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, W, H);

    // ── Piano-roll row stripes (black keys darker) ──────────────────
    for (let midi = Math.ceil(minMidi); midi <= Math.floor(maxMidi); midi++) {
      const noteIdx = ((midi % 12) + 12) % 12;
      const isBlack = !NATURAL_NOTES.has(noteIdx);
      const y = midiToY(midi);
      ctx.fillStyle = isBlack ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.04)';
      ctx.fillRect(LABEL_W, y - rowHeight / 2, W - LABEL_W, rowHeight);
    }

    // ── Semitone grid lines ─────────────────────────────────────────
    for (let midi = Math.ceil(minMidi); midi <= Math.floor(maxMidi); midi++) {
      const noteIdx = ((midi % 12) + 12) % 12;
      const isC     = noteIdx === 0;
      const isNat   = NATURAL_NOTES.has(noteIdx);
      const y = midiToY(midi);
      ctx.beginPath();
      ctx.moveTo(LABEL_W, y);
      ctx.lineTo(W, y);
      ctx.lineWidth   = isC ? 1.5 : 0.5;
      ctx.strokeStyle = isC   ? 'rgba(255,255,255,0.30)'
                      : isNat ? 'rgba(255,255,255,0.12)'
                              : 'rgba(255,255,255,0.05)';
      ctx.stroke();
    }

    // ── Label column (first pass, under notes) ──────────────────────
    function drawLabels() {
      ctx.save();
      ctx.font = '10px monospace';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'right';
      for (let midi = Math.ceil(minMidi); midi <= Math.floor(maxMidi); midi++) {
        const noteIdx = ((midi % 12) + 12) % 12;
        if (!NATURAL_NOTES.has(noteIdx)) continue;
        const isC    = noteIdx === 0;
        const octave = Math.floor(midi / 12) - 1;
        const label  = NOTE_NAMES[noteIdx] + (isC ? octave : '');
        const hue    = noteIdx * 30;
        ctx.fillStyle = isC
          ? `hsl(${hue},80%,80%)`
          : `hsla(${hue},60%,70%,0.55)`;
        ctx.fillText(label, LABEL_W - 4, midiToY(midi));
      }
      ctx.restore();
    }
    drawLabels();

    // ── Reference notes — colored by pitch class ────────────────────
    referenceNotes.forEach((note) => {
      const x1 = timeToX(note.startTime);
      const x2 = timeToX(note.endTime);
      if (x2 < LABEL_W || x1 > W) return;

      const midi = frequencyToMidi(note.frequencyHz);
      if (!midi) return;
      const y      = midiToY(midi);
      const hue    = noteHue(midi);
      const isPast = note.endTime < currentTime;
      const clampX1 = Math.max(LABEL_W, x1);
      const clampX2 = Math.min(W, x2);

      ctx.beginPath();
      ctx.moveTo(clampX1, y);
      ctx.lineTo(clampX2, y);
      ctx.lineWidth  = 5;
      ctx.lineCap    = 'round';
      ctx.shadowBlur = isPast ? 0 : 10;
      ctx.shadowColor = `hsla(${hue},90%,65%,0.6)`;
      ctx.strokeStyle = isPast
        ? `hsla(${hue},40%,45%,0.30)`
        : `hsl(${hue},85%,68%)`;
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Inline note name — only when the note is wide enough to fit text
      const noteWidth = clampX2 - clampX1;
      if (!isPast && noteWidth > 22) {
        ctx.save();
        ctx.font = '9px monospace';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillStyle = `hsla(${hue},100%,92%,0.85)`;
        ctx.fillText(note.noteName || '', clampX1 + 3, y - rowHeight * 0.38);
        ctx.restore();
      }
    });

    // ── User pitch samples (green = hit, red = miss) ────────────────
    samples?.forEach((s) => {
      if (!s.userHz || s.userHz <= 0) return;
      const x = timeToX(s.time);
      if (x > playheadX + 4 || x < LABEL_W) return;
      const y     = freqToY(s.userHz);
      const color = s.hit ? '#4caf50' : '#f44336';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.max(4, 0.1 * TIMELINE_PX_PER_SEC), y);
      ctx.lineWidth  = 3;
      ctx.lineCap    = 'round';
      ctx.shadowBlur = 5;
      ctx.shadowColor = color;
      ctx.strokeStyle = color;
      ctx.stroke();
    });
    ctx.shadowBlur = 0;

    // ── Left fade over past content ─────────────────────────────────
    const fade = ctx.createLinearGradient(LABEL_W, 0, LABEL_W + (playheadX - LABEL_W) * 0.8, 0);
    fade.addColorStop(0, 'rgba(17,17,17,0.92)');
    fade.addColorStop(1, 'rgba(17,17,17,0)');
    ctx.fillStyle = fade;
    ctx.fillRect(LABEL_W, 0, playheadX - LABEL_W, H);

    // ── Label column solid cover (keeps labels on top of everything) ─
    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, LABEL_W, H);
    drawLabels();

    // ── Live user pitch at playhead ─────────────────────────────────
    if (userFrequency > 0) {
      const y         = freqToY(userFrequency);
      const dotColor  = currentHit ? '#4caf50' : '#f44336';
      ctx.beginPath();
      ctx.arc(playheadX, y, 6, 0, Math.PI * 2);
      ctx.fillStyle   = dotColor;
      ctx.shadowColor = dotColor;
      ctx.shadowBlur  = 16;
      ctx.fill();
      ctx.shadowBlur  = 0;
    }

    // ── Playhead line ───────────────────────────────────────────────
    ctx.beginPath();
    ctx.moveTo(playheadX, 0);
    ctx.lineTo(playheadX, H);
    ctx.lineWidth   = 2;
    ctx.strokeStyle = '#e91e8c';
    ctx.shadowColor = 'rgba(233,30,140,0.8)';
    ctx.shadowBlur  = 10;
    ctx.stroke();
    ctx.shadowBlur  = 0;

    // ── Star burst on pitch hit ─────────────────────────────────────
    if (currentHit && isPlaying) {
      const active = referenceNotes.find(n => n.startTime <= currentTime && n.endTime >= currentTime);
      if (active) {
        const m = frequencyToMidi(active.frequencyHz);
        if (m) drawStar(ctx, playheadX, midiToY(m), 5, 11, 5);
      }
    }
  });

  if (!duration || duration <= 0 || !referenceNotes?.length) return null;

  return (
    <section aria-label="Pitch timeline">
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height: `${TIMELINE_HEIGHT_PX}px`, display: 'block', borderRadius: '0.5rem' }}
      />
      <p style={{ fontSize: '0.75rem', marginTop: '0.25rem', color: 'var(--pico-muted-color)' }}>
        Coloured bars = reference notes (each pitch class has a distinct colour) · Green = on pitch (±{PITCH_HIT_CENTS_TOLERANCE}¢) · Red = off pitch
      </p>
    </section>
  );
}

function drawStar(ctx, cx, cy, points, outerR, innerR) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    i === 0
      ? ctx.moveTo(Math.cos(angle) * r, Math.sin(angle) * r)
      : ctx.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
  }
  ctx.closePath();
  ctx.fillStyle   = '#ffcc00';
  ctx.shadowColor = '#ff8800';
  ctx.shadowBlur  = 16;
  ctx.fill();
  ctx.restore();
  ctx.shadowBlur = 0;
}

export default PitchTimeline;
