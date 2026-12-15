"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { platformStyles, kesP } from "@/lib/platformTheme";

type Co = { id: string; name: string; isActive: boolean; createdAt: string; plan: string; priceKes: number; subscriptionStatus: string; pendingPayment: string | null; properties: number; units: number; adminEmail: string | null };

/** THE PLATFORM — the system admin's world. Companies are the rows here;
 *  properties and units are what live under them. Dark, ops-room aesthetic:
 *  this is the machine that runs the machines. */
export default function PlatformCompaniesPage() {
  const [companies, setCompanies] = useState<Co[]>([]);
  const [f, setF] = useState({ companyName: "", adminName: "", adminEmail: "", planCode: "starter" });
  const { toast, flash } = useToast();
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof api.platformCompany>> | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const c = await api.platformCompanies();
      setCompanies(c.items);
    } catch (e) { flash((e as Error).message); }
  }
  useEffect(() => { load(); }, []);

  async function provision() {
    setBusy(true);
    try {
      const r = await api.provisionCompany(f) as { message: string };
      flash(r.message, true);   // temp password shown once — give time to copy
      setF({ companyName: "", adminName: "", adminEmail: "", planCode: "starter" });
      await load();
    } catch (e) { flash((e as Error).message); } finally { setBusy(false); }
  }
  async function toggle(id: string) {
    try { const r = await api.toggleCompany(id) as { message: string }; flash(r.message); await load(); }
    catch (e) { flash((e as Error).message); }
  }

  async function openCompany(id: string) {
    try { setDetail(await api.platformCompany(id)); } catch (e) { flash((e as Error).message); }
  }
  async function confirmPayment(id: string) {
    try { const r = await api.platformConfirmPayment(id) as { message: string }; flash(r.message); await load(); await openCompany(id); }
    catch (e) { flash((e as Error).message); }
  }
  async function movePlan(id: string, code: string) {
    try { const r = await api.platformChangePlan(id, code) as { message: string }; flash(r.message); await load(); await openCompany(id); }
    catch (e) { flash((e as Error).message); }
  }

  const kes = kesP;

  return (
    <div className="pf">
      <header className="pf-head">
        <div>
          <p className="pf-eyebrow">NyumbaPro Platform</p>
          <h1 className="pf-h1">Management companies</h1>
          <p className="pf-sub">Each company is its own sealed world: its properties, units, tenants and money. You provision them; they run themselves.</p>
        </div>
      </header>


      <div className="pf-card">
        <h2>Provision a company</h2>
        <div className="pf-form">
          <div><label>Company name</label><input value={f.companyName} onChange={(e) => setF({ ...f, companyName: e.target.value })} placeholder="Mombasa Prime Estates" /></div>
          <div><label>Admin name</label><input value={f.adminName} onChange={(e) => setF({ ...f, adminName: e.target.value })} placeholder="Ali Hassan" /></div>
          <div><label>Admin email</label><input value={f.adminEmail} onChange={(e) => setF({ ...f, adminEmail: e.target.value })} /></div>
          <div><label>Plan</label>
            <select value={f.planCode} onChange={(e) => setF({ ...f, planCode: e.target.value })}>
              <option value="starter">Starter</option><option value="growth">Growth</option><option value="agency">Agency</option>
            </select>
          </div>
          <button onClick={provision} disabled={busy || !f.companyName || !f.adminEmail}>{busy ? "Provisioning…" : "+ Provision"}</button>
        </div>
        <p className="pf-note">A temp admin password is generated and shown once — in production it's emailed.</p>
      </div>

      <div className="pf-card">
        <h2>The hierarchy — company → properties → units</h2>
        <div className="pf-thead"><span>Company</span><span>Plan</span><span>Status</span><span className="r">Properties</span><span className="r">Units</span><span>Admin</span><span /></div>
        {companies.map((c) => (
          <div key={c.id} className={`pf-row ${!c.isActive ? "is-off" : ""}`}>
            <span className="pf-co"><button className="pf-link" onClick={() => openCompany(c.id)}>{c.name}</button></span>
            <span>{c.plan}{c.priceKes > 0 && <em> · {kes(c.priceKes)}/mo</em>}</span>
            <span><i className={`pf-dot ${c.isActive ? "on" : "off"}`} />{c.isActive ? c.subscriptionStatus : "Suspended"}{c.pendingPayment && <em title={`M-Pesa ${c.pendingPayment}`}> · paid?</em>}</span>
            <span className="r num">{c.properties}</span>
            <span className="r num">{c.units}</span>
            <span className="pf-mail">{c.adminEmail ?? "—"}</span>
            <span className="r"><button className="pf-ghost" onClick={() => toggle(c.id)}>{c.isActive ? "Suspend" : "Activate"}</button></span>
          </div>
        ))}
      </div>

      {detail && (
        <div className="pf-drawer" onClick={(e) => { if (e.target === e.currentTarget) setDetail(null); }}>
          <div className="pf-panel">
            <div className="pf-panel-head">
              <div>
                <p className="pf-eyebrow">Company</p>
                <h2>{detail.name}</h2>
                <p className="pf-panel-sub">{detail.plan}{detail.priceKes > 0 && ` · ${kes(detail.priceKes)}/mo`} · {detail.status} · since {new Date(detail.createdAt).toLocaleDateString("en-KE", { month: "short", year: "numeric" })}</p>
              </div>
              <button className="pf-ghost" onClick={() => setDetail(null)}>Close</button>
            </div>

            <div className="pf-kpis" style={{ marginBottom: 18 }}>
              <div className="pf-kpi"><span>Properties</span><b>{detail.properties.length}</b></div>
              <div className="pf-kpi"><span>Units</span><b>{detail.totalUnits}{detail.unitLimit ? ` / ${detail.unitLimit}` : ""}</b></div>
              <div className="pf-kpi"><span>Occupied</span><b>{detail.occupiedUnits}</b></div>
              <div className="pf-kpi"><span>People</span><b>{detail.users.length}</b></div>
            </div>

            <h3 className="pf-h3">Properties → units</h3>
            {detail.properties.length === 0 && <p className="pf-none">No properties yet.</p>}
            {detail.properties.map((pr) => (
              <div key={pr.id} className="pf-mini">
                <span className="pf-mini-name">{pr.name}</span>
                <span className="pf-mini-dim">{pr.address ?? "—"}</span>
                <span className="num">{pr.occupied}/{pr.units} occupied</span>
              </div>
            ))}

            <h3 className="pf-h3">People</h3>
            {detail.users.map((u) => (
              <div key={u.email} className="pf-mini">
                <span className="pf-mini-name">{u.fullName}</span>
                <span className="pf-mini-dim">{u.email}</span>
                <span><i className={`pf-dot ${u.status === "Active" ? "on" : "off"}`} />{u.role}</span>
              </div>
            ))}

            <h3 className="pf-h3">Payment</h3>
            <p className="pf-mini-dim" style={{ margin: "0 0 10px" }}>
              {detail.paymentReference
                ? <>Company says it paid — M-Pesa <b>{detail.paymentReference}</b>{detail.paymentClaimedAt && <> on {new Date(detail.paymentClaimedAt).toLocaleString("en-KE")}</>}. Check your Paybill statement first.</>
                : detail.status === "Trialing" && detail.trialEndsAt ? <>Trial until {new Date(detail.trialEndsAt).toLocaleDateString("en-KE")}.</>
                : detail.currentPeriodEnd ? <>Paid until {new Date(detail.currentPeriodEnd).toLocaleDateString("en-KE")}.</>
                : "No payment on record."}
            </p>
            <button className="pf-ghost" onClick={() => confirmPayment(detail.id)}>
              {detail.paymentReference ? `Confirm ${detail.paymentReference} · +1 month` : "Record payment · +1 month"}
            </button>

            <h3 className="pf-h3">Move plan</h3>
            <div style={{ display: "flex", gap: 8 }}>
              {["starter", "growth", "agency"].map((c2) => (
                <button key={c2} className="pf-ghost" disabled={detail.planCode === c2} onClick={() => movePlan(detail.id, c2)}>
                  {detail.planCode === c2 ? `On ${c2}` : `Move to ${c2}`}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}


      {toast && <div className="pf-toast">{toast}</div>}

      <style dangerouslySetInnerHTML={{ __html: platformStyles }} />
    </div>
  );
}
