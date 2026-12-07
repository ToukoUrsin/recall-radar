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
- New problems only: re-ranked among car-parts NHTSA had never recalled before, the monthly top 100 got a first recall within a year **14.8%** of the time, vs 11.5% for complaint count (+0.5 to +5.8 points) and 10.6% for the model without complaints (base rate 4.6%). `analysis/extra.py`.
- Before NHTSA looks: NHTSA screens complaints itself and opens investigations. Dropping every car-part NHTSA had already opened an investigation on (same make, model, year and part area, from its investigations file) before the list date and re-ranking the rest, the monthly top 100 got a recall within a year **17.0%** of the time, vs 8.9% for complaint count (+6.2 to +9.9 points) and 14.7% without complaints. Across the 35 lists, 464 model hits had no NHTSA investigation opened on that part before the list, vs 153 for complaint count. `analysis/extra2.py`.
- Stricter hit test: "that part" above means the same part area (one of 15, from NHTSA's component codes). Counting a hit only when the recall's component, to the second level of NHTSA's code, matches a component owners had already complained about on that car before the list, the model scores **9%** vs 10.7% for complaint count (-3.4 to +0.1 points: no better) and 4.3% without complaints (+3.2 to +6.1). 41% of the model's hits pass. So most of the model's lead is in calling the right part area of the right car before owners name the exact component. `analysis/extra3.py`.

Example (held-out): the 2018 Ford Explorer's body trim (the recall: A-pillar trim retention clips, so the trim can detach at speed; the owner complaints were mostly about other trim pieces, such as roof-rail covers and windshield trim, which is why the model scores part areas, not exact pieces) was #39 on the Mar 2023 list, when ranking by complaint count put it #218 (counting first put it in its top 100 on the May 2023 list). It was on 11 of the 12 held-out lists before NHTSA recall 24V031000 on 2024-01-19 (1,889,110 vehicles). To be clear about what this example is not: NHTSA had already opened a preliminary evaluation (PE23-001, 27 Jan 2023) on this part about five weeks before that first list, and Ford had recalled body trim on this car once before (21V-316, May 2021). It is a follow-up recall the model ranked early, not a problem nobody had seen. `numbers.json` → `flagship.ranks` has its rank on every test list.

### Reproduce

```
pip install pandas numpy scipy lightgbm scikit-learn
python3 analysis/export.py      # downloads NHTSA flat files, trains, tests, writes app/public/data/* and numbers.json
cd app && npm install && npm run build && cd .. && node server/server.mjs
```

Every number on the site and in the video is read from `numbers.json`.

## How it works

- **Data:** NHTSA ODI flat files: complaints filed 2015 – Nov 2026 (981,437 with a usable make, model, year and component), all recall campaigns since 2010 (`FLAT_RCL_POST_2010`), and NHTSA's defect investigations (`FLAT_INV`, used only for the before-investigation test). NHTSA component codes are grouped into 15 parts ("zones") such as brakes, airbags or driver assist (`analysis/zones.py`).
- **Rows:** one row per car (make + model + model year) and part, per month. Features use only complaints filed up to the end of that month: recent and long-run counts, crashes, fires and injuries, how concentrated the complaints are in one component, the car's age and recall history, and complaints about the same part on sister model years and the same brand.
- **Label:** did NHTSA open a recall for that part on that car within 365 days, starting the day after the month ends?
- **Model:** LightGBM, trained on Jan 2016 – Nov 2021, tested on Jan 2023 – Nov 2025 (2022 is left out so no training label overlaps the test). Baselines and ablation: raw 3-month complaint count, Poisson "surprise", and the same model with all complaint features removed.
- **Per-car facts** (`analysis/vehicle_facts.py`, run by export.py): distinct complaints per car since 2015 and every recall campaign for that car, straight from the raw files.
- **App:** Vite + TypeScript + three.js, no framework. Pages: the flagship replay (2018 Ford Explorer), Check a car (pick it or paste a VIN, decoded by NHTSA's vPIC; model years 2012+ with complaints on file; 3D view, monthly complaints per part, recalls, owner quotes, live check), this month's watch list with the reasons behind each flag (LightGBM feature contributions, grouped), an RSS feed and JSON API of the watch list (`/feed.xml`, `/api/watch`), a fleet check (paste VINs or "year make model" lines; VINs are decoded by NHTSA's public vPIC API through `/api/vins` and not stored; CSV export), the proof page, and `#/lot`: all 35 backtest lists as a 3D lot of 3,500 cars (instanced meshes) where the recalled ones turn red. A tiny Node server (`server/server.mjs`, no dependencies) serves the static build and `/api/live`, which asks NHTSA's public complaints API for complaints filed since the snapshot (VINs that owners paste into complaints are masked; otherwise the text is shown as the owner filed it).

```
NHTSA flat files ──> analysis/model.py (features, LightGBM, backtest) ──> analysis/export.py ──> numbers.json + app/public/data/*.json
                                                                                                │
api.nhtsa.gov (live complaints) ──> server/server.mjs ──> browser (TS + three.js) <──────────────┘
```

### Use it from code

- `GET /api/watch?make=TESLA&model=MODEL%20Y&year=2025`: this month's watch-list entries (rank, part, model score, complaint counts, top reasons, link). Omit filters for all 100.
- `GET /feed.xml`: the same top 100 as an RSS feed, so a fleet or newsroom can subscribe.
- `GET /api/live?make=&model=&year=`: complaints NHTSA received after the snapshot (proxied, VINs and emails masked).

## Real vs synthetic

Everything is real public NHTSA data. Nothing is simulated. The 3D vehicles are generic CC0 models (Kenney Car Kit) standing in for body types; they are not the real cars. Complaint excerpts are owners' own words from NHTSA's public file, shown in sentence case.

## Limits

- At the very top (25 per month) the model is no better than complaint count (20.5% vs 21.4%, interval -4.9 to +3.1 points), and the same model without complaints does better there (23.9%).
- On the stricter component-matched test (above) it is no better than complaint count.
- Hits cluster: the 777 hits come from 134 recall campaigns, because one campaign covers several model years and a flagged pair stays on the list month after month. One Tesla recall (24V-153, 6,557 vehicles: a factory reset muted the pedestrian warning sound; NHTSA codes it under forward collision avoidance) counts 51 times. Without it the model scores 20.7% vs 14.0% for complaint count and 16.0% without complaints (`numbers.json` → `hit_clustering`). The bootstrap intervals resample months, not campaigns, so they are narrower than they should be.
- It got weaker in 2025: monthly hit rates 11% to 30% (mean 20.3% vs 18.6% for complaint count), and complaint count matched or beat it in 5 of 11 lists. Trained on 2016–2021 and not retrained.
- About four in five flags do not become a recall within a year, and most recalls give no warning in complaints at all.
- Complaints are unverified, and component coding is NHTSA's. A flag is not a finding of a defect and not safety advice. Check your VIN at nhtsa.gov/recalls.
- Brand, part, recall history and car age carry most of the model's weight: on average 14% of what pushes a pair onto a list comes from complaint signals. Complaints add the lift: 22.2% with them vs 16.0% for the same model without (+4.4 to +7.9 points).
- Labels follow NHTSA's component codes. Tesla's Autosteer recall 23V-838 is coded Electrical, so it counts as an Electrical hit, not Driver assist; a recall coded to several parts counts for each.
- NHTSA's live complaints API answers 400 with no results for some of the most-complained-about cars (e.g. 2021 F-150), so the live check can't run for them.
- About a third of each month's top 100 are parts never recalled on that car before; the rest can be follow-up recalls of a part already recalled (precision 18.9% for new parts vs 24.6% for already-recalled ones in the model's own lists).
- The test scored every model year; Check a car covers model years 2012 and newer.
- US vehicles only. Data snapshot: complaints through 2026-11 for charts and scores.

## Credits

Built by Touko Ursin with AI agents (Claude). Data: NHTSA Office of Defects Investigation. 3D models: Kenney Car Kit (CC0). Not affiliated with NHTSA.

MIT licence.
