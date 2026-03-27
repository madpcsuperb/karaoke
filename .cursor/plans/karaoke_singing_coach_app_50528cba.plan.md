---
name: Karaoke singing coach app
overview: Build a web app that takes a music source (YouTube via backend or uploaded file), separates vocals and instrumental, extracts reference vocal notes, lets the user sing along with the mic, and scores pitch and tempo accuracy with a live feedback display.
todos: []
isProject: false
---

# Karaoke-style singing coach web app

## Scope and constraints

- **Steps 1–2 (YouTube + audio):** Cannot be done purely in the browser (CORS, ToS). You need either a **backend** that uses yt-dlp/ffmpeg to fetch and extract audio, or **skip YouTube** and use **file upload** so all processing stays in the browser.
- **Steps 3–4 (vocal separation + melody):** Possible in-browser with existing JS libraries (slower, limited length) or on a backend (faster, no length limit).
- **Steps 5–7 (mic, feedback, score):** Fully doable in the front-end with Web Audio API and pitch-detection logic.

Recommendation: **Start with “upload only” (no YouTube)** so the app can run as a static site (e.g. GitHub Pages) with no backend. Add a backend later for YouTube + heavier processing if needed.

---

## High-level architecture

```mermaid
flowchart LR
  subgraph input [Input]
    URL[YouTube URL]
    File[Uploaded audio file]
  end
  subgraph backend [Backend optional]
    YT[yt-dlp + ffmpeg]
    Sep[Demucs / Spleeter]
    Mel[Melody extraction]
  end
  subgraph frontend [Frontend]
    SepJS[open-unmix-js or demucs-web]
    BasicPitch[Basic Pitch JS]
    Play[Play instrumental]
    Mic[Microphone]
    PitchDetect[Pitch detection]
    Compare[Compare to reference]
    UI[Feedback + score]
  end
  URL --> YT
  YT --> Sep
  File --> SepJS
  Sep --> Mel
  SepJS --> BasicPitch
  Mel --> frontend
  BasicPitch --> Play
  BasicPitch --> Compare
  Play --> Mic
  Mic --> PitchDetect
  PitchDetect --> Compare
  Compare --> UI
```



- **Without backend:** User uploads file → front-end runs separation (SepJS) and melody (Basic Pitch) → reference notes + instrumental used for play-along and scoring.
- **With backend:** User pastes YouTube URL → backend returns instrumental URL + reference notes JSON → front-end only does play-back, mic, pitch detection, comparison, and UI.

---

## Data flow (front-end)

1. **Reference data:** Array of `{ startTime, endTime, frequencyHz, noteName }` (or MIDI) for each vocal segment.
2. **Instrumental:** Single audio buffer (or URL) for playback, synced to the same timeline.
3. **Live loop:** Microphone → pitch detection (e.g. autocorrelation or YIN) → current time in song → compare current pitch to reference at that time → update “hit/miss” state and running score.

---

## Key technical choices


| Step                      | Option A (no backend)                                                       | Option B (with backend)                                |
| ------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------ |
| **1–2. Source audio**     | User uploads MP3/WAV                                                        | Backend: yt-dlp + ffmpeg → audio file/stream           |
| **3. Vocal notes**        | `@spotify/basic-pitch` in browser on isolated vocal                         | Backend: librosa + crepe, or Basic Pitch Python → JSON |
| **4. Music only**         | open-unmix-js or demucs-web in browser (slow, ~30s limit for some)          | Backend: Demucs or Spleeter → return instrumental URL  |
| **5. Mic**                | `getUserMedia` + Web Audio API (same for both)                              | Same                                                   |
| **6–7. Feedback + score** | Compare mic pitch to reference; compute pitch % and tempo % (same for both) | Same                                                   |


---

## Implementation plan

### 1. App structure and routing

