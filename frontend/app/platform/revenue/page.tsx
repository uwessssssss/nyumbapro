"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { platformStyles, kesP } from "@/lib/platformTheme";

/** The business, in one page: what's recurring, what's about to convert,
 *  and what's leaking. */
export default function PlatformRevenuePage() {
  const [r, setR] = useState<Awaited<ReturnType<typeof api.platformRevenue>> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api.platformRevenue().then(setR).catch((e) => setErr((e as Error).message)); }, []);

  const maxMrr = Math.max(...(r?.byPlan.map((p) => p.mrrKes) ?? [1]), 1);

  return (
    <div className="pf">
      <style dangerouslySetInnerHTML={{ __html: platformStyles }} />
      <header className="pf-head">
        <div>
          <p className="pf-eyebrow">Business</p>
          <h1 className="pf-h1">Revenue</h1>
          <p className="pf-sub">Recurring revenue is the only number that compounds. Everything else is noise.</p>
        </div>
      </header>

      {err && <div className="pf-card pf-error">{err}</div>}

      {r && (
        <>
          <div className="pf-kpis">
            <div className="pf-kpi pf-kpi--money"><span>MRR</span><b>{kesP(r.mrrKes)}</b></div>
            <div className="pf-kpi"><span>ARR (run rate)</span><b>{kesP(r.arrKes)}</b></div>
            <div className="pf-kpi"><span>Trials converting soon</span><b>{r.trialsEnding.length}</b></div>
            <div className="pf-kpi"><span>Needs chasing</span><b>{r.attention.length + r.suspended.length}</b></div>
          </div>

          <div className="pf-card">
            <h2>Where the money comes from</h2>
            {r.byPlan.map((p) => (
              <div key={p.plan} style={{ marginBottom: 15 }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6, fontSize: 12.5 }}>
                  <span style={{ fontWeight: 600 }}>{p.plan} <span className="pf-mini-dim">· {kesP(p.priceKes)}/mo · {p.activeCompanies} active</span></span>
                  <span className="num pf-money">{kesP(p.mrrKes)}</span>
                </div>
                <div className="pf-bar"><i style={{ width: `${(p.mrrKes / maxMrr) * 100}%` }} /></div>
              </div>
            ))}
            {r.byPlan.length === 0 && <p className="pf-none">No plans yet.</p>}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 18 }}>
            <div className="pf-card">
              <h2>Trials ending within 7 days</h2>
              {r.trialsEnding.length === 0 && <p className="pf-none">None right now.</p>}
              {r.trialsEnding.map((t) => (
                <div key={t.company} className="pf-mini">
                  <span className="pf-mini-name">{t.company}</span>
                  <span className="pf-mini-dim">{t.endsAt ? new Date(t.endsAt).toLocaleDateString("en-KE", { day: "numeric", month: "short" }) : "—"}</span>
                  <span className="pf-pill">{t.plan}</span>
                </div>
              ))}
              <p className="pf-note">These are your conversion calls. Ring them before the trial lapses, not after.</p>
            </div>

            <div className="pf-card">
              <h2>Leaks</h2>
              {r.attention.length === 0 && r.suspended.length === 0 && <p className="pf-none">Nothing past due or suspended. 🌿</p>}
              {r.attention.map((a) => (
                <div key={a.company} className="pf-mini">
                  <span className="pf-mini-name">{a.company}</span>
                  <span className="pf-mini-dim">{a.plan}</span>
                  <span className="pf-pill pf-danger">{a.status}</span>
                </div>
              ))}
              {r.suspended.map((s) => (
                <div key={s.company} className="pf-mini">
                  <span className="pf-mini-name">{s.company}</span>
                  <span className="pf-mini-dim">suspended</span>
                  <span className="pf-pill pf-danger">Off</span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
