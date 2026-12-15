"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { platformStyles } from "@/lib/platformTheme";

/** The people who run NyumbaPro with you. Platform admins see every company —
 *  add them sparingly. */
export default function PlatformTeamPage() {
  const [rows, setRows] = useState<{ id: string; fullName: string; email: string; status: string; lastLoginAt: string | null }[]>([]);
  const [f, setF] = useState({ fullName: "", email: "" });
  const { toast, flash } = useToast();
  const [err, setErr] = useState<string | null>(null);

  async function load() {
    try { setRows((await api.platformTeam()).items); } catch (e) { setErr((e as Error).message); }
  }
  useEffect(() => { load(); }, []);

  return (
    <div className="pf">
      <style dangerouslySetInnerHTML={{ __html: platformStyles }} />
      <header className="pf-head">
        <div>
          <p className="pf-eyebrow">Operate</p>
          <h1 className="pf-h1">Platform team</h1>
          <p className="pf-sub">Everyone here has your powers: provisioning, pricing, suspension, and cross-company visibility. Keep this list short.</p>
        </div>
      </header>

      {err && <div className="pf-card pf-error">{err}</div>}

      <div className="pf-card">
        <h2>Administrators</h2>
        <div className="pf-thead" style={{ gridTemplateColumns: "1.2fr 1.6fr 1fr 1fr .8fr" }}>
          <span>Name</span><span>Email</span><span>Status</span><span>Last login</span><span />
        </div>
        {rows.map((u) => (
          <div key={u.id} className={`pf-row ${u.status !== "Active" ? "is-off" : ""}`} style={{ gridTemplateColumns: "1.2fr 1.6fr 1fr 1fr .8fr" }}>
            <span className="pf-co">{u.fullName}</span>
            <span className="pf-mail">{u.email}</span>
            <span><i className={`pf-dot ${u.status === "Active" ? "on" : "off"}`} />{u.status}</span>
            <span className="pf-mini-dim num">{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleDateString("en-KE", { day: "numeric", month: "short" }) : "never"}</span>
            <span className="r">
              <button className="pf-ghost" onClick={async () => {
                try { const r = await api.toggleTeamMember(u.id) as { message: string }; flash(r.message); await load(); }
                catch (e) { flash((e as Error).message); }
              }}>{u.status === "Active" ? "Suspend" : "Restore"}</button>
            </span>
          </div>
        ))}
      </div>

      <div className="pf-card">
        <h2>Add an administrator</h2>
        <div className="pf-form" style={{ gridTemplateColumns: "1.2fr 1.6fr auto" }}>
          <div><label>Full name</label><input value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} placeholder="Amina Yusuf" /></div>
          <div><label>Email</label><input value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="amina@nyumbapro.app" /></div>
          <button disabled={!f.fullName || !f.email} onClick={async () => {
            try {
              const r = await api.addTeamMember(f) as { message: string };
              flash(r.message, true); setF({ fullName: "", email: "" }); await load();
            } catch (e) { flash((e as Error).message); }
          }}>+ Add</button>
        </div>
        <p className="pf-note">A temp password is generated and shown once. You can&apos;t suspend yourself, and the last active admin can&apos;t be suspended.</p>
      </div>

      {toast && <div className="pf-toast">{toast}</div>}
    </div>
  );
}
