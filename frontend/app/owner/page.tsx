"use client";

import { useEffect, useRef, useState } from "react";
import { api, type OwnerMe, type OwnerStatementRow } from "@/lib/api";

/* Count-up for the payout figure. */
function useCountUp(target: number, run: boolean, ms = 950) {
  const [v, setV] = useState(0);
  const started = useRef(false);
  useEffect(() => {
    if (!run || started.current) return;
    started.current = true;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { setV(target); return; }
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / ms);
      setV(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, [run, target, ms]);
  return v;
}

export default function OwnerPortal() {
  const [me, setMe] = useState<OwnerMe | null>(null);
  const [maint, setMaint] = useState<Awaited<ReturnType<typeof api.ownerMaintenance>> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    api.ownerMe()
      .then((d) => { setMe(d); requestAnimationFrame(() => setReady(true)); })
      .catch((e) => setErr((e as Error).message));
    api.ownerMaintenance().then(setMaint).catch(() => setMaint(null));
  }, []);

  const net = useCountUp(me?.netPayoutKes ?? 0, ready);

  if (err) return <div className="ow"><style dangerouslySetInnerHTML={{ __html: styles }} /><div className="ow-error">Couldn’t load your portfolio: {err}</div></div>;
  if (!me) return <div className="ow"><style dangerouslySetInnerHTML={{ __html: styles }} /><div className="ow-load">Preparing your statement…</div></div>;

  const gross = me.grossCollectedKes || 1;
  const feePct = (me.managementFeeKes / gross) * 100;
  const waterPct = (me.waterPassThroughKes / gross) * 100;
  const netPct = Math.max(0, 100 - feePct - waterPct);
  const occPct = me.occupancy.total > 0 ? (me.occupancy.occupied / me.occupancy.total) * 100 : 0;

  return (
    <div className="ow">
      <style dangerouslySetInnerHTML={{ __html: styles }} />

      {/* ── SIGNATURE HERO — the landlord's statement ── */}
      <section className={`ow-hero ${ready ? "is-in" : ""}`}>
        <div className="ow-hero-glow" />
        <div className="ow-hero-top">
          <div>
            <p className="ow-eyebrow">Owner statement · {me.month}</p>
            <p className="ow-name">{me.name}</p>
          </div>
          <div className="ow-occ">
            <span className="ow-occ-num">{me.occupancy.occupied}<em>/{me.occupancy.total}</em></span>
            <span className="ow-occ-lbl">units occupied</span>
            <div className="ow-occ-bar"><div style={{ width: ready ? `${occPct}%` : 0 }} /></div>
          </div>
        </div>

        <div className="ow-payout">
          <span className="ow-payout-lbl">Lands in your account this month</span>
          <h1 className="ow-payout-num">{money(net)}</h1>
          {me.netPayoutHome !== null && (
            <p className="ow-payout-home">≈ {me.homeCurrency === "GBP" ? "£" : me.homeCurrency + " "}{me.netPayoutHome.toLocaleString("en-GB")} <em>at an indicative {me.indicativeKesPerHome} KES/{me.homeCurrency}</em></p>
          )}
        </div>

        {/* payout waterfall — gross → fee → net */}
        <div className="ow-flow">
          <div className="ow-flow-bar">
            <div className="ow-flow-net" style={{ width: ready ? `${netPct}%` : 0 }} />
            <div className="ow-flow-water" style={{ width: ready ? `${waterPct}%` : 0 }} />
            <div className="ow-flow-fee" style={{ width: ready ? `${feePct}%` : 0 }} />
          </div>
          <div className="ow-flow-key">
            <span><i className="f-net" />Your payout {money(me.netPayoutKes)}</span>
            <span className="ow-fee-key"><i className="f-fee" />Service charge retained {money(me.managementFeeKes)}</span>
            {me.waterPassThroughKes > 0 && (
              <span className="ow-water-key"><i className="f-water" />Water (passed to utility) {money(me.waterPassThroughKes)}</span>
            )}
            <span className="ow-flow-gross">Gross collected {money(me.grossCollectedKes)}</span>
          </div>
        </div>
      </section>

      {/* portfolio */}
      <div className="ow-grid">
        <section className={`ow-card ${ready ? "is-in" : ""}`} style={{ transitionDelay: "90ms" }}>
          <div className="ow-card-head">
            <h2>Your portfolio</h2>
            <span className="ow-sub">rent roll {money(me.rentRollKes)}/mo</span>
          </div>
          {me.units.map((u, i) => (
            <div key={u.id} className="ow-unit" style={rowDelay(i)}>
              <span className={`ow-dot ${u.occupied ? "is-occ" : "is-vac"}`} />
              <div className="ow-unit-main">
                <span className="ow-unit-no">{u.unitNumber}</span>
                <span className="ow-unit-prop">{u.property}</span>
              </div>
              <div className="ow-unit-who">
                {u.occupied
                  ? <span className="ow-tenant">{u.tenantName}</span>
                  : <span className="ow-vacant">Vacant</span>}
              </div>
              <span className="ow-unit-rent ow-num">{money(u.rentKes)}<em>/mo</em></span>
            </div>
          ))}
          {me.vacancyLossKes > 0 && (
            <div className="ow-vacloss">
              Vacancy is costing you <b>{money(me.vacancyLossKes)}</b> a month. Ask your agent about listing it.
            </div>
          )}
        </section>

        <section className={`ow-card ${ready ? "is-in" : ""}`} style={{ transitionDelay: "160ms" }}>
          <div className="ow-card-head">
            <h2>Statement</h2>
            <button className="ow-ghost" onClick={() => exportStatement(me.statement)}>Export CSV</button>
          </div>
          {me.statement.length === 0 && <p className="ow-empty">No payments on your units yet.</p>}
          {me.statement.map((s, i) => (
            <div key={s.id} className={`ow-srow ${s.isReversed ? "is-rev" : ""}`} style={rowDelay(i)}>
              <div className="ow-srow-main">
                <span className="ow-srow-amt ow-num">{money(s.amount)}</span>
                <span className="ow-srow-meta">{s.unitNumber} · {s.tenantName} · {s.channel}</span>
              </div>
              <div className="ow-srow-right">
                <span className="ow-srow-when">{fmtDate(s.paidAt)}</span>
                {s.isReversed && <span className="ow-rev">Reversed</span>}
              </div>
            </div>
          ))}
        </section>

        {/* repairs on your units — what's open and what recently cost you */}
        {maint && (maint.open.length > 0 || maint.recent.length > 0) && (
          <section className={`ow-card ${ready ? "is-in" : ""}`} style={{ transitionDelay: "220ms" }}>
            <div className="ow-card-head">
              <h2>Repairs on your units</h2>
              <span className="ow-sub">completed repairs reduce your payout</span>
            </div>

            {maint.open.length > 0 && (
              <>
                <p className="ow-maint-lbl">In progress</p>
                {maint.open.map((m, i) => (
                  <div key={`o${i}`} className="ow-maint-row">
                    <span className={`ow-maint-dot ${m.priority === "Emergency" || m.priority === "Urgent" ? "is-urgent" : "is-normal"}`} />
                    <div className="ow-maint-main">
                      <span className="ow-maint-title">{m.title}</span>
                      <span className="ow-maint-meta">{m.unitNumber} · {m.category}</span>
                    </div>
                    <span className="ow-maint-status">{m.status}</span>
                  </div>
                ))}
              </>
            )}

            {maint.recent.length > 0 && (
              <>
                <p className="ow-maint-lbl" style={{ marginTop: maint.open.length > 0 ? 16 : 0 }}>Recently completed</p>
                {maint.recent.map((m, i) => (
                  <div key={`r${i}`} className="ow-maint-row">
                    <span className="ow-maint-dot is-done" />
                    <div className="ow-maint-main">
                      <span className="ow-maint-title">{m.title}</span>
                      <span className="ow-maint-meta">{m.unitNumber} · {m.category}</span>
                    </div>
                    <span className="ow-maint-cost">{m.costKes > 0 ? money(m.costKes) : "—"}</span>
                  </div>
                ))}
              </>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

const money = (n: number) => "KES " + Math.round(n).toLocaleString("en-KE");
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-KE", { day: "numeric", month: "short" });
const rowDelay = (i: number): React.CSSProperties => ({ animationDelay: `${Math.min(i * 45, 380)}ms` });
function exportStatement(rows: OwnerStatementRow[]) {
  const head = "Unit,Tenant,Channel,Reference,Amount,Date,Reversed\n";
  const body = rows.map((r) => `"${r.unitNumber}","${r.tenantName}","${r.channel}","${r.reference}",${r.amount},"${new Date(r.paidAt).toISOString()}",${r.isReversed}`).join("\n");
  const blob = new Blob([head + body], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = "owner-statement.csv"; a.click();
  URL.revokeObjectURL(url);
}

const styles = `
@import url('https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600;700&display=swap');
.ow { --ink:#1B2032; --ink2:#5C6478; --paper:#F5F6FA; --card:#FFFFFF; --line:#E3E6EF; --indigo:#232B4A; --peri:#94A3E8; --peri2:#B8C3F2; --mist:#EDEFF7; --neg:#B0483C; --occ:#3E9B6E;
  font-family:'Inter',system-ui,sans-serif; color:var(--ink); max-width:760px; margin:0 auto; padding:10px 18px 46px; }
.ow-num { font-variant-numeric:tabular-nums; }
.ow-load,.ow-error { padding:26px; font-size:15px; color:var(--ink2); }
.ow-load { font-family:'Instrument Serif',Georgia,serif; font-size:19px; }
.ow-error { background:#FAEBE9; color:var(--neg); border-radius:16px; }

/* ── HERO ── */
.ow-hero { position:relative; border-radius:22px; padding:26px 28px 24px; overflow:hidden; margin-bottom:18px; color:#EDEFF7;
  background:linear-gradient(160deg,#232B4A 0%,#1C2340 55%,#171D36 100%);
  box-shadow:0 22px 48px -28px rgba(28,35,64,.65); opacity:0; transform:translateY(9px); transition:opacity .6s ease, transform .6s ease; }
.ow-hero.is-in { opacity:1; transform:none; }
.ow-hero-glow { position:absolute; inset:0; background:radial-gradient(100% 80% at 12% -20%, rgba(148,163,232,.22), transparent 55%); pointer-events:none; }
.ow-hero-top { display:flex; justify-content:space-between; align-items:flex-start; gap:18px; position:relative; }
.ow-eyebrow { font-size:11px; letter-spacing:.14em; text-transform:uppercase; color:var(--peri2); font-weight:600; margin:0 0 4px; }
.ow-name { margin:0; font-family:'Instrument Serif',Georgia,serif; font-size:25px; letter-spacing:.01em; }
.ow-occ { text-align:right; min-width:120px; }
.ow-occ-num { font-family:'Instrument Serif',Georgia,serif; font-size:26px; line-height:1; }
.ow-occ-num em { font-style:normal; font-size:16px; opacity:.55; }
.ow-occ-lbl { display:block; font-size:10.5px; letter-spacing:.06em; text-transform:uppercase; opacity:.6; margin:4px 0 7px; }
.ow-occ-bar { height:5px; border-radius:99px; background:rgba(237,239,247,.14); overflow:hidden; }
.ow-occ-bar div { height:100%; background:linear-gradient(90deg,#6E82D9,var(--peri2)); border-radius:99px; transition:width 1s cubic-bezier(.2,.7,.2,1) .25s; }
.ow-payout { position:relative; margin:24px 0 22px; }
.ow-payout-lbl { font-size:12.5px; color:rgba(237,239,247,.62); }
.ow-payout-num { font-family:'Instrument Serif',Georgia,serif; font-weight:400; font-size:clamp(38px,6vw,56px); line-height:1.02; letter-spacing:.005em; margin:7px 0 0; color:#F7F8FC; font-variant-numeric:tabular-nums; }
.ow-payout-home { margin:10px 0 0; font-size:15px; color:var(--peri2); }
.ow-payout-home em { font-style:normal; font-size:11.5px; color:rgba(237,239,247,.48); margin-left:6px; }
.ow-flow { position:relative; }
.ow-flow-bar { display:flex; height:7px; border-radius:99px; background:rgba(237,239,247,.12); overflow:hidden; }
.ow-flow-net { background:linear-gradient(90deg,#6E82D9,#94A3E8); transition:width 1s cubic-bezier(.2,.7,.2,1) .15s; }
.ow-flow-fee { background:rgba(237,239,247,.32); transition:width 1s cubic-bezier(.2,.7,.2,1) .3s; }
.ow-flow-key { display:flex; gap:16px; align-items:center; margin-top:10px; font-size:11.5px; color:rgba(237,239,247,.68); flex-wrap:wrap; }
.ow-flow-key i { display:inline-block; width:8px; height:8px; border-radius:2px; margin-right:6px; vertical-align:middle; }
.f-net { background:#94A3E8; } .f-fee { background:rgba(237,239,247,.4); }
.ow-flow-water { background:linear-gradient(90deg,#4F9AC5,#6FB3D6); transition:width 1s cubic-bezier(.2,.7,.2,1) .22s; }
.f-water { background:#6FB3D6; }
.ow-water-key { color:rgba(237,239,247,.6); }
.ow-fee-key { color:rgba(237,239,247,.55); }
.ow-flow-gross { margin-left:auto; color:rgba(237,239,247,.5); font-variant-numeric:tabular-nums; }

/* ── CARDS ── */
.ow-grid { display:grid; gap:16px; }
.ow-card { transition:box-shadow .22s ease, transform .22s ease;
  background:var(--card); border:1px solid var(--line); border-radius:20px; padding:20px 22px; opacity:0; transform:translateY(9px); transition:opacity .5s ease, transform .5s ease; }
.ow-card.is-in { opacity:1; transform:none; }
.ow-card-head { display:flex; justify-content:space-between; align-items:baseline; margin-bottom:14px; }
.ow-card-head h2 { font-family:'Instrument Serif',Georgia,serif; font-weight:400; font-size:20px; margin:0; }
.ow-sub { font-size:12px; color:var(--ink2); font-variant-numeric:tabular-nums; }
.ow-maint-lbl { font-size:11px; font-weight:700; letter-spacing:.04em; text-transform:uppercase; color:var(--ink2); margin:0 0 8px; }
.ow-maint-row { display:flex; align-items:center; gap:11px; padding:11px 0; border-bottom:1px solid var(--line); }
.ow-maint-row:last-child { border-bottom:none; }
.ow-maint-dot { width:8px; height:8px; border-radius:99px; flex-shrink:0; }
.ow-maint-dot.is-urgent { background:var(--neg); }
.ow-maint-dot.is-normal { background:var(--peri); }
.ow-maint-dot.is-done { background:var(--occ); }
.ow-maint-main { flex:1; display:flex; flex-direction:column; gap:2px; min-width:0; }
.ow-maint-title { font-size:13.5px; color:var(--ink); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.ow-maint-meta { font-size:11.5px; color:var(--ink2); }
.ow-maint-status { font-size:11.5px; font-weight:600; color:var(--peri); flex-shrink:0; }
.ow-maint-cost { font-size:13.5px; font-weight:700; color:var(--ink); font-variant-numeric:tabular-nums; flex-shrink:0; }
.ow-ghost { transition:border-color .15s, color .15s, box-shadow .18s;
  background:transparent; color:var(--ink2); border:1px solid var(--line); border-radius:8px; padding:6px 12px; font-size:12px; font-weight:600; font-family:inherit; cursor:pointer; transition:color .15s, border-color .15s; }

/* units */
.ow-unit { display:flex; align-items:center; gap:13px; padding:12px 6px; border-radius:12px; opacity:0; animation:owin .42s ease forwards; transition:background .15s; }
@keyframes owin { from{opacity:0; transform:translateY(4px)} to{opacity:1; transform:none} }
.ow-unit:hover { background:var(--paper); }
.ow-dot { width:9px; height:9px; border-radius:50%; flex:none; }
.ow-dot.is-occ { background:var(--occ); box-shadow:0 0 0 3px rgba(62,155,110,.16); }
.ow-dot.is-vac { background:var(--neg); box-shadow:0 0 0 3px rgba(176,72,60,.14); }
.ow-unit-main { flex:1; display:flex; flex-direction:column; gap:1px; }
.ow-unit-no { font-size:14.5px; font-weight:600; }
.ow-unit-prop { font-size:11.5px; color:var(--ink2); }
.ow-unit-who { flex:1; }
.ow-tenant { font-size:13px; color:var(--ink); }
.ow-vacant { font-size:11px; font-weight:700; color:var(--neg); background:#FAEBE9; padding:3px 9px; border-radius:99px; letter-spacing:.02em; }
.ow-unit-rent { font-size:14px; font-weight:600; }
.ow-unit-rent em { font-style:normal; font-size:11px; color:var(--ink2); font-weight:400; }
.ow-vacloss { margin-top:10px; padding:12px 14px; background:#FBF2F0; border:1px solid #F0DBD7; border-radius:12px; font-size:12.5px; color:#8E453B; line-height:1.45; }
.ow-vacloss b { font-variant-numeric:tabular-nums; }

/* statement */
.ow-srow { display:flex; justify-content:space-between; align-items:center; gap:14px; padding:11px 6px; border-radius:12px; opacity:0; animation:owin .42s ease forwards; transition:background .15s; }
.ow-srow:hover { background:var(--paper); }
.ow-srow.is-rev { opacity:.5; }
.ow-srow-main { display:flex; flex-direction:column; gap:2px; }
.ow-srow-amt { font-size:14.5px; font-weight:600; }
.ow-srow-meta { font-size:11.5px; color:var(--ink2); }
.ow-srow-right { text-align:right; display:flex; flex-direction:column; gap:3px; align-items:flex-end; }
.ow-srow-when { font-size:12px; color:var(--ink2); font-variant-numeric:tabular-nums; }
.ow-rev { font-size:10px; font-weight:700; color:var(--neg); background:#FAEBE9; padding:2px 8px; border-radius:99px; }
.ow-empty { font-size:13px; color:var(--ink2); text-align:center; padding:18px; }

:focus-visible { outline:2px solid var(--peri); outline-offset:2px; border-radius:6px; }
@media (prefers-reduced-motion: reduce){ .ow *,.ow *::before{animation:none !important; transition:none !important} .ow-hero,.ow-card{opacity:1;transform:none} }

/* ── premium layer ── */
body { background: radial-gradient(760px 440px at 50% -12%, rgba(148,163,232,.13), transparent 62%), #F3F4F9; }
::selection { background: rgba(148,163,232,.3); }
.ow-card:hover { box-shadow: 0 10px 30px rgba(27,32,50,.09); transform: translateY(-1px); }
.ow-ghost:hover { border-color: var(--peri); color: var(--indigo); box-shadow: 0 3px 12px rgba(35,43,74,.1); }
.ow-ghost:focus-visible { outline: none; box-shadow: 0 0 0 3px rgba(148,163,232,.35); }
@media (max-width:640px){ .ow-hero{padding:22px 20px} .ow-occ{min-width:96px} .ow-unit-who{display:none} }
`;
