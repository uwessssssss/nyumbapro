"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { useRole } from "@/lib/useRole";
import { useDialog } from "@/components/Dialogs";
import { api, type Property } from "@/lib/api";
import { staffStyles, rowDelay, kes } from "@/lib/staffTheme";
import { Skeleton } from "@/components/TableKit";
import { EmptyState } from "@/components/DataViz";
import { Icon } from "@/components/Icons";
import { Kpi, KpiRow } from "@/components/Kpi";

type WaterRow = { unitId: string; unitNumber: string; property: string; occupied: boolean; lastReading: number | null; lastPeriod: string | null; thisPeriodReading: number | null; thisPeriodConsumption: number | null; rateKes: number };
type Opts = { tenants: { id: string; fullName: string }[]; units: { id: string; label: string; rentAmount: number }[] };

/** The units operational hub: move tenants in, review rents, record water
 *  readings, declare vacancies to brokers. Admin/Manager/Accountant. */
export default function UnitsPage() {
  const dlg = useDialog();
  const role = useRole();
  const isFinanceR = role === "Admin" || role === "Accountant";
  // Directors are oversight-only: they see units, rent and water, but don't edit.
  const canWrite = role === "Admin" || role === "Manager" || role === "Accountant";
  const [board, setBoard] = useState<WaterRow[]>([]);
  const [period, setPeriod] = useState("");
  const [defaultRate, setDefaultRate] = useState(150);
  const [opts, setOpts] = useState<Opts>({ tenants: [], units: [] });
  const [tenantByUnit, setTenantByUnit] = useState<Record<string, string | null>>({});
  const [leaseByUnit, setLeaseByUnit] = useState<Record<string, string | null>>({});
  const [readingInput, setReadingInput] = useState<Record<string, string>>({});
  const [moveIn, setMoveIn] = useState<Record<string, string>>({});   // unitId → tenantId
  const [err, setErr] = useState<string | null>(null);
  const { toast, flash } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [props, setProps] = useState<Property[]>([]);
  const [uf, setUf] = useState({ propertyId: "", unitNumber: "", bedrooms: "1", rentKes: "", serviceChargeKes: "", depositKes: "" });
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const [w, o, t, pr] = await Promise.all([api.waterBoard(), api.newLeaseOptions(), api.tenants({ pageSize: 500 }), api.properties()]);
      setProps(pr.items);
      setUf((x) => ({ ...x, propertyId: x.propertyId || pr.items[0]?.id || "" }));
      setBoard(w.items); setPeriod(w.period); setDefaultRate(w.defaultRateKes); setOpts(o);
      const tb: Record<string, string | null> = {}; const lb: Record<string, string | null> = {};
      for (const tn of t.items) if (tn.unitNumber) { tb[tn.unitNumber] = tn.fullName; lb[tn.unitNumber] = tn.leaseId; }
      setTenantByUnit(tb); setLeaseByUnit(lb);
    } catch (e) { setErr((e as Error).message); } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    try { const r = await fn() as { message: string }; flash(r.message); await load(); }
    catch (e) { flash((e as Error).message); } finally { setBusy(null); }
  }

  async function doMoveIn(unitId: string, rentKes: number) {
    const tenantId = moveIn[unitId];
    if (!tenantId) { flash("Pick a tenant to move in first."); return; }
    const tenant = opts.tenants.find((t) => t.id === tenantId);
    const unit = opts.units.find((u) => u.id === unitId);
    const today = new Date().toISOString().slice(0, 10);
    // A lease is a contract: show the terms and let staff set them, instead of
    // committing "today, 12 months, one month's deposit" on a single click.
    const res = await dlg.form({
      title: `Move ${tenant?.fullName ?? "tenant"} in`,
      body: unit ? `${unit.label}` : undefined,
      fields: [
        { name: "start", label: "Lease starts", type: "date", defaultValue: today, required: true, half: true },
        { name: "months", label: "Term", type: "number", defaultValue: "12", suffix: "months", required: true, half: true },
        { name: "rent", label: "Monthly rent", type: "number", defaultValue: String(Math.round(rentKes)), suffix: "KES", required: true, half: true },
        { name: "deposit", label: "Security deposit", type: "number", defaultValue: String(Math.round(rentKes)), suffix: "KES", half: true,
          hint: "Many landlords take two months — change it if so. It's recorded as held and refunded at move-out." },
        { name: "utility", label: "Water / utility deposit", type: "number", defaultValue: "0", suffix: "KES" },
        { name: "occ", label: "Tenancy type", type: "select", options: [
          { value: "TenantOfCompany", label: "Let by the company" },
          { value: "TenantOfOwner", label: "Let for the owner" },
          { value: "OwnerOccupied", label: "Owner lives here" },
        ] },
      ],
      confirmLabel: "Create lease",
    });
    if (!res) return;
    const months = Math.max(1, Math.round(Number(res.months) || 12));
    const start = new Date(res.start + "T00:00:00");
    const end = new Date(start); end.setMonth(end.getMonth() + months); end.setDate(end.getDate() - 1);
    run("in" + unitId, () => api.createLease({
      tenantId, unitId, startDate: start.toISOString(), endDate: end.toISOString(),
      rentKes: Number(res.rent), depositKes: Number(res.deposit) || 0, utilityDepositKes: Number(res.utility) || 0,
      occupancyType: res.occ,
    }).then((r) => { setMoveIn((m) => ({ ...m, [unitId]: "" })); return r; }));
  }

  async function doRentReview(unitNumber: string, currentRent: number) {
    const leaseId = leaseByUnit[unitNumber];
    if (!leaseId) { flash("No active lease on that unit."); return; }
    const res = await dlg.form({
      title: `Review rent · ${unitNumber}`,
      lines: [{ label: "Current rent", value: `KES ${currentRent.toLocaleString("en-KE")}/month` }],
      fields: [
        { name: "rent", label: "New monthly rent", type: "number", required: true, suffix: "KES",
          defaultValue: String(currentRent) },
        { name: "reason", label: "Reason", type: "textarea", required: true,
          placeholder: "Market adjustment after the annual review…",
          hint: "This goes into the audit trail and is sent to the tenant on WhatsApp." },
      ],
      confirmLabel: "Apply new rent",
    });
    if (!res) return;
    run("rr" + unitNumber, () => api.rentReview(leaseId, { newRentKes: Number(res.rent), reason: res.reason }));
  }

  function doReading(u: WaterRow) {
    const v = readingInput[u.unitId];
    if (!v) return;
    run("wr" + u.unitId, () => api.recordWaterReading({ unitId: u.unitId, currentReading: Number(v) })
      .then((r) => { setReadingInput({ ...readingInput, [u.unitId]: "" }); return r; }));
  }

  function saveAllReadings() {
    const items = Object.entries(readingInput)
      .filter(([, v]) => v !== "")
      .map(([unitId, v]) => ({ unitId, currentReading: Number(v) }));
    if (items.length === 0) { flash("Type readings into the boxes first."); return; }
    run("bulk", () => api.bulkWaterReadings(items).then((r) => { setReadingInput({}); return r; }));
  }

  function doDeclareVacancy(u: WaterRow, askingRent: number) {
    run("dv" + u.unitId, () => api.addVacancy({ unitId: u.unitId, askingRent, availableFrom: new Date().toISOString() }));
  }

  function addUnit() {
    run("addunit", () => api.createUnit({
      propertyId: uf.propertyId, unitNumber: uf.unitNumber.trim(),
      bedrooms: Number(uf.bedrooms) || 0, rentKes: Number(uf.rentKes) || 0,
      serviceChargeKes: Number(uf.serviceChargeKes) || 0, depositKes: Number(uf.depositKes) || 0,
    }).then((r) => { setUf({ ...uf, unitNumber: "", rentKes: "", serviceChargeKes: "", depositKes: "" }); return r; }));
  }

  // ── CSV import (Excel: File → Save As → CSV) ──────────────────────────
  function parseCsv(text: string): string[][] {
    return text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
      .map((l) => l.split(",").map((c) => c.trim().replace(/^"|"$/g, "")));
  }
  function looksLikeHeader(row: string[]) {
    return row.some((c) => /property|unit|read|rent|bed/i.test(c) && !/^\d/.test(c));
  }
  async function importCsv(kind: "units" | "water", text: string) {
    const rows = parseCsv(text);
    if (rows.length === 0) { flash("Nothing to import — the file looks empty."); return; }
    const data = looksLikeHeader(rows[0]) ? rows.slice(1) : rows;
    try {
      if (kind === "units") {
        const items = data.map((r) => ({
          propertyName: r[0] ?? "", unitNumber: r[1] ?? "", bedrooms: Number(r[2]) || 0,
          rentKes: Number(r[3]) || 0, serviceChargeKes: Number(r[4]) || 0, depositKes: Number(r[5]) || 0,
        }));
        const res = await api.bulkUnits(items) as { message: string };
        flash(res.message);
      } else {
        const items = data.map((r) => ({ unitNumber: r[0] ?? "", currentReading: Number(r[1]) || 0 }));
        const res = await api.bulkWaterReadings(items) as { message: string };
        flash(res.message);
      }
      await load();
    } catch (e) { flash((e as Error).message); }
  }
  function onCsvFile(kind: "units" | "water", file: File | null) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => importCsv(kind, String(reader.result ?? ""));
    reader.readAsText(file);
  }
  function template(kind: "units" | "water") {
    const body = kind === "units"
      ? "property,unit_number,bedrooms,rent_kes,service_charge_kes,deposit_kes\nKileleshwa Gardens,C-301,2,55000,3000,55000"
      : "unit_number,current_reading\nB-204,1262";
    const a2 = document.createElement("a");
    a2.href = "data:text/csv;charset=utf-8," + encodeURIComponent(body);
    a2.download = kind === "units" ? "units-template.csv" : "water-readings-template.csv";
    a2.click();
  }

  const rentOf = (unitId: string) => opts.units.find((x) => x.id === unitId)?.rentAmount ?? 0;

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />
      <header className="st-head">
        <div>
          <p className="st-eyebrow">Operations</p>
          <h1 className="st-title">Units</h1>
          <p className="st-sub">Move tenants in, review rents, record {period} water readings (default KES {defaultRate}/unit — change it in Settings), and declare vacancies to brokers.</p>
        </div>
      </header>

      {err && <div className="st-err" style={{ marginBottom: 14 }}>{err}</div>}

      {board.length > 0 && (() => {
        const occ = board.filter((u) => u.occupied).length;
        const vac = board.length - occ;
        const read = board.filter((u) => u.occupied && u.thisPeriodReading !== null).length;
        const water = board.reduce((t, u) => t + (u.thisPeriodConsumption ?? 0) * u.rateKes, 0);
        return (
          <KpiRow>
            <Kpi tone="sky" icon="door" label="Units" value={board.length} format="count" sub={`${occ} let · across ${new Set(board.map((u) => u.property)).size} propert${new Set(board.map((u) => u.property)).size === 1 ? "y" : "ies"}`}
              bar={board.length ? occ / board.length : 0} />
            <Kpi tone={vac ? "rose" : "teal"} icon="building" label="Vacant" value={vac} format="count"
              sub={vac ? "declare them to brokers below" : "every door is let"} />
            <Kpi tone={read < occ ? "amber" : "teal"} icon="calculator" label={`Water read · ${period}`} value={occ ? (read / occ) * 100 : 100} format="pct"
              sub={`${read} of ${occ} occupied units${read < occ ? " — bill goes out without water" : ""}`} bar={occ ? read / occ : 1} />
            <Kpi tone="violet" icon="receipt" label="Water to bill" value={water} sub={`at your rates, ${period}`} />
          </KpiRow>
        );
      })()}

      {!canWrite && (
        <div className="st-readonly">
          <span className="st-readonly-dot" />
          <span><b>Oversight view</b> — you can review everything here, but changes are made by the operating team.</span>
        </div>
      )}
      {canWrite && (
      <div className="st-card" style={{ marginBottom: 16 }}>
        <div className="st-card-head"><h2>Add a unit</h2><span className="st-muted" style={{ fontSize: 11.5 }}>counts against your plan&apos;s quota</span></div>
        <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr .7fr 1fr 1fr 1fr auto", gap: 10, alignItems: "flex-end" }}>
          <div><label className="st-lbl">Property</label>
            <select className="st-in" value={uf.propertyId} onChange={(e) => setUf({ ...uf, propertyId: e.target.value })}>
              {props.map((pr) => <option key={pr.id} value={pr.id}>{pr.name}</option>)}
            </select>
          </div>
          <div><label className="st-lbl">Unit no.</label><input className="st-in" value={uf.unitNumber} onChange={(e) => setUf({ ...uf, unitNumber: e.target.value })} placeholder="C-301" /></div>
          <div><label className="st-lbl">Beds</label><input className="st-in" type="number" min={0} value={uf.bedrooms} onChange={(e) => setUf({ ...uf, bedrooms: e.target.value })} /></div>
          <div><label className="st-lbl">Rent (KES)</label><input className="st-in" value={uf.rentKes} onChange={(e) => setUf({ ...uf, rentKes: e.target.value })} /></div>
          <div><label className="st-lbl">Service ch.</label><input className="st-in" value={uf.serviceChargeKes} onChange={(e) => setUf({ ...uf, serviceChargeKes: e.target.value })} /></div>
          <div><label className="st-lbl">Deposit</label><input className="st-in" value={uf.depositKes} onChange={(e) => setUf({ ...uf, depositKes: e.target.value })} /></div>
          <button className="st-btn" disabled={!uf.propertyId || !uf.unitNumber || !uf.rentKes || busy !== null} onClick={addUnit}>+ Add</button>
        </div>
      </div>
      )}

      <div className="st-card" style={{ marginBottom: 16 }}>
        <div className="st-card-head">
          <h2>Import from CSV</h2>
          <span className="st-muted" style={{ fontSize: 11.5 }}>Excel users: File → Save As → CSV. Duplicates are skipped, never errors.</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <div style={{ border: "1px dashed var(--line, #E0DACB)", borderRadius: 12, padding: "14px 16px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
              <span className="st-strong" style={{ fontSize: 13.5 }}>🏢 Units</span>
              <button className="st-btn st-btn--ghost" onClick={() => template("units")}>Template</button>
            </div>
            <p className="st-muted" style={{ fontSize: 11.5, margin: "0 0 10px" }}>property, unit_number, bedrooms, rent_kes, service_charge_kes, deposit_kes</p>
            <input type="file" accept=".csv,text/csv" onChange={(e) => onCsvFile("units", e.target.files?.[0] ?? null)} style={{ fontSize: 12 }} />
          </div>
          <div style={{ border: "1px dashed var(--line, #E0DACB)", borderRadius: 12, padding: "14px 16px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
              <span className="st-strong" style={{ fontSize: 13.5 }}>💧 Water readings</span>
              <button className="st-btn st-btn--ghost" onClick={() => template("water")}>Template</button>
            </div>
            <p className="st-muted" style={{ fontSize: 11.5, margin: "0 0 10px" }}>unit_number, current_reading — for {period || "this month"}</p>
            <input type="file" accept=".csv,text/csv" onChange={(e) => onCsvFile("water", e.target.files?.[0] ?? null)} style={{ fontSize: 12 }} />
          </div>
        </div>
      </div>

      <div className="st-card" style={{ padding: "6px 6px 10px" }}>
        {canWrite && (
        <div style={{ display: "flex", justifyContent: "flex-end", padding: "8px 10px 2px" }}>
          <button className="st-btn st-btn--soft" disabled={busy !== null} onClick={saveAllReadings}>💧 Save all typed readings</button>
        </div>
        )}
        <div className="st-thead st-un-grid">
          <span>Unit</span><span>Tenant</span><span>Water · last → now</span><span>Rent actions</span><span>Vacancy</span>
        </div>
        {loading && <Skeleton rows={5} cols="1fr 1fr 1.5fr 1.4fr 1fr" />}
        {!loading && board.length === 0 && (
          <EmptyState icon={<Icon name="door" size={20} />} title="No units yet"
            hint={props.length === 0
              ? "Units live inside a property, so start there. Once a property exists you can add its doors here."
              : "Add your first unit using the form above. Each unit tracks rent, service charge, water readings and its tenant."}
            action={props.length === 0 ? { label: "Add a property", href: "/properties" } : undefined} />
        )}
        {!loading && board.map((u, i) => {
          const tenant = tenantByUnit[u.unitNumber];
          const recorded = u.thisPeriodReading != null;
          return (
            <div key={u.unitId} className="st-row st-un-grid" style={rowDelay(i)}>
              <div>
                <span className="st-strong">{u.unitNumber}</span>
                <div className="st-muted" style={{ fontSize: 11.5 }}>{u.property}</div>
              </div>
              <span>{u.occupied ? (tenant ?? "Occupied") : <span className="st-tag st-tag--warn">Vacant</span>}</span>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <span className="st-muted st-num" style={{ fontSize: 12 }}>{u.lastReading ?? "—"}</span>
                {recorded ? (
                  <span className="st-tag st-tag--ok">{u.thisPeriodReading} · {u.thisPeriodConsumption} used</span>
                ) : canWrite ? (
                  <>
                    <input className="st-in" style={{ width: 90, padding: "6px 8px", fontSize: 12.5 }} placeholder="reading"
                      value={readingInput[u.unitId] ?? ""} onChange={(e) => setReadingInput({ ...readingInput, [u.unitId]: e.target.value })} />
                    <button className="st-btn st-btn--soft" disabled={!readingInput[u.unitId] || busy !== null} onClick={() => doReading(u)}>Save</button>
                  </>
                ) : (
                  <span className="st-muted" style={{ fontSize: 12 }}>not yet read</span>
                )}
              </div>
              <span>
                {u.occupied
                  ? (isFinanceR ? <button className="st-btn st-btn--ghost" disabled={busy !== null} onClick={() => doRentReview(u.unitNumber, rentOf(u.unitId) || 0)}>Change rent</button> : <span className="st-muted" style={{ fontSize: 12 }}>—</span>)
                  : (
                    <span style={{ display: "inline-flex", gap: 6 }}>
                      <select className="st-in" style={{ maxWidth: 150, padding: "6px 8px", fontSize: 12 }} value={moveIn[u.unitId] ?? ""}
                        onChange={(e) => setMoveIn({ ...moveIn, [u.unitId]: e.target.value })}>
                        <option value="" disabled>Move in…</option>
                        {opts.tenants.map((t) => <option key={t.id} value={t.id}>{t.fullName}</option>)}
                      </select>
                      <button className="st-btn" disabled={!moveIn[u.unitId] || busy !== null} onClick={() => doMoveIn(u.unitId, rentOf(u.unitId))}>Move in</button>
                    </span>
                  )}
              </span>
              <span>
                {!u.occupied && <button className="st-btn st-btn--ghost" disabled={busy !== null}
                  onClick={() => doDeclareVacancy(u, rentOf(u.unitId))}>Declare to brokers</button>}
              </span>
            </div>
          );
        })}
      </div>

      {toast && <div className="st-toast">{toast}</div>}
      <style dangerouslySetInnerHTML={{ __html: `.st-un-grid { grid-template-columns: 1fr 1fr 1.5fr 1.4fr 1fr; }` }} />
    </div>
  );
}
