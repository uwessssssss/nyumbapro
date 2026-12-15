"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { staffStyles, rowDelay, kes } from "@/lib/staffTheme";

type Black = { id: string; fullName: string; phone: string; reason: string; createdAt: string };
type Tmpl = { id: string; name: string; body: string };
type Ins = { id: string; propertyId: string; insurer: string; policyNumber: string; premiumKes: number; expiresAt: string };
type Bud = { id: string; propertyId: string; year: number; annualBudgetKes: number; notes: string | null };

/** Blueprint §4.7 — Blacklist, Notice templates, Property finance (insurance & budgets).
 *  Admin & Accountant. Blacklist add/remove is Admin-only (enforced server-side too). */
export default function CompliancePage() {
  const [tab, setTab] = useState<"blacklist" | "templates" | "finance">("blacklist");
  const [role, setRole] = useState("");
  const [black, setBlack] = useState<Black[]>([]);
  const [tmpls, setTmpls] = useState<Tmpl[]>([]);
  const [ins, setIns] = useState<Ins[]>([]);
  const [bud, setBud] = useState<Bud[]>([]);
  const [bForm, setBForm] = useState({ fullName: "", phone: "", reason: "" });
  const [tForm, setTForm] = useState({ name: "", body: "" });
  const [err, setErr] = useState<string | null>(null);
  const { toast, flash } = useToast();
  const isAdmin = role === "Admin";

  async function load() {
    try {
      const me = await fetch("/api/auth/me").then((r) => r.ok ? r.json() : null);
      if (me?.role) setRole(me.role);
      const [b, t, i, bu] = await Promise.all([api.blacklist(), api.noticeTemplates(), api.insurance(), api.budgets()]);
      setBlack(b.items); setTmpls(t.items); setIns(i.items); setBud(bu.items);
    } catch (e) { setErr((e as Error).message); }
  }
  useEffect(() => { load(); }, []);

  async function act(fn: () => Promise<unknown>) {
    try { const r = await fn() as { message: string }; flash(r.message); await load(); }
    catch (e) { flash((e as Error).message); }
  }

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />
      <header className="st-head">
        <div>
          <p className="st-eyebrow">Compliance</p>
          <h1 className="st-title">Blacklist, templates &amp; property finance</h1>
        </div>
      </header>

      <nav className="st-rtabs">
        <button className={`st-rtab ${tab === "blacklist" ? "is-on" : ""}`} onClick={() => setTab("blacklist")}>Blacklist</button>
        <button className={`st-rtab ${tab === "templates" ? "is-on" : ""}`} onClick={() => setTab("templates")}>Notice templates</button>
        <button className={`st-rtab ${tab === "finance" ? "is-on" : ""}`} onClick={() => setTab("finance")}>Insurance &amp; budgets</button>
      </nav>

      {err && <div className="st-err" style={{ marginBottom: 14 }}>{err}</div>}

      {tab === "blacklist" && (
        <>
          {isAdmin && (
            <div className="st-card" style={{ marginBottom: 16, display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 140 }}><label className="st-lbl">Full name</label><input className="st-in" value={bForm.fullName} onChange={(e) => setBForm({ ...bForm, fullName: e.target.value })} /></div>
              <div style={{ flex: 1, minWidth: 120 }}><label className="st-lbl">Phone</label><input className="st-in" value={bForm.phone} onChange={(e) => setBForm({ ...bForm, phone: e.target.value })} /></div>
              <div style={{ flex: 2, minWidth: 160 }}><label className="st-lbl">Reason</label><input className="st-in" value={bForm.reason} onChange={(e) => setBForm({ ...bForm, reason: e.target.value })} /></div>
              <button className="st-btn" disabled={!bForm.fullName} onClick={() => act(() => api.addBlacklist(bForm).then((r) => { setBForm({ fullName: "", phone: "", reason: "" }); return r; }))}>Blacklist</button>
            </div>
          )}
          <div className="st-card" style={{ padding: "6px 6px 10px" }}>
            <div className="st-thead st-bl-grid"><span>Name</span><span>Phone</span><span>Reason</span><span /></div>
            {black.length === 0 && <p className="st-empty">Nobody blacklisted.</p>}
            {black.map((b, i) => (
              <div key={b.id} className="st-row st-bl-grid" style={rowDelay(i)}>
                <span className="st-strong">{b.fullName}</span>
                <span className="st-num" style={{ fontSize: 12.5 }}>{b.phone}</span>
                <span className="st-muted" style={{ fontSize: 12.5 }}>{b.reason}</span>
                <span className="st-r">{isAdmin && <button className="st-btn st-btn--danger" onClick={() => act(() => api.removeBlacklist(b.id))}>Remove</button>}</span>
              </div>
            ))}
          </div>
        </>
      )}

      {tab === "templates" && (
        <>
          <div className="st-card" style={{ marginBottom: 16 }}>
            <label className="st-lbl">Template name</label>
            <input className="st-in" value={tForm.name} onChange={(e) => setTForm({ ...tForm, name: e.target.value })} placeholder="Water interruption" />
            <div style={{ height: 8 }} />
            <label className="st-lbl">Body</label>
            <textarea className="st-in" rows={3} value={tForm.body} onChange={(e) => setTForm({ ...tForm, body: e.target.value })} placeholder="Use {date}, {start}, {end} placeholders" style={{ resize: "vertical", fontFamily: "inherit" }} />
            <button className="st-btn" style={{ marginTop: 10 }} disabled={!tForm.name} onClick={() => act(() => api.addNoticeTemplate(tForm).then((r) => { setTForm({ name: "", body: "" }); return r; }))}>Save template</button>
          </div>
          <div className="st-card" style={{ padding: "6px 6px 10px" }}>
            {tmpls.length === 0 && <p className="st-empty">No templates.</p>}
            {tmpls.map((t, i) => (
              <div key={t.id} className="st-row" style={{ ...rowDelay(i), display: "block", padding: "12px 14px" }}>
                <span className="st-strong">{t.name}</span>
                <p className="st-muted" style={{ fontSize: 12.5, margin: "4px 0 0", lineHeight: 1.5 }}>{t.body}</p>
              </div>
            ))}
          </div>
        </>
      )}

      {tab === "finance" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }} className="st-col-grid">
          <div className="st-card">
            <div className="st-card-head"><h2>Insurance policies</h2></div>
            {ins.length === 0 && <p className="st-empty">No policies recorded.</p>}
            {ins.map((p, i) => (
              <div key={p.id} className="st-irow" style={rowDelay(i)}>
                <div style={{ flex: 1 }}><span className="st-strong">{p.insurer}</span><div className="st-muted" style={{ fontSize: 11 }}>{p.policyNumber}</div></div>
                <div style={{ textAlign: "right" }}><div className="st-num st-strong" style={{ fontSize: 13 }}>{kes(p.premiumKes)}</div><div className="st-muted" style={{ fontSize: 10.5 }}>exp {new Date(p.expiresAt).toLocaleDateString("en-KE", { month: "short", year: "2-digit" })}</div></div>
              </div>
            ))}
          </div>
          <div className="st-card">
            <div className="st-card-head"><h2>Service-charge budgets</h2></div>
            {bud.length === 0 && <p className="st-empty">No budgets set.</p>}
            {bud.map((b, i) => (
              <div key={b.id} className="st-irow" style={rowDelay(i)}>
                <div style={{ flex: 1 }}><span className="st-strong">{b.year}</span>{b.notes && <div className="st-muted" style={{ fontSize: 11 }}>{b.notes}</div>}</div>
                <div className="st-num st-strong" style={{ fontSize: 13 }}>{kes(b.annualBudgetKes)}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {toast && <div className="st-toast">{toast}</div>}
      <style dangerouslySetInnerHTML={{ __html: `
        .st-rtabs { display:flex; gap:2px; border-bottom:1px solid var(--line); margin-bottom:16px; }
        .st-rtab { background:none; border:none; padding:10px 15px; font-size:13.5px; font-family:'Inter',sans-serif; color:var(--ink2); cursor:pointer; border-bottom:2px solid transparent; margin-bottom:-1px; }
        .st-rtab.is-on { color:var(--teal); font-weight:600; border-bottom-color:var(--teal); }
        .st-bl-grid { grid-template-columns: 1.2fr 1fr 2fr .8fr; }
        .st-irow { display:flex; align-items:center; gap:10px; padding:10px 4px; border-bottom:1px solid var(--paper); opacity:0; animation:stin .4s ease forwards; }
        @media (max-width:820px){ .st-col-grid{grid-template-columns:1fr !important} }
      ` }} />
    </div>
  );
}
