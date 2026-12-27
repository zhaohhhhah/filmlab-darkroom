# FilmLab Darkroom

A browser-local analog photography simulator. No server-side image processing, no photo uploads, no external image resources. This is a darkroom workflow rather than a one-click film-look LUT.

## Features

- RAW decoding with 16-bit linear data, camera-specific mapping where measured sensitivities are available; ordinary images also supported.
- Colour negative, reversal, monochrome and instant film workflows; exposure, film grain, halation, latent image and development.
- Scanner simulation with selectable devices, contrast and Gamma; locally imported compatible scanner ICC profiles, not bundled manufacturer profiles.
- Interactive 3D equipment, lens selection, focusing, physical film/paper sizes, zero-start dichroic head controls, darkroom test strips and 3×3/5×5 M/Y proof grids.
- Safelight atmosphere, local dodging/burning, paper cut ledger and physical dimensions, simulated print finishes, side-by-side final comparison.
- New spectral printing for seven exact-name colour negative films and three optical papers, based on the public Spektrafilm data; 81 spectral samples, 380–780 nm, spectral transmission, dichroic filtration, paper sensitivity and D50 viewing. Optional inter-layer development approximation. Previous three-channel model retained.

## Run locally

Install Node.js 20+ and Python 3, then:

```sh
npm ci --ignore-scripts
npm test
npm run build
npm run serve
```

Visit http://localhost:8080. The generated dist/index.html is a standalone build. All processing is local to the browser.

## Source

- src/template.html: UI and CSS
- src/core.js, src/spectral-engine.js: optics, density and spectral printing
- src/equipment.js: interactive 3D equipment
- src/paper-ledger.js: paper cut planning
- src/app.js: workflow and state
- src/raw-decoder.js: application RAW worker source; raw-worker.bundle.js is the checked readable bundled worker with upstream dependencies
- data/spectral-data.json: selected, unmodified numerical fields from Spektrafilm/darktable data
- scripts/build.cjs: deterministic single-file assembly, including exact-version LibRaw Wasm
- tests/spectral.cjs: numerical direct integration vs LUT validation across 21 supported pairs

## Model boundaries

The simulation is not vendor-calibrated hardware or a full Spektrafilm port. Native camera mapping is approximate where 3-channel reconstruction is used. The spectral print engine reconstructs film spectra from the stored density model; its interlayer effect is a bounded approximation, not spatial DIR diffusion. Scanner RGB and proprietary rendering are not measured; optional imported ICC files remain on the device. The model reproduces no particular scanner's proprietary colour algorithm. Colour RA-4 paper normally requires complete darkness; the visible red darkroom lamp is atmospheric. Simulated prices have no real monetary effect.

## Licensing

FilmLab application code is GPL-3.0-or-later. Spektrafilm data by Andrea Volpato is CC BY-SA 4.0, with upstream attribution and license in data/. Third-party dependencies and measurement sources retain their own licences. See THIRD_PARTY.md and LICENSES/. This independent project is not affiliated with any camera, paper, film or scanner manufacturer.

The public repository includes only application source, public data, and reproducible build/test instructions. No user photos, credentials, original proprietary ICCs, private machine configurations or deployment secrets are included.
