# ELISA Workflow App

A browser tool that turns plate-reader exports into fitted ELISA results. Everything runs in your browser: there is no server, no install and no upload of your files.

You give it plate-reader CSV files and a small metadata workbook. It fits a four-parameter logistic (4PL) curve to the standard and to every sample dilution series, interpolates concentrations, lets you review and exclude outlier points, and writes a styled `.xlsx` workbook.

## Using it

1. Open `index.html` in a current Chrome, Edge, Firefox or Safari (Chrome is the best tested). It works from a downloaded copy, offline, and from GitHub Pages.
2. **Upload**: drop the plate CSVs (one per plate), then the metadata workbook. *Download Metadata Template File* creates a matching blank workbook, and *Load sample data* fills both slots with example plates.
3. **Processing**: choose the options and press *Process and start review*.
4. **Reviewing**: step through the plates, click points to exclude or restore them, accept plates. Press the ▶ *Guided tour* button for a walk-through.
5. **Download**: the workbook contains the results, the fit parameters, the excluded points and a hidden session sheet. Dropping that workbook back into the app restores the review exactly as you left it.

## Inputs

- **Plate files**: BMG Omega CSV exports (96-well; a 450 nm block followed by a reference block). BioTek Gen5, Tecan and SpectraMax/SoftMax Pro exports, and 384-well plates, are read too but **were written from vendor documentation and synthetic files, not real instrument exports. Check the first results carefully.**
- **Metadata workbook** (positional, see the template):
  - `Names`: one row per plate (header `Plate` in A1), one name per well column. Columns called `standard` and `blank…` are special. Cell fill colours are copied to the output.
  - `Dilutions`: standard start and dilution factor (B2, B3), sample start and dilution factor (B6, B7). The unit of the standard is the bracket in the label A2, e.g. `Standard Starting Concentration (ng/mL)`. For `ng/mL` the results are reported in µg/mL; any other unit is reported unchanged.
  - `Advanced (optional)`: bounds and starting values for the 4PL (bottom, top, IC50, Hill) and an optional universal standard curve.

## Things to know

- **Fit bounds.** The built-in bounds (bottom about 0.03 OD, top 1.9 to 3.5 OD) were tuned on one assay. If the highest reading of a run is below 1.5 OD the bottom/top bounds are scaled to the data automatically (the log says so). Otherwise, or for a different assay, set them on the `Advanced (optional)` sheet or in *Advanced: curve-fit settings* during the review.
- **Outliers are suggestions.** Suggested outliers are only excluded when you say so. Every exclusion is listed in the output.
- **Privacy.** Files are processed locally. So that a reload does not lose your work, the loaded files and the review state are kept in your browser's storage (IndexedDB); use *clear stored data* at the bottom of the page on a shared computer.
- **Review with Claude (optional).** If you paste your own Anthropic API key and tick the consent box, plate numbers and sample names of the plate being reviewed are sent to Anthropic to get a suggestion. The key stays in memory unless you tick *Remember* (then it is stored in this browser). It is never written to the workbook. Leave this feature alone if your data must not leave your computer.

## Development

The whole app is `index.html` (markup, CSS and JavaScript; the two libraries are inlined, so there is no build step). See `CLAUDE.md` for the architecture and the invariants that are easy to break.

```
npx serve -p 7823 .        # preview at http://localhost:7823
node tests/run.js          # regression checks for the fitting core
```

## Licence

No licence has been chosen for this code yet. Until one is added, all rights are reserved by the author; ask before reusing it. Third-party components are listed in `THIRD_PARTY_NOTICES.md`.
