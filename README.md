# Plot Envelope · Bangkok

Draw a plot on the map of Bangkok, pick the road it faces and a building type, and see:

- the rules that apply (FAR, open space, setbacks, height plane) with citations to the Thai source text,
- the allowed 3D building envelope on the real site,
- two concept designs per building type, each with a pass/fail checklist and a floor-area schedule.

Scope: zone **ย.9** (high-density residential) of the Bangkok Comprehensive Plan B.E. 2556, done end to end.
Other zones are listed with their FAR/OSR but disabled.

## Run

```bash
cd app
npm install
npm run dev      # http://localhost:5173
npm test         # engine tests (vitest)
npm run build
```

## Layout

| Path | What |
|---|---|
| `app/src/core/rules.ts` | Every rule number, with clause citation and Thai wording |
| `app/src/core/geo.ts` | Plot geometry: projection, per-edge setbacks, clipping (Clipper2) |
| `app/src/core/engine.ts` | Envelope, concept designs, independent compliance checks |
| `app/src/map/` | MapLibre map, Terra Draw editing, three.js 3D layer, road detection |
| `app/src/ui/Panel.tsx` | Inputs, design checklists, rules table |
| `app/tests/` | Engine tests |
| `sources/` | Primary legal texts used to verify the rules |
| `RESEARCH_AND_PLAN.md` | Research notes, architecture, verification log |

## Sources

- Bangkok Comprehensive Plan B.E. 2556 (Royal Gazette vol. 130, part 41 Kor)
- Ministerial Regulations No. 55 (as amended to No. 68), No. 33 and No. 50 under the Building Control Act B.E. 2522
  (copies from the Association of Siamese Architects law library)

Map data © OpenStreetMap contributors, tiles by OpenFreeMap / OpenMapTiles.
