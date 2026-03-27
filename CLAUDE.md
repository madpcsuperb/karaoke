# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev       # Start dev server (Vite)
npm run build     # Build to docs/ directory
npm run preview   # Preview production build
npm run lint      # Run ESLint
```

There are no tests in this project.

## Architecture

This is a React 19 single-page app using Vite and Pico CSS. The build output goes to `docs/` (used for GitHub Pages hosting). Static assets (`cast.json`, `images/`) live in `public/` in the source tree and are served from the root at runtime.

**Routing:** React Router manages two routes: `/` (cast directory) and `/sing` (singing coach). `App.jsx` is the router root.

**Data flow:** `App.jsx` fetches `cast.json` on every render (no dependency array in `useEffect`) and holds two pieces of state: the full `cast` array and `memberInfo` (the currently selected member). Both are passed down as props — no context or global state.

**Modal navigation:** `Modals` receives `handleChange(index)` and navigates by calling `cast[index]` in the parent. Member `id` fields are 0-based integers used as array indices.

**Theming:** `ToggleTheme` cycles auto → light → dark, persisting choice to `localStorage` and setting `data-theme` on `<html>`. Pico CSS reads this attribute.

**Styling approach:** Pico CSS handles almost everything. `InterfaceStyles.jsx` exports a single inline style object (`buttonStyle`) used by `Modals`. Component-specific overrides use inline styles.

**React Compiler:** The project uses `babel-plugin-react-compiler` (React 19 experimental). This handles memoization automatically — do not add manual `useMemo`/`useCallback`.

**Cast data shape:**
```json
{ "id": 0, "name": "...", "slug": "...", "bio": "...", "origin": "...", ... }
```
Images are served as `images/{slug}.svg` (full) and `images/{slug}_tn.svg` (thumbnail).

## Singing Coach (`src/sing/`)

`SingPage.jsx` orchestrates a pipeline of hooks for pitch-matching feedback:

1. `useAudioPipeline` — decodes an uploaded MP3/WAV into an `AudioBuffer`
2. `useSeparation` — runs a Transformers.js model to split vocals from instrumental (requires `SharedArrayBuffer`)
3. `useReferenceNotes` — extracts pitch/timing reference notes from the vocal buffer; falls back to a mock scale
4. `usePitchDetection` — reads the mic via Web Audio API and detects the user's current frequency
5. `useScoring` — compares mic samples against reference notes during playback

Tunable constants are in `sing/config.js` (`PITCH_HIT_CENTS_TOLERANCE`, `SEPARATION_MAX_SECONDS`).

**COOP/COEP headers:** The Vite dev server sets `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. These are required for `SharedArrayBuffer`, which the separation model depends on. Removing them breaks vocal separation.
