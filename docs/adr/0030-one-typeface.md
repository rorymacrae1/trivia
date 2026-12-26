# ADR-0030: One typeface, served from our own site

Status: Proposed · Date: 2026-12-23

## Context

The app asked for Avenir Next, which only Apple devices have. Android and Windows players got their system's font, so the app looked like a different product there, and widths had to be tuned for each fallback.

## Decision

Rubik for everything, in `apps/web/src/styles/fonts/`. It is under the SIL Open Font Licence, which allows commercial use and serving the files; the licence is kept beside them.

- **Our own copy, not Google Fonts.** The Content-Security-Policy keeps `default-src 'self'`, no third party sees players' addresses, and the app keeps its font offline (the service worker stores it).
- **Files, not an npm package.** Two files that don't change need no dependency.
- **Two files.** Latin (35 KB, preloaded) and extended Latin (19 KB, fetched only when a letter needs it). Answers use both. Vietnamese letters outside them use the fallback font.
- **A matched fallback.** `Rubik Fallback` is Arial stretched to Rubik's size, so the page doesn't move when Rubik arrives.

## Consequences

- A first visit downloads 35 KB more.
- Layouts are tuned for one set of widths.
- The icons are pictures and still show the old letters until they are redrawn. `og.png` was redrawn in Rubik with the name Tengle.
