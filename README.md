# Recall Radar

Reads the complaints US drivers file with NHTSA, plus each car's recall history, and flags each month the car-and-part pairs most likely to be recalled within a year.

**Live:** https://hk-devwoc.fly.dev

![Recall Radar](docs/screenshot.png)

## The number

In a backtest on 35 months the model never trained on (Jan 2023 – Nov 2025), **22.2%** of each month's top-100 list got an NHTSA recall on that part of that car within 12 months. Ranking by most complaints gets **15.2%**; the same model without complaint data gets **16%**; a "sudden jump" detector gets **14.1%**. The random base rate is 6.6%.

- Model minus complaint count: +4.6 to +9.1 points (95% bootstrap interval, resampling months).
- Model minus no-complaint model: +4.4 to +7.9 points.
- Top 50: 23.7% vs 17.5%. AUC 0.759 vs 0.589.
- Of 1079 vehicle recalls in the test window, 134 had their car and part on a top-100 list before the recall date (median 320 days ahead).

Example: the 2018 Ram 2500's brakes (ABS / stability control) went on the list on 2022-02-01, with 49 complaints since 2019, and stayed on it for 34 months until NHTSA recall 24V896000 on 2024-11-27 (317,630 vehicles).

### Reproduce

```
pip install pandas numpy scipy lightgbm scikit-learn
python3 analysis/export.py      # downloads NHTSA flat files, trains, tests, writes app/public/data/* and numbers.json
cd app && npm install && npm run build && cd .. && node server/server.mjs
```

Every number on the site and in the video is read from `numbers.json`.

## How it works

- **Data:** NHTSA ODI flat files: complaints filed 2015 – Nov 2026 (981,437 with a usable make, model, year and component), all recall campaigns since 2010 (`FLAT_RCL_POST_2010`). NHTSA component codes are grouped into 15 parts ("zones") such as brakes, airbags or driver assist (`analysis/zones.py`).
- **Rows:** one row per car (make + model + model year) and part, per month. Features use only complaints filed up to the end of that month: recent and long-run counts, crashes, fires and injuries, how concentrated the complaints are in one component, the car's age and recall history, and complaints about the same part on sister model years and the same brand.
- **Label:** did NHTSA open a recall for that part on that car within 365 days, starting the day after the month ends?
- **Model:** LightGBM, trained on Jan 2016 – Nov 2021, tested on Jan 2023 – Nov 2025 (2022 is left out so no training label overlaps the test). Baselines and ablation: raw 3-month complaint count, Poisson "surprise", and the same model with all complaint features removed.
- **Per-car facts** (`analysis/vehicle_facts.py`, run by export.py): distinct complaints per car since 2015 and every recall campaign for that car, straight from the raw files.
- **App:** Vite + TypeScript + three.js, no framework. Pages: the Ram 2500 replay, Check a car (3D view, monthly complaints per part, recalls, owner quotes, live check), this month's watch list, the proof page, and `#/lot`: all 35 backtest lists as a 3D lot of 3,500 cars (instanced meshes) where the recalled ones turn red. A tiny Node server (`server/server.mjs`, no dependencies) serves the static build and `/api/live`, which asks NHTSA's public complaints API for complaints filed since the snapshot (VINs that owners paste into complaints are masked; no locations kept).

```
NHTSA flat files ──> analysis/model.py (features, LightGBM, backtest) ──> analysis/export.py ──> numbers.json + app/public/data/*.json
                                                                                                │
api.nhtsa.gov (live complaints) ──> server/server.mjs ──> browser (TS + three.js) <──────────────┘
```

## Real vs synthetic

Everything is real public NHTSA data. Nothing is simulated. The 3D vehicles are generic CC0 models (Kenney Car Kit) standing in for body types; they are not the real cars. Complaint excerpts are owners' own words from NHTSA's public file, shown in sentence case.

## Limits

- At the very top (25 per month) the model is no better than complaint count (20.5% vs 21.4%, interval -4.9 to +3.1 points).
- About four in five flags do not become a recall within a year, and most recalls give no warning in complaints at all.
- Complaints are unverified, and component coding is NHTSA's. A flag is not a finding of a defect and not safety advice. Check your VIN at nhtsa.gov/recalls.
- Brand, part, recall history and car age carry most of the model's weight. Complaints add the lift: 22.2% with them vs 16.0% for the same model without (+4.4 to +7.9 points).
- Labels follow NHTSA's component codes. Tesla's Autosteer recall 23V-838 is coded Electrical, so it counts as an Electrical hit, not Driver assist; a recall coded to several parts counts for each.
- NHTSA's live complaints API answers 400 with no results for some of the most-complained-about cars (e.g. 2021 F-150), so the live check can't run for them.
- The test scored every model year; Check a car covers model years 2012 and newer.
- US vehicles only. Data snapshot: complaints through 2026-11 for charts and scores.

## Credits

Built by Touko Ursin with AI agents (Claude). Data: NHTSA Office of Defects Investigation. 3D models: Kenney Car Kit (CC0). Not affiliated with NHTSA.

MIT licence.
