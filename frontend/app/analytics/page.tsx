"use client";

import { CHARGE_COLOR, CHANNEL_COLOR, colorFor } from "@/lib/palette";
import { useEffect, useState } from "react";
import {
  api, type RevenueMonth, type OccMonth, type Defaulter, type ChannelSlice, type ScoreRow,
} from "@/lib/api";
import { staffStyles, rowDelay, kes } from "@/lib/staffTheme";

/** Analytics dashboard + tenant scoring (architecture §5.2 + §5.3). Charts are
 *  hand-built SVG in the staff identity — no chart library, nothing generic. */
export default function AnalyticsPage() {
  const [tab, setTab] = useState<"charts" | "scoring">("charts");
  const [rev, setRev] = useState<RevenueMonth[]>([]);
  const [occ, setOcc] = useState<OccMonth[]>([]);
  const [defs, setDefs] = useState<Defaulter[]>([]);
  const [channels, setChannels] = useState<ChannelSlice[]>([]);
  const [scores, setScores] = useState<ScoreRow[]>([]);
  const [search, setSearch] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    Promise.all([api.revenueTrend(), api.occupancyTrend(), api.topDefaulters(), api.paymentMethods(), api.tenantScoring()])
      .then(([r, o, d, c, s]) => {
        setRev(r.months); setOcc(o.months); setDefs(d.rows); setChannels(c.rows); setScores(s.rows);
        requestAnimationFrame(() => setReady(true));
      })
      .catch((e) => setErr((e as Error).message));
  }, []);

  async function searchScores() {
    try { setScores((await api.tenantScoring(search)).rows); } catch (e) { setErr((e as Error).message); }
  }

  if (err) return <div className="st"><style dangerouslySetInnerHTML={{ __html: staffStyles }} /><div className="st-err">Couldn’t load analytics: {err}</div></div>;

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />

      <header className="st-head">
        <div>
          <p className="st-eyebrow">Insight</p>
          <h1 className="st-title">Analytics</h1>
          <p className="st-sub">Revenue, occupancy, defaulters, channels — and payment reliability per tenant.</p>
        </div>
      </header>

      <nav className="st-rtabs">
        <button className={`st-rtab ${tab === "charts" ? "is-on" : ""}`} onClick={() => setTab("charts")}>Charts</button>
        <button className={`st-rtab ${tab === "scoring" ? "is-on" : ""}`} onClick={() => setTab("scoring")}>Tenant scoring</button>
      </nav>

      {tab === "charts" && (
        <div className="an-grid">
          <section className={`st-card st-in-block ${ready ? "is-in" : ""}`}>
            <div className="st-card-head"><h2>Revenue · 12 months</h2><span className="st-muted" style={{ fontSize: 11.5 }}>billed, stacked · ◆ collected</span></div>
            <RevenueChart data={rev} ready={ready} />
            <div className="an-key">
              <span><i style={{ background: CHARGE_COLOR.Rent }} />Rent</span>
              <span><i style={{ background: CHARGE_COLOR.ServiceCharge }} />Service charge</span>
              <span><i style={{ background: CHARGE_COLOR.Water }} />Water</span>
              <span><i style={{ background: "#F59E0B", borderRadius: "50%" }} />Collected</span>
            </div>
          </section>

          <section className={`st-card st-in-block ${ready ? "is-in" : ""}`} style={{ transitionDelay: "70ms" }}>
            <div className="st-card-head"><h2>Occupancy trend</h2><span className="st-muted" style={{ fontSize: 11.5 }}>% of units let</span></div>
            <OccupancyChart data={occ} ready={ready} />
          </section>

          <section className={`st-card st-in-block ${ready ? "is-in" : ""}`} style={{ transitionDelay: "130ms" }}>
            <div className="st-card-head"><h2>Payment channels</h2><span className="st-muted" style={{ fontSize: 11.5 }}>by value</span></div>
            <Donut data={channels} ready={ready} />
          </section>

          <section className={`st-card st-in-block ${ready ? "is-in" : ""}`} style={{ transitionDelay: "190ms" }}>
            <div className="st-card-head"><h2>Top defaulters</h2><span className="st-muted" style={{ fontSize: 11.5 }}>ranked by arrears</span></div>
            {defs.length === 0 && <p className="st-empty">No arrears — every invoice is covered. 🎉</p>}
            {defs.map((d, i) => (
              <div key={i} className="an-def" style={rowDelay(i)}>
                <span className="an-def-rank">{i + 1}</span>
                <div style={{ flex: 1 }}>
                  <span className="st-strong">{d.tenantName}</span>
                  <div className="st-muted" style={{ fontSize: 11 }}>{d.unitNumber}{d.daysOverdue > 0 ? ` · ${d.daysOverdue}d overdue` : ""}</div>
                </div>
                <span className="st-num st-strong st-neg">{kes(d.arrearsKes)}</span>
              </div>
            ))}
          </section>
        </div>
      )}

      {tab === "scoring" && (
        <>
          <div className="st-card" style={{ marginBottom: 16, display: "flex", gap: 12, alignItems: "flex-end" }}>
            <div style={{ flex: 1 }}>
              <label className="st-lbl">Search tenant / phone / unit</label>
              <input className="st-in" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === "Enter" && searchScores()} placeholder="Mary · 0722 · B-204" />
            </div>
            <button className="st-btn st-btn--ghost" onClick={searchScores}>Search</button>
          </div>
          <div className="st-card" style={{ padding: "6px 6px 10px" }}>
            <div className="st-thead an-score-grid">
              <span>Tenant</span><span>Unit</span><span className="st-r">Invoices</span><span className="st-r">On time</span><span className="st-r">Overdue</span><span className="st-r">Outstanding</span><span>Reliability</span>
            </div>
            {scores.length === 0 && <p className="st-empty">No invoices yet — run billing first, then scoring has history to grade.</p>}
            {scores.map((r, i) => (
              <div key={i} className="st-row an-score-grid" style={rowDelay(i)}>
                <span className="st-strong">{r.tenantName}</span>
                <span>{r.unitNumber}</span>
                <span className="st-r st-num">{r.totalInvoices}</span>
                <span className="st-r st-num st-ok">{r.onTimeCount}</span>
                <span className={`st-r st-num ${r.overdueCount > 0 ? "st-neg" : ""}`}>{r.overdueCount}</span>
                <span className={`st-r st-num st-strong ${r.outstandingKes > 0 ? "st-neg" : ""}`}>{kes(r.outstandingKes)}</span>
                <div className="an-rel">
                  <div className="an-relbar"><div className={riskClass(r.risk)} style={{ width: `${r.paymentRatePct}%` }} /></div>
                  <span className={`st-tag ${r.risk === "Low" ? "st-tag--ok" : r.risk === "Medium" ? "st-tag--warn" : "st-tag--neg"}`}>{r.paymentRatePct}% · {r.risk}</span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <style dangerouslySetInnerHTML={{ __html: `
        .an-grid { display:grid; grid-template-columns:1fr 1fr; gap:16px; align-items:start; }
        .an-key { display:flex; gap:16px; padding:2px 6px 6px; font-size:11.5px; color:var(--ink2); flex-wrap:wrap; }
        .an-key i { display:inline-block; width:9px; height:9px; border-radius:2px; margin-right:6px; }
        .an-def { display:flex; align-items:center; gap:12px; padding:10px 4px; border-bottom:1px solid var(--paper); font-size:13.5px; opacity:0; animation:stin .4s ease forwards; }
        .an-def-rank { font-family:'Space Grotesk',sans-serif; font-weight:700; color:var(--ink2); width:20px; }
        .an-score-grid { grid-template-columns:1.3fr .6fr .7fr .7fr .7fr 1fr 1.4fr; }
        .an-rel { display:flex; align-items:center; gap:10px; }
        .an-relbar { flex:1; max-width:90px; height:6px; border-radius:99px; background:var(--paper); overflow:hidden; }
        .an-relbar div { height:100%; border-radius:99px; transition:width .8s cubic-bezier(.2,.7,.2,1); }
        .an-relbar .lo { background:linear-gradient(90deg,#14B8A6,#0F766E); }
        .an-relbar .med { background:linear-gradient(90deg,#FBBF24,#D97706); }
        .an-relbar .hi { background:linear-gradient(90deg,#FB7185,#E11D48); }
        .an-x { fill:var(--ink2); font-size:10px; text-anchor:middle; font-family:'Inter',sans-serif; }
        .an-gridline { stroke:var(--line); stroke-width:1; }
        .an-seg { transition:height .7s cubic-bezier(.2,.7,.2,1), y .7s cubic-bezier(.2,.7,.2,1); }
        .an-line { fill:none; stroke:#0284C7; stroke-width:2.5; stroke-linecap:round; stroke-linejoin:round; }
        .an-pt { fill:#fff; stroke:#0284C7; stroke-width:2; }
        .an-pctlbl { fill:var(--ink); font-size:10px; text-anchor:middle; font-weight:600; }
        @media (max-width:860px){ .an-grid{grid-template-columns:1fr} .st-thead{display:none} }
      ` }} />
    </div>
  );
}

const riskClass = (r: string) => r === "Low" ? "lo" : r === "Medium" ? "med" : "hi";

function RevenueChart({ data, ready }: { data: RevenueMonth[]; ready: boolean }) {
  const W = 460, H = 180, pad = 26;
  const max = Math.max(...data.map((d) => d.rentKes + d.scKes + d.waterKes), ...data.map((d) => d.collectedKes), 1);
  const bw = (W - pad * 2) / data.length;
  return (
    <svg viewBox={`0 0 ${W} ${H + 34}`} style={{ width: "100%", height: "auto" }} role="img" aria-label="Revenue trend">
      {[0.5, 1].map((g) => <line key={g} x1={pad} x2={W - pad} y1={H - H * g + 10} y2={H - H * g + 10} className="an-gridline" />)}
      {data.map((d, i) => {
        const x = pad + i * bw + bw * 0.24, w = bw * 0.52;
        const hr = (d.rentKes / max) * H, hs = (d.scKes / max) * H, hw = (d.waterKes / max) * H;
        let y = H + 10;
        const segs = [
          { h: hr, c: CHARGE_COLOR.Rent }, { h: hs, c: CHARGE_COLOR.ServiceCharge }, { h: hw, c: CHARGE_COLOR.Water },
        ].map((s2) => { y -= s2.h; return { ...s2, y }; });
        const cy = H + 10 - (d.collectedKes / max) * H;
        return (
          <g key={i}>
            {segs.map((s2, j) => s2.h > 0 && (
              <rect key={j} x={x} y={ready ? s2.y : H + 10} width={w} height={ready ? s2.h : 0} fill={s2.c} className="an-seg" style={{ transitionDelay: `${i * 45}ms` }} />
            ))}
            {d.collectedKes > 0 && <path d={`M ${x + w / 2} ${cy - 4} l 4 4 l -4 4 l -4 -4 z`} fill="#F59E0B" stroke="#fff" strokeWidth="1.5" opacity={ready ? 1 : 0} />}
            {i % 2 === 0 && <text x={x + w / 2} y={H + 30} className="an-x">{d.label}</text>}
          </g>
        );
      })}
    </svg>
  );
}

function OccupancyChart({ data, ready }: { data: OccMonth[]; ready: boolean }) {
  const W = 460, H = 160, pad = 26;
  const step = (W - pad * 2) / Math.max(1, data.length - 1);
  const pts = data.map((d, i) => ({ x: pad + i * step, y: H + 10 - (d.pct / 100) * H }));
  const path = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H + 34}`} style={{ width: "100%", height: "auto" }} role="img" aria-label="Occupancy trend">
      {[0.5, 1].map((g) => <line key={g} x1={pad} x2={W - pad} y1={H - H * g + 10} y2={H - H * g + 10} className="an-gridline" />)}
      <defs>
        <linearGradient id="occFill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity=".28" /><stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
        </linearGradient>
      </defs>
      {pts.length > 1 && <path d={`${path} L ${pts[pts.length - 1].x} ${H + 10} L ${pts[0].x} ${H + 10} Z`} fill="url(#occFill)" opacity={ready ? 1 : 0} style={{ transition: "opacity .8s ease .5s" }} />}
      <path d={path} className="an-line" style={{ strokeDasharray: 1000, strokeDashoffset: ready ? 0 : 1000, transition: "stroke-dashoffset 1.2s ease .2s" }} />
      {pts.map((p, i) => (
        <g key={i}>
          <circle cx={p.x} cy={p.y} r={3} className="an-pt" opacity={ready ? 1 : 0} />
          {i % 2 === 0 && <text x={p.x} y={H + 30} className="an-x">{data[i].label}</text>}
          {i === pts.length - 1 && <text x={p.x} y={p.y - 8} className="an-pctlbl">{data[i].pct}%</text>}
        </g>
      ))}
    </svg>
  );
}

function Donut({ data, ready }: { data: ChannelSlice[]; ready: boolean }) {
  const total = data.reduce((a, b) => a + b.totalKes, 0) || 1;
  const col = (d: ChannelSlice, i: number) => colorFor(CHANNEL_COLOR, d.channel, i);
  const R = 56, C = 2 * Math.PI * R;
  let acc = 0;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 22, padding: "4px 8px 8px", flexWrap: "wrap" }}>
      <svg viewBox="0 0 150 150" width="150" height="150" role="img" aria-label="Payment channels">
        <circle cx="75" cy="75" r={R} fill="none" stroke="#EEF2F6" strokeWidth="20" />
        <text x="75" y="72" textAnchor="middle" style={{ font: "700 15px 'Space Grotesk',sans-serif", fill: "#0F172A" }}>{kes(total).replace("KES ", "")}</text>
        <text x="75" y="89" textAnchor="middle" style={{ font: "600 9.5px Inter,sans-serif", fill: "#64748B", letterSpacing: ".06em" }}>KES TOTAL</text>
        {data.map((d, i) => {
          const frac = d.totalKes / total;
          // Start each slice where the previous one ended. The old offset,
          // C·(1−acc), landed slices in the dash gap — hence the broken ring.
          const off = -C * acc; acc += frac;
          return (
            <circle key={i} cx="75" cy="75" r={R} fill="none" stroke={col(d, i)} strokeWidth="20"
              strokeDasharray={`${ready ? C * frac : 0} ${C}`} strokeDashoffset={off}
              transform="rotate(-90 75 75)" style={{ transition: `stroke-dasharray .9s ease ${i * 120}ms` }} />
          );
        })}
      </svg>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {data.map((d, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 12.5 }}>
            <i style={{ width: 10, height: 10, borderRadius: 3, background: col(d, i), display: "inline-block" }} />
            <span className="st-strong">{d.channel}</span>
            <span className="st-muted st-num">{kes(d.totalKes)} · {Math.round((d.totalKes / total) * 100)}%</span>
          </div>
        ))}
        {data.length === 0 && <span className="st-muted" style={{ fontSize: 13 }}>No payments yet.</span>}
      </div>
    </div>
  );
}
