"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

type Me = {
  name: string; commissionPct: number;
  vacancies: { id: string; unitId: string; unitNumber: string; property: string; bedrooms: number; askingRent: number }[];
  leads: { id: string; prospectName: string; prospectPhone: string; status: string; unitNumber: string }[];
  earnedKes: number; pendingKes: number;
};

/** The Broker's world: vacancies assigned to them, leads they've brought,
 *  and what they've earned. Warm amber — the field agent's page, not the office's. */
export default function BrokerPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [form, setForm] = useState<{ unitId: string; prospectName: string; prospectPhone: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { toast, flash } = useToast();
  const [busy, setBusy] = useState(false);

  async function load() {
    try { setMe(await api.brokerMe()); } catch (e) { setErr((e as Error).message); }
  }
  useEffect(() => { load(); }, []);

  async function submitLead() {
    if (!form || !form.prospectName) return;
    setBusy(true);
    try {
      const r = await api.brokerSubmitLead(form) as { message: string };
      flash(r.message); setForm(null); await load();
    } catch (e) { flash((e as Error).message); } finally { setBusy(false); }
  }

  const kes = (n: number) => `KES ${Math.round(n).toLocaleString("en-KE")}`;
  const first = me?.name.split(" ")[0] ?? "";

  return (
    <div className="bk">
      <header className="bk-head">
        <p className="bk-eyebrow">Broker portal</p>
        <h1>{me ? `Habari, ${first} 👋` : "Broker portal"}</h1>
        <p className="bk-sub">Your vacancies, your leads, your money. Commission: {me?.commissionPct ?? "—"}% of first month&apos;s rent.</p>
      </header>

      {err && <div className="bk-err">{err}</div>}

      {me && (
        <div className="bk-kpis">
          <div className="bk-kpi"><span>Vacancies assigned to you</span><b>{me.vacancies.length}</b></div>
          <div className="bk-kpi"><span>Your leads</span><b>{me.leads.length}</b></div>
          <div className="bk-kpi bk-kpi--money"><span>Earned</span><b>{kes(me.earnedKes)}</b></div>
          <div className="bk-kpi"><span>Pending payout</span><b>{kes(me.pendingKes)}</b></div>
        </div>
      )}

      <div className="bk-card">
        <h2>Vacancies you&apos;re marketing</h2>
        {me?.vacancies.length === 0 && <p className="bk-empty">Nothing assigned right now — the office assigns vacancies to you from their Leasing desk.</p>}
        <div className="bk-vac-grid">
          {me?.vacancies.map((v) => (
            <div key={v.id} className="bk-vac">
              <div className="bk-vac-top">
                <b>{v.unitNumber}</b>
                <span className="bk-rent">{kes(v.askingRent)}<em>/mo</em></span>
              </div>
              <p className="bk-vac-sub">{v.property} · {v.bedrooms} bed</p>
              <p className="bk-vac-comm">Your cut if it lets: {kes(Math.round(v.askingRent * ((me?.commissionPct ?? 0) / 100)))}</p>
              <button className="bk-btn" onClick={() => setForm({ unitId: v.unitId, prospectName: "", prospectPhone: "" })}>
                + Submit a prospect
              </button>
            </div>
          ))}
        </div>
      </div>

      {form && (
        <div className="bk-card bk-card--form">
          <h2>Submit a prospect</h2>
          <div className="bk-form">
            <div><label>Prospect name</label><input value={form.prospectName} onChange={(e) => setForm({ ...form, prospectName: e.target.value })} placeholder="Amina Yusuf" /></div>
            <div><label>Phone</label><input value={form.prospectPhone} onChange={(e) => setForm({ ...form, prospectPhone: e.target.value })} placeholder="2547…" /></div>
            <button className="bk-btn" disabled={busy || !form.prospectName} onClick={submitLead}>{busy ? "Sending…" : "Send to the office"}</button>
            <button className="bk-ghost" onClick={() => setForm(null)}>Cancel</button>
          </div>
        </div>
      )}

      <div className="bk-card">
        <h2>Your leads</h2>
        {me?.leads.length === 0 && <p className="bk-empty">No leads yet — submit a prospect from a vacancy above.</p>}
        {me?.leads.map((l) => (
          <div key={l.id} className="bk-lead">
            <span className="bk-lead-name">{l.prospectName}</span>
            <span className="bk-lead-unit">{l.unitNumber}</span>
            <span className="bk-lead-phone">{l.prospectPhone}</span>
            <span className={`bk-tag ${l.status === "Converted" ? "ok" : l.status === "Lost" ? "bad" : ""}`}>{l.status}</span>
          </div>
        ))}
      </div>

      {toast && <div className="bk-toast">{toast}</div>}

      <style dangerouslySetInnerHTML={{ __html: `
        /* money is the subject here too — lining figures so columns align */
.bk, .bk * { font-variant-numeric:tabular-nums; }
.bk { min-height:100vh; background:#FBF7F0; font-family:'Inter',system-ui,sans-serif; padding:30px clamp(18px,4vw,56px) 60px; color:#2B2318; }
        .bk-eyebrow { font-size:11px; letter-spacing:.15em; text-transform:uppercase; color:#B07818; font-weight:700; margin:0 0 6px; }
        .bk-head h1 { font-size:25px; margin:0 0 6px; }
        .bk-sub { color:#7A6C55; font-size:13.5px; margin:0 0 22px; }
        .bk-kpis { display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:13px; margin-bottom:22px; }
        .bk-kpi { background:#fff; border:1px solid #EBDFC9; border-radius:14px; padding:15px 17px; }
        .bk-kpi span { display:block; font-size:10.5px; color:#9A8A6E; text-transform:uppercase; letter-spacing:.07em; margin-bottom:6px; }
        .bk-kpi b { font-size:22px; font-variant-numeric:tabular-nums; }
        .bk-kpi--money b { color:#B07818; }
        .bk-card { background:#fff; border:1px solid #EBDFC9; border-radius:16px; padding:20px 22px; margin-bottom:18px; }
        .bk-card h2 { font-size:15px; margin:0 0 14px; }
        .bk-vac-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(230px,1fr)); gap:14px; }
        .bk-vac { border:1px solid #EDE2CC; background:#FDFAF4; border-radius:13px; padding:15px 16px; }
        .bk-vac-top { display:flex; justify-content:space-between; align-items:baseline; }
        .bk-vac-top b { font-size:16px; }
        .bk-rent { color:#B07818; font-weight:700; font-size:13.5px; } .bk-rent em { font-style:normal; font-size:10.5px; color:#B9A57F; }
        .bk-vac-sub { color:#8A7B60; font-size:12px; margin:4px 0 2px; }
        .bk-vac-comm { color:#0E7C66; font-size:11.5px; font-weight:600; margin:0 0 12px; }
        .bk-btn { background:#B07818; color:#fff; border:none; border-radius:9px; padding:9px 14px; font-size:12.5px; font-weight:700; cursor:pointer; font-family:inherit; }
        .bk-btn:disabled { opacity:.55; }
        .bk-ghost { background:none; border:1px solid #D8C9A8; color:#7A6C55; border-radius:9px; padding:9px 14px; font-size:12.5px; cursor:pointer; font-family:inherit; }
        .bk-card--form { border-color:#B07818; }
        .bk-form { display:grid; grid-template-columns:1.2fr 1fr auto auto; gap:12px; align-items:flex-end; }
        .bk-form label { display:block; font-size:11px; color:#9A8A6E; margin-bottom:5px; font-weight:600; }
        .bk-form input { width:100%; padding:10px 12px; border:1px solid #E2D5B8; border-radius:9px; font-size:13.5px; font-family:inherit; box-sizing:border-box; background:#FDFAF4; }
        .bk-lead { display:grid; grid-template-columns:1.3fr .7fr 1fr .8fr; gap:12px; align-items:center; padding:11px 6px; border-bottom:1px solid #F4ECDC; font-size:13px; }
        .bk-lead-name { font-weight:700; } .bk-lead-unit, .bk-lead-phone { color:#8A7B60; font-size:12.3px; }
        .bk-tag { justify-self:start; background:#F3E9D3; color:#8A6A1E; border-radius:999px; padding:3px 11px; font-size:11px; font-weight:700; }
        .bk-tag.ok { background:#E1F2EC; color:#0B5C45; } .bk-tag.bad { background:#F8E4E1; color:#A33327; }
        .bk-empty { color:#A79878; font-size:12.5px; }
        .bk-err { background:#F8E4E1; color:#A33327; border-radius:11px; padding:11px 14px; font-size:12.5px; margin-bottom:14px; }
        
/* ── premium layer ── */
::selection { background: rgba(176,120,24,.25); }
.bk { background: radial-gradient(760px 420px at 8% -8%, rgba(176,120,24,.09), transparent 60%),
                  radial-gradient(600px 380px at 104% 8%, rgba(14,124,102,.06), transparent 55%), #FBF7F0; }
.bk-card, .bk-vac { transition: box-shadow .22s ease, transform .22s ease; }
.bk-card:hover { box-shadow: 0 10px 28px rgba(43,35,24,.08); }
.bk-vac:hover { transform: translateY(-2px); box-shadow: 0 10px 26px rgba(176,120,24,.14); border-color:#E2CFA4; }
.bk-btn { transition: transform .12s, filter .15s, box-shadow .18s; box-shadow: 0 1px 2px rgba(176,120,24,.3); }
.bk-btn:hover:not(:disabled) { filter: brightness(1.06); transform: translateY(-1px); box-shadow: 0 5px 16px rgba(176,120,24,.32); }
.bk-btn:active:not(:disabled) { transform: translateY(0); }
.bk-btn:focus-visible, .bk-ghost:focus-visible { outline:none; box-shadow: 0 0 0 3px rgba(176,120,24,.3); }
.bk-form input { border-width: 1.5px; transition: border-color .15s, box-shadow .15s; }
.bk-form input:focus { outline:none; border-color:#B07818; box-shadow: 0 0 0 3px rgba(176,120,24,.14); }
.bk-toast { position:fixed; bottom:26px; left:50%; transform:translateX(-50%); background:#2B2318; color:#FBF7F0; padding:12px 20px; border-radius:12px; font-size:13px; box-shadow:0 16px 44px rgba(43,35,24,.3); }
        @media (max-width:760px){ .bk-form{grid-template-columns:1fr 1fr} .bk-lead{grid-template-columns:1fr 1fr} }

        /* ── interaction layer ──────────────────────────────────────────
           Entrance choreography, keyboard focus and press feedback, so this
           persona feels as considered as the staff and tenant surfaces. */
        @keyframes bk-in { from { opacity:0; transform:translateY(9px); } to { opacity:1; transform:none; } }
        .bk-card, .bk-row { animation:bk-in .42s cubic-bezier(.2,.7,.2,1) both; }
        .bk-card:nth-child(2) { animation-delay:.05s; }
        .bk-card:nth-child(3) { animation-delay:.1s; }
        .bk-card:nth-child(4) { animation-delay:.15s; }
        .bk-row:nth-child(2) { animation-delay:.03s; }
        .bk-row:nth-child(3) { animation-delay:.06s; }
        .bk-row:nth-child(4) { animation-delay:.09s; }
        .bk-row:nth-child(5) { animation-delay:.12s; }

        /* press feedback — a control should answer the finger */
        .bk-btn, .bk-ghost { transition:transform .12s, box-shadow .18s, filter .16s, border-color .15s, color .15s; }
        .bk-btn:hover:not(:disabled) { filter:brightness(1.05); transform:translateY(-1px); }
        .bk-btn:active:not(:disabled) { transform:translateY(0) scale(.985); }
        .bk-btn:disabled { opacity:.5; cursor:not-allowed; }

        /* keyboard users need to see where they are */
        .bk a:focus-visible, .bk button:focus-visible,
        .bk input:focus-visible, .bk select:focus-visible {
          outline:2px solid #B8791F; outline-offset:2px; border-radius:8px; }

        /* toast arrival */
        @keyframes bk-toast-in { from { opacity:0; transform:translateY(10px); } to { opacity:1; transform:none; } }
        .bk-toast { animation:bk-toast-in .3s cubic-bezier(.2,.7,.2,1); }

        /* Motion is decoration here; anyone who asks for less gets none. */
        @media (prefers-reduced-motion:reduce) {
          .bk *, .bk *::before, .bk *::after {
            animation:none !important; transition:none !important; }
          .bk-card, .bk-row { opacity:1; transform:none; }
        }
        /* Grid children refuse to shrink below their content unless told otherwise,
           so one long name or reference knocks a row out of alignment. */
        .bk [style*="grid"] > *, .bk [class*="grid"] > * { min-width:0; overflow-wrap:anywhere; }
      ` }} />
    </div>
  );
}
