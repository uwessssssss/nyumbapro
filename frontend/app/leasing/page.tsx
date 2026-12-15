"use client";
import { Kpi, KpiRow } from "@/components/Kpi";
import { useDialog } from "@/components/Dialogs";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { api, type VacancyRow, type BrokerRow2, type LeadRow } from "@/lib/api";
import { staffStyles, rowDelay, kes } from "@/lib/staffTheme";

/** Blueprint §7: Vacancy → Broker → Lead → Tenant+Lease → Commission.
 *  Convert a lead and the whole tenancy springs into existence. */
export default function LeasingPage() {
  const [vacancies, setVacancies] = useState<VacancyRow[]>([]);
  const [brokers, setBrokers] = useState<BrokerRow2[]>([]);
  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [adverts, setAdverts] = useState<{ id: string; unitNumber: string; askingRent: number; status: string; broker: string | null }[]>([]);
  const [form, setForm] = useState({ unitId: "", prospectName: "", prospectPhone: "", brokerId: "" });
  const [bform, setBform] = useState({ name: "", phone: "", commissionPct: "50" });
  const [err, setErr] = useState<string | null>(null);
  const { toast, flash } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const dlg = useDialog();

  async function convert(l: LeadRow) {
    const res = await dlg.form({
      title: `Make ${l.prospectName} a tenant of ${l.unitNumber}?`,
      body: `Creates the tenant, the lease and the deposit${l.brokerName ? `, and books ${l.brokerName}'s commission` : ""}. Check the terms first.`,
      fields: [
        { name: "start", label: "Lease starts", type: "date", defaultValue: new Date().toISOString().slice(0, 10), required: true, half: true },
        { name: "months", label: "Term", type: "number", defaultValue: "12", suffix: "months", required: true, half: true },
        { name: "rent", label: "Monthly rent", type: "number", defaultValue: String(Math.round(l.rentKes)), suffix: "KES", required: true, half: true },
        { name: "deposit", label: "Security deposit", type: "number", suffix: "KES", placeholder: "Leave blank to use the unit's deposit", half: true },
      ],
      confirmLabel: "Create tenancy",
    });
    if (!res) return;
    run(l.id, () => api.convertLead(l.id, {
      startDate: res.start, months: Number(res.months) || 12, rentKes: Number(res.rent),
      ...(res.deposit ? { depositKes: Number(res.deposit) } : {}),
    }));
  }

  async function load() {
    try {
      const [v, b, l, av] = await Promise.all([api.vacancies(), api.brokers(), api.leads(), api.vacancies2()]);
      setVacancies(v.items); setBrokers(b.items); setLeads(l.items); setAdverts(av.items);
      setForm((f) => ({ ...f, unitId: f.unitId || v.items[0]?.id || "" }));
    } catch (e) { setErr((e as Error).message); }
  }
  useEffect(() => { load(); }, []);

  async function run(name: string, fn: () => Promise<unknown>) {
    setBusy(name);
    try { const r = await fn() as { message: string }; flash(r.message); await load(); }
    catch (e) { flash((e as Error).message); } finally { setBusy(null); }
  }

  const statusTag = (s: string) =>
    s === "Converted" ? "st-tag--ok" : s === "Lost" ? "st-tag--neg" : "st-tag--warn";

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />

      <header className="st-head">
        <div>
          <p className="st-eyebrow">Leasing</p>
          <h1 className="st-title">Vacancies &amp; leads</h1>
          <p className="st-sub">Fill empty doors: advertise them, track prospects, and turn the right one into a tenancy.</p>
        </div>
      </header>

      {(() => {
        const open = leads.filter((x) => x.status !== "Converted" && x.status !== "Lost");
        const won = leads.filter((x) => x.status === "Converted").length;
        const decided = leads.filter((x) => x.status === "Converted" || x.status === "Lost").length;
        const loss = vacancies.reduce((t, v) => t + v.rentKes, 0);
        return (
          <KpiRow>
            <Kpi tone={vacancies.length ? "rose" : "teal"} icon="door" label="Vacant units" value={vacancies.length} format="count"
              sub={vacancies.length ? `${adverts.length} advertised to brokers` : "every door is let"} />
            <Kpi tone="rose" icon="receipt" label="Rent not coming in" value={loss} sub="per month while these stay empty" />
            <Kpi tone="amber" icon="users" label="Open leads" value={open.length} format="count"
              sub={open.length ? (() => { const n = new Set(open.map((x) => x.unitNumber)).size; return `${n} unit${n === 1 ? " has" : "s have"} interest`; })() : "no prospects yet"} />
            <Kpi tone="teal" icon="target" label="Conversion" value={decided ? (won / decided) * 100 : 0} format="pct"
              sub={decided ? `${won} of ${decided} decided leads became tenants` : "no decisions yet"} bar={decided ? won / decided : 0} />
          </KpiRow>
        );
      })()}

      {err && <div className="st-err" style={{ marginBottom: 14 }}>{err}</div>}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 320px", gap: 16, alignItems: "start" }} className="st-col-grid">
        <div>
          <div className="st-card" style={{ marginBottom: 16 }}>
            <div className="st-card-head">
              <h2>Vacant units</h2>
              <span className="st-muted" style={{ fontSize: 12 }}>{kes(vacancies.reduce((a, v) => a + v.rentKes, 0))}/mo idle</span>
            </div>
            {vacancies.length === 0 && <p className="st-empty">Full house — nothing vacant. 🎉</p>}
            {vacancies.map((v, i) => (
              <div key={v.id} className="st-row st-vac-grid" style={rowDelay(i)}>
                <div><span className="st-strong">{v.unitNumber}</span><div className="st-muted" style={{ fontSize: 11.5 }}>{v.property}{v.block ? ` · ${v.block}` : ""}</div></div>
                <span>{v.bedrooms}-bed</span>
                <span className="st-r st-num st-strong">{kes(v.rentKes)}<em style={{ fontStyle: "normal", fontSize: 11, color: "var(--ink2)" }}>/mo</em></span>
              </div>
            ))}
          </div>

          <div className="st-card" style={{ marginBottom: 16 }}>
            <div className="st-card-head">
              <h2>Advertised vacancies</h2>
              <span className="st-muted" style={{ fontSize: 11.5 }}>declared from Units → assigned to a broker here</span>
            </div>
            {adverts.length === 0 && <p className="st-empty">Nothing advertised yet — declare a vacant unit from the Units page.</p>}
            {adverts.map((v, i) => (
              <div key={v.id} className="st-row" style={{ ...rowDelay(i), display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1.4fr", gap: 12, alignItems: "center" }}>
                <span className="st-strong">{v.unitNumber}</span>
                <span className="st-num">{kes(v.askingRent)}<em style={{ fontStyle: "normal", fontSize: 11, color: "var(--ink2)" }}>/mo asking</em></span>
                <span>{v.broker ? <span className="st-tag st-tag--ok">{v.broker}</span> : <span className="st-tag st-tag--warn">No broker</span>}</span>
                <span className="st-r">
                  <select className="st-in" style={{ maxWidth: 190, padding: "6px 8px", fontSize: 12.5 }} defaultValue=""
                    onChange={(e) => e.target.value && run("vb" + v.id, () => api.assignVacancyBroker(v.id, e.target.value))}>
                    <option value="" disabled>Assign broker…</option>
                    {brokers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                </span>
              </div>
            ))}
          </div>

          <div className="st-card">
            <div className="st-card-head"><h2>Leads</h2></div>
            <div style={{ display: "grid", gridTemplateColumns: "2fr 1.4fr 1.4fr auto", gap: 10, alignItems: "flex-end", marginBottom: 14 }}>
              <div>
                <label className="st-lbl">Unit</label>
                <select className="st-in" value={form.unitId} onChange={(e) => setForm({ ...form, unitId: e.target.value })}>
                  {vacancies.map((v) => <option key={v.id} value={v.id}>{v.unitNumber} · {v.property}</option>)}
                </select>
              </div>
              <div><label className="st-lbl">Prospect</label><input className="st-in" value={form.prospectName} onChange={(e) => setForm({ ...form, prospectName: e.target.value })} placeholder="Aisha Noor" /></div>
              <div><label className="st-lbl">Phone</label><input className="st-in" value={form.prospectPhone} onChange={(e) => setForm({ ...form, prospectPhone: e.target.value })} placeholder="2547…" /></div>
              <div>
                <label className="st-lbl">Broker</label>
                <select className="st-in" value={form.brokerId} onChange={(e) => setForm({ ...form, brokerId: e.target.value })}>
                  <option value="">Direct (no broker)</option>
                  {brokers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
            </div>
            <button className="st-btn" disabled={!form.unitId || !form.prospectName || busy !== null}
              onClick={() => run("add", () => api.addLead({ unitId: form.unitId, prospectName: form.prospectName, prospectPhone: form.prospectPhone, brokerId: form.brokerId || undefined }).then((r) => { setForm({ ...form, prospectName: "", prospectPhone: "" }); return r; }))}>
              + Add lead
            </button>

            <div style={{ marginTop: 16 }}>
              {leads.length === 0 && <p className="st-empty">No leads yet — add the first above.</p>}
              {leads.map((l, i) => (
                <div key={l.id} className="st-row st-lead-grid" style={rowDelay(i)}>
                  <div>
                    <span className="st-strong">{l.prospectName}</span>
                    <div className="st-muted" style={{ fontSize: 11.5 }}>{l.prospectPhone}{l.brokerName ? ` · via ${l.brokerName}` : " · direct"}</div>
                  </div>
                  <div><span>{l.unitNumber}</span><div className="st-muted" style={{ fontSize: 11.5 }}>{kes(l.rentKes)}/mo</div></div>
                  <span><span className={`st-tag ${statusTag(l.status)}`}>{l.status}</span></span>
                  <span className="st-r">
                    {(l.status === "New" || l.status === "Viewing") && (
                      <span style={{ display: "inline-flex", gap: 6 }}>
                        <button className="st-btn" disabled={busy !== null} onClick={() => convert(l)}>Convert → tenancy</button>
                        <button className="st-btn st-btn--ghost" disabled={busy !== null} onClick={() => run(l.id + "x", () => api.loseLead(l.id))}>Lost</button>
                      </span>
                    )}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <aside className="st-card">
          <div className="st-card-head"><h2>Brokers</h2></div>
          {brokers.map((b, i) => (
            <div key={b.id} className="st-brow" style={rowDelay(i)}>
              <div style={{ flex: 1 }}>
                <span className="st-strong" style={{ fontSize: 13.5 }}>{b.name}</span>
                <div className="st-muted" style={{ fontSize: 11 }}>{b.commissionPct}% of first month</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="st-num st-strong" style={{ fontSize: 13 }}>{kes(b.earnedKes)}</div>
                {b.pendingKes > 0 && <div className="st-muted st-num" style={{ fontSize: 10.5 }}>{kes(b.pendingKes)} pending</div>}
              </div>
            </div>
          ))}
          <div style={{ borderTop: "1px solid var(--line)", marginTop: 12, paddingTop: 12 }}>
            <label className="st-lbl">New broker</label>
            <input className="st-in" placeholder="Name" value={bform.name} onChange={(e) => setBform({ ...bform, name: e.target.value })} />
            <div style={{ height: 8 }} />
            <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 8 }}>
              <input className="st-in" placeholder="Phone" value={bform.phone} onChange={(e) => setBform({ ...bform, phone: e.target.value })} />
              <input className="st-in" placeholder="%" value={bform.commissionPct} onChange={(e) => setBform({ ...bform, commissionPct: e.target.value })} />
            </div>
            <button className="st-btn st-btn--soft" style={{ width: "100%", marginTop: 10 }} disabled={!bform.name || busy !== null}
              onClick={() => run("broker", () => api.addBroker({ name: bform.name, phone: bform.phone, commissionPct: Number(bform.commissionPct) || 50 }).then((r) => { setBform({ name: "", phone: "", commissionPct: "50" }); return r; }))}>
              + Add broker
            </button>
          </div>
        </aside>
      </div>

      {toast && <div className="st-toast">{toast}</div>}
      <style dangerouslySetInnerHTML={{ __html: `
        .st-vac-grid { grid-template-columns: 1.6fr 1fr 1fr; }
        .st-lead-grid { grid-template-columns: 1.5fr 1fr .9fr 1.6fr; }
        .st-brow { display:flex; align-items:center; gap:10px; padding:10px 4px; border-bottom:1px solid var(--paper); opacity:0; animation:stin .4s ease forwards; }
        @media (max-width:900px){ .st-col-grid{grid-template-columns:1fr !important} }
      ` }} />
    </div>
  );
}
