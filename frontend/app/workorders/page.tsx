"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { api, type WorkOrder } from "@/lib/api";
import { staffStyles, kes } from "@/lib/staffTheme";
import { useDialog } from "@/components/Dialogs";
import { useRole } from "@/lib/useRole";
import { Skeleton } from "@/components/TableKit";
import { EmptyState, CountUp } from "@/components/DataViz";
import { Icon } from "@/components/Icons";

type Board = Awaited<ReturnType<typeof api.workorders>>;

const PRIORITY_TONE: Record<string, string> = {
  Emergency: "st-tag--neg", Urgent: "st-tag--warn", Normal: "", Low: "st-tag--muted",
};

/** Maintenance as a work-order board: triage, SLA clock, vendor, cost, close. */
export default function WorkOrdersPage() {
  const dlg = useDialog();
  const role = useRole();
  const canTriage = role === "Admin" || role === "Manager";
  const canClose = role === "Admin" || role === "Accountant";
  const [board, setBoard] = useState<Board | null>(null);
  const [vendors, setVendors] = useState<{ id: string; name: string; trades: string }[]>([]);
  const [status, setStatus] = useState("all");
  const [priority, setPriority] = useState("all");
  const [loading, setLoading] = useState(true);
  const { toast, flash } = useToast();
  async function load() {
    setLoading(true);
    try { setBoard(await api.workorders({ status, priority })); }
    catch (e) { flash((e as Error).message); }
    setLoading(false);
  }
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [status, priority]);
  useEffect(() => { api.vendors().then((d) => setVendors(d.items)).catch(() => {}); }, []);

  async function triage(w: WorkOrder) {
    const vendorOptions = vendors.map((v, i) => `${i + 1}. ${v.name}${v.trades ? ` (${v.trades})` : ""}`).join("\n");
    const res = await dlg.form({
      title: `Triage · ${w.unitNumber}`,
      body: w.title,
      fields: [
        { name: "priority", label: "Priority", required: true, defaultValue: w.priority || "Normal",
          hint: "Emergency = 4h SLA · Urgent = 24h · Normal = 3 days · Low = 1 week" },
        { name: "vendorN", label: "Assign vendor (number, optional)", placeholder: "Leave blank to assign later",
          hint: vendors.length > 0 ? vendorOptions : "No vendors yet — add them under Vendors." },
        { name: "quote", label: "Quoted cost", type: "number", suffix: "KES", placeholder: "Optional estimate" },
        { name: "note", label: "Internal note", type: "textarea", placeholder: "Staff-only — never shown to tenant or vendor" },
      ],
      confirmLabel: "Save triage",
    });
    if (!res) return;
    const picked = res.vendorN ? vendors[Number(res.vendorN) - 1] : undefined;
    try {
      const r = await api.woTriage(w.id, {
        priority: res.priority,
        vendorId: picked?.id,
        quotedCostKes: res.quote ? Number(res.quote) : undefined,
        internalNote: res.note || undefined,
      }) as { message: string };
      flash(r.message); await load();
    } catch (e) { flash((e as Error).message); }
  }

  async function resolve(w: WorkOrder) {
    const res = await dlg.form({
      title: `Resolve · ${w.unitNumber}`,
      body: "Record what was done and the final cost. The office signs off and closes afterward.",
      fields: [
        { name: "note", label: "What was done", type: "textarea", required: true, placeholder: "Replaced the mixer tap and re-sealed the sink." },
        { name: "cost", label: "Actual cost", type: "number", suffix: "KES", placeholder: "Optional" },
      ],
      confirmLabel: "Mark resolved",
    });
    if (!res) return;
    try {
      const r = await api.woResolve(w.id, { resolutionNote: res.note, actualCostKes: res.cost ? Number(res.cost) : undefined }) as { message: string };
      flash(r.message); await load();
    } catch (e) { flash((e as Error).message); }
  }

  async function close(w: WorkOrder) {
    const res = await dlg.form({
      title: `Close · ${w.unitNumber}`,
      body: w.actualCostKes ? `Recorded cost: ${kes(w.actualCostKes)}. Closing raises an expense against the property.` : "No cost recorded. Add one if the vendor billed for it.",
      lines: w.actualCostKes ? [{ label: "Cost → expenses", value: kes(w.actualCostKes), strong: true }] : undefined,
      fields: [
        { name: "cost", label: "Final cost (overrides)", type: "number", suffix: "KES", defaultValue: w.actualCostKes ? String(w.actualCostKes) : "" },
        { name: "rating", label: "Rate the vendor 1–5 (optional)", type: "number", placeholder: "5" },
      ],
      confirmLabel: "Close & post expense",
    });
    if (!res) return;
    try {
      const r = await api.woClose(w.id, {
        actualCostKes: res.cost ? Number(res.cost) : undefined,
        rating: res.rating ? Number(res.rating) : undefined,
        raiseExpense: true,
      }) as { message: string };
      flash(r.message); await load();
    } catch (e) { flash((e as Error).message); }
  }

  const s = board?.summary;
  const slaText = (w: WorkOrder) => {
    if (w.status === "Resolved") return "resolved";
    if (w.status === "Closed") return "closed";
    if (w.hoursLeft == null) return "no SLA yet";
    if (w.overdue) return `${Math.abs(w.hoursLeft)}h overdue`;
    return w.hoursLeft > 48 ? `${Math.round(w.hoursLeft / 24)}d left` : `${w.hoursLeft}h left`;
  };

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />
      <header className="st-head">
        <div>
          <p className="st-eyebrow">Operations</p>
          <h1 className="st-title">Work orders</h1>
          <p className="st-sub">Every maintenance job from report to sign-off — priority sets the clock, the vendor does the work, and closing a job posts the cost to the property automatically.</p>
        </div>
      </header>

      {s && (
        <div className="st-band" style={{ marginBottom: 14 }}>
          <div className="st-fig st-fig--sky"><p className="st-fig-l">Open jobs</p>
            <p className="st-fig-v"><CountUp value={s.open} /></p>
            <p className="st-fig-s">{s.unassigned} not yet assigned</p></div>
          <div className={`st-fig ${s.overdue > 0 ? "st-fig--rose" : "st-fig--teal"}`}><p className="st-fig-l">Overdue SLA</p>
            <p className="st-fig-v"><CountUp value={s.overdue} /></p>
            <p className="st-fig-s">past their deadline</p></div>
          <div className={`st-fig ${s.awaitingClose > 0 ? "st-fig--amber" : "st-fig--teal"}`}><p className="st-fig-l">Awaiting close</p>
            <p className="st-fig-v"><CountUp value={s.awaitingClose} /></p>
            <p className="st-fig-s">resolved, need sign-off</p></div>
          <div className={`st-fig ${s.emergencies > 0 ? "st-fig--rose" : "st-fig--teal"}`}><p className="st-fig-l">Emergencies</p>
            <p className="st-fig-v"><CountUp value={s.emergencies} /></p>
            <p className="st-fig-s">live, 4-hour SLA</p></div>
        </div>
      )}

      <nav className="st-rtabs">
        {["all", "Open", "Assigned", "InProgress", "Resolved", "Closed"].map((st) => (
          <button key={st} className={`st-rtab ${status === st ? "is-on" : ""}`} onClick={() => setStatus(st)}>{st === "all" ? "All" : st}</button>
        ))}
        <span style={{ width: 14 }} />
        {["all", "Emergency", "Urgent", "Normal", "Low"].map((p) => (
          <button key={p} className={`st-rtab ${priority === p ? "is-on" : ""}`} onClick={() => setPriority(p)}>{p === "all" ? "Any priority" : p}</button>
        ))}
      </nav>

      <div className="st-card">
        {loading && <Skeleton rows={6} cols="1.6fr 1fr 1fr 1fr 1.3fr" />}
        {!loading && board && board.items.length === 0 && (
          <EmptyState icon={<Icon name="wrench" size={20} />}
            title={status === "all" && priority === "all" ? "No work orders yet" : "Nothing matches this filter"}
            hint={status === "all" && priority === "all"
              ? "When a tenant reports an issue from their portal, it lands here to triage, assign and track."
              : "Widen the status or priority filter to see more."} />
        )}
        {!loading && board && board.items.length > 0 && (
          <div className="st-thead" style={{ display: "grid", gridTemplateColumns: "1.7fr .9fr 1fr 1fr 1.4fr", gap: 12 }}>
            <span>Job</span><span>Priority</span><span>SLA</span><span>Vendor / cost</span><span>Status</span>
          </div>
        )}
        {!loading && board?.items.map((w) => (
          <div key={w.id} className="st-row" style={{ display: "grid", gridTemplateColumns: "1.7fr .9fr 1fr 1fr 1.4fr", gap: 12, alignItems: "center" }}>
            <span>
              <b style={{ fontSize: 13 }}>{w.unitNumber} · {w.title}</b>
              <span className="st-muted" style={{ display: "block", fontSize: 11.5 }}>{w.category} · {w.tenantName}</span>
            </span>
            <span><span className={`st-tag ${PRIORITY_TONE[w.priority] ?? ""}`}>{w.priority}</span></span>
            <span className="st-num" style={{ fontSize: 12, color: w.overdue ? "var(--neg)" : "var(--ink2)", fontWeight: w.overdue ? 700 : 400 }}>
              {slaText(w)}
            </span>
            <span style={{ fontSize: 12 }}>
              {w.vendorName ?? <span className="st-muted">—</span>}
              {w.actualCostKes != null && <span className="st-num" style={{ display: "block", fontSize: 11.5 }}>{kes(w.actualCostKes)}</span>}
              {w.actualCostKes == null && w.quotedCostKes != null && <span className="st-muted" style={{ display: "block", fontSize: 11 }}>quote {kes(w.quotedCostKes)}</span>}
            </span>
            <span style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              <span className={`st-tag ${w.status === "Closed" ? "st-tag--ok" : w.status === "Resolved" ? "st-tag--warn" : w.status === "Cancelled" ? "st-tag--muted" : ""}`}>{w.status}</span>
              {canTriage && (w.status === "Open" || w.status === "Assigned") && (
                <button className="st-btn st-btn--soft" onClick={() => triage(w)}>{w.status === "Open" ? "Triage" : "Re-triage"}</button>
              )}
              {canTriage && (w.status === "Assigned" || w.status === "InProgress") && (
                <button className="st-btn st-btn--ghost" onClick={() => resolve(w)}>Resolve</button>
              )}
              {canClose && w.status === "Resolved" && (
                <button className="st-btn st-btn--soft" onClick={() => close(w)}>Close</button>
              )}
            </span>
          </div>
        ))}
      </div>

      {toast && <div className="st-toast">{toast}</div>}
    </div>
  );
}