- **Decision:** Either replace current Stargazers UI or add a route (e.g. `/sing`) for the singing coach. Plan assumes a **dedicated route** so existing content stays; you can switch to “replace” by making this the default view.
- Add a simple router (e.g. [react-router-dom](https://www.npmjs.com/package/react-router-dom)) or conditional view in [src/App.jsx](src/App.jsx): home = Stargazers, `/sing` = singing coach.

### 2. Input and audio pipeline (front-end)

- **Upload path:** File input → decode to `AudioBuffer` (Web Audio API).
- **Optional YouTube path:** Later: form with URL → call your backend API → receive instrumental URL + reference JSON; front-end only plays and uses that data.

### 3. Source separation (vocals vs instrumental)

- **In-browser:** Integrate [open-unmix-js](https://github.com/sigsep/open-unmix-js) or [demucs-web](https://github.com/timcsy/demucs-web) (WebGPU/WASM). Run on the decoded audio; take “vocals” and “accompaniment” (or “other”) stems. Expect 30s–1min clips for reasonable wait on mid-range devices.
- **Backend:** If you add Node/Python, run Demucs or Spleeter and return two URLs (vocals, instrumental). Front-end then only plays instrumental and uses precomputed reference notes.

### 4. Reference vocal notes (melody extraction)

- **In-browser:** Run [@spotify/basic-pitch](https://www.npmjs.com/package/@spotify/basic-pitch) on the **vocal** stem. It returns note events (start, end, pitch/MIDI). Convert to a list of `{ startTime, endTime, frequencyHz, noteName }` (and optionally MIDI) for the comparison logic.
- **Backend:** Run Basic Pitch (Python) or a melody extraction pipeline; return the same JSON shape so the front-end is unchanged.

### 5. Playback (instrumental only)

- Use `AudioContext`, create `AudioBufferSourceNode` from the instrumental buffer (or from a fetched file if backend serves it). Add play/pause and **currentTime** tracking (e.g. `requestAnimationFrame` or `setInterval`) so the app knows “current time in song” for the whole session.

### 6. Microphone and real-time pitch detection

- `navigator.mediaDevices.getUserMedia({ audio: true })` → `MediaStreamAudioSourceNode` into `AudioContext`.
- Use a pitch detector (e.g. [PitchDetect](https://github.com/cwilso/PitchDetect) autocorrelation, or a small YIN/autocorrelation implementation) in an `AudioWorklet` or `ScriptProcessorNode` (deprecated but still usable) to get fundamental frequency per block.
- Map frequency to note name (e.g. A4 = 440 Hz) and optionally cents for finer feedback.

### 7. “Hit the notes” display

- For current playback time `t`, find the reference note segment that contains `t` (or nearest).
- Compare user’s current pitch (and optionally stability) to that segment’s pitch: e.g. within ±50 cents = hit, else miss. Optionally smooth over a short window (e.g. 200 ms).
- UI: e.g. a rolling strip or list of “expected note” vs “your note” with green/red or a simple needle/gauge; or a waveform-style timeline with hit/miss overlay.

### 8. Pitch and tempo scoring

- **Pitch score:** For each reference segment where the user was singing, compute error (e.g. cents or correct note vs sung note). Score = percentage of “acceptable” segments or 100 − average absolute cents (scaled). Display as “Pitch: X%”.
- **Tempo score:** Measure whether the user’s note onsets (or sustained pitch segments) align with reference timings. Simple approach: bin time into beat windows; check if user had the “right” note in the right window. More advanced: dynamic time warping (DTW) between user pitch curve and reference. Display as “Tempo: Y%”.
- Show both scores at end of run (and optionally live).

### 9. UI and UX

- **Screens/flows:** (1) Input: YouTube URL or file upload. (2) Processing: “Extracting audio / separating vocals / extracting notes…” with progress if available. (3) Practice: transport controls (play/pause), current time, waveform or timeline, live “your note vs expected” and hit/miss. (4) Results: pitch % and tempo % with optional breakdown.
- Keep using Pico CSS and existing theming; add minimal custom CSS for visualizer/feedback components. No need for `useMemo`/`useCallback` (React Compiler handles it per [CLAUDE.md](CLAUDE.md)).

### 10. Backend (optional Phase 2)

- **Stack:** Node.js (Express) or Python (FastAPI/Flask). Needs **yt-dlp** and **ffmpeg** on the server.
- **Endpoints:** e.g. `POST /api/extract` with `{ url: "https://youtube.com/..." }` → returns `{ instrumentalUrl, referenceNotes: [...] }`. Backend runs yt-dlp → ffmpeg (audio only) → Demucs/Spleeter → Basic Pitch (or melody lib) → upload/store files and return URLs + JSON.
- **Hosting:** Not on GitHub Pages (static only). Use Vercel (Node serverless + ffmpeg layer), Railway, or a VPS.

---

## File and dependency sketch

- **New deps (front-end):** `@spotify/basic-pitch`, a pitch-detection lib (or inline autocorrelation), and either open-unmix-js/demucs-web or a thin client for your backend. Router if you add `/sing`.
- **New modules:** e.g. `src/sing/` — `SingPage.jsx`, `useAudioPipeline.js` (upload/decode, separation, Basic Pitch), `usePitchDetection.js` (mic + pitch), `useReferenceNotes.js` (parse and index reference data), `ComparisonDisplay.jsx`, `ScoreDisplay.jsx`. Reuse `docs/` build; if you add a backend, it lives outside the Vite app (e.g. `server/` or separate repo).

---

## Risks and mitigations

- **YouTube ToS:** Downloading and processing YouTube audio may violate ToS. Mitigation: offer “upload your own file” as the primary path; document that YouTube is for personal/educational use only.
- **Performance:** Browser-based separation and Basic Pitch are CPU/GPU heavy. Mitigation: limit clip length (e.g. 60 s), show progress, consider Web Worker for separation.
- **Latency:** Mic → pitch → comparison has a small delay. Mitigation: use AudioWorklet and small buffers; align “expected note” to playback time, not live clock.

---

## Suggested order of work

1. **Router + Sing page shell** — route to `/sing`, placeholder UI (upload + “Processing…”).
2. **Upload and decode** — file → `AudioBuffer`; play full track (no separation yet).
3. **Pitch detection** — mic → pitch in real time; display current note/frequency.
4. **Reference notes (mock then real)** — mock array of `{ startTime, endTime, frequencyHz }`; then plug in Basic Pitch on a short vocal clip (or backend).
5. **Separation** — integrate open-unmix-js or demucs-web on uploaded file; use “vocals” for Basic Pitch and “other” for playback.
6. **Comparison and hit/miss display** — current time + reference note vs user pitch → green/red.
7. **Scoring** — pitch % and tempo %; results screen.
8. **Optional backend** — yt-dlp, ffmpeg, Demucs, Basic Pitch; API returning instrumental URL + reference JSON; front-end calls it when user pastes YouTube URL.

This keeps the app runnable as a static site with upload-only, and adds YouTube later via a backend without changing the core singing/feedback/score logic.