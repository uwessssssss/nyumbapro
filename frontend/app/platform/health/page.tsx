"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { platformStyles } from "@/lib/platformTheme";

/** Is the machine well — and has each company actually finished setting up?
 *  (That readiness table answers most support tickets before they're filed.) */
export default function PlatformHealthPage() {
  const [h, setH] = useState<Awaited<ReturnType<typeof api.platformHealth>> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api.platformHealth().then(setH).catch((e) => setErr((e as Error).message)); }, []);

  const Yes = ({ on }: { on: boolean }) => <span className={on ? "pf-ok" : "pf-no"}>{on ? "✓ set" : "— not set"}</span>;

  return (
    <div className="pf">
      <style dangerouslySetInnerHTML={{ __html: platformStyles }} />
      <header className="pf-head">
        <div>
          <p className="pf-eyebrow">Operate</p>
          <h1 className="pf-h1">System health</h1>
          <p className="pf-sub">Data volumes, environment, and whether each company has finished wiring their integrations.</p>
        </div>
      </header>

      {err && <div className="pf-card pf-error">{err}</div>}

      {h && (
        <>
          <div className="pf-card">
            <h2>Environment</h2>
            <div className="pf-mini"><span className="pf-mini-name">Mode</span><span className="pf-mini-dim">{h.environment}</span><span /></div>
            <div className="pf-mini"><span className="pf-mini-name">Database</span><span className="pf-mini-dim">{h.database}</span><span /></div>
            <div className="pf-mini"><span className="pf-mini-name">Server time (UTC)</span><span className="pf-mini-dim">{new Date(h.serverTimeUtc).toLocaleString("en-KE")}</span><span /></div>
          </div>

          <div className="pf-card">
            <h2>Data volumes</h2>
            <div className="pf-kpis">
              {Object.entries(h.volumes).map(([k, v]) => (
                <div key={k} className="pf-kpi">
                  <span>{k.replace(/([A-Z])/g, " $1")}</span><b>{v.toLocaleString("en-KE")}</b>
                </div>
              ))}
            </div>
          </div>

          <div className="pf-card">
            <h2>Company setup readiness</h2>
            <div className="pf-thead" style={{ gridTemplateColumns: "1.4fr 1fr 1fr 1fr 1fr" }}>
              <span>Company</span><span>M-Pesa paybill</span><span>WhatsApp</span><span>eTIMS / VAT</span><span>Billing day</span>
            </div>
            {h.readiness.map((c) => (
              <div key={c.company} className="pf-row" style={{ gridTemplateColumns: "1.4fr 1fr 1fr 1fr 1fr" }}>
                <span className="pf-co">{c.company}</span>
                <span><Yes on={c.mpesa} /></span>
                <span><Yes on={c.whatsApp} /></span>
                <span><Yes on={c.etims} /></span>
                <span className="num pf-mini-dim">{c.billingDay > 0 ? `day ${c.billingDay}` : "—"}</span>
              </div>
            ))}
            {h.readiness.length === 0 && <p className="pf-none">No companies yet.</p>}
            <p className="pf-note">A company with no paybill can&apos;t auto-match M-Pesa payments — that&apos;s usually the first support ticket.</p>
          </div>
        </>
      )}
    </div>
  );
}
