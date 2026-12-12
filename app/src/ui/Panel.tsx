import { useState } from 'react';
import { useStore, siteWarningText } from '../store';
import { BUILDING_TYPES, type Analysis, type Design, type Floor } from '../core/engine';
import { ZONES, CITE, DOCS, ASSUMPTIONS, type CiteKey, type Citation } from '../core/rules';

const n0 = (x: number) => Math.round(x).toLocaleString('en-US');
const n1 = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 1, minimumFractionDigits: 1 });

function Cite({ k }: { k: CiteKey }) {
  const c: Citation = CITE[k];
  const doc = DOCS[c.doc as keyof typeof DOCS];
  const tip = [doc?.name, c.clause, c.th ? `“${c.th}”` : '', c.note ?? '', c.confidence === 'verified' ? 'Checked against the Thai text' : 'From secondary source — verify'].filter(Boolean).join('\n');
  return (
    <a className={`cite ${c.confidence}`} href={doc?.url} target="_blank" rel="noreferrer" title={tip}>
      {c.doc} {c.clause}
    </a>
  );
}

function Inputs({ analysis }: { analysis: Analysis }) {
  const s = useStore();
  const n = s.ring.length;
  const area = analysis.ok ? analysis.site.area : 0;
  return (
    <section>
      <h2>Site</h2>
      <div className="row">
        <label>Zone</label>
        <select aria-label="Zone" value={s.zoneId} onChange={(e) => s.setZone(e.target.value)}>
          {ZONES.map((z) => (
            <option key={z.id} value={z.id} disabled={!z.supported}>
              {z.id} · {z.nameEn} · FAR {z.far}{z.supported ? '' : ' (not supported yet)'}
            </option>
          ))}
        </select>
      </div>
      <p className="hint">No official vector zoning map is published, so confirm the zone on the BMA land-use map. Inner Sukhumvit sois (Thong Lo, Ekkamai) are mostly ย.9.</p>
      <div className="row">
        <label>Building</label>
        <div className="seg">
          {BUILDING_TYPES.map((b) => (
            <button key={b.id} className={s.type === b.id ? 'on' : ''} onClick={() => s.setType(b.id)}>{b.label.split(' /')[0].replace(' (duplex)', '')}</button>
          ))}
        </div>
      </div>
      <div className="row">
        <label>Plot</label>
        <div className="grow">
          <b>{n0(area)} m²</b> <span className="muted">· {n0(area / 4)} sq wa · {(area / 1600).toFixed(2)} rai · {n} corners</span>
        </div>
        <button className="ghost" onClick={() => s.setDrawing(!s.drawing)}>{s.drawing ? 'Cancel' : 'Redraw'}</button>
      </div>
      {!s.drawing && s.siteBuildings && (s.siteBuildings.cut > 0 || s.siteBuildings.inside > 0) &&
        siteWarningText(s.siteBuildings).map((t, i) => <p key={i} className={`hint warn${s.siteBuildings!.cut && i === 0 ? '' : ' soft'}`}>⚠ {t}</p>)}
      {s.drawing && <p className="hint strong">Click on the map to place corners; click the first corner to close the plot.</p>}
      {!s.drawing && (
        <ul className="hint edit">
          <li><b>Drag a corner</b> to move it; <b>right-click</b> a corner to delete it</li>
          <li><b>Drag an edge</b> to push it in or out (neighbouring edges keep their direction)</li>
          <li><b>Click an orange midpoint</b> to add a corner</li>
          <li><b>Click an edge</b> to make it the road side</li>
        </ul>
      )}
      <div className="row">
        <label>Road side</label>
        <select aria-label="Road side edge" value={s.roadEdge} onChange={(e) => s.setRoadEdge(Number(e.target.value))}>
          {s.ring.map((_, i) => (
            <option key={i} value={i}>Edge {i + 1}{analysis.ok && analysis.edges[i] ? ` · ${n1(analysis.edges[i].length)} m` : ''}</option>
          ))}
        </select>
        <label className="w">Right-of-way</label>
        <input aria-label="Road right-of-way width (m)" type="number" min={1} max={100} step={0.5} value={s.W} onChange={(e) => s.setW(Number(e.target.value))} />
        <span className="muted">m</span>
      </div>
      <p className="hint">
        {s.detected ? (
          <>Basemap road: <b>{s.detected.name}</b> ({s.detected.cls}) → default {s.detected.width} m. </>
        ) : 'No road found next to the plot on the basemap. '}
        {s.roadManual ? (
          <>Set by you. <button className="link" onClick={s.resetAuto}>Use auto-detect</button></>
        ) : 'Auto-detected. Width is a typical value for the road class, so check the title-deed survey.'}
      </p>
    </section>
  );
}

