# Third-party notices

`index.html` contains two minified libraries, inlined so that the app works offline. Their licences are the upstream projects' own; please check the linked repositories for the authoritative text before redistributing.

| Library | Version | Used for | Licence |
|---|---|---|---|
| [xlsx-js-style](https://github.com/gitbrent/xlsx-js-style) (a fork of [SheetJS Community Edition](https://github.com/SheetJS/sheetjs)) | 1.2.0-beta (SheetJS 0.18.5) | reading the metadata workbook, writing the styled results workbook | Apache-2.0 |
| [JSZip](https://stuk.github.io/jszip/) | 3.10.1 | re-opening the written workbook to add conditional formatting | MIT or GPL-3.0 (dual licensed; used here under MIT). Includes [pako](https://github.com/nodeca/pako), MIT |

The header comment of JSZip is kept in `index.html`, as its licence requires.
