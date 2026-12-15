"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { staffStyles, rowDelay, kes } from "@/lib/staffTheme";

type Invoice = { id: string; unitNumber: string; tenantName: string; period: string; totalKes: number; balanceKes: number };
type WriteOff = { id: string; unit: string; tenant: string; amount: number; reason: string; status: string; createdAt: string };
type CreditNote = { id: string; unit: string; amount: number; reason: string; createdAt: string };
type Payout = { id: string; owner: string; period: string; grossKes: number; feeKes: number; netKes: number; status: string };
type Owner = { id: string; fullName: string };

/** Blueprint §3.7 approval workflows — Write-offs (Accountant requests, Admin/Director
 *  approves), Credit notes, Owner payouts. Role-gated: approve buttons only render for
 *  the roles allowed to approve. */
export default function FinancePage() {
  const [tab, setTab] = useState<"writeoffs" | "credits" | "payouts" | "tax">("writeoffs");
  const [role, setRole] = useState<string>("");
  const isApproverR = role === "Admin" || role === "Director";   // approve/reject payouts & write-offs
  const isFinanceR = role === "Admin" || role === "Accountant";  // issue credits, mark payouts paid
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [writeoffs, setWriteoffs] = useState<WriteOff[]>([]);
  const [credits, setCredits] = useState<CreditNote[]>([]);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [owners, setOwners] = useState<Owner[]>([]);
  const [woForm, setWoForm] = useState({ invoiceId: "", amount: "", reason: "" });
  const [cnForm, setCnForm] = useState({ invoiceId: "", amount: "", reason: "" });
  const [poForm, setPoForm] = useState({ ownerId: "", period: new Date().toISOString().slice(0, 7) });
  const [err, setErr] = useState<string | null>(null);
  const { toast, flash, setToast } = useToast();
  const [taxOwner, setTaxOwner] = useState<string>("");
  const [taxPeriod, setTaxPeriod] = useState<string>(new Date().toISOString().slice(0, 7));
  const [taxSummary, setTaxSummary] = useState<Awaited<ReturnType<typeof api.ownerTaxSummary>> | null>(null);
  const [mriRows, setMriRows] = useState<{ id: string; owner: string; period: string; grossRentKes: number; taxKes: number; netPayableKes: number; dueDate: string; status: string }[]>([]);

  async function loadTax() {
    if (!taxOwner) return;
    try {
      setTaxSummary(await api.ownerTaxSummary(taxOwner, taxPeriod));
      setMriRows((await api.mriReturns()).items);
    } catch (e) { flash((e as Error).message); }
  }

  const canApprove = role === "Admin" || role === "Director";

  async function load() {
    try {
      const me = await fetch("/api/auth/me").then((r) => r.ok ? r.json() : null);
      if (me?.role) setRole(me.role);
      const [inv, wo, cn, po, ow] = await Promise.all([
        api.invoicesList(), api.writeOffs(), api.creditNotes(), api.ownerPayouts(), api.ownersList(),
      ]);
      setInvoices(inv.items); setWriteoffs(wo.items); setCredits(cn.items); setPayouts(po.items); setOwners(ow.items);
      setWoForm((f) => ({ ...f, invoiceId: f.invoiceId || inv.items[0]?.id || "" }));
      setCnForm((f) => ({ ...f, invoiceId: f.invoiceId || inv.items[0]?.id || "" }));
      setPoForm((f) => ({ ...f, ownerId: f.ownerId || ow.items[0]?.id || "" }));
    } catch (e) { setErr((e as Error).message); }
  }
  useEffect(() => { load(); }, []);

  async function act(fn: () => Promise<unknown>) {
    try { const r = await fn() as { message: string }; flash(r.message); await load(); }
    catch (e) { flash((e as Error).message); }
  }
  const statusTag = (s: string) => s === "Approved" || s === "Paid" ? "st-tag--ok" : s === "Rejected" ? "st-tag--neg" : "st-tag--warn";

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />
      <header className="st-head">
        <div>
          <p className="st-eyebrow">Finance controls</p>
          <h1 className="st-title">Write-offs, credits &amp; payouts</h1>
          <p className="st-sub">Separation of duties: requests and approvals are different actions for different roles.</p>
        </div>
      </header>

      <nav className="st-rtabs">
        <button className={`st-rtab ${tab === "writeoffs" ? "is-on" : ""}`} onClick={() => setTab("writeoffs")}>Write-offs</button>
        <button className={`st-rtab ${tab === "credits" ? "is-on" : ""}`} onClick={() => setTab("credits")}>Credit notes</button>
        <button className={`st-rtab ${tab === "payouts" ? "is-on" : ""}`} onClick={() => setTab("payouts")}>Owner payouts</button>
        <button className={`st-rtab ${tab === "tax" ? "is-on" : ""}`} onClick={() => setTab("tax")}>Owner tax (MRI/WHT)</button>
      </nav>

      {err && <div className="st-err" style={{ marginBottom: 14 }}>{err}</div>}

      {tab === "writeoffs" && (
        <>
          <div className="st-card" style={{ marginBottom: 16 }}>
            <div className="st-card-head"><h2>Request a write-off</h2><span className="st-muted" style={{ fontSize: 11.5 }}>needs Admin/Director approval</span></div>
            <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 2fr auto", gap: 10, alignItems: "flex-end" }}>
              <div><label className="st-lbl">Invoice</label><select className="st-in" value={woForm.invoiceId} onChange={(e) => setWoForm({ ...woForm, invoiceId: e.target.value })}>{invoices.map((i) => <option key={i.id} value={i.id}>{i.unitNumber} · {i.tenantName} · bal {kes(i.balanceKes)}</option>)}</select></div>
              <div><label className="st-lbl">Amount</label><input className="st-in" value={woForm.amount} onChange={(e) => setWoForm({ ...woForm, amount: e.target.value })} /></div>
              <div><label className="st-lbl">Reason</label><input className="st-in" value={woForm.reason} onChange={(e) => setWoForm({ ...woForm, reason: e.target.value })} placeholder="Uncollectable — tenant absconded" /></div>
              <button className="st-btn" disabled={!woForm.invoiceId || !woForm.amount} onClick={() => act(() => api.requestWriteOff({ invoiceId: woForm.invoiceId, amount: Number(woForm.amount), reason: woForm.reason }).then((r) => { setWoForm({ ...woForm, amount: "", reason: "" }); return r; }))}>Request</button>
            </div>
          </div>
          <div className="st-card" style={{ padding: "6px 6px 10px" }}>
            <div className="st-thead st-wo-grid"><span>Unit · tenant</span><span className="st-r">Amount</span><span>Reason</span><span>Status</span><span /></div>
            {writeoffs.length === 0 && <p className="st-empty">No write-offs.</p>}
            {writeoffs.map((w, i) => (
              <div key={w.id} className="st-row st-wo-grid" style={rowDelay(i)}>
                <div><span className="st-strong">{w.unit}</span><div className="st-muted" style={{ fontSize: 11 }}>{w.tenant}</div></div>
                <span className="st-r st-num st-strong">{kes(w.amount)}</span>
                <span className="st-muted" style={{ fontSize: 12.5 }}>{w.reason}</span>
                <span><span className={`st-tag ${statusTag(w.status)}`}>{w.status}</span></span>
                <span className="st-r">
                  {w.status === "Pending" && canApprove && (
                    <span style={{ display: "inline-flex", gap: 6 }}>
                      {isApproverR && <button className="st-btn" onClick={() => act(() => api.approveWriteOff(w.id))}>Approve</button>}
                      {isApproverR && <button className="st-btn st-btn--ghost" onClick={() => act(() => api.rejectWriteOff(w.id))}>Reject</button>}
                    </span>
                  )}
                  {w.status === "Pending" && !canApprove && <span className="st-muted" style={{ fontSize: 11 }}>awaiting approval</span>}
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      {tab === "credits" && (
        <>
          <div className="st-card" style={{ marginBottom: 16 }}>
            <div className="st-card-head"><h2>Issue a credit note</h2></div>
            <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 2fr auto", gap: 10, alignItems: "flex-end" }}>
              <div><label className="st-lbl">Invoice</label><select className="st-in" value={cnForm.invoiceId} onChange={(e) => setCnForm({ ...cnForm, invoiceId: e.target.value })}>{invoices.map((i) => <option key={i.id} value={i.id}>{i.unitNumber} · {i.tenantName}</option>)}</select></div>
              <div><label className="st-lbl">Amount</label><input className="st-in" value={cnForm.amount} onChange={(e) => setCnForm({ ...cnForm, amount: e.target.value })} /></div>
              <div><label className="st-lbl">Reason</label><input className="st-in" value={cnForm.reason} onChange={(e) => setCnForm({ ...cnForm, reason: e.target.value })} placeholder="Overbilled service charge" /></div>
              {isFinanceR && <button className="st-btn" disabled={!cnForm.invoiceId || !cnForm.amount} onClick={() => act(() => api.addCreditNote({ invoiceId: cnForm.invoiceId, amount: Number(cnForm.amount), reason: cnForm.reason }).then((r) => { setCnForm({ ...cnForm, amount: "", reason: "" }); return r; }))}>Issue</button>}
            </div>
          </div>
          <div className="st-card" style={{ padding: "6px 6px 10px" }}>
            <div className="st-thead st-cn-grid"><span>Unit</span><span className="st-r">Amount</span><span>Reason</span><span>Date</span></div>
            {credits.length === 0 && <p className="st-empty">No credit notes.</p>}
            {credits.map((c, i) => (
              <div key={c.id} className="st-row st-cn-grid" style={rowDelay(i)}>
                <span className="st-strong">{c.unit}</span>
                <span className="st-r st-num st-strong">{kes(c.amount)}</span>
                <span className="st-muted" style={{ fontSize: 12.5 }}>{c.reason}</span>
                <span className="st-muted st-num" style={{ fontSize: 12 }}>{new Date(c.createdAt).toLocaleDateString("en-KE", { day: "numeric", month: "short" })}</span>
              </div>
            ))}
          </div>
        </>
      )}

      {tab === "payouts" && (
        <>
          <div className="st-card" style={{ marginBottom: 16 }}>
            <div className="st-card-head"><h2>Compute owner payout</h2></div>
            <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr auto", gap: 10, alignItems: "flex-end" }}>
              <div><label className="st-lbl">Owner</label><select className="st-in" value={poForm.ownerId} onChange={(e) => setPoForm({ ...poForm, ownerId: e.target.value })}>{owners.map((o) => <option key={o.id} value={o.id}>{o.fullName}</option>)}</select></div>
              <div><label className="st-lbl">Period</label><input className="st-in" type="month" value={poForm.period} onChange={(e) => setPoForm({ ...poForm, period: e.target.value })} /></div>
              <button className="st-btn" disabled={!poForm.ownerId} onClick={() => act(() => api.computePayout(poForm))}>Compute draft</button>
            </div>
          </div>
          <div className="st-card" style={{ padding: "6px 6px 10px" }}>
            <div className="st-thead st-po-grid"><span>Owner</span><span>Period</span><span className="st-r">Gross</span><span className="st-r">Fee</span><span className="st-r">Net</span><span>Status</span><span /></div>
            {payouts.length === 0 && <p className="st-empty">No payouts computed.</p>}
            {payouts.map((p, i) => (
              <div key={p.id} className="st-row st-po-grid" style={rowDelay(i)}>
                <span className="st-strong">{p.owner}</span>
                <span className="st-muted st-num">{p.period}</span>
                <span className="st-r st-num">{kes(p.grossKes)}</span>
                <span className="st-r st-num st-muted">{kes(p.feeKes)}</span>
                <span className="st-r st-num st-strong">{kes(p.netKes)}</span>
                <span><span className={`st-tag ${statusTag(p.status)}`}>{p.status}</span></span>
                <span className="st-r">
                  {p.status === "Draft" && isApproverR && <button className="st-btn" onClick={() => act(() => api.approvePayout(p.id))}>Approve</button>}
                  {p.status === "Approved" && isFinanceR && <button className="st-btn st-btn--soft" onClick={() => act(() => api.markPayoutPaid(p.id))}>Mark paid</button>}
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      {tab === "tax" && (
        <>
          <div className="st-card" style={{ marginBottom: 16 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr auto", gap: 10, alignItems: "flex-end" }}>
              <div><label className="st-lbl">Owner</label>
                <select className="st-in" value={taxOwner} onChange={(e) => setTaxOwner(e.target.value)}>
                  <option value="" disabled>Pick an owner…</option>
                  {owners.map((o) => <option key={o.id} value={o.id}>{o.fullName}</option>)}
                </select>
              </div>
              <div><label className="st-lbl">Period</label><input className="st-in" type="month" value={taxPeriod} onChange={(e) => setTaxPeriod(e.target.value)} /></div>
              <button className="st-btn" disabled={!taxOwner} onClick={loadTax}>Compute</button>
            </div>
          </div>

          {taxSummary && (
            <div className="st-card" style={{ marginBottom: 16 }}>
              <div className="st-card-head">
                <h2>{taxSummary.ownerName} · {taxSummary.period}</h2>
                <span className="st-muted" style={{ fontSize: 11.5 }}>{taxSummary.isResident ? "Resident" : "Non-resident"} · PIN {taxSummary.kraPin ?? "—"}</span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 14 }}>
                <div className="st-fig st-fig--teal"><span className="st-fig-l">Gross rent received</span><span className="st-fig-v">{kes(taxSummary.grossRentKes)}</span></div>
                <div className="st-fig st-fig--violet"><span className="st-fig-l">MRI ({(taxSummary.mri.rate * 100).toFixed(1)}%)</span><span className="st-fig-v">{kes(taxSummary.mri.taxKes)}</span><span className="st-fig-s">{taxSummary.mri.note}</span></div>
                <div className="st-fig st-fig--violet"><span className="st-fig-l">WHT if withheld ({(taxSummary.withholding.rate * 100).toFixed(0)}%)</span><span className="st-fig-v">{kes(taxSummary.withholding.withheldKes)}</span><span className="st-fig-s">{taxSummary.withholding.isFinalTax ? "Final tax (non-resident)" : "Credit against MRI"}</span></div>
              </div>
              <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 14 }}>
                <button className="st-btn" onClick={() => act(() => api.buildMriReturn(taxOwner, taxPeriod))}>Build draft MRI return</button>
                <span className="st-muted" style={{ fontSize: 11.5 }}>Due {new Date(taxSummary.filingDueDate).toLocaleDateString("en-KE", { day: "numeric", month: "short" })} · {taxSummary.disclaimer}</span>
              </div>
            </div>
          )}

          <div className="st-card" style={{ padding: "6px 6px 10px" }}>
            <div className="st-thead" style={{ display: "grid", gridTemplateColumns: "1.2fr .8fr 1fr 1fr .9fr .9fr", gap: 12 }}>
              <span>Owner</span><span>Period</span><span className="st-r">Gross</span><span className="st-r">MRI due</span><span>Due date</span><span>Status</span>
            </div>
            {mriRows.length === 0 && <p className="st-empty">No MRI returns built yet — compute a summary above, then build one.</p>}
            {mriRows.map((r, i) => (
              <div key={r.id} className="st-row" style={{ ...rowDelay(i), display: "grid", gridTemplateColumns: "1.2fr .8fr 1fr 1fr .9fr .9fr", gap: 12, alignItems: "center" }}>
                <span className="st-strong">{r.owner}</span>
                <span className="st-muted st-num">{r.period}</span>
                <span className="st-r st-num">{kes(r.grossRentKes)}</span>
                <span className="st-r st-num st-strong">{kes(r.taxKes)}</span>
                <span className="st-muted st-num" style={{ fontSize: 12 }}>{new Date(r.dueDate).toLocaleDateString("en-KE", { day: "numeric", month: "short" })}</span>
                <span>{r.status === "Filed" ? <span className="st-tag st-tag--ok">Filed</span> : <button className="st-btn st-btn--ghost" onClick={() => act(async () => { const x = await api.markMriFiled(r.id); await loadTax(); return x; })}>Mark filed</button>}</span>
              </div>
            ))}
          </div>
        </>
      )}

      {toast && <div className="st-toast">{toast}</div>}
      <style dangerouslySetInnerHTML={{ __html: `
        .st-rtabs { display:flex; gap:2px; border-bottom:1px solid var(--line); margin-bottom:16px; }
        .st-rtab { background:none; border:none; padding:10px 15px; font-size:13.5px; font-family:'Inter',sans-serif; color:var(--ink2); cursor:pointer; border-bottom:2px solid transparent; margin-bottom:-1px; }
        .st-rtab.is-on { color:var(--teal); font-weight:600; border-bottom-color:var(--teal); }
        .st-wo-grid { grid-template-columns: 1.3fr .9fr 1.8fr .9fr 1.4fr; }
        .st-cn-grid { grid-template-columns: 1fr .9fr 2fr .8fr; }
        .st-po-grid { grid-template-columns: 1.3fr .8fr 1fr .9fr 1fr .8fr 1fr; }
      ` }} />
    </div>
  );
}
