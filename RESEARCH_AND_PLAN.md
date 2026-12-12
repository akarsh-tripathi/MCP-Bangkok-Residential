# Bangkok Plot Envelope Tool — Research & Architecture Plan

Clock: started 2026-12-12 06:41 UTC · deadline **2026-12-14 06:41 UTC (12:11 IST)**.
Working notes, not the submission write-up (that must be written by Akarsh).

---

## Part A — Research findings

### A1. Which law, which layers

A plot's buildable volume in Bangkok is the **intersection of two independent rule layers**. Apply both; the stricter wins.

| Layer | Instrument | Controls | Status |
|---|---|---|---|
| City plan (zoning) | Ministerial Regulation enforcing the **Bangkok Comprehensive Plan B.E. 2556 (2013)**, Gazette vol.130 part 41ก, 16 May 2013 | Zone → FAR, OSR, permitted uses by size/road width, FAR bonuses | **In force.** 4th revision is a draft (public posting closed 9 Nov 2026, enforcement ~late 2027) |
| Building control | Building Control Act B.E. 2522 → **MR 55 (2000)** (setbacks, open space, height-vs-road), **MR 33 (1992, am. MR 50)** (high-rise ≥23 m / extra-large ≥10,000 m²), **MR 7/41** (parking), **BMA bylaw 2544** | Setbacks, height plane, open space %, access road, fire lane | In force (MR 55 has later amendments MR 61/68 not fully verified) |
| Other | EIA (condo ≥80 units or ≥4,000 m²), local height-control bylaws (Rattanakosin, airports) | Flags | Show as warnings |

Decision: **encode 2013 plan; rules are versioned data** (`effective_from`, `source`), so the draft can be dropped in later.

### A2. Target zone: **ย.9 (brown, high-density residential)** — recommended

