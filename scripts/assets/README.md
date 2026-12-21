# Fonts for the generated share preview

These are build-time assets, never copied into the browser bundle. All three
are distributed under SIL Open Font License 1.1; the unmodified upstream
license and copyright notices are included beside each font.

| File | Source | Use |
| --- | --- | --- |
| `HankenGrotesk.ttf` | [google/fonts — Hanken Grotesk](https://github.com/google/fonts/tree/main/ofl/hankengrotesk) (`HankenGrotesk[wght].ttf`) | The UI face required by DESIGN §2.3. License: `OFL.txt`. |
| `NotoSans.ttf` | [google/fonts — Noto Sans](https://github.com/google/fonts/tree/main/ofl/notosans) (`NotoSans[wdth,wght].ttf`) | Latin, Greek and Cyrillic fallback for configurable names, replacing the browser's system sans fallback on a font-free CI runner. License: `NotoSans-OFL.txt`. |
| `IBMPlexMono-Regular.ttf` | [google/fonts — IBM Plex Mono](https://github.com/google/fonts/tree/main/ofl/ibmplexmono) | The printed host uses DESIGN §2.3's mono face. License: `IBMPlexMono-OFL.txt`. |

The renderer sets `loadSystemFonts: false` and loads these files explicitly;
the result needs neither a network font request nor Chromium. The checked-in
bytes are the build inputs, so upstream changes do not affect a build.
