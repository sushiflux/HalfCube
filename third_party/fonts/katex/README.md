# KaTeX fonts (input of the symbol generator)

Two fonts of the KaTeX project, used only as input: a generator script reads their glyph outlines (f, x, parentheses) and writes them as vector paths into the source of the "Change parameters" symbol. The font files are not shipped with the program.

| File | Size | SHA-256 |
|---|---|---|
| `KaTeX_Math-Italic.ttf` | 31 308 bytes | `08ce98e51b04d58945a301e639e02b6998af29fdfd61a7b8afdd07bbfc479d4a` |
| `KaTeX_Main-Regular.ttf` | 53 580 bytes | `d0332f52868370fd83ae7fa46470f90c8f2eab2fcf12bc4f88080b340c95a830` |

- Source: npm package `katex` 0.19.1, folder `dist/fonts/`, downloaded through jsDelivr on 2026-12-02. Project: https://github.com/KaTeX/KaTeX
- Licence: SIL Open Font License 1.1, see `OFL.txt` (Copyright (c) 2009-2010 Design Science, Inc.; Copyright (c) 2014-2018 Khan Academy; reserved font names KaTeX_Math and KaTeX_Main).
- The outlines are taken over unchanged; the font files themselves are not modified.