| | Value | Source |
|---|---|---|
| Max FAR | **7.0** (+ bonuses, total cap +20% → 8.4) | Plan cl.16, cl.51–57 |
| Min OSR | **4.5 % of total floor area**, ≥50 % of it permeable/planted | cl.16 |
| Condo size / road gate in city plan | **None** (condos are the zone's purpose) | cl.16 |
| Example areas | Thonglor / Ekkamai sois, Sukhumvit side streets (verify on official map) | secondary |

Why ย.9: condo is the natural use; the interesting constraint logic comes from the building-control layer (road width ⇒ high-rise allowed or not), which is the part a developer actually trips on. Alternative **พ.3** (same FAR/OSR, plus city-plan condo gates: 5–10k m² needs ≥16 m road, >10k m² needs ≥30 m road, or within 500 m of a station). Could support both cheaply since the engine is data-driven; ship ย.9 first.

Full zone table (ย.1–ส.) is in the research notes; the engine stores all of it, the UI scope-locks to ย.9.

### A3. Building-control rules to encode (MR 55 / MR 33 / bylaw)

Notation: `W` = right-of-way width of the fronting public road; `d` = distance from building point to plot's road edge.

**Road setbacks (MR 55 cl.41)** — for buildings >2 storeys or >8 m (and row/shop houses):
- W < 10 m → ≥ 6 m from road **centreline** ⇒ from plot edge: `max(0, 6 − W/2)`
- 10 ≤ W ≤ 20 m → ≥ W/10 from road edge
- W > 20 m → ≥ 2 m from road edge
- (small buildings on W < 6 m: 3 m from centreline)

**Height plane (MR 55 cl.44):** height at any point ≤ 2 × horizontal distance to the **far edge** of the road ⇒ `H(p) ≤ 2·(W + d(p))`. Corner/two-road relief (cl.45–46) → v2.

**Side/rear boundary setbacks (MR 55 cl.50, BMA 2544 cl.52/54):**
- wall with openings, H ≤ 9 m: 2 m · 9 < H < 23 m: 3 m · solid wall: 0.5 m
- BMA: >15 m tall ⇒ ≥2 m clear all around

**High-rise (≥23 m) or extra-large (≥10,000 m²) — MR 33:**
- Plot must front public road **W ≥ 10 m** for ≥ 12 m of frontage (> 30,000 m²: W ≥ 18 m)
- **6 m** setback from every boundary and road; 6 m fire-access clear zone all around
- ⇒ **If W < 10 m the tool caps the design below 23 m and below 10,000 m²** — this is the single biggest driver of what a Bangkok developer can build, and makes "change the road → everything changes" visible.

**Open space:**
- MR 55 cl.33: residential open space ≥ **30 % of largest floor plate** (not of plot)
- MR 33 cl.6 (high-rise residential): ≥ 30 % of site area *(base disputed — verify)*
- City plan OSR: open space ≥ 4.5 % × total floor area
- Check all; report the binding one.

**Type-specific (MR 55):**
- Row house: unit width ≥ 4 m, depth ≤ 24 m, ≤ 3 storeys, front yard 3 m, rear 2 m, ≤ 10 units / 40 m per row, 4 m gap between rows
- Twin house: front 3 m, rear 2 m, side 2 m
- Detached: boundary setbacks per cl.50 + 30 % open space

**Parking (MR 7/41, Bangkok):** condo: max(1 per unit ≥ 60 m², 1 per 120 m² GFA); stall 2.4 × 5.0 m.
**EIA flag:** condo ≥ 80 units or ≥ 4,000 m².
**Design defaults (practice, not law):** floor-to-floor 3.0 m (ground 4.5 m), efficiency 65 %, clear height ≥ 2.6 m.

### A4. Open questions to verify (and to write about in Part 4)

| # | Issue | Plan |
|---|---|---|
| U1 | MR 61 / MR 68 amendments to MR 55 not read in full | Read ASA "upd68" PDF; adjust cl.50 |
| U2 | MR 33 open space: 30 % of site vs of floor area | Read amended text; make it a config flag meanwhile |
| U3 | Does parking count in FAR? | Default: counts; toggle exposed |
| U4 | BMA bylaw 2544 full text not found | Use MR 55 setbacks + secondary cl.52/54 |
| U5 | Agent brief mixed up city-plan vs MR 33 road rules | Already corrected — good Part 4 example |
| U6 | Online FAR/OSR tables (incl. GitHub projects) contain errors | Use Gazette text in `sources/` as ground truth |
| U7 | BMA GIS server unreachable outside Thailand | Hand-digitise one ย.9 polygon |

### A5. Thai document parsing — model choice

- **Runtime: no LLM.** Checks are deterministic JSON rules with clause citations (reproducible, no key in the browser, no hallucinated law).
- **Offline pipeline:**
  1. OCR twice: **Gemini Pro** (best on ThaiOCRBench) + **Typhoon OCR 1.5 2B** (open, strong on Thai gov forms); diff numbers/table cells.
  2. Script-convert Thai numerals ๐–๙, keep the Thai original alongside.
  3. **Frontier model (Claude)** extracts to the rule schema in Thai first, then translates fields → English (numbers never pass through translation).
  4. Second-vendor model verifies each rule against the page image.
  5. Human check of every numeric rule against the Gazette page + regression test cases.
- Practical for 48 h: the 2013 plan already has a text layer (ASA copy → `sources/bangkok-plan-2556-gazette-text.txt`), so OCR is only needed for MR 55/33 scans. Run the pipeline on those few pages; show the pipeline + diffs in the repo as evidence.
- Optional v2: "explain this rule" button with pre-generated explanations (no live calls).

### A6. Browser stack (verified)

- **MapLibre GL 5.24.1** (pin; v6 breaks Terra Draw) + **OpenFreeMap** tiles — no key; Bangkok towers already have real heights (verified decoding Silom tiles: 83–192 m).
- **Terra Draw** for polygon draw/edit (any shape, vertex drag, self-intersection check).
- **Clipper2** for per-edge setbacks via *strip subtraction* (correct for concave plots).
- **three.js custom layer** for the envelope (analytic plane split, no CSG) and massings; or fill-extrusion slices as fallback.
- **Roads:** pre-baked OSM GeoJSON for the demo area (Overpass is banned from this IP). OSM lacks widths ⇒ default from class/lanes + **user override**.
- **Vite + React + TS + zustand**, static deploy on Vercel. ~550 KB gz total.

---

## Part B — Architecture

### B1. Data flow (all client-side, pure functions, recompute on every edit)

```
 Inputs (zustand store)                         Derived (memoised, <5 ms)
 ─────────────────────                         ──────────────────────────
 plot polygon (lng/lat)  ──► project to local metres (plot centroid origin)
 road edge index(es)      ─┐
 road width W (auto/override)├─► resolveRules(zone, type, W, plotArea)  ──► RuleSet (+ citations)
 zone (auto from polygon) ─┤                                  │
 building type            ─┘                                  ▼
                                         buildableFootprint = plot − ⋃ strip(edge_i, setback_i)
                                                              │
                                         envelope = footprint ∩ {H ≤ min(Hcap, 2(W+d))}
                                                              │
                                         designs[] = generators(type, envelope, rules)
                                                              │
                                         checks[] = evaluate(design, rules)  → pass/fail + clause
                                                              ▼
                              MapLibre: plot + edges + setback lines (GeoJSON setData)
                              three.js layer: envelope (translucent) + massings
                              Panel: rules table, area schedule, checklists
```

### B2. Modules

```
/src
  core/                 # pure TS, no DOM — unit-tested with vitest
    geo.ts              # lng/lat ⇄ local metres, area, edge utils, winding
    setbacks.ts         # per-edge strip subtraction (Clipper2)
    envelope.ts         # plane split, roof/wall mesh data, per-floor footprints
    rules/
      engine.ts         # resolveRules(): merges zone + building-control + type rules
      evaluate.ts       # checks → {id, label, value, limit, pass, citation}
    designs/
      condo.ts          # A: max-FAR tower(+podium) / B: low-rise <23 m slab
      rowhouse.ts       # A: single row along road / B: double row + internal lane
      detached.ts, twin.ts
  data/
    rules/plan2556.json         # zones (all 26), uses, bonuses — with clause + Thai text
    rules/mr55.json, mr33.json, parking.json, bylaw2544.json
    geo/zone-y9.geojson         # hand-digitised ย.9 polygon(s)
    geo/roads.geojson           # pre-baked OSM roads (name, class, lanes, width)
    geo/stations.geojson        # BTS/MRT platforms (500 m radius, bonuses)
  map/
    MapView.tsx         # MapLibre init once, OpenFreeMap 3D buildings, hide buildings inside plot
    draw.ts             # Terra Draw wiring → store
    threeLayer.ts       # custom layer, rebuild BufferGeometry on change
  ui/
    Panel.tsx, RulesTable.tsx, AreaSchedule.tsx, Checklist.tsx, DesignTabs.tsx
/pipeline               # offline Thai → JSON (scripts + prompts + diffs, committed as evidence)
/tests                  # golden cases: hand-computed plots → expected FAR/GFA/setbacks
```

### B3. Inputs UX

1. Map opens on Thonglor with ย.9 outlined. Search box or click to start drawing.
2. Draw plot (any polygon). Validation: closed, non-self-intersecting, area sanity.
3. Zone auto-detected (point-in-polygon on centroid). Outside ย.9 ⇒ clear message "only ย.9 supported" (the engine knows other zones' FAR/OSR, so show those numbers but mark unsupported).
4. Road: the plot edge nearest an OSM road is auto-marked as road-facing; the road's width is pre-filled (OSM `width` → `lanes×3.25+sidewalks` → class default). User can click another edge and edit W. Shown prominently because it drives everything.
5. Building type: Condo / Row house / Twin house / Detached.

### B4. Concept designs (≥2 per type, both generated, both checked)

- **Condo A – High-rise tower** (only if W ≥ 10 m and frontage ≥ 12 m): 6 m all-round setback; podium (parking) + tower stepped under the 2(W+d) plane; floors added until FAR, Hcap or plane binds. Shows which constraint binds.
- **Condo B – Low-rise (<23 m, ≤ 7–8 floors)**: avoids MR 33 entirely; MR 55 setbacks; GFA < 10,000 m². Often the realistic choice on a narrow soi — the comparison itself is a useful client insight.
- **Row house A/B**: units ≥ 4 m wide perpendicular to the road edge, 3 m front / 2 m rear yard, ≤ 10 units per row with 4 m gaps; B adds an internal lane for deep plots.
- Each design: per-floor area schedule (floors sum = GFA), FAR, open space, height, units, parking stalls, EIA flag → checklist with clause citations.

### B5. Performance & polish

- Map created once; all updates via `setData` + one BufferGeometry rebuild (~100s of vertices).
- Debounce nothing visible; recompute on every Terra Draw `change` (measured <5 ms).
- Lazy-load three.js after first paint; pre-baked data < 2 MB gz.
- Client-ready: clean panel, legend, "binding constraint" callouts, export PNG/PDF summary (stretch), disclaimer (unofficial translation; Thai text is law).

---

## Part C — 48-hour schedule (UTC; deadline Mon 06:41)

| Window | Work | Done when |
|---|---|---|
| Sat 07–11 | Rules JSON (ย.9 + all zones table, MR 55/33, parking) with citations; resolve U1/U2 by reading the PDFs; run Thai pipeline on MR 55/33 pages | `data/rules/*.json` + pipeline diffs committed |
| Sat 11–13 | Data prep: digitise ย.9 polygon, roads + stations extract for the area | geojson files load on a map |
| Sat 13–21 | `core/`: projection, setbacks, envelope, rules engine, evaluate + golden tests | vitest green on concave/irregular plots |
| Sat 21 – Sun 07 | Map + draw + three layer + panel; live updates | draw → envelope updates live |
| Sun 07–15 | Design generators (condo A/B, row house A/B, detached/twin) + checklists + area schedules | ≥2 designs pass on test plots |
| Sun 15–21 | Polish, perf, break-testing (slivers, tiny plots, self-intersection, W edge cases), deploy | public URL works on a laptop |
| Sun 21 – Mon 04 | Doc: one-pager, setup answers, transcripts, about-you (**Akarsh writes**) | doc public |
| Mon 04–06 | Buffer; submit via `submit_application`; `check_submission` | receipt ID |

Cut order if behind: detached/twin designs → station bonuses → PDF export → corner-plot relief.

---

## Part D — Decisions needing Akarsh

1. Zone: **ย.9** (recommended) or พ.3.
2. OK to **download** a Geofabrik Thailand OSM extract (~200 MB) to pre-bake roads/stations? (Overpass is blocked from this machine.)
3. Building types in scope: condo + row house mandatory; detached/twin if time.
4. Hosting: Vercel (public) + public GitHub repo under your account.

## Note
An existing public repo `pscyk/bangkok-zoning-3d` covers similar ground — fine to look at for zone placement, but do not copy; its FAR values were partly wrong.

## Verification log — MR55 / MR33 / MR50 against primary text (2026-12-12)

Sources (ASA law library, Gazette scans/consolidated text) saved in `sources/law/`.

| Rule | Encoded | Primary text | Result |
|---|---|---|---|
| Road setback, MR55 cl.41 | <10 m: 6 m from centreline; 10–20: W/10; >20: 2 m; small bldg on <6 m road: 3 m from centreline | same | ✔ |
| Height plane, MR55 cl.44 | H ≤ 2 × distance to far road edge | same | ✔ |
| Side setback, MR55 cl.50 | ≤9 m: 2 m; 9–23 m: 3 m (walls with openings) | same | ✔ |
| Open space, MR55 cl.33(1) | ≥30% of largest floor | same, covers condos (อาคารอยู่อาศัยรวม) | ✔ |
| Row house, MR55 cl.3/4/36 | ≥4 m wide, ≤24 m deep, ≤10 units & ≤40 m per row, front 3 / rear 2, 4 m between rows | same | ✔ |
| Twin house, MR55 cl.37 / cl.41 | front 3 / rear 2 / side 2; **was** using the >2-storey road setback | cl.41 para 2 does not list twin houses | **fixed** |
| High-rise definitions, MR33 cl.1 | ≥23 m; ≥10,000 m² | ≥23 m to roof deck; ≥10,000 m² total or on any one floor | ✔ |
| Access, MR50 cl.5 (new MR33 cl.2) | ≥12 m side on ≥10 m road (≥18 m if >30,000 m²) | same, plus road must stay that wide to the next such road | ✔ (continuity listed as assumption) |
| 6 m setback, MR50 cl.7 (new MR33 cl.4) | 6 m from boundaries and road | same, also applies below ground | ✔ |
| Open space, MR50 cl.7 (new MR33 cl.6) | 30% of site area (U2 "disputed") | "ร้อยละ 30 ของพื้นที่ดินที่ใช้เป็นที่ตั้งอาคาร" = site area | ✔ U2 resolved |
| FAR cap, MR50 (new MR33 cl.5) | — | 10:1 | ย.9 7:1 governs; noted |

Still secondary: parking (MR7/41), EIA thresholds, BMA 2544 clearances.
