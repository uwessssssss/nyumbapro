"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { platformStyles, kesP } from "@/lib/platformTheme";
import Link from "next/link";

/** The owner's command centre: is the business growing, and does anything need me? */
export default function PlatformOverviewPage() {
  const [m, setM] = useState<{ companies: number; activeSubscriptions: number; totalUnits: number; mrrKes: number } | null>(null);
  const [rev, setRev] = useState<Awaited<ReturnType<typeof api.platformRevenue>> | null>(null);
  const [audit, setAudit] = useState<{ id: string; actor: string; action: string; detail: string | null; createdAt: string }[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [me, setMe] = useState("");

  useEffect(() => {
    Promise.all([api.platformMetrics(), api.platformRevenue(), api.platformAudit()])
      .then(([a, b, c]) => { setM(a); setRev(b); setAudit(c.items.slice(0, 6)); })
      .catch((e) => setErr((e as Error).message));
    fetch("/api/auth/me").then((r) => (r.ok ? r.json() : null)).then((u) => setMe(u?.fullName?.split(" ")[0] ?? "")).catch(() => {});
  }, []);

  const needs = (rev?.trialsEnding.length ?? 0) + (rev?.attention.length ?? 0) + (rev?.suspended.length ?? 0);
  const today = new Date().toLocaleDateString("en-KE", { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="pf">
      <style dangerouslySetInnerHTML={{ __html: platformStyles }} />

      <header className="pf-head">
        <div>
          <p className="pf-eyebrow">{today}</p>
          <h1 className="pf-h1">{me ? `Karibu, ${me}.` : "Platform overview"}</h1>
          <p className="pf-sub">
            {needs > 0
              ? `${needs} thing${needs > 1 ? "s" : ""} want your attention below.`
              : "Everything is steady — no trials lapsing, nothing past due."}
          </p>
        </div>
      </header>

      {err && <div className="pf-card pf-error">Couldn&apos;t load: {err}. Is the backend rebuilt and running?</div>}

      {m && rev && (
        <div className="pf-kpis">
          <div className="pf-kpi pf-kpi--money"><span>Monthly recurring revenue</span><b>{kesP(m.mrrKes)}</b></div>
          <div className="pf-kpi"><span>Annual run rate</span><b>{kesP(rev.arrKes)}</b></div>
          <div className="pf-kpi"><span>Companies</span><b>{m.companies}</b></div>
          <div className="pf-kpi"><span>Units under management</span><b>{m.totalUnits}</b></div>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "1.15fr 1fr", gap: 18 }}>
        <div className="pf-card">
          <h2>Revenue by plan</h2>
          {!rev && <p className="pf-none">Loading…</p>}
          {rev?.byPlan.map((p) => {
            const max = Math.max(...rev.byPlan.map((x) => x.mrrKes), 1);
            return (
              <div key={p.plan} style={{ marginBottom: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6, fontSize: 12.5 }}>
                  <span style={{ fontWeight: 600 }}>{p.plan} <span className="pf-mini-dim">· {kesP(p.priceKes)}/mo</span></span>
                  <span className="num pf-money">{kesP(p.mrrKes)}</span>
                </div>
                <div className="pf-bar"><i style={{ width: `${(p.mrrKes / max) * 100}%` }} /></div>
                <p className="pf-mini-dim" style={{ fontSize: 11, margin: "5px 0 0" }}>{p.activeCompanies} active of {p.companies} on this plan</p>
              </div>
            );
          })}
          {rev?.byPlan.length === 0 && <p className="pf-none">No plans yet — create one under Plans &amp; pricing.</p>}
        </div>

        <div className="pf-card">
          <h2>Needs attention</h2>
          {rev && needs === 0 && <p className="pf-none">Nothing pending. The machine is quiet. 🌿</p>}
          {rev?.trialsEnding.map((t) => (
            <div key={"t" + t.company} className="pf-mini">
              <span className="pf-mini-name">{t.company}</span>
              <span className="pf-mini-dim">trial ends {t.endsAt ? new Date(t.endsAt).toLocaleDateString("en-KE", { day: "numeric", month: "short" }) : "soon"}</span>
              <span className="pf-pill">{t.plan}</span>
            </div>
          ))}
          {rev?.attention.map((a) => (
            <div key={"a" + a.company} className="pf-mini">
              <span className="pf-mini-name">{a.company}</span>
              <span className="pf-mini-dim">subscription {a.status}</span>
              <span className="pf-pill pf-danger">{a.status}</span>
            </div>
          ))}
          {rev?.suspended.map((sx) => (
            <div key={"s" + sx.company} className="pf-mini">
              <span className="pf-mini-name">{sx.company}</span>
              <span className="pf-mini-dim">suspended by you</span>
              <span className="pf-pill pf-danger">Off</span>
            </div>
          ))}
        </div>
      </div>

      <div className="pf-card" style={{ marginTop: 18 }}>
        <h2>Recent platform activity</h2>
        {audit.length === 0 && <p className="pf-none">Nothing yet — provisioning and plan moves land here.</p>}
        {audit.map((a) => (
          <div key={a.id} className="pf-mini">
            <span className="pf-mini-name">{a.action.replace("Platform.", "")}</span>
            <span className="pf-mini-dim">{a.detail ?? "—"}</span>
            <span className="pf-mini-dim">{new Date(a.createdAt).toLocaleString("en-KE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
          </div>
        ))}
        <p style={{ marginTop: 12 }}><Link href="/platform/activity" className="pf-link">See the full trail →</Link></p>
      </div>
    </div>
  );
}
