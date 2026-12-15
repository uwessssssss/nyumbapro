"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { staffStyles, kes, rowDelay } from "@/lib/staffTheme";
import { useDialog } from "@/components/Dialogs";
import { useRole } from "@/lib/useRole";
import { EmptyState } from "@/components/DataViz";
import { Icon } from "@/components/Icons";
import Link from "next/link";
import { Kpi, KpiRow } from "@/components/Kpi";

type Owner = Awaited<ReturnType<typeof api.ownersList>>["items"][number];

/**
 * The owner directory — every landlord whose units this company manages. The
 * staff-facing mirror of the tenant and property lists, and the last edge of
 * the spine: from here, and from any owner reference across the app, you reach
 * an owner's full portfolio.
 */
export default function OwnersPage() {
  const dlg = useDialog();
  const role = useRole();
  const canManage = role === "Admin" || role === "Manager" || role === "Accountant";
  const [rows, setRows] = useState<Owner[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const { toast, flash } = useToast();
  async function load() {
    setLoading(true);
    try { setRows((await api.ownersList()).items); }
    catch (e) { flash((e as Error).message); }
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function create() {
    const res = await dlg.form({
      title: "Add owner",
      body: "A landlord whose units this company manages — including diaspora owners billed in their home currency.",
      fields: [
        { name: "fullName", label: "Full name", required: true, placeholder: "Grace Wanjiru" },
        { name: "phone", label: "Phone", placeholder: "0712 345678" },
        { name: "email", label: "Email", placeholder: "grace@example.com" },
        { name: "kraPin", label: "KRA PIN", placeholder: "A012345678Z — for tax on rental income" },
        { name: "homeCurrency", label: "Home currency", defaultValue: "KES", hint: "KES, USD, GBP… for diaspora statements" },
      ],
      confirmLabel: "Add owner",
    });
    if (!res) return;
    setBusy(true);
    try {
      const r = await api.createOwner({
        fullName: res.fullName, phone: res.phone || undefined, email: res.email || undefined,
        kraPin: res.kraPin || undefined, homeCurrency: res.homeCurrency || undefined,
      }) as { message: string };
      flash(r.message); await load();
    } catch (e) { flash((e as Error).message); }
    setBusy(false);
  }

  async function remove(o: Owner) {
    const ok = await dlg.confirm({
      title: `Remove ${o.fullName}?`,
      body: o.units > 0
        ? `This owner has ${o.units} unit(s) assigned — the backend will block removal until those are reassigned.`
        : "This owner has no units and can be removed.",
      confirmLabel: "Remove", tone: "danger",
    });
    if (!ok) return;
    try { const r = await api.deleteOwner(o.id) as { message?: string }; flash(r?.message ?? "Removed."); await load(); }
    catch (e) { flash((e as Error).message); }
  }

  const q = search.trim().toLowerCase();
  const filtered = rows.filter((o) => !q || o.fullName.toLowerCase().includes(q) || (o.phone ?? "").includes(q) || (o.email ?? "").toLowerCase().includes(q));
  const unitsManaged = rows.reduce((t, o) => t + o.units, 0);
  const diaspora = rows.filter((o) => o.homeCurrency && o.homeCurrency !== "KES").length;
  const idle = rows.filter((o) => o.units === 0).length;

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />
      <header className="st-head">
        <div>
          <p className="st-eyebrow">Directory</p>
          <h1 className="st-title">Owners</h1>
          <p className="st-sub">Every landlord whose units you manage. Click any owner to see their whole portfolio — units, occupancy, collections and payouts.</p>
        </div>
        {canManage && <button className="st-btn" onClick={create} disabled={busy}>{busy ? "Adding…" : "+ Add owner"}</button>}
      </header>

      {!canManage && (
        <div className="st-readonly">
          <span className="st-readonly-dot" />
          <span><b>Oversight view</b> — you can review everything here, but changes are made by the operating team.</span>
        </div>
      )}
      {rows.length > 0 && (
        <KpiRow>
          <Kpi tone="sky" icon="users" label="Owners" value={rows.length} format="count" sub="landlords you manage for" />
          <Kpi tone="teal" icon="door" label="Units managed" value={unitsManaged} format="count"
            sub={rows.length ? `${(unitsManaged / rows.length).toFixed(1)} per owner on average` : ""} />
          <Kpi tone="violet" icon="card" label="Diaspora owners" value={diaspora} format="count"
            sub={diaspora ? "statements in their home currency" : "all paid in KES"} />
          <Kpi tone={idle ? "amber" : "teal"} icon="user" label="Without units" value={idle} format="count"
            sub={idle ? "assign units or remove them" : "every owner has units"} />
        </KpiRow>
      )}
      <div className="st-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, gap: 12 }}>
          <input className="st-in" placeholder="Search name, phone or email…" value={search} onChange={(e) => setSearch(e.target.value)} style={{ maxWidth: 280 }} />
          <span className="st-muted" style={{ fontSize: 12 }}>{filtered.length} owner{filtered.length === 1 ? "" : "s"}</span>
        </div>

        {loading && <p className="st-empty">Loading…</p>}
        {!loading && filtered.length === 0 && rows.length === 0 && (
          <EmptyState icon={<Icon name="users" size={20} />} title="No owners yet"
            hint="Add the landlords whose properties you manage. Each owner's units, tenants and payouts then live on their profile." />
        )}
        {!loading && filtered.length === 0 && rows.length > 0 && (
          <p className="st-empty">No owners match “{search}”.</p>
        )}

        {!loading && filtered.length > 0 && (
          <>
            <div className="st-thead" style={{ display: "grid", gridTemplateColumns: "1.6fr 1.3fr .8fr .8fr auto", gap: 12 }}>
              <span>Owner</span><span>Contact</span><span className="st-r">Units</span><span>Currency</span><span />
            </div>
            {filtered.map((o, i) => (
              <div key={o.id} className="st-row" style={{ ...rowDelay(i), display: "grid", gridTemplateColumns: "1.6fr 1.3fr .8fr .8fr auto", gap: 12, alignItems: "center" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 11, minWidth: 0 }}>
                  <span className="ow-av" aria-hidden="true">{o.fullName.split(" ").map((w) => w[0]).slice(0, 2).join("")}</span>
                  <span style={{ minWidth: 0 }}>
                    <Link href={`/owners/${o.id}`} className="st-strong st-prop-link">{o.fullName}</Link>
                    {o.email && <div className="st-muted" style={{ fontSize: 11.5 }}>{o.email}</div>}
                  </span>
                </div>
                <span className="st-muted st-num" style={{ fontSize: 12.5 }}>{o.phone || "—"}</span>
                <span className="st-r st-num st-strong">{o.units}</span>
                <span><span className={`st-tag ${o.homeCurrency && o.homeCurrency !== "KES" ? "st-tag--tax" : "st-tag--muted"}`}>{o.homeCurrency}</span></span>
                <span className="st-r" style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                  <Link className="st-btn st-btn--soft" href={`/owners/${o.id}`}>Open</Link>
                  {canManage && <button className="st-btn st-btn--danger" onClick={() => remove(o)}>Delete</button>}
                </span>
              </div>
            ))}
          </>
        )}
      </div>

      {toast && <div className="st-toast">{toast}</div>}
      <style dangerouslySetInnerHTML={{ __html: `.ow-av { width:34px; height:34px; border-radius:11px; flex:none; display:grid; place-items:center; font-size:12px; font-weight:700; color:#fff; background:linear-gradient(135deg,#818CF8,#6366F1); box-shadow:0 5px 12px -6px #6366F1; }` }} />
    </div>
  );
}
