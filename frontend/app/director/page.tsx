"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { useDialog } from "@/components/Dialogs";
import { Kpi, KpiRow } from "@/components/Kpi";
import { api, type RevenueMonth, type OccMonth, type Defaulter } from "@/lib/api";

type WriteOff = { id: string; unit: string; tenant: string; amount: number; reason: string; status: string; createdAt: string };
type Esc = { id: string; level: number; stage: string; balanceKes: number; daysOverdue: number; tenantName: string; tenantRecordId: string };
type Prop = { id: string; name: string; address: string | null; units: number; occupied: number; occupancyPct: number; rentRollKes: number; openMaintenance: number; directors: string[] };

/** The Director's chair — executive design. Portfolio first (Director↔Property
 *  is many-to-many: your properties, and who directs them with you), then the
 *  decisions: approvals and the escalation ladder. */
export default function DirectorPage() {
  const dlg = useDialog();
  const [portfolio, setPortfolio] = useState<Prop[]>([]);
  const [revenue, setRevenue] = useState<RevenueMonth[]>([]);
  const [occ, setOcc] = useState<OccMonth[]>([]);
  const [defaulters, setDefaulters] = useState<Defaulter[]>([]);
  const [writeOffs, setWriteOffs] = useState<WriteOff[]>([]);
  const [escalations, setEscalations] = useState<Esc[]>([]);
  const [me, setMe] = useState<string>("");
  const [err, setErr] = useState<string | null>(null);
  const { toast, flash } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [owed, setOwed] = useState<{ total: number; tenants: number; d90: number } | null>(null);

  async function load() {
    try {
      const [pf, r, o, d, w, e] = await Promise.all([
        api.directorPortfolio(), api.revenueTrend(), api.occupancyTrend(),
        api.topDefaulters(), api.writeOffs(), api.escalations(),
      ]);
      setPortfolio(pf.items); setRevenue(r.months); setOcc(o.months); setDefaulters(d.rows);
      setWriteOffs(w.items.filter((x) => x.status === "Pending"));
      setEscalations(e.items);
    } catch (ex) { setErr((ex as Error).message); }
    // The real arrears total, not the sum of the top-10 defaulters list.
    api.agedReceivables().then((a) => setOwed({ total: a.totals.totalKes, tenants: a.totals.tenantsOwing, d90: a.totals.d90_plus })).catch(() => setOwed(null));
  }
  useEffect(() => {
    load();
    fetch("/api/auth/me").then((r) => (r.ok ? r.json() : null))
      .then((m) => setMe(m?.fullName ?? "")).catch(() => {});
  }, []);

  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    try { const r = await fn() as { message?: string }; flash(r?.message ?? "Done."); await load(); }
    catch (e) { flash((e as Error).message); } finally { setBusy(null); }
  }

  const kes = (n: number) => `KES ${Math.round(n).toLocaleString("en-KE")}`;
  const thisMonth = revenue.at(-1);
  const occNow = occ.at(-1);
  const arrears = owed?.total ?? defaulters.reduce((a, d) => a + d.arrearsKes, 0);
  const prevRev = revenue.at(-2)?.collectedKes ?? 0;
  const revDelta = prevRev > 0 && thisMonth ? Math.round(((thisMonth.collectedKes - prevRev) / prevRev) * 100) : null;
  const decisions = writeOffs.length + escalations.filter((e) => e.level >= 5).length;
  const rentRoll = portfolio.reduce((a, p) => a + p.rentRollKes, 0);
  const first = me.split(" ")[0];
  const today = new Date().toLocaleDateString("en-KE", { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="dx">
      <header className="dx-head">
        <div>
          <p className="dx-date">{today}</p>
          <h1>{first ? `Good day, ${first}.` : "Director's dashboard"}</h1>
          <p className="dx-sub">
            You direct <b>{portfolio.length}</b> propert{portfolio.length === 1 ? "y" : "ies"} ·{" "}
            {decisions > 0 ? <span className="dx-urgent">{decisions} decision{decisions > 1 ? "s" : ""} waiting on you</span> : "no decisions pending"}
          </p>
        </div>
      </header>

      <KpiRow>
        <Kpi tone="teal" icon="trending" label={`Collected · ${thisMonth?.label ?? "this month"}`} value={thisMonth?.collectedKes ?? 0}
          sub={revDelta === null ? "this month" : `${revDelta >= 0 ? "▲" : "▼"} ${Math.abs(revDelta)}% vs last month`}
          subTone={revDelta === null ? undefined : revDelta >= 0 ? "pos" : "neg"} spark={revenue.map((m) => m.collectedKes)} />
        <Kpi tone="violet" icon="building" label="Rent roll" value={rentRoll} sub={`monthly · ${portfolio.length} propert${portfolio.length === 1 ? "y" : "ies"}`} />
        <Kpi tone="sky" icon="door" label="Occupancy" value={occNow?.pct ?? 0} format="pct" sub="across your portfolio"
          spark={occ.map((m) => m.pct)} />
        <Kpi tone="rose" icon="receipt" label="Arrears" value={arrears}
          sub={owed ? `${owed.tenants} tenants · ${kes(owed.d90)} over 90 days` : "top defaulters"} action={{ label: "Detail", href: "/receivables" }} />
      </KpiRow>


      {err && <div className="dx-err">{err}</div>}

      {/* ── The portfolio: Director↔Property many-to-many, made visible ── */}
      <section>
        <h2 className="dx-h2">Your portfolio <span className="dx-h2-note">— and who directs each property with you</span></h2>
        <div className="dx-props">
          {portfolio.map((p) => (
            <div key={p.id} className="dx-prop">
              <div className="dx-prop-top">
                <div>
                  <h3>{p.name}</h3>
                  <p className="dx-addr">{p.address ?? ""}</p>
                </div>
                <div className="dx-ring" style={{ background: `conic-gradient(#0E7C66 ${p.occupancyPct * 3.6}deg, #E8E2D2 0deg)` }}>
                  <span>{p.occupancyPct}%</span>
                </div>
              </div>
              <div className="dx-prop-stats">
                <div><b>{p.occupied}/{p.units}</b><span>occupied</span></div>
                <div><b>{kes(p.rentRollKes)}</b><span>rent roll/mo</span></div>
                <div><b className={p.openMaintenance > 0 ? "warn" : ""}>{p.openMaintenance}</b><span>open repairs</span></div>
              </div>
              <div className="dx-dirs">
                {p.directors.map((d) => (
                  <span key={d} className={`dx-chip ${d === me ? "me" : ""}`}>{d === me ? `${d} (you)` : d}</span>
                ))}
                {p.directors.length > 1 && <span className="dx-codirect">co-directed</span>}
              </div>
            </div>
          ))}
          {portfolio.length === 0 && <p className="dx-empty">No properties assigned to you yet — an Admin assigns directorships from the Properties page.</p>}
        </div>
      </section>

      {/* ── Decisions ── */}
      <div className="dx-cols">
        <section className="dx-card">
          <h2 className="dx-h2">Approvals inbox <span className="dx-h2-note">write-offs · you are the second pair of eyes</span></h2>
          {writeOffs.length === 0 && <p className="dx-empty">Nothing pending.</p>}
          {writeOffs.map((w) => (
            <div key={w.id} className="dx-row">
              <div className="dx-row-main">
                <b>{w.tenant}</b> <span className="dx-dim">{w.unit}</span>
                <p className="dx-reason">{w.reason}</p>
              </div>
              <span className="dx-amt">{kes(w.amount)}</span>
              <span className="dx-actions">
                <button className="dx-btn" disabled={busy !== null} onClick={() => run("a" + w.id, () => api.approveWriteOff(w.id))}>Approve</button>
                <button className="dx-ghost" disabled={busy !== null} onClick={() => run("r" + w.id, () => api.rejectWriteOff(w.id))}>Reject</button>
              </span>
            </div>
          ))}
        </section>

        <section className="dx-card">
          <h2 className="dx-h2">Escalation ladder <span className="dx-h2-note">L5 evictions need your sign-off</span></h2>
          {escalations.length === 0 && <p className="dx-empty">Ladder is clear.</p>}
          {escalations.map((e) => (
            <div key={e.id} className="dx-row">
              <span className={`dx-lvl ${e.level >= 4 ? "hot" : ""}`}>L{e.level}</span>
              <div className="dx-row-main">
                <b>{e.tenantName}</b>
                <p className="dx-reason">{e.stage} · {e.daysOverdue}d overdue</p>
              </div>
              <span className="dx-amt neg">{kes(e.balanceKes)}</span>
              <span className="dx-actions">
                {e.level >= 5 && (
                  <button className="dx-btn dx-btn--danger" disabled={busy !== null}
                    onClick={async () => {
                      const ok = await dlg.confirm({
                        title: `Approve eviction proceedings?`,
                        body: "This is the point of no return in the escalation ladder. Your name goes on it.",
                        lines: [
                          { label: "Tenant", value: e.tenantName },
                          { label: "Stage", value: `L${e.level} · ${e.stage}` },
                          { label: "Days overdue", value: `${e.daysOverdue}` },
                          { label: "Balance", value: kes(e.balanceKes), strong: true, tone: "neg" },
                        ],
                        confirmLabel: "Approve eviction", tone: "danger",
                      });
                      if (ok) run("ev" + e.id, () => api.approveEviction(e.tenantRecordId));
                    }}>
                    Approve eviction
                  </button>
                )}
              </span>
            </div>
          ))}
        </section>
      </div>

      {/* ── Pulse ── */}
      <div className="dx-cols">
        <section className="dx-card">
          <h2 className="dx-h2">Collections trend</h2>
          <div className="dx-bars">
            {revenue.map((m) => {
              const max = Math.max(...revenue.map((x) => x.collectedKes), 1);
              return (
                <div key={m.label} className="dx-bar-col">
                  <div className="dx-bar" title={kes(m.collectedKes)} style={{ height: `${Math.max(4, (m.collectedKes / max) * 100)}%` }} />
                  <span>{m.label}</span>
                </div>
              );
            })}
          </div>
        </section>
        <section className="dx-card">
          <h2 className="dx-h2">Top defaulters</h2>
          {defaulters.length === 0 && <p className="dx-empty">No arrears. 🌿</p>}
          {defaulters.slice(0, 5).map((d, i) => (
            <div key={i} className="dx-row dx-row--slim">
              <div className="dx-row-main"><b>{d.tenantName}</b> <span className="dx-dim">{d.unitNumber}</span></div>
              <span className="dx-amt neg">{kes(d.arrearsKes)}</span>
            </div>
          ))}
        </section>
      </div>

      {toast && <div className="dx-toast">{toast}</div>}

      <style dangerouslySetInnerHTML={{ __html: `@import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&display=swap');
        /* money is the subject here too — lining figures so columns align */
.dx, .dx * { font-variant-numeric:tabular-nums; }
.dx { min-height:100vh; background:#F6F3EB; font-family:'Inter',system-ui,sans-serif; color:#1B2420; padding:34px clamp(18px,4vw,58px) 70px; }
        .dx-date { font-size:11.5px; letter-spacing:.12em; text-transform:uppercase; color:#8C9288; margin:0 0 8px; font-weight:600; }
        .dx-head h1 { font-family:'Space Grotesk','Inter',sans-serif; font-size:30px; font-weight:600; letter-spacing:-.02em; margin:0 0 8px; color:#141C18; }
        .dx-sub { color:#5C665E; font-size:14px; margin:0 0 22px; }
        .dx-sub b { color:#0E7C66; }
        .dx-urgent { color:#A63A28; font-weight:700; }
        .dx-band { display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:0; background:#141C18; border-radius:16px; overflow:hidden; margin-bottom:30px; }
        .dx-band > div { padding:18px 22px; border-right:1px solid #2A342E; }
        .dx-band > div:last-child { border-right:none; }
        .dx-band span { display:block; font-size:10.5px; color:#8FA096; text-transform:uppercase; letter-spacing:.09em; margin-bottom:7px; }
        .dx-band b { font-size:20px; color:#F3EFE2; font-variant-numeric:tabular-nums; font-weight:700; }
        .dx-band b.neg { color:#F0A090; }
        .dx-h2 { font-size:15.5px; font-weight:800; margin:0 0 14px; color:#1B2420; }
        .dx-h2-note { font-weight:500; font-size:12px; color:#93998F; }
        .dx-props { display:grid; grid-template-columns:repeat(auto-fill,minmax(300px,1fr)); gap:16px; margin-bottom:30px; }
        .dx-prop { background:#FFFEFA; border:1px solid #E7E1D0; border-radius:18px; padding:20px; box-shadow:0 3px 14px rgba(27,36,32,.05); }
        .dx-prop-top { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; }
        .dx-prop h3 { font-family:'Space Grotesk','Inter',sans-serif; font-size:18px; margin:0 0 3px; }
        .dx-addr { color:#8C9288; font-size:12px; margin:0; }
        .dx-ring { width:56px; height:56px; border-radius:99px; display:grid; place-items:center; flex:none; }
        .dx-ring span { width:42px; height:42px; background:#FFFEFA; border-radius:99px; display:grid; place-items:center; font-size:12px; font-weight:800; color:#0E7C66; }
        .dx-prop-stats { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; margin:16px 0 14px; padding:12px 0; border-top:1px solid #F0EBDD; border-bottom:1px solid #F0EBDD; }
        .dx-prop-stats b { display:block; font-size:14.5px; font-variant-numeric:tabular-nums; }
        .dx-prop-stats b.warn { color:#B4741E; }
        .dx-prop-stats span { font-size:10.5px; color:#93998F; text-transform:uppercase; letter-spacing:.06em; }
        .dx-dirs { display:flex; flex-wrap:wrap; gap:7px; align-items:center; }
        .dx-chip { background:#EAF3EF; color:#0B5C4A; border-radius:999px; padding:4px 12px; font-size:11.5px; font-weight:700; }
        .dx-chip.me { background:#0E7C66; color:#fff; }
        .dx-codirect { font-size:10.5px; color:#B4741E; font-weight:700; text-transform:uppercase; letter-spacing:.07em; }
        .dx-cols { display:grid; grid-template-columns:1fr 1fr; gap:16px; margin-bottom:16px; }
        .dx-card { background:#FFFEFA; border:1px solid #E7E1D0; border-radius:18px; padding:20px 22px; }
        .dx-row { display:flex; gap:14px; align-items:center; padding:12px 2px; border-bottom:1px solid #F2EDDF; }
        .dx-row--slim { padding:9px 2px; }
        .dx-row-main { flex:1; min-width:0; font-size:13.5px; }
        .dx-dim { color:#93998F; font-size:12px; margin-left:6px; }
        .dx-reason { color:#79816F; font-size:12px; margin:3px 0 0; }
        .dx-amt { font-variant-numeric:tabular-nums; font-weight:800; font-size:13.5px; white-space:nowrap; }
        .dx-amt.neg { color:#A63A28; }
        .dx-lvl { background:#F3E9D3; color:#8A6A1E; border-radius:8px; padding:5px 9px; font-size:11.5px; font-weight:800; flex:none; }
        .dx-lvl.hot { background:#F6DDD7; color:#A63A28; }
        .dx-actions { display:flex; gap:8px; flex:none; }
        .dx-btn { background:#0E7C66; color:#fff; border:none; border-radius:9px; padding:8px 14px; font-size:12.5px; font-weight:700; cursor:pointer; font-family:inherit; }
        .dx-btn--danger { background:#A63A28; }
        .dx-btn:disabled { opacity:.55; }
        .dx-ghost { background:none; border:1px solid #D8D2C0; color:#5C665E; border-radius:9px; padding:8px 14px; font-size:12.5px; cursor:pointer; font-family:inherit; }
        .dx-bars { display:flex; align-items:flex-end; gap:9px; height:130px; padding:6px 2px 0; }
        .dx-bar-col { flex:1; display:flex; flex-direction:column; align-items:center; gap:6px; height:100%; justify-content:flex-end; }
        .dx-bar { width:100%; border-radius:7px 7px 0 0; background:linear-gradient(180deg,#129077,#0E7C66); }
        .dx-bar-col span { font-size:10px; color:#93998F; }
        .dx-empty { color:#9AA096; font-size:13px; }
        .dx-err { background:#F6DDD7; color:#A63A28; border-radius:12px; padding:12px 15px; font-size:13px; margin-bottom:16px; }
        
/* ── premium layer ── */
::selection { background: rgba(14,124,102,.22); }
.dx { background: radial-gradient(860px 460px at 10% -8%, rgba(14,124,102,.07), transparent 60%),
                  radial-gradient(700px 420px at 104% 2%, rgba(180,116,30,.06), transparent 55%), #F6F3EB; }
.dx-card, .dx-prop { transition: box-shadow .22s ease, transform .22s ease; }
.dx-card:hover { box-shadow: 0 10px 30px rgba(27,36,32,.08); }
.dx-prop:hover { transform: translateY(-2px); box-shadow: 0 14px 34px rgba(27,36,32,.1); }
.dx-row { transition: background .15s; } .dx-row:hover { background: rgba(14,124,102,.035); }
.dx-btn { transition: transform .12s, filter .15s, box-shadow .18s; box-shadow: 0 1px 2px rgba(14,124,102,.28); }
.dx-btn:hover:not(:disabled) { filter:brightness(1.06); transform:translateY(-1px); box-shadow: 0 5px 16px rgba(14,124,102,.3); }
.dx-btn:active:not(:disabled) { transform:translateY(0); }
.dx-btn:focus-visible, .dx-ghost:focus-visible { outline:none; box-shadow: 0 0 0 3px rgba(14,124,102,.28); }
.dx-ghost { transition: border-color .15s, color .15s; }
.dx-ghost:hover:not(:disabled) { border-color:#B9B2A0; color:#1B2420; }
.dx-toast { position:fixed; bottom:26px; left:50%; transform:translateX(-50%); background:#141C18; color:#F3EFE2; padding:12px 20px; border-radius:12px; font-size:13px; box-shadow:0 16px 44px rgba(20,28,24,.35); }
        @media (max-width:860px){ .dx-cols{grid-template-columns:1fr} }

        /* ── interaction layer ──────────────────────────────────────────
           Entrance choreography, keyboard focus and press feedback, so this
           persona feels as considered as the staff and tenant surfaces. */
        @keyframes dx-in { from { opacity:0; transform:translateY(9px); } to { opacity:1; transform:none; } }
        .dx-card, .dx-row { animation:dx-in .42s cubic-bezier(.2,.7,.2,1) both; }
        .dx-card:nth-child(2) { animation-delay:.05s; }
        .dx-card:nth-child(3) { animation-delay:.1s; }
        .dx-card:nth-child(4) { animation-delay:.15s; }
        .dx-row:nth-child(2) { animation-delay:.03s; }
        .dx-row:nth-child(3) { animation-delay:.06s; }
        .dx-row:nth-child(4) { animation-delay:.09s; }
        .dx-row:nth-child(5) { animation-delay:.12s; }

        /* press feedback — a control should answer the finger */
        .dx-btn, .dx-ghost { transition:transform .12s, box-shadow .18s, filter .16s, border-color .15s, color .15s; }
        .dx-btn:hover:not(:disabled) { filter:brightness(1.05); transform:translateY(-1px); }
        .dx-btn:active:not(:disabled) { transform:translateY(0) scale(.985); }
        .dx-btn:disabled { opacity:.5; cursor:not-allowed; }

        /* keyboard users need to see where they are */
        .dx a:focus-visible, .dx button:focus-visible,
        .dx input:focus-visible, .dx select:focus-visible {
          outline:2px solid #4A5794; outline-offset:2px; border-radius:8px; }

        /* toast arrival */
        @keyframes dx-toast-in { from { opacity:0; transform:translateY(10px); } to { opacity:1; transform:none; } }
        .dx-toast { animation:dx-toast-in .3s cubic-bezier(.2,.7,.2,1); }

        /* Motion is decoration here; anyone who asks for less gets none. */
        @media (prefers-reduced-motion:reduce) {
          .dx *, .dx *::before, .dx *::after {
            animation:none !important; transition:none !important; }
          .dx-card, .dx-row { opacity:1; transform:none; }
        }
      ` }} />
    </div>
  );
}
