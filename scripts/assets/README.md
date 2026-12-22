# Fonts for the generated share preview

These are build-time assets, never copied into the browser bundle. All of them
are distributed under SIL Open Font License 1.1; the unmodified upstream
license and copyright notices are included beside each font.

| File | Source | Use |
| --- | --- | --- |
| `HankenGrotesk.ttf` | [google/fonts — Hanken Grotesk](https://github.com/google/fonts/tree/main/ofl/hankengrotesk) (`HankenGrotesk[wght].ttf`) | The UI face required by DESIGN §2.3, for the card's regular text. License: `OFL.txt`. |
| `HankenGrotesk-Bold.ttf` | Made from `HankenGrotesk.ttf`, see below | The name, weight 700. License: `OFL.txt`. |
| `NotoSans-Bold.ttf` | [google/fonts — Noto Sans](https://github.com/google/fonts/tree/main/ofl/notosans) (`NotoSans[wdth,wght].ttf`), made static, see below | Latin, Greek and Cyrillic fallback for configurable names, replacing the browser's system sans fallback on a font-free CI runner. License: `NotoSans-OFL.txt`. |
| `IBMPlexMono-Regular.ttf` | [google/fonts — IBM Plex Mono](https://github.com/google/fonts/tree/main/ofl/ibmplexmono) | The printed host uses DESIGN §2.3's mono face. License: `IBMPlexMono-OFL.txt`. |

resvg does not apply a variable font's weight axis: 400 and 700 come out the
same. The two bold files are therefore static instances, made with fonttools
4.69.1 from the upstream variable files, with every glyph kept:

```sh
uvx --from fonttools==4.69.1 fonttools varLib.instancer HankenGrotesk.ttf wght=700 --static --update-name-table -o HankenGrotesk-Bold.ttf
uvx --from fonttools==4.69.1 fonttools varLib.instancer 'NotoSans[wdth,wght].ttf' wght=700 wdth=100 --static --update-name-table -o NotoSans-Bold.ttf
```

The variable Noto Sans is not kept here: resvg falls back to the first loaded
file that has the glyph, whatever its weight, so only one Noto face is ever
used. A character of the host that IBM Plex Mono lacks (Greek, for one) is
therefore drawn bold.

The renderer sets `loadSystemFonts: false` and loads these files explicitly;
the result needs neither a network font request nor Chromium. The checked-in
bytes are the build inputs, so upstream changes do not affect a build.
