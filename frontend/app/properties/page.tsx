"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { api, type Property, type ManagerRow } from "@/lib/api";
import { staffStyles, rowDelay, kes } from "@/lib/staffTheme";
import Link from "next/link";
import { Kpi, KpiRow } from "@/components/Kpi";
import { useDialog } from "@/components/Dialogs";

export default function PropertiesPage() {
  const [rows, setRows] = useState<Property[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const { toast, flash } = useToast();
  const dlg = useDialog();
  const [dirData, setDirData] = useState<{ directors: { id: string; fullName: string }[]; properties: { id: string; name: string }[]; items: { id: string; director: string; property: string }[] } | null>(null);
  const [dirForm, setDirForm] = useState({ directorUserId: "", propertyId: "" });
  const [managers, setManagers] = useState<ManagerRow[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  // Director assignments are an Admin tool; managers used to get a 403 on every visit.
  useEffect(() => { if (isAdmin) api.directorAssignments().then(setDirData).catch(() => {}); }, [toast, isAdmin]);
  // Directors are oversight-only: they see the portfolio but don't edit it.
  const [canWrite, setCanWrite] = useState(false);

  async function load() {
    try { setRows((await api.properties()).items); } catch (e) { setErr((e as Error).message); }
  }
  useEffect(() => {
    load();
    fetch("/api/auth/me").then((r) => r.ok ? r.json() : null).then((me) => {
      setCanWrite(me?.role === "Admin" || me?.role === "Manager" || me?.role === "Accountant");
      if (me?.role === "Admin") {
        setIsAdmin(true);
        api.managersList().then((d) => setManagers(d.items)).catch(() => {});
      }
    }).catch(() => {});
  }, []);

  function onPropsCsv(file: File | null) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const rows = String(reader.result ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
        .map((l) => l.split(",").map((c) => c.trim().replace(/^"|"$/g, "")));
      const data = rows[0] && /name|address/i.test(rows[0].join(",")) ? rows.slice(1) : rows;
      try {
        const r = await api.bulkProperties(data.map((r2) => ({ name: r2[0] ?? "", address: r2[1] }))) as { message: string };
        flash(r.message); await load();
      } catch (e) { flash((e as Error).message); }
    };
    reader.readAsText(file);
  }

  async function create() {
    const res = await dlg.form({
      title: "Add a property",
      body: "The building or estate. You'll add its units next — one by one or from a spreadsheet.",
      fields: [
        { name: "name", label: "Name", placeholder: "Riverside Apartments", required: true },
        { name: "address", label: "Address", placeholder: "Riverside Dr, Nairobi" },
      ],
      confirmLabel: "Add property",
    });
    if (!res) return;
    setBusy(true);
    try { await api.createProperty({ name: res.name, address: res.address || undefined }); flash(`${res.name} added — now add its units.`); await load(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  }

  async function assign(propertyId: string, managerUserId: string) {
    if (!managerUserId) return;
    try { const r = await api.assignManager(propertyId, managerUserId) as { message: string }; flash(r.message); await load(); }
    catch (e) { flash((e as Error).message); }
  }

  async function remove(p: Property) {
    // One click used to delete a building. Ask first, and say what happens.
    const ok = await dlg.confirm({
      title: `Delete ${p.name}?`,
      body: p.units > 0
        ? `It has ${p.units} unit${p.units === 1 ? "" : "s"}. Deletion is refused while units exist — move or remove them first.`
        : "It has no units. This removes it from the portfolio.",
      confirmLabel: "Delete property", tone: "danger",
    });
    if (!ok) return;
    try { await api.deleteProperty(p.id); flash("Property deleted."); await load(); }
    catch (e) { flash((e as Error).message); } // backend's "has units" guard surfaces here
  }

  const totUnits = rows.reduce((t, p) => t + p.units, 0);
  const totOcc = rows.reduce((t, p) => t + p.occupied, 0);
  const occPct = totUnits ? (totOcc / totUnits) * 100 : 0;
  const rentRoll = rows.reduce((t, p) => t + p.monthlyRentKes, 0);
  const unmanaged = rows.filter((p) => !p.managerUserId).length;

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />

      <header className="st-head">
        <div>
          <p className="st-eyebrow">Portfolio</p>
          <h1 className="st-title">Properties</h1>
          <p className="st-sub">Every building you manage — occupancy, who runs it, and what it earns.</p>
        </div>
        {canWrite && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label className="st-btn st-btn--ghost" style={{ cursor: "pointer" }}>
              Import CSV
              <input type="file" accept=".csv,text/csv" style={{ display: "none" }} onChange={(e) => { onPropsCsv(e.target.files?.[0] ?? null); e.target.value = ""; }} />
            </label>
            <button className="st-btn" onClick={create} disabled={busy}>{busy ? "Adding…" : "+ Add property"}</button>
          </div>
        )}
      </header>

      {!canWrite && (
        <div className="st-readonly">
          <span className="st-readonly-dot" />
          <span><b>Oversight view</b> — you can review everything here, but changes are made by the operating team.</span>
        </div>
      )}
      <KpiRow>
        <Kpi tone="sky" icon="building" label="Properties" value={rows.length} format="count"
          sub={`${totUnits} unit${totUnits === 1 ? "" : "s"} in total`} />
        <Kpi tone={occPct >= 90 ? "teal" : occPct >= 75 ? "amber" : "rose"} icon="door" label="Occupancy" value={occPct} format="pct"
          sub={`${totOcc} let · ${totUnits - totOcc} vacant`} bar={totUnits ? totOcc / totUnits : 0} />
        <Kpi tone="teal" icon="trending" label="Monthly rent roll" value={rentRoll} sub="contracted, occupied units" />
        <Kpi tone={unmanaged ? "amber" : "teal"} icon="user" label="Without a manager" value={unmanaged} format="count"
          sub={unmanaged ? "Managers can't see these buildings" : "Every building has a manager"} />
      </KpiRow>

      {err && <div className="st-err" style={{ marginBottom: 14 }}>{err}</div>}

      <div className="st-card" style={{ padding: "6px 6px 10px" }}>
        <div className="st-thead st-prop-grid">
          <span>Property</span><span className="st-r">Units</span><span>Occupancy</span><span>Manager</span><span className="st-r">Rent roll</span><span />
        </div>
        {rows.map((p, i) => {
          const pct = p.units ? Math.round((p.occupied / p.units) * 100) : 0;
          return (
            <div key={p.id} className="st-row st-prop-grid" style={rowDelay(i)}>
              <div>
                <Link href={`/properties/${p.id}`} className="st-strong st-prop-link">{p.name}</Link>
                {p.address && <div className="st-muted" style={{ fontSize: 11.5 }}>{p.address}</div>}
              </div>
              <span className="st-r st-num">{p.units}</span>
              <div className="st-occwrap">
                <div className="st-occbar"><div className={pct >= 90 ? "" : pct >= 75 ? "is-mid" : "is-lo"} style={{ width: `${pct}%` }} /></div>
                <span className="st-muted st-num" style={{ fontSize: 12 }}>{pct}% ({p.occupied}/{p.units})</span>
              </div>
              {isAdmin ? (
                <select className="st-in st-mgrsel" value={p.managerUserId ?? ""} onChange={(e) => assign(p.id, e.target.value)}>
                  <option value="" disabled>Assign manager…</option>
                  {managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              ) : (
                <span className="st-muted" style={{ fontSize: 12.5 }}>{p.managerName ?? "—"}</span>
              )}
              <span className="st-r st-num st-strong">{kes(p.monthlyRentKes)}</span>
              <span className="st-r" style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                <Link className="st-btn st-btn--soft" href={`/properties/${p.id}`}>Open</Link>
                {canWrite && <button className="st-btn st-btn--danger" onClick={() => remove(p)}>Delete</button>}
              </span>
            </div>
          );
        })}
        {rows.length === 0 && <p className="st-empty">No properties yet.{canWrite && <> <button className="st-btn st-btn--soft" style={{ marginLeft: 8 }} onClick={create}>Add your first</button></>}</p>}
      </div>

      {isAdmin && (
      <div className="st-card" style={{ marginTop: 16 }}>
        <div className="st-card-head">
          <h2>Directors</h2>
          <span className="st-muted" style={{ fontSize: 11.5 }}>many-to-many: one director, several properties · one property, several directors</span>
        </div>
        {dirData?.items.map((a2) => (
          <div key={a2.id} className="st-row" style={{ display: "grid", gridTemplateColumns: "1.2fr 1.2fr auto", gap: 12, alignItems: "center" }}>
            <span className="st-strong">{a2.director}</span>
            <span className="st-muted">directs {a2.property}</span>
            <button className="st-btn st-btn--danger" onClick={async () => {
              if (!await dlg.confirm({ title: `Remove ${a2.director} from ${a2.property}?`, body: "They'll stop seeing this property in their oversight view.", confirmLabel: "Remove", tone: "danger" })) return;
              try { const r = await api.removeDirectorAssignment(a2.id) as { message: string }; flash(r.message); } catch (e) { flash((e as Error).message); } }}>Remove</button>
          </div>
        ))}
        {dirData && dirData.items.length === 0 && <p className="st-empty">No directorships assigned yet.</p>}
        <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1.2fr auto", gap: 10, alignItems: "flex-end", marginTop: 12 }}>
          <div><label className="st-lbl">Director</label>
            <select className="st-in" value={dirForm.directorUserId} onChange={(e) => setDirForm({ ...dirForm, directorUserId: e.target.value })}>
              <option value="" disabled>Pick a director…</option>
              {dirData?.directors.map((d) => <option key={d.id} value={d.id}>{d.fullName}</option>)}
            </select>
          </div>
          <div><label className="st-lbl">Property</label>
            <select className="st-in" value={dirForm.propertyId} onChange={(e) => setDirForm({ ...dirForm, propertyId: e.target.value })}>
              <option value="" disabled>Pick a property…</option>
              {dirData?.properties.map((pr) => <option key={pr.id} value={pr.id}>{pr.name}</option>)}
            </select>
          </div>
          <button className="st-btn" disabled={!dirForm.directorUserId || !dirForm.propertyId}
            onClick={async () => { try { const r = await api.assignDirector(dirForm) as { message: string }; flash(r.message); setDirForm({ directorUserId: "", propertyId: "" }); } catch (e) { flash((e as Error).message); } }}>
            + Assign
          </button>
        </div>
      </div>
      )}

      {toast && <div className="st-toast">{toast}</div>}
      <style dangerouslySetInnerHTML={{ __html: `
        .st-prop-grid { grid-template-columns: 1.5fr .4fr 1.2fr 1.1fr .9fr auto; }
        .st-mgrsel { padding:7px 9px; font-size:12.5px; max-width:170px; }
        .st-occwrap { display:flex; align-items:center; gap:10px; }
        .st-occbar { flex:1; max-width:110px; height:6px; border-radius:99px; background:var(--paper); overflow:hidden; }
        .st-occbar div { height:100%; background:linear-gradient(90deg,#14B8A6,#0F766E); border-radius:99px; transition:width .8s cubic-bezier(.2,.7,.2,1); }
        .st-occbar div.is-mid { background:linear-gradient(90deg,#FBBF24,#D97706); }
        .st-occbar div.is-lo { background:linear-gradient(90deg,#FB7185,#E11D48); }
      ` }} />
    </div>
  );
}
