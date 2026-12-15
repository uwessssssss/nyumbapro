"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { platformStyles } from "@/lib/platformTheme";

/** Your own trail: every provision, suspension, plan move and team change. */
export default function PlatformActivityPage() {
  const [rows, setRows] = useState<{ id: string; actor: string; action: string; detail: string | null; createdAt: string }[]>([]);
  const [q, setQ] = useState("");
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { api.platformAudit().then((d) => setRows(d.items)).catch((e) => setErr((e as Error).message)); }, []);
  const shown = rows.filter((r) => !q || (r.action + (r.detail ?? "") + r.actor).toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="pf">
      <style dangerouslySetInnerHTML={{ __html: platformStyles }} />
      <header className="pf-head">
        <div>
          <p className="pf-eyebrow">Platform</p>
          <h1 className="pf-h1">Activity</h1>
          <p className="pf-sub">Company-level audits stay inside each company. This is what <em>you</em> did.</p>
        </div>
      </header>

      {err && <div className="pf-card pf-error">{err}</div>}

      <div className="pf-card">
        <div className="pf-form" style={{ gridTemplateColumns: "1fr", marginBottom: 14 }}>
          <div><label>Search</label><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="provision · suspend · plan…" /></div>
        </div>
        {shown.length === 0 && <p className="pf-none">Nothing matches.</p>}
        {shown.map((r) => (
          <div key={r.id} className="pf-mini" style={{ gridTemplateColumns: "1fr 2fr 1fr" }}>
            <span className="pf-mini-name">{r.action.replace("Platform.", "")}</span>
            <span className="pf-mini-dim">{r.detail ?? "—"}</span>
            <span className="pf-mini-dim">{r.actor} · {new Date(r.createdAt).toLocaleString("en-KE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
