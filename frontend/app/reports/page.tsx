"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import {
  api, type ReportRow, type ReportTotals, type CombinedRow, type EscalationItem,
} from "@/lib/api";
import { useRole } from "@/lib/useRole";
import { staffStyles, rowDelay, kes } from "@/lib/staffTheme";
import { Kpi, KpiRow } from "@/components/Kpi";
import { useDialog } from "@/components/Dialogs";

type Tab = "rent" | "service-charge" | "water" | "combined";
const TABS: { id: Tab; label: string }[] = [
  { id: "rent", label: "Rent" },
  { id: "service-charge", label: "Service charge" },
  { id: "water", label: "Water" },
  { id: "combined", label: "Combined" },
];

/**
 * Monthly reports + the automation engine (architecture §4 + §5.1).
 * The empty state IS the demo: run billing, watch the reports fill.
 */
export default function ReportsPage() {
  const role = useRole();
  const isAdminR = role === "Admin";
  const canRunBilling = role === "Admin" || role === "Manager";
  const canApproveEvict = role === "Admin" || role === "Director";
  const [tab, setTab] = useState<Tab>("rent");
  const [period, setPeriod] = useState(new Date().toISOString().slice(0, 7));
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [combined, setCombined] = useState<CombinedRow[]>([]);
  const [totals, setTotals] = useState<ReportTotals | null>(null);
  const [escalations, setEscalations] = useState<EscalationItem[] | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { toast, flash } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const dlg = useDialog();

  useEffect(() => {
    fetch("/api/auth/me").then((r) => r.ok ? r.json() : null).then((me) => setIsAdmin(me?.role === "Admin")).catch(() => {});
  }, []);

  async function load() {
    setErr(null);
    const q = `period=${period}${search ? `&search=${encodeURIComponent(search)}` : ""}`;
    try {
      if (tab === "combined") {
        const d = await api.reportCombined(q);
        setCombined(d.rows); setTotals(d.totals);
      } else {
        const d = await api.reportMonthly(tab, q);
        setRows(d.rows); setTotals(d.totals);
      }
    } catch (e) { setErr((e as Error).message); }
  }
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [tab, period]);

  // Each of these acts on EVERY lease or tenant at once — say exactly what will
  // happen before it does. They used to fire on a single click.
  const CONFIRM: Record<string, { title: string; body: string; label: string; danger?: boolean }> = {
    bill: { title: "Run billing for this month?", body: "Creates this month's invoice for every active lease — rent, service charge and any water read so far. Leases already billed this month are skipped, so running it twice is safe.", label: "Run billing" },
    pen: { title: "Apply late-payment penalties?", body: "Adds the penalty from Settings to every unpaid invoice past its due date. Each invoice is penalised at most once. Tenants will see it on their statement.", label: "Apply penalties", danger: true },
    rcp: { title: "Generate receipts?", body: "Issues a receipt for every matched payment that doesn't have one yet, and texts it if SMS receipts are on.", label: "Generate receipts" },
    alloc: { title: "Lock payment allocations?", body: "Saves how each payment was split across rent, service charge, water and penalties, so later reports use the same split. Safe to repeat.", label: "Lock allocations" },
  };
  async function run(name: string, fn: () => Promise<{ message: string }>) {
    const c = CONFIRM[name];
    if (c && !(await dlg.confirm({ title: c.title, body: c.body, confirmLabel: c.label, tone: c.danger ? "danger" : undefined }))) return;
    setBusy(name);
    try { const r = await fn(); flash(r.message); await load(); }
    catch (e) { flash((e as Error).message); } finally { setBusy(null); }
  }
  async function escalate() {
    if (!(await dlg.confirm({ title: "Move overdue tenants up the ladder?", body: "Each tenant past their next threshold moves one step: reminder → notice → demand → legal warning → eviction. Reminders and notices are sent as they move.", confirmLabel: "Escalate" }))) return;
    setBusy("escalate");
    try { const r = await api.escalateDebt(); flash(r.message); setEscalations(r.items); }
    catch (e) { flash((e as Error).message); } finally { setBusy(null); }
  }

  const empty = tab === "combined" ? combined.length === 0 : rows.length === 0;

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />

      <header className="st-head">
        <div>
          <p className="st-eyebrow">Reports</p>
          <h1 className="st-title">Monthly reports</h1>
          <p className="st-sub">Billed vs paid vs balance, straight from the invoice ledger. Search by tenant, phone, or unit.</p>
        </div>
        <a href={`/api/export/monthly/${tab}?period=${period}${search ? `&search=${encodeURIComponent(search)}` : ""}`}>
          <button className="st-btn st-btn--soft">⬇ Download Excel</button>
        </a>
      </header>

      {/* automation engine — admin only */}
      {(isAdmin || canRunBilling) && (
        <div className="st-card rp-auto" style={{ marginBottom: 16 }}>
          <div className="st-card-head" style={{ marginBottom: 10 }}>
            <h2>Month-end runs</h2>
            <span className="st-muted" style={{ fontSize: 12 }}>each asks before it acts</span>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {canRunBilling && <button className="st-btn" onClick={() => run("bill", api.runBilling)} disabled={!!busy}>{busy === "bill" ? "Running…" : "Run billing"}</button>}
            {isAdminR && <button className="st-btn st-btn--soft" onClick={() => run("pen", api.applyPenalties)} disabled={!!busy}>{busy === "pen" ? "Applying…" : "Apply penalties"}</button>}
            {isAdminR && <button className="st-btn st-btn--soft" onClick={escalate} disabled={!!busy}>{busy === "escalate" ? "Checking…" : "Escalate debt"}</button>}
            {isAdminR && <button className="st-btn st-btn--soft" onClick={() => run("rcp", api.generateReceipts)} disabled={!!busy}>{busy === "rcp" ? "Generating…" : "Generate receipts"}</button>}
            {isAdminR && <button className="st-btn st-btn--soft" onClick={() => run("alloc", api.persistAllocations)} disabled={!!busy}>{busy === "alloc" ? "Locking…" : "Lock allocations"}</button>}
          </div>
          {escalations !== null && escalations.length > 0 && (
            <div style={{ marginTop: 14 }}>
              {escalations.map((e, i) => (
                <div key={i} className="st-esc" style={rowDelay(i)}>
                  <span className={`st-tag ${e.level >= 4 ? "st-tag--neg" : e.level === 1 ? "st-tag--ok" : "st-tag--warn"}`}>L{e.level} · {e.stage}</span>
                  <span className="st-strong">{e.tenantName}</span>
                  <span className="st-muted">{e.unitNumber} · {e.daysOverdue}d overdue · {e.action}</span>
                  <span className="st-num st-strong st-neg" style={{ marginLeft: "auto" }}>{kes(e.balanceKes)}</span>
                  {e.level === 5 && canApproveEvict && (
                    <button className="st-btn" disabled={!!busy}
                      onClick={async () => {
                        if (!(await dlg.confirm({ title: `Approve eviction of ${e.tenantName}?`, body: `${e.unitNumber} · ${kes(e.balanceKes)} owed, ${e.daysOverdue} days overdue. This authorises legal eviction proceedings and is recorded against your name.`, confirmLabel: "Approve eviction", tone: "danger" }))) return;
                        run("evict" + i, () => api.approveEviction(e.tenantRecordId) as Promise<{ message: string }>);
                      }}>
                      Approve eviction
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* filters */}
      <div className="st-card" style={{ marginBottom: 16, display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <label className="st-lbl">Period</label>
          <input className="st-in" type="month" value={period} onChange={(e) => setPeriod(e.target.value)} style={{ width: 170 }} />
        </div>
        <div style={{ flex: 1, minWidth: 200 }}>
          <label className="st-lbl">Search tenant / phone / unit</label>
          <input className="st-in" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === "Enter" && load()} placeholder="Mary · 0722 · B-204" />
        </div>
        <button className="st-btn st-btn--ghost" onClick={load}>Apply filters</button>
      </div>

      {totals && (
        <KpiRow>
          <Kpi tone="violet" icon="receipt" label={`Billed · ${new Date(period + "-01").toLocaleDateString("en-KE", { month: "short", year: "numeric" })}`} value={totals.billed}
            sub={TABS.find((t) => t.id === tab)?.label ?? ""} />
          <Kpi tone="teal" icon="trending" label="Paid" value={totals.paid} sub="allocated to these bills" />
          <Kpi tone={totals.balance > 0 ? "rose" : "teal"} icon="calculator" label="Balance" value={totals.balance}
            sub={totals.balance > 0 ? "still owed on this period" : "fully collected"} />
          <Kpi tone={totals.billed && totals.paid / totals.billed >= 0.9 ? "teal" : "amber"} icon="target" label="Collection rate"
            value={totals.billed ? (totals.paid / totals.billed) * 100 : 0} format="pct" bar={totals.billed ? totals.paid / totals.billed : 0}
            sub={totals.billed ? `${kes(totals.paid)} of ${kes(totals.billed)}` : "nothing billed yet"} />
        </KpiRow>
      )}

      <nav className="st-rtabs">
        {TABS.map((t) => (
          <button key={t.id} className={`st-rtab ${tab === t.id ? "is-on" : ""}`} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </nav>

      {err && <div className="st-err" style={{ marginBottom: 14 }}>{err}</div>}

      <div className="st-card" style={{ padding: "6px 6px 10px" }}>
        {empty && (
          <p className="st-empty">
            No invoices for {period}.{isAdmin ? " Hit “Run billing” above — the engine generates Rent + Service charge + Water invoices for every active lease, then this fills in." : " Ask an admin to run billing for this period."}
          </p>
        )}

        {!empty && tab !== "combined" && (
          <>
            <div className="st-thead st-rep-grid">
              <span>Tenant</span><span>Unit</span><span className="st-r">Billed</span><span className="st-r">Paid</span><span className="st-r">Balance</span>
            </div>
            {rows.map((r, i) => (
              <div key={i} className="st-row st-rep-grid" style={rowDelay(i)}>
                <div><span className="st-strong">{r.tenantName}</span><div className="st-muted" style={{ fontSize: 11 }}>{r.phone}</div></div>
                <span>{r.unitNumber}</span>
                <span className="st-r st-num">{kes(r.billedKes)}</span>
                <span className="st-r st-num st-ok">{kes(r.paidKes)}</span>
                <span className={`st-r st-num st-strong ${r.balanceKes > 0 ? "st-neg" : ""}`}>{kes(r.balanceKes)}</span>
              </div>
            ))}
          </>
        )}

        {!empty && tab === "combined" && (
          <>
            <div className="st-thead st-comb-grid">
              <span>Tenant</span><span>Unit</span><span className="st-r">Rent</span><span className="st-r">SC</span><span className="st-r">Water</span><span className="st-r">Penalty</span><span className="st-r">Balance</span>
            </div>
            {combined.map((r, i) => (
              <div key={i} className="st-row st-comb-grid" style={rowDelay(i)}>
                <span className="st-strong">{r.tenantName}</span>
                <span>{r.unitNumber}</span>
                <span className="st-r st-num">{kes(r.rentPaid)}<em className="st-of">/{kes(r.rentBilled)}</em></span>
                <span className="st-r st-num">{kes(r.scPaid)}<em className="st-of">/{kes(r.scBilled)}</em></span>
                <span className="st-r st-num">{kes(r.waterPaid)}<em className="st-of">/{kes(r.waterBilled)}</em></span>
                <span className="st-r st-num">{r.penaltyKes > 0 ? kes(r.penaltyKes) : "—"}</span>
                <span className={`st-r st-num st-strong ${r.balanceKes > 0 ? "st-neg" : ""}`}>{kes(r.balanceKes)}</span>
              </div>
            ))}
          </>
        )}

        {!empty && totals && (
          <div className="st-totrow">
            <span>TOTAL</span>
            <span className="st-num">billed {kes(totals.billed)}</span>
            <span className="st-num st-ok">paid {kes(totals.paid)}</span>
            <span className={`st-num st-strong ${totals.balance > 0 ? "st-neg" : ""}`}>balance {kes(totals.balance)}</span>
          </div>
        )}
      </div>

      {toast && <div className="st-toast">{toast}</div>}
      <style dangerouslySetInnerHTML={{ __html: `
        .st-rtabs { display:flex; gap:2px; border-bottom:1px solid var(--line); margin-bottom:16px; }
        .st-rtab { background:none; border:none; padding:10px 15px; font-size:13.5px; font-family:'Inter',sans-serif; color:var(--ink2); cursor:pointer; border-bottom:2px solid transparent; margin-bottom:-1px; transition:color .16s; }
        .st-rtab:hover { color:var(--ink); }
        .st-rtab.is-on { color:var(--teal); font-weight:600; border-bottom-color:var(--teal); }
        .st-rep-grid { grid-template-columns: 1.5fr .7fr 1fr 1fr 1fr; }
        .st-comb-grid { grid-template-columns: 1.3fr .6fr 1.1fr 1fr 1fr .8fr 1fr; }
        .st-of { font-style:normal; font-size:10.5px; color:var(--ink2); }
        .st-esc { display:flex; align-items:center; gap:12px; padding:10px 6px; border-bottom:1px solid var(--paper); font-size:13px; opacity:0; animation:stin .4s ease forwards; }
        .st-totrow { display:flex; gap:22px; justify-content:flex-end; padding:14px 16px 8px; font-size:13px; font-weight:600; border-top:2px solid var(--line); margin-top:4px; font-family:'Space Grotesk',sans-serif; }
      ` }} />
    </div>
  );
}