function Rules({ analysis }: { analysis: Analysis }) {
  if (!analysis.ok) return null;
  return (
    <section>
      <h2>Rules that apply</h2>
      <table className="rules">
        <tbody>
          {analysis.rules.map((r) => (
            <tr key={r.label}>
              <th>{r.label}</th>
              <td>{r.value}<div className="cites">{r.cite.map((k) => <Cite key={k} k={k} />)}</div></td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="kpi">
      <div className="kv">{value}</div>
      <div className="kl">{label}</div>
      {sub && <div className="ks">{sub}</div>}
    </div>
  );
}

function groupFloors(floors: Floor[]) {
  const out: { from: number; to: number; use: string; area: number; each: number; z1: number }[] = [];
  for (const f of floors) {
    const last = out[out.length - 1];
    if (last && last.use === f.use && Math.abs(last.each - f.area) < 0.5) {
      last.to = f.level; last.area += f.area; last.z1 = f.z1;
    } else out.push({ from: f.level, to: f.level, use: f.use, area: f.area, each: f.area, z1: f.z1 });
  }
  return out;
}

const USE_LABEL: Record<string, string> = { lobby: 'Lobby + parking', parking: 'Parking', residential: 'Residential', house: 'Houses' };

function DesignView({ d, siteArea }: { d: Design; siteArea: number }) {
  const [showAll, setShowAll] = useState(false);
  const fails = d.checks.filter((c) => c.status === 'fail').length;
  const groups = groupFloors(d.floors);
  return (
    <div>
      <p className="tagline">{d.tagline}</p>
      <div className={`verdict ${fails ? 'bad' : 'good'}`}>
        {fails ? `${fails} check${fails > 1 ? 's' : ''} fail` : `Passes all ${d.checks.filter((c) => c.status === 'pass').length} checks`}
        {d.binding && <span> · limited by {d.binding}</span>}
      </div>
      <div className="kpis">
        <Kpi label="Floor area" value={`${n0(d.gfa)} m²`} sub={`FAR ${d.far.toFixed(2)}`} />
        <Kpi label="Height" value={`${n1(d.height)} m`} sub={`${d.floors.length} floors`} />
        <Kpi label={d.unitLabel.split(' (')[0]} value={n0(d.units)} sub={d.parkingProvided !== null ? `${d.parkingProvided} parking` : undefined} />
        <Kpi label="Ground covered" value={`${Math.round((d.coverage / siteArea) * 100)}%`} sub={`${n0(d.openSpace)} m² open`} />
      </div>

      <h3>Checklist</h3>
      <ul className="checks">
        {d.checks.map((c) => (
          <li key={c.id} className={c.status}>
            <span className="ic">{c.status === 'pass' ? '✓' : c.status === 'fail' ? '✕' : 'i'}</span>
            <div className="ct">
              <div className="cl">{c.label}</div>
              <div className="cv">{c.value} <span className="muted">· {c.limit}</span></div>
              {c.cite.length > 0 && <div className="cites">{c.cite.map((k) => <Cite key={k} k={k} />)}</div>}
            </div>
          </li>
        ))}
      </ul>

      <h3>Area schedule</h3>
      <table className="sched">
        <thead><tr><th>Floors</th><th>Use</th><th className="r">Each</th><th className="r">Total</th></tr></thead>
        <tbody>
          {(showAll ? groups : groups.slice(0, 8)).map((g) => (
            <tr key={g.from}>
              <td>{g.from === g.to ? `L${g.from}` : `L${g.from}–${g.to}`}</td>
              <td>{USE_LABEL[g.use]}</td>
              <td className="r">{n0(g.each)}</td>
              <td className="r">{n0(g.area)}</td>
            </tr>
          ))}
          {!showAll && groups.length > 8 && <tr><td colSpan={4}><button className="link" onClick={() => setShowAll(true)}>Show all {groups.length} groups</button></td></tr>}
        </tbody>
        <tfoot><tr><td colSpan={3}>Total floor area (= sum of floors)</td><td className="r">{n0(d.floors.reduce((s, f) => s + f.area, 0))} m²</td></tr></tfoot>
      </table>
      {d.notes.length > 0 && <ul className="notes">{d.notes.map((x) => <li key={x}>{x}</li>)}</ul>}
    </div>
  );
}

export function Panel({ analysis }: { analysis: Analysis }) {
  const s = useStore();
  return (
    <aside className="panel">
      <header>
        <div className="brand">Plot Envelope <span>Bangkok</span></div>
        <div className="sub">What can you build on this plot? Zone, rules, buildable volume and concept designs.</div>
      </header>
      <Inputs analysis={analysis} />
      {!analysis.ok ? (
        <section><div className="verdict bad">{analysis.error}</div></section>
      ) : (
        <>
          <section>
            <div className="h2row">
              <h2>Concept designs</h2>
              <label className="toggle"><input type="checkbox" checked={s.showEnvelope} onChange={s.toggleEnvelope} /> Allowed volume</label>
            </div>
            <div className="tabs">
              {analysis.designs.map((d, i) => {
                const fails = d.checks.filter((c) => c.status === 'fail').length;
                return (
                  <button key={d.id} className={i === s.design ? 'on' : ''} onClick={() => s.setDesign(i)}>
                    <span className={`dot ${fails ? 'bad' : 'good'}`} />{d.name}
                  </button>
                );
              })}
            </div>
            <DesignView d={analysis.designs[Math.min(s.design, analysis.designs.length - 1)]} siteArea={analysis.site.area} />
          </section>
          <Rules analysis={analysis} />
        </>
      )}
      <section className="foot">
        <h2>Assumptions</h2>
        <ul>{ASSUMPTIONS.map((a) => <li key={a}>{a}</li>)}</ul>
        <p>
          Sources: Bangkok Comprehensive Plan B.E. 2556 (in force; the 4th-revision draft is not yet law), Building Control Act Ministerial Regulations No. 55 and 33, and BMA Bylaw 2544. Citations marked <span className="cite verified">verified</span> were checked against the Thai Gazette text. Ones marked <span className="cite secondary">secondary</span> come from published summaries. Thai text is the law, and this is a concept tool, not a permit check.
        </p>
        <p className="muted">Map © OpenFreeMap © OpenMapTiles © OpenStreetMap contributors.</p>
      </section>
    </aside>
  );
}
