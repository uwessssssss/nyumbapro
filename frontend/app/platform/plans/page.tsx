"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { platformStyles, kesP } from "@/lib/platformTheme";

type Plan = { id: string; code: string; name: string; priceKes: number; unitLimit: number | null; companies: number; mrrKes: number };
const blank = { code: "", name: "", priceKes: "", unitLimit: "" };

/** Pricing — the owner's most consequential lever. */
export default function PlatformPlansPage() {
  const [rows, setRows] = useState<Plan[]>([]);
  const [f, setF] = useState(blank);
  const [edit, setEdit] = useState<Record<string, { priceKes: string; unitLimit: string }>>({});
  const { toast, flash } = useToast();
  const [err, setErr] = useState<string | null>(null);

  async function load() {
    try {
      const d = await api.platformPlans();
      setRows(d.items);
      setEdit(Object.fromEntries(d.items.map((p) => [p.id, { priceKes: String(p.priceKes), unitLimit: p.unitLimit == null ? "" : String(p.unitLimit) }])));
    } catch (e) { setErr((e as Error).message); }
  }
  useEffect(() => { load(); }, []);

  async function run(fn: () => Promise<unknown>) {
    try { const r = await fn() as { message: string }; flash(r.message); await load(); }
    catch (e) { flash((e as Error).message); }
  }

  const totalMrr = rows.reduce((a, p) => a + p.mrrKes, 0);

  return (
    <div className="pf">
      <style dangerouslySetInnerHTML={{ __html: platformStyles }} />
      <header className="pf-head">
        <div>
          <p className="pf-eyebrow">Business</p>
          <h1 className="pf-h1">Plans &amp; pricing</h1>
          <p className="pf-sub">What you charge, and what each tier allows. Repricing applies at each company&apos;s next cycle — never mid-month.</p>
        </div>
      </header>

      {err && <div className="pf-card pf-error">{err}</div>}

      <div className="pf-kpis">
        <div className="pf-kpi"><span>Plans</span><b>{rows.length}</b></div>
        <div className="pf-kpi"><span>Paying companies</span><b>{rows.reduce((a, p) => a + p.companies, 0)}</b></div>
        <div className="pf-kpi pf-kpi--money"><span>MRR across plans</span><b>{kesP(totalMrr)}</b></div>
      </div>

      <div className="pf-card">
        <h2>Your tiers</h2>
        <div className="pf-thead" style={{ gridTemplateColumns: "1.2fr .9fr 1fr 1fr .8fr 1.1fr" }}>
          <span>Plan</span><span>Code</span><span>Price / month</span><span>Unit limit</span><span className="r">Companies</span><span className="r">MRR</span>
        </div>
        {rows.map((p) => (
          <div key={p.id} className="pf-row" style={{ gridTemplateColumns: "1.2fr .9fr 1fr 1fr .8fr 1.1fr" }}>
            <span className="pf-co">{p.name}</span>
            <span><span className="pf-pill">{p.code}</span></span>
            <span>
              <input className="pf-edit" value={edit[p.id]?.priceKes ?? ""} inputMode="numeric"
                onChange={(e) => setEdit({ ...edit, [p.id]: { ...edit[p.id], priceKes: e.target.value } })} />
            </span>
            <span>
              <input className="pf-edit" value={edit[p.id]?.unitLimit ?? ""} placeholder="∞"
                onChange={(e) => setEdit({ ...edit, [p.id]: { ...edit[p.id], unitLimit: e.target.value } })} />
            </span>
            <span className="r num">{p.companies}</span>
            <span className="r" style={{ display: "flex", gap: 7, justifyContent: "flex-end", alignItems: "center" }}>
              <span className="num pf-money">{kesP(p.mrrKes)}</span>
              <button className="pf-ghost" onClick={() => run(() => api.updatePlan(p.id, {
                code: p.code, name: p.name,
                priceKes: Number(edit[p.id]?.priceKes) || 0,
                unitLimit: edit[p.id]?.unitLimit === "" ? null : Number(edit[p.id]?.unitLimit),
              }))}>Save plan</button>
              {p.companies === 0 && <button className="pf-ghost" onClick={() => run(() => api.deletePlan(p.id))}>Delete</button>}
            </span>
          </div>
        ))}
        {rows.length === 0 && <p className="pf-none">No plans yet — create your first tier below.</p>}
      </div>

      <div className="pf-card">
        <h2>New tier</h2>
        <div className="pf-form">
          <div><label>Name</label><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Enterprise" /></div>
          <div><label>Code</label><input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="enterprise" /></div>
          <div><label>Price (KES/month)</label><input value={f.priceKes} onChange={(e) => setF({ ...f, priceKes: e.target.value })} placeholder="35000" /></div>
          <div><label>Unit limit (blank = ∞)</label><input value={f.unitLimit} onChange={(e) => setF({ ...f, unitLimit: e.target.value })} placeholder="500" /></div>
          <button disabled={!f.name || !f.code} onClick={() => run(async () => {
            const r = await api.createPlan({ code: f.code, name: f.name, priceKes: Number(f.priceKes) || 0, unitLimit: f.unitLimit === "" ? null : Number(f.unitLimit) });
            setF(blank); return r;
          })}>+ Create</button>
        </div>
        <p className="pf-note">A tier can only be deleted while no company is on it. Shrinking a unit limit below an existing subscriber&apos;s portfolio is refused.</p>
      </div>

      {toast && <div className="pf-toast">{toast}</div>}
    </div>
  );
}
