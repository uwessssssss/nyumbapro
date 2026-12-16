"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useRef, useState } from "react";
import { useDialog } from "@/components/Dialogs";
import {
  api, type AccountingSummary, type ReconItem, type TrendMonth,
  type ArrearsRow, type QueuedTx, type Tenant, type EtimsLogRow,
} from "@/lib/api";
import { Kpi, KpiRow } from "@/components/Kpi";

type Tab = "overview" | "reconcile" | "arrears" | "etims";

/* Count-up hook — money figures animate to their value on load. */
function useCountUp(target: number, run: boolean, ms = 900) {
  const [v, setV] = useState(0);
  const started = useRef(false);
  useEffect(() => {
    if (!run || started.current) return;
    started.current = true;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { setV(target); return; }
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / ms);
      const eased = 1 - Math.pow(1 - p, 3);
      setV(target * eased);
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, [run, target, ms]);
  return v;
}

export default function AccountingPage() {
  const dlg = useDialog();
  const [tab, setTab] = useState<Tab>("overview");
  const [summary, setSummary] = useState<AccountingSummary | null>(null);
  const [trend, setTrend] = useState<TrendMonth[]>([]);
  const [recon, setRecon] = useState<ReconItem[]>([]);
  const [needsReview, setNeedsReview] = useState(0);
  const [arrears, setArrears] = useState<ArrearsRow[]>([]);
  const [totalArrears, setTotalArrears] = useState(0);
  const [etims, setEtims] = useState<EtimsLogRow[]>([]);
  const [queue, setQueue] = useState<QueuedTx[]>([]);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const { toast, flash } = useToast();
  const [ready, setReady] = useState(false);
  const [orphans, setOrphans] = useState<Awaited<ReturnType<typeof api.orphanedPayments>> | null>(null);
  const [orphansOpen, setOrphansOpen] = useState(false);
  const [assignTo, setAssignTo] = useState<Record<string, string>>({});
  const [claims, setClaims] = useState<Awaited<ReturnType<typeof api.paymentClaims>> | null>(null);
  const [claimBusy, setClaimBusy] = useState<string | null>(null);

  async function load() {
    try {
      const [s, t, r, a, e, q, tn] = await Promise.all([
        api.accountingSummary(), api.trend(), api.reconciliation(), api.arrears(), api.etimsLog(),
        api.mpesaQueue(), api.tenants({ pageSize: 500 }),
      ]);
      setSummary(s); setTrend(t.months);
      setRecon(r.items); setNeedsReview(r.needsReview);
      setArrears(a.rows); setTotalArrears(a.totalArrearsKes);
      setEtims(e.items); setQueue(q.items); setTenants(tn.items);
      requestAnimationFrame(() => setReady(true));
    } catch (ex) { setErr((ex as Error).message); }
    // Separate on purpose: a failing repair check must never blank the workspace.
    api.orphanedPayments().then(setOrphans).catch(() => setOrphans(null));
    api.paymentClaims().then(setClaims).catch(() => setClaims(null));
  }

  async function confirmClaim(id: string) {
    setClaimBusy(id);
    try { const r = await api.confirmClaim(id); flash(r.message); await load(); }
    catch (e) { flash((e as Error).message, true); } finally { setClaimBusy(null); }
  }
  async function rejectClaim(c: { id: string; tenantName: string; amountKes: number; reference: string }) {
    const res = await dlg.form({
      title: `Not confirming ${money(c.amountKes)}?`,
      body: `${c.tenantName} sees your reason in their portal, so make it something they can act on.`,
      fields: [{ name: "reason", label: "Reason", type: "textarea", required: true,
        placeholder: c.reference ? `We can't find ${c.reference} on the till statement — please send the full SMS.` : "No cash receipt matches this — please bring your receipt to the office." }],
      confirmLabel: "Send back", tone: "danger",
    });
    if (!res?.reason) return;
    setClaimBusy(c.id);
    try { const r = await api.rejectClaim(c.id, res.reason); flash(r.message); await load(); }
    catch (e) { flash((e as Error).message, true); } finally { setClaimBusy(null); }
  }

  // One dialog language across the app. This used to be a bespoke modal whose
  // Amount field spilled out of the box.
  async function recordPayment() {
    let channels = ["Cash", "M-Pesa Till", "M-Pesa Agent", "M-Pesa Send", "Bank", "Cheque"];
    try { channels = (await api.paymentChannels()).items; } catch { /* fallback */ }
    const sorted = [...tenants].sort((a, b) => (b.balanceKes ?? 0) - (a.balanceKes ?? 0) || a.fullName.localeCompare(b.fullName));
    const res = await dlg.form({
      title: "Record a payment",
      body: "Cash at the desk, a Till or agent confirmation, a bank slip — anything that arrived off-platform.",
      fields: [
        { name: "tenantId", label: "Tenant", type: "select", required: true,
          options: [{ value: "", label: "Choose a tenant…" }, ...sorted.map((t) => ({ value: t.id,
            label: `${t.fullName}${t.unitNumber ? ` · ${t.unitNumber}` : ""}${t.balanceKes > 0 ? ` — owes ${money(t.balanceKes)}` : ""}` }))] },
        { name: "amount", label: "Amount", type: "number", required: true, suffix: "KES", half: true },
        { name: "channel", label: "Paid by", type: "select", half: true, options: channels.map((c) => ({ value: c, label: c })) },
        { name: "reference", label: "Reference", placeholder: "M-Pesa code or receipt no.", half: true },
        { name: "paidAt", label: "Received on", type: "date", defaultValue: new Date().toISOString().slice(0, 10), half: true },
      ],
      confirmLabel: "Record payment",
    });
    if (!res) return;
    const t = tenants.find((x) => x.id === res.tenantId);
    if (!t) { flash("Choose the tenant this payment belongs to."); return; }
    try {
      const r = await api.recordPayment({ tenantName: t.fullName, unitNumber: t.unitNumber ?? "", tenantId: t.id, amountKes: Number(res.amount),
        channel: res.channel, reference: res.reference || undefined, paidAt: res.paidAt || undefined }) as { message: string };
      flash(r.message); await load();
    } catch (e) { flash((e as Error).message, true); }
  }

  async function repairAll() {
    try { const r = await api.repairOrphans(); flash(r.message, true); await load(); }
    catch (e) { flash((e as Error).message, true); }
  }
  async function assignOne(paymentId: string) {
    const t = assignTo[paymentId];
    if (!t) { flash("Choose the tenant this payment belongs to."); return; }
    try { const r = await api.assignOrphan(paymentId, t); flash(r.message); await load(); }
    catch (e) { flash((e as Error).message, true); }
  }
  useEffect(() => { load(); }, []);

  async function matchQueued(txId: string, tenantId: string) {
    if (!tenantId) return;
    setBusyId(txId);
    try { const r = await api.mpesaMatch(txId, tenantId) as { message: string }; flash(r.message); await load(); }
    catch (e) { flash((e as Error).message); } finally { setBusyId(null); }
  }

  async function match(item: ReconItem) {
    setBusyId(item.id);
    try { await api.matchPayment(item.id); flash(`Matched ${money(item.amount)} from ${item.tenantName}.`); await load(); }
    catch (e) { flash((e as Error).message); } finally { setBusyId(null); }
  }
  async function issueEtims(item: ReconItem) {
    setBusyId(item.id);
    try {
      const inv = await api.issueEtimsLogged({ paymentId: item.id, amountKes: item.amount, buyerName: item.tenantName, description: `Rent · ${item.unitNumber}` });
      flash(`eTIMS ${inv.invoiceNumber} issued · control ${inv.controlCode}`); await load();
    } catch (e) { flash((e as Error).message); } finally { setBusyId(null); }
  }
  async function reverse(item: ReconItem) {
    const res = await dlg.form({
      title: "Reverse this payment?",
      lines: [
        { label: "Tenant", value: item.tenantName },
        { label: "Amount", value: money(item.amount), strong: true },
      ],
      body: "The original entry is preserved; a reversal is recorded against it.",
      fields: [{ name: "reason", label: "Reason", type: "textarea", required: true,
        placeholder: "Duplicate entry, wrong account reference…" }],
      confirmLabel: "Reverse payment", tone: "danger",
    });
    const reason = res?.reason;
    if (!reason) return;
    setBusyId(item.id);
    try { await api.reversePayment(item.id, reason); flash("Payment reversed."); await load(); }
    catch (e) { flash((e as Error).message); } finally { setBusyId(null); }
  }

  const net = useCountUp(summary?.netCollectedKes ?? 0, ready);

  if (err) return <div className="ac"><style dangerouslySetInnerHTML={{ __html: styles }} /><div className="ac-error">Couldn’t load the workspace: {err}. Is the backend running?</div></div>;
  if (!summary) return <div className="ac"><style dangerouslySetInnerHTML={{ __html: styles }} /><div className="ac-loading">Balancing the books…</div></div>;

  const review = recon.filter((r) => r.status === "Needs review");
  const settled = recon.filter((r) => r.status !== "Needs review");
  const total = recon.length || 1;
  const pSettled = (recon.filter((r) => r.status === "Matched").length / total) * 100;
  const pReview = (review.length / total) * 100;
  // Month-on-month change in collections, from the trend we already load.
  const prevMonth = trend.length >= 2 ? trend[trend.length - 2].amountKes : 0;
  const thisMonth = trend.length >= 1 ? trend[trend.length - 1].amountKes : 0;
  const delta = prevMonth > 0 ? Math.round(((thisMonth - prevMonth) / prevMonth) * 100) : null;
  // Of everything billed to tenants in arrears, how much has actually come in.
  const billedAll = arrears.reduce((s, a) => s + a.expectedKes, 0);
  const paidAll = arrears.reduce((s, a) => s + a.paidKes, 0);
  const collectedRatio = billedAll > 0 ? Math.min(1, paidAll / billedAll) : 1;

  return (
    <div className="ac">
      <style dangerouslySetInnerHTML={{ __html: styles }} />

      {/* Tenants pay by Till / agent / cash and then report it. Nothing moves
          their balance until someone here checks the statement and confirms. */}
      {claims && claims.items.filter((c) => c.status === "Pending").length > 0 && (
        <section className="ac-cl" id="claims">
          <div className="ac-cl-head">
            <div>
              <p className="ac-cl-t">{claims.pending} tenant payment{claims.pending === 1 ? "" : "s"} to confirm · {money(claims.pendingKes)}</p>
              <p className="ac-cl-s">Reported from the tenant portal. Check each code against the till or bank statement, or the cash book, then confirm.</p>
            </div>
          </div>
          <div className="ac-cl-list">
            {claims.items.filter((c) => c.status === "Pending").map((c) => (
              <div key={c.id} className="ac-cl-row">
                <div className="ac-cl-who">
                  <b>{c.tenantName}</b>
                  <span>{c.unitNumber} · reported {new Date(c.createdAt).toLocaleDateString("en-KE", { day: "2-digit", month: "short" })}</span>
                </div>
                <div className="ac-cl-amt">
                  <b>{money(c.amountKes)}</b>
                  <span>{c.channel} · paid {new Date(c.paidAt).toLocaleDateString("en-KE", { day: "2-digit", month: "short" })}</span>
                </div>
                <code className="ac-cl-ref">{c.reference || "no code (cash)"}</code>
                <div className="ac-cl-acts">
                  <button className="ac-btn" disabled={claimBusy === c.id} onClick={() => confirmClaim(c.id)}>{claimBusy === c.id ? "…" : "Confirm"}</button>
                  <button className="ac-btn is-ghost" disabled={claimBusy === c.id} onClick={() => rejectClaim(c)}>Send back</button>
                </div>
              </div>
            ))}
          </div>
          <style dangerouslySetInnerHTML={{ __html: `
            .ac-cl { margin:0 0 16px; padding:16px 18px; border-radius:16px; background:#F1F7F5; border:1px solid #C9E0DA; }
            .ac-cl-t { margin:0 0 4px; font-size:14.5px; font-weight:700; color:#0B5C55; font-variant-numeric:tabular-nums; }
            .ac-cl-s { margin:0; font-size:12.5px; color:#54655F; line-height:1.55; max-width:70ch; }
            .ac-cl-list { margin-top:12px; border-top:1px solid #C9E0DA; }
            .ac-cl-row { display:grid; grid-template-columns:1.2fr 1.1fr .9fr auto; gap:14px; align-items:center; padding:12px 0; border-bottom:1px solid #DCEBE6; }
            .ac-cl-row:last-child { border-bottom:none; }
            .ac-cl-row > * { min-width:0; }
            .ac-cl-who, .ac-cl-amt { display:flex; flex-direction:column; gap:2px; font-size:12px; color:#54655F; font-variant-numeric:tabular-nums; }
            .ac-cl-who b, .ac-cl-amt b { font-size:13.5px; color:#17211F; }
            .ac-cl-ref { font:600 12.5px ui-monospace,SFMono-Regular,Menlo,monospace; letter-spacing:.05em; color:#17211F; background:#fff;
              border:1px solid #DCE6E2; border-radius:8px; padding:5px 9px; width:fit-content; overflow-wrap:anywhere; }
            .ac-cl-acts { display:flex; gap:6px; }
            @media (max-width:820px){ .ac-cl-row { grid-template-columns:1fr 1fr; } .ac-cl-acts { grid-column:1 / -1; } }
          ` }} />
        </section>
      )}

      {/* Payments recorded before the fix were saved against nobody, so they
          never reached a statement. This shows itself until they're all placed. */}
      {orphans && orphans.items.length > 0 && (
        <section className="ac-orph" role="alert">
          <div className="ac-orph-head">
            <div>
              <p className="ac-orph-t">
                {orphans.items.length} payment{orphans.items.length === 1 ? "" : "s"} · KES {Math.round(orphans.totalKes).toLocaleString("en-KE")} not credited to any tenant
              </p>
              <p className="ac-orph-s">
                These were recorded but never linked to a tenant, so they don&apos;t appear on anyone&apos;s statement and those tenants still show as owing.
                {orphans.confident > 0 && <> {orphans.confident} can be matched with confidence.</>}
                {orphans.needsHuman > 0 && <> {orphans.needsHuman} need you to choose.</>}
              </p>
            </div>
            <div className="ac-orph-acts">
              {orphans.confident > 0 && <button className="ac-btn" onClick={repairAll}>Credit {orphans.confident} matched</button>}
              <button className="ac-btn is-ghost" onClick={() => setOrphansOpen((v) => !v)}>{orphansOpen ? "Hide" : "Review all"}</button>
            </div>
          </div>

          {orphansOpen && (
            <div className="ac-orph-list">
              {orphans.items.map((o) => (
                <div key={o.paymentId} className="ac-orph-row">
                  <div className="ac-orph-main">
                    <b>KES {Math.round(o.amountKes).toLocaleString("en-KE")}</b>
                    <span>{new Date(o.paidAt).toLocaleDateString("en-KE", { day: "2-digit", month: "short", year: "numeric" })} · {o.channel}{o.reference && o.reference !== "MANUAL" ? ` · ${o.reference}` : ""}</span>
                    <span className="ac-orph-slip">Slip: {o.slipName || "—"}{o.slipUnit && o.slipUnit !== "—" ? ` · ${o.slipUnit}` : ""}</span>
                  </div>
                  <div className="ac-orph-match">
                    <span className={`ac-orph-c is-${o.confidence.toLowerCase()}`}>{o.confidence}</span>
                    <span className="ac-orph-why">{o.matchTenantName ? `→ ${o.matchTenantName}. ` : ""}{o.why}</span>
                  </div>
                  {o.confidence !== "Confident" && (
                    <div className="ac-orph-assign">
                      <select className="ac-in" value={assignTo[o.paymentId] ?? o.matchTenantId ?? ""}
                        onChange={(e) => setAssignTo({ ...assignTo, [o.paymentId]: e.target.value })}
                        aria-label={`Tenant for the KES ${Math.round(o.amountKes)} payment`}>
                        <option value="">Choose tenant…</option>
                        {tenants.map((t) => <option key={t.id} value={t.id}>{t.fullName}{t.unitNumber ? ` (${t.unitNumber})` : ""}</option>)}
                      </select>
                      <button className="ac-btn is-soft" onClick={() => {
                        if (!assignTo[o.paymentId] && o.matchTenantId) setAssignTo({ ...assignTo, [o.paymentId]: o.matchTenantId });
                        assignOne(o.paymentId);
                      }}>Credit</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          <style dangerouslySetInnerHTML={{ __html: `
            .ac-orph { margin:0 0 16px; padding:16px 18px; border-radius:16px; background:#FBF6EC; border:1px solid #E8D3AE; }
            .ac-orph-head { display:flex; justify-content:space-between; align-items:flex-start; gap:16px; flex-wrap:wrap; }
            .ac-orph-t { margin:0 0 4px; font-size:14.5px; font-weight:700; color:#8E5712; font-variant-numeric:tabular-nums; }
            .ac-orph-s { margin:0; font-size:12.5px; color:#54655F; line-height:1.55; max-width:68ch; }
            .ac-orph-acts { display:flex; gap:8px; flex-wrap:wrap; }
            .ac-orph-list { margin-top:14px; border-top:1px solid #E8D3AE; }
            .ac-orph-row { display:grid; grid-template-columns:1.2fr 1.6fr auto; gap:14px; align-items:center; padding:12px 0; border-bottom:1px solid #F0E3C9; }
            .ac-orph-row > * { min-width:0; overflow-wrap:anywhere; }
            .ac-orph-main { display:flex; flex-direction:column; gap:2px; font-size:12px; color:#54655F; font-variant-numeric:tabular-nums; }
            .ac-orph-main b { font-size:13.5px; color:#17211F; }
            .ac-orph-slip { font-style:italic; }
            .ac-orph-match { display:flex; flex-direction:column; gap:4px; }
            .ac-orph-c { width:fit-content; font-size:10.5px; font-weight:700; letter-spacing:.04em; text-transform:uppercase; padding:2px 8px; border-radius:99px; }
            .ac-orph-c.is-confident { background:#E4F0E9; color:#0B5C55; }
            .ac-orph-c.is-review { background:#FBEBD0; color:#8E5712; }
            .ac-orph-c.is-ambiguous, .ac-orph-c.is-unresolved { background:#F5E1DE; color:#A83A32; }
            .ac-orph-why { font-size:12px; color:#54655F; line-height:1.45; }
            .ac-orph-assign { display:flex; gap:6px; align-items:center; }
            .ac-orph-assign .ac-in { min-width:180px; }
            @media (max-width:820px){ .ac-orph-row { grid-template-columns:1fr; gap:8px; } .ac-orph-assign .ac-in { min-width:0; flex:1; } }
          ` }} />
        </section>
      )}

      {/* ── HERO ── the period, stated like the top of a financial statement */}
      <section className={`ac-hero ${ready ? "is-in" : ""}`}>
        <div className="ac-hero-mesh" aria-hidden="true" />
        <div className="ac-hero-top">
          <div>
            <p className="ac-eyebrow"><span className="ac-live" />Accounting · {summary.month}</p>
            <span className="ac-hero-label">Net collected this period</span>
            <h1 className="ac-hero-num">{money(net)}</h1>
          </div>
          <div className="ac-hero-actions">
            <a className="ac-hero-ghost" href="/collect">Cash desk</a>
            <button className="ac-record" onClick={recordPayment}>+ Record payment</button>
          </div>
        </div>

        <div className="ac-flow">
          <div className="ac-flow-i is-in"><i /><span>Money in</span><b>{money(summary.collectedThisMonthKes)}</b></div>
          <div className="ac-flow-op">−</div>
          <div className="ac-flow-i is-out"><i /><span>Expenses out</span><b>{money(summary.postedExpensesKes)}</b></div>
          <div className="ac-flow-op">=</div>
          <div className={`ac-flow-i ${summary.netPositionKes >= 0 ? "is-pos" : "is-neg"}`}><i /><span>Position</span><b>{money(summary.netPositionKes)}</b></div>
        </div>

        {/* reconciliation meter — how much of the money is settled */}
        <div className="ac-meter">
          <div className="ac-meter-track">
            <div className="ac-meter-settled" style={{ width: ready ? `${pSettled}%` : 0 }} />
            <div className="ac-meter-review" style={{ width: ready ? `${pReview}%` : 0 }} />
          </div>
          <div className="ac-meter-key">
            <span><i className="k-settled" />{recon.filter((r) => r.status === "Matched").length} settled</span>
            {needsReview > 0 && <span className="ac-review-key"><i className="k-review" />{needsReview} need review</span>}
            <span className="ac-meter-pct">{Math.round(pSettled)}% reconciled</span>
          </div>
        </div>
      </section>

      {/* ── SUMMARY CARDS ── each one answers a question and says what to do next */}
      <KpiRow>
        <Kpi tone="teal" icon="trending" label="Collected" value={summary.collectedThisMonthKes} ready={ready}
          sub={delta === null ? `${summary.paymentsThisMonth} payments this period` : `${delta >= 0 ? "▲" : "▼"} ${Math.abs(delta)}% vs last month`}
          subTone={delta === null ? undefined : delta >= 0 ? "pos" : "neg"}
          spark={trend.map((t) => t.amountKes)} />
        <Kpi tone="rose" icon="receipt" label="Outstanding" value={totalArrears} ready={ready}
          sub={arrears.length === 0 ? "Every lease is current" : `${arrears.length} tenant${arrears.length === 1 ? "" : "s"} behind`}
          action={arrears.length > 0 ? { label: "Chase", onClick: () => setTab("arrears") } : undefined}
          bar={collectedRatio} barLabel={`${Math.round(collectedRatio * 100)}% of billed collected`} />
        <Kpi tone="amber" icon="search" label="To reconcile" value={needsReview + queue.length} ready={ready} format="count"
          sub={needsReview + queue.length === 0 ? "Nothing waiting — all matched" : `${queue.length} unmatched M-Pesa · ${needsReview} to review`}
          action={needsReview + queue.length > 0 ? { label: "Open", onClick: () => setTab("reconcile") } : undefined} />
        <Kpi tone="violet" icon="book" label={`VAT due · ${summary.vat.rate}%`} value={summary.vat.vatKes} ready={ready}
          sub={`on ${money(summary.vat.taxableKes)} taxable`}
          action={{ label: "eTIMS", onClick: () => setTab("etims") }} />
      </KpiRow>

      <nav className="ac-tabs">
        <Tabby id="overview" tab={tab} set={setTab}>Overview</Tabby>
        <Tabby id="reconcile" tab={tab} set={setTab} badge={needsReview}>Reconciliation</Tabby>
        <Tabby id="arrears" tab={tab} set={setTab} badge={arrears.length}>Arrears</Tabby>
        <Tabby id="etims" tab={tab} set={setTab}>eTIMS log</Tabby>
      </nav>

      <div className="ac-body">
        {tab === "overview" && (
          <div className="ac-grid">
            <section className="ac-panel">
              <div className="ac-panel-head"><h2>Collections</h2><span className="ac-count">last 6 months · net of reversals</span></div>
              <TrendChart data={trend} ready={ready} />
            </section>
            <aside className="ac-side">
              <div className="ac-card">
                <h3>This period</h3>
                <Line dot="#14B8A6" label="Payments received" value={String(summary.paymentsThisMonth)} />
                <Line dot="#F43F5E" label="Reversed" value={money(summary.reversedThisMonthKes)} />
                <Line dot="#F59E0B" label="Draft expenses" value={money(summary.draftExpensesKes)} muted />
                <div className="ac-rule" />
                <Line dot="#6366F1" label="Taxable income" value={money(summary.vat.taxableKes)} />
                <Line dot="#8B5CF6" label={`VAT due (${summary.vat.rate}%)`} value={money(summary.vat.vatKes)} strong />
              </div>
              <div className="ac-card ac-card--tip">
                <p className="ac-tip-t">Month-end in three steps</p>
                <ol className="ac-steps">
                  <li className={needsReview + queue.length === 0 ? "is-done" : ""}>Reconcile every payment</li>
                  <li className={summary.draftExpensesKes === 0 ? "is-done" : ""}><a href="/expenses">Post or discard draft expenses</a></li>
                  <li><a href="/ledger">Close the month in the ledger →</a></li>
                </ol>
              </div>
            </aside>
          </div>
        )}

        {tab === "reconcile" && (
          <section className="ac-panel ac-panel--pad">
            <div className="ac-panel-head">
              <h2>Reconciliation</h2>
              <button className="ac-ghost" onClick={() => exportCsv(recon)}>Export CSV</button>
            </div>
            {queue.length > 0 && (
              <>
                <p className="ac-sec ac-sec--urgent">M-Pesa queue — money with no home ({queue.length})</p>
                {queue.map((q) => (
                  <div key={q.id} className="ac-qrow">
                    <div className="ac-qmain">
                      <span className="ac-qamt">KES {q.amount.toLocaleString("en-KE")}</span>
                      <span className="ac-qmeta">{q.payerName} · {q.msisdn} · ref “{q.billRefNumber}” · {q.transId}</span>
                    </div>
                    <select className="ac-qsel" defaultValue="" disabled={busyId === q.id}
                      onChange={(e) => matchQueued(q.id, e.target.value)}>
                      <option value="" disabled>Match to tenant…</option>
                      {tenants.map((t) => <option key={t.id} value={t.id}>{t.fullName}{t.unitNumber ? ` (${t.unitNumber})` : ""}</option>)}
                    </select>
                  </div>
                ))}
              </>
            )}
            {review.length > 0 && <p className="ac-sec ac-sec--urgent">Needs review</p>}
            {review.map((item, i) => (
              <ReconRow key={item.id} item={item} i={i} busy={busyId === item.id} urgent
                onMatch={() => match(item)} onEtims={() => issueEtims(item)} onReverse={() => reverse(item)} />
            ))}
            <p className="ac-sec">Settled</p>
            {settled.map((item, i) => (
              <ReconRow key={item.id} item={item} i={i} busy={busyId === item.id}
                onMatch={() => match(item)} onEtims={() => issueEtims(item)} onReverse={() => reverse(item)} />
            ))}
            {settled.length === 0 && <p className="ac-empty">Nothing settled yet this period.</p>}
          </section>
        )}

        {tab === "arrears" && (
          <section className="ac-panel ac-panel--pad">
            <div className="ac-panel-head">
              <h2>Arrears · <span className="ac-neg">{money(totalArrears)}</span> outstanding</h2>
              <button className="ac-ghost" onClick={() => exportArrears(arrears)}>Export CSV</button>
            </div>
            <div className="ac-thead ac-arr-grid">
              <span>Tenant</span><span>Unit</span><span className="ac-r">Expected</span><span className="ac-r">Paid</span><span className="ac-r">Outstanding</span><span className="ac-r">Behind</span>
            </div>
            {arrears.map((a, i) => (
              <div key={i} className="ac-drow ac-arr-grid" style={rowDelay(i)}>
                <span className="ac-strong">{a.tenantName}</span>
                <span className="ac-muted">{a.unit}</span>
                <span className="ac-r ac-num">{money(a.expectedKes)}</span>
                <span className="ac-r ac-num">{money(a.paidKes)}</span>
                <span className="ac-r ac-num ac-neg ac-strong">{money(a.outstandingKes)}</span>
                <span className="ac-r"><span className="ac-pill">{a.monthsBehind} mo</span></span>
              </div>
            ))}
            {arrears.length === 0 && <p className="ac-empty">No arrears — every active lease is current.</p>}
          </section>
        )}

        {tab === "etims" && (
          <section className="ac-panel ac-panel--pad">
            <div className="ac-panel-head"><h2>eTIMS invoice log</h2><span className="ac-count">{etims.length} issued</span></div>
            <div className="ac-thead ac-etims-grid">
              <span>Invoice</span><span>Control code</span><span>Buyer</span><span className="ac-r">Total</span><span className="ac-r">VAT</span><span>When</span>
            </div>
            {etims.map((e, i) => (
              <div key={e.id} className="ac-drow ac-etims-grid" style={rowDelay(i)}>
                <span className="ac-mono ac-strong">{e.invoiceNumber}{e.simulated && <span className="ac-sim">sim</span>}</span>
                <span className="ac-mono ac-muted">{e.controlCode}</span>
                <span>{e.buyerName}</span>
                <span className="ac-r ac-num">{money(e.totalKes)}</span>
                <span className="ac-r ac-num ac-muted">{money(e.vatKes)}</span>
                <span className="ac-muted">{when(e.issuedAt)}</span>
              </div>
            ))}
            {etims.length === 0 && <p className="ac-empty">No invoices issued yet. Issue one from Reconciliation.</p>}
          </section>
        )}
      </div>

      {toast && <div className="ac-toast">{toast}</div>}
    </div>
  );
}

function Tabby({ id, tab, set, children, badge }: { id: Tab; tab: Tab; set: (t: Tab) => void; children: React.ReactNode; badge?: number }) {
  return (
    <button className={`ac-tab ${tab === id ? "is-on" : ""}`} onClick={() => set(id)}>
      {children}{badge ? <span className="ac-tab-badge">{badge}</span> : null}
    </button>
  );
}

function TrendChart({ data, ready }: { data: TrendMonth[]; ready: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  if (data.length === 0) return <p className="ac-empty">No data yet.</p>;
  const max = Math.max(...data.map((d) => d.amountKes), 1);
  const W = 580, H = 210, pad = 34, bw = (W - pad * 2) / data.length;
  return (
    <div className="ac-chart-wrap">
      <svg viewBox={`0 0 ${W} ${H + 42}`} className="ac-chart" role="img" aria-label="Collections trend">
        <defs>
          <linearGradient id="barNow" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#2DD4BF" /><stop offset="100%" stopColor="#0F766E" />
          </linearGradient>
          <linearGradient id="barPast" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#C7E9F5" /><stop offset="100%" stopColor="#D9F2EC" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75, 1].map((g) => (
          <line key={g} x1={pad} x2={W - pad} y1={H - H * g + 12} y2={H - H * g + 12} className="ac-gridline" />
        ))}
        {data.map((d, i) => {
          const h = (d.amountKes / max) * H;
          const x = pad + i * bw + bw * 0.22, y = H - h + 12, w = bw * 0.56;
          const now = i === data.length - 1;
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={x - bw * 0.22} y={12} width={bw} height={H} fill="transparent" />
              <rect x={x} y={ready ? y : H + 12} width={w} height={ready ? Math.max(h, 2) : 0}
                rx={5} className={`ac-bar ${now ? "is-now" : ""} ${hover === i ? "is-hover" : ""}`}
                style={{ transitionDelay: `${i * 70}ms`,
                  /* inline, because a CSS fill beats the SVG fill attribute */
                  fill: hover === i ? "#F59E0B" : now ? "url(#barNow)" : "url(#barPast)" }} />
              <text x={x + w / 2} y={H + 30} className="ac-x">
                {/* never let a long label run into its neighbour */}
                {d.label.length * 7 > bw ? d.label.slice(0, Math.max(3, Math.floor(bw / 7) - 1)) + "…" : d.label}
                <title>{d.label}</title>
              </text>
              {(hover === i || now) && d.amountKes > 0 && (
                <text x={x + w / 2} y={y - 8} className={`ac-val ${hover === i ? "is-hover" : ""}`}>{compact(d.amountKes)}</text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function ReconRow({ item, i, busy, onMatch, onEtims, onReverse, urgent }: {
  item: ReconItem; i: number; busy: boolean; onMatch: () => void; onEtims: () => void; onReverse: () => void; urgent?: boolean;
}) {
  const reversed = item.status === "Reversed";
  return (
    <div className={`ac-row ${urgent ? "is-urgent" : ""} ${reversed ? "is-reversed" : ""}`} style={rowDelay(i)}>
      <div className="ac-row-main">
        <span className="ac-row-name">{item.tenantName}</span>
        <span className="ac-row-meta">{item.unitNumber} · {item.channel} · {item.reference}</span>
      </div>
      <div className="ac-row-amount ac-num">{money(item.amount)}</div>
      <div className="ac-row-when">{when(item.paidAt)}</div>
      <div className="ac-row-actions">
        {!reversed && urgent && <button className="ac-btn" onClick={onMatch} disabled={busy}>Match</button>}
        {!reversed && <button className="ac-btn is-soft" onClick={onEtims} disabled={busy}>eTIMS</button>}
        {!reversed && <button className="ac-btn is-ghost" onClick={onReverse} disabled={busy}>Reverse</button>}
        {reversed && <span className="ac-tag">Reversed</span>}
      </div>
    </div>
  );
}

function Line({ label, value, muted, strong, dot }: { label: string; value: string; muted?: boolean; strong?: boolean; dot?: string }) {
  return (
    <div className="ac-line">
      <span className={muted ? "ac-muted" : ""}>{dot && <i className="ac-line-dot" style={{ background: dot }} />}{label}</span>
      <span className={`ac-num ${strong ? "ac-strong" : ""}`}>{value}</span>
    </div>
  );
}

const money = (n: number) => "KES " + Math.round(n).toLocaleString("en-KE");
const compact = (n: number) => n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? Math.round(n / 1e3) + "K" : String(Math.round(n));
const when = (iso: string) => {
  const d = new Date(iso), diff = (Date.now() - d.getTime()) / 36e5;
  if (diff < 24) return `${Math.max(1, Math.round(diff))}h ago`;
  return d.toLocaleDateString("en-KE", { month: "short", day: "numeric" });
};
const rowDelay = (i: number): React.CSSProperties => ({ animationDelay: `${Math.min(i * 45, 400)}ms` });
function exportCsv(rows: ReconItem[]) {
  const head = "Tenant,Unit,Channel,Reference,Amount,Date,Status\n";
  const body = rows.map((r) => `"${r.tenantName}","${r.unitNumber}","${r.channel}","${r.reference}",${r.amount},"${new Date(r.paidAt).toISOString()}","${r.status}"`).join("\n");
  download("reconciliation.csv", head + body);
}
function exportArrears(rows: ArrearsRow[]) {
  const head = "Tenant,Unit,Expected,Paid,Outstanding,MonthsBehind\n";
  const body = rows.map((r) => `"${r.tenantName}","${r.unit}",${r.expectedKes},${r.paidKes},${r.outstandingKes},${r.monthsBehind}`).join("\n");
  download("arrears.csv", head + body);
}
function download(name: string, content: string) {
  const blob = new Blob([content], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

const styles = `
@import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600;700&display=swap');
.ac { --ink:#17211F; --ink2:#54655F; --paper:#F4F6F5; --card:#FFFFFF; --line:#E0E6E3; --green:#0B5C55; --green2:#12786E; --brass:#8E5712; --brass2:#B0781A; --neg:#A83A32; --pos:#0B5C55; --cream:#E3F0EE;
  font-family:'Inter',ui-sans-serif,system-ui,sans-serif; color:var(--ink); font-feature-settings:'cv02','cv03','cv04';
  max-width:1200px; margin:0 auto; padding:26px 30px 72px; }
::selection { background:rgba(18,120,110,.22); }
@media (max-width:920px) { .ac { padding:16px 14px 56px; } }
.ac-num { font-variant-numeric:tabular-nums; }
.ac-muted{color:var(--ink2)} .ac-strong{font-weight:600} .ac-r{text-align:right} .ac-neg{color:var(--neg)} .ac-up{color:var(--green)} .ac-down{color:var(--neg)}

/* ── HERO ── light, airy, with a soft colour mesh; the number does the talking */
.ac-hero { position:relative; overflow:hidden; border-radius:22px; padding:24px 26px 20px; margin-bottom:16px;
  background:#fff; border:1px solid #E3EAF0;
  box-shadow:0 1px 2px rgba(15,23,42,.04), 0 24px 48px -32px rgba(15,118,110,.35);
  opacity:0; transform:translateY(8px); transition:opacity .6s ease, transform .6s ease; }
.ac-hero.is-in { opacity:1; transform:none; }
.ac-hero-mesh { position:absolute; inset:0; pointer-events:none;
  background:
    radial-gradient(520px 260px at 92% -10%, rgba(45,212,191,.22), transparent 60%),
    radial-gradient(420px 240px at 70% 120%, rgba(129,140,248,.16), transparent 60%),
    radial-gradient(380px 220px at 10% -30%, rgba(56,189,248,.14), transparent 60%); }
.ac-hero > * { position:relative; }
.ac-hero-top { display:flex; justify-content:space-between; align-items:flex-start; gap:16px; flex-wrap:wrap; }
.ac-eyebrow { display:flex; align-items:center; gap:8px; font-size:11px; letter-spacing:.14em; text-transform:uppercase; color:#0F766E; font-weight:700; margin:0 0 12px; }
.ac-live { width:7px; height:7px; border-radius:99px; background:#14B8A6; box-shadow:0 0 0 4px rgba(20,184,166,.18); }
.ac-hero-label { font-size:13px; color:#64748B; }
.ac-hero-num { font-family:'Space Grotesk','Inter',sans-serif; font-weight:700; font-size:clamp(36px,5.6vw,56px); line-height:1.02; letter-spacing:-.03em;
  margin:6px 0 0; font-variant-numeric:tabular-nums;
  background:linear-gradient(120deg,#0F172A 30%,#0F766E 70%,#0891B2); -webkit-background-clip:text; background-clip:text; color:transparent; }
.ac-hero-actions { display:flex; gap:8px; align-items:center; }
.ac-record { background:linear-gradient(180deg,#14B8A6,#0F766E); color:#fff; border:none; border-radius:11px; padding:10px 16px; font:600 13px 'Inter',sans-serif;
  cursor:pointer; box-shadow:0 6px 16px -6px rgba(15,118,110,.55), inset 0 1px 0 rgba(255,255,255,.2); transition:transform .15s, box-shadow .15s, filter .15s; }
.ac-record:hover { transform:translateY(-1px); filter:brightness(1.05); box-shadow:0 10px 22px -8px rgba(15,118,110,.6), inset 0 1px 0 rgba(255,255,255,.2); }
.ac-hero-ghost { font:600 13px 'Inter',sans-serif; color:#0F766E; text-decoration:none; padding:10px 14px; border-radius:11px; border:1px solid #CDE7E3; background:rgba(255,255,255,.7); transition:background .15s, border-color .15s; }
.ac-hero-ghost:hover { background:#F0FDFA; border-color:#99D5CC; }

.ac-flow { display:flex; align-items:stretch; gap:8px; margin:20px 0 18px; flex-wrap:wrap; }
.ac-flow-i { flex:1 1 150px; display:flex; flex-direction:column; gap:3px; padding:11px 14px; border-radius:14px; background:rgba(248,250,252,.85); border:1px solid #E6EDF3; }
.ac-flow-i i { width:22px; height:3px; border-radius:99px; margin-bottom:4px; }
.ac-flow-i span { font-size:11.5px; color:#64748B; font-weight:500; }
.ac-flow-i b { font-size:16px; font-weight:700; color:#0F172A; font-variant-numeric:tabular-nums; letter-spacing:-.01em; }
.ac-flow-i.is-in i { background:linear-gradient(90deg,#14B8A6,#2DD4BF); }
.ac-flow-i.is-out i { background:linear-gradient(90deg,#F97316,#FDBA74); }
.ac-flow-i.is-pos { background:linear-gradient(135deg,#F0FDFA,#ECFEFF); border-color:#C9EEE8; }
.ac-flow-i.is-pos i { background:linear-gradient(90deg,#0891B2,#22D3EE); }
.ac-flow-i.is-pos b { color:#0F766E; }
.ac-flow-i.is-neg { background:#FFF1F2; border-color:#FBD5DB; }
.ac-flow-i.is-neg i { background:#F43F5E; }
.ac-flow-i.is-neg b { color:#BE123C; }
.ac-flow-op { align-self:center; font:600 18px 'Space Grotesk',sans-serif; color:#94A3B8; }

.ac-meter-track { display:flex; height:8px; border-radius:99px; background:#EEF2F6; overflow:hidden; }
.ac-meter-settled { background:linear-gradient(90deg,#0F766E,#14B8A6,#2DD4BF); transition:width 1s cubic-bezier(.2,.7,.2,1) .15s; }
.ac-meter-review { background:linear-gradient(90deg,#F59E0B,#FBBF24); transition:width 1s cubic-bezier(.2,.7,.2,1) .3s; }
.ac-meter-key { display:flex; gap:16px; align-items:center; margin-top:9px; font-size:11.5px; color:#64748B; flex-wrap:wrap; }
.ac-meter-key i { display:inline-block; width:8px; height:8px; border-radius:3px; margin-right:6px; vertical-align:middle; }
.k-settled { background:#14B8A6; } .k-review { background:#F59E0B; }
.ac-review-key { color:#B45309; font-weight:600; }
.ac-meter-pct { margin-left:auto; font-weight:600; color:#0F766E; font-variant-numeric:tabular-nums; }

/* ── TABS ── segmented */
.ac-tabs { display:inline-flex; gap:4px; padding:4px; margin-bottom:18px; background:#EEF2F6; border-radius:13px; max-width:100%; overflow-x:auto; }
.ac-tab { background:none; border:none; padding:9px 15px; font-size:13px; font-weight:600; font-family:inherit; color:#64748B; cursor:pointer;
  display:flex; align-items:center; gap:7px; border-radius:10px; white-space:nowrap; transition:color .18s, background .18s, box-shadow .18s; }
.ac-tab:hover { color:#0F172A; }
.ac-tab.is-on { color:#0F766E; background:#fff; box-shadow:0 1px 2px rgba(15,23,42,.08), 0 4px 10px -4px rgba(15,23,42,.12); }
.ac-tab-badge { background:linear-gradient(135deg,#FBBF24,#D97706); color:#fff; font-size:10px; font-weight:700; min-width:17px; height:17px; border-radius:9px; display:inline-flex; align-items:center; justify-content:center; padding:0 5px; }

.ac-body { animation:fade .4s ease; }
@keyframes fade { from{opacity:0} to{opacity:1} }
.ac-grid { display:grid; grid-template-columns:1fr 292px; gap:20px; align-items:start; }
.ac-panel { background:var(--card); border:1px solid #E6EDF3; border-radius:18px; box-shadow:0 1px 2px rgba(15,23,42,.04); }
.ac-panel--pad { padding:6px 6px 14px; }
.ac-panel-head { display:flex; justify-content:space-between; align-items:center; padding:18px 20px; }
.ac-panel-head h2 { font-family:'Space Grotesk','Inter',sans-serif; font-weight:600; font-size:18px; margin:0; letter-spacing:-.01em; }
.ac-count { font-size:12px; color:var(--ink2); }

/* chart */
.ac-chart-wrap { padding:0 12px 14px; }
.ac-chart { width:100%; height:auto; overflow:visible; }
.ac-gridline { stroke:#EEF2F6; stroke-width:1; stroke-dasharray:3 4; }
.ac-bar { fill:#D9F2EC; transition:height .7s cubic-bezier(.2,.7,.2,1), y .7s cubic-bezier(.2,.7,.2,1), fill .2s; cursor:pointer; }
.ac-bar.is-now { }
.ac-bar.is-hover { fill:#F59E0B; }
.ac-x { fill:var(--ink2); font-size:11px; text-anchor:middle; font-family:'Inter',sans-serif; }
.ac-val { fill:var(--ink); font-size:11px; text-anchor:middle; font-weight:600; font-variant-numeric:tabular-nums; }
.ac-val.is-hover { fill:#B45309; }

.ac-side { display:flex; flex-direction:column; gap:16px; }
.ac-card { background:var(--card); border:1px solid var(--line); border-radius:16px; padding:18px 20px;
  box-shadow:0 1px 2px rgba(23,33,31,.04), 0 4px 16px rgba(23,33,31,.04);
  transition:box-shadow .22s ease, transform .22s ease; }
.ac-card:hover { box-shadow:0 2px 4px rgba(23,33,31,.05), 0 10px 28px rgba(23,33,31,.07); }
.ac-card h3 { font-size:12px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:var(--ink2); margin:0 0 14px; }
.ac-card { border-color:#E6EDF3; border-radius:18px; }
.ac-line-dot { display:inline-block; width:7px; height:7px; border-radius:99px; margin-right:9px; vertical-align:middle; }
.ac-card--tip { background:linear-gradient(150deg,#F5F3FF,#EEF2FF 60%,#ECFEFF); border-color:#E0E7FF; }
.ac-tip-t { margin:0 0 10px; font-size:13px; font-weight:700; color:#3730A3; }
.ac-steps { margin:0; padding:0; list-style:none; counter-reset:st; display:grid; gap:8px; }
.ac-steps li { counter-increment:st; display:flex; align-items:center; gap:10px; font-size:12.5px; color:#475569; }
.ac-steps li::before { content:counter(st); width:20px; height:20px; border-radius:99px; display:grid; place-items:center; flex:none;
  font-size:11px; font-weight:700; color:#4F46E5; background:#fff; border:1px solid #C7D2FE; }
.ac-steps li.is-done { color:#0F766E; }
.ac-steps li.is-done::before { content:"✓"; color:#fff; background:linear-gradient(135deg,#14B8A6,#0F766E); border-color:transparent; }
.ac-steps a { color:#4F46E5; font-weight:600; text-decoration:none; }
.ac-steps a:hover { text-decoration:underline; }
.ac-arrears-big { font-family:'Space Grotesk','Inter',sans-serif; font-weight:600; font-size:26px; margin:0 0 10px; color:var(--neg); font-variant-numeric:tabular-nums; letter-spacing:-.01em; }
.ac-link { background:none; border:none; color:var(--brass); font-family:inherit; font-size:13px; font-weight:600; cursor:pointer; padding:0; }
.ac-link:hover { text-decoration:underline; }
.ac-line { display:flex; justify-content:space-between; font-size:13px; padding:7px 0; }
.ac-rule { height:1px; background:var(--line); margin:9px 0; }

/* section labels + rows */
.ac-sec { font-size:11px; letter-spacing:.08em; text-transform:uppercase; color:var(--ink2); font-weight:600; margin:16px 16px 6px; }
.ac-sec--urgent { color:var(--brass); }
.ac-row { display:grid; grid-template-columns:1fr auto auto auto; gap:16px; align-items:center; padding:13px 16px; border-radius:12px; margin:2px 6px; opacity:0; animation:rowin .4s ease forwards; transition:background .18s, transform .18s; }
@keyframes rowin { from{opacity:0; transform:translateY(4px)} to{opacity:1; transform:none} }
.ac-row:hover { background:var(--paper); transform:translateX(2px); }
.ac-row.is-urgent { background:#FBF4E4; }
.ac-row.is-urgent:hover { background:#F8EED4; }
.ac-row.is-reversed { opacity:.5; }
.ac-row-name { font-size:14px; font-weight:600; display:block; }
.ac-row-meta { font-size:11.5px; color:var(--ink2); font-variant-numeric:tabular-nums; }
.ac-row-amount { font-size:15px; font-weight:600; }
.ac-row-when { font-size:12px; color:var(--ink2); min-width:52px; text-align:right; }
.ac-row-actions { display:flex; gap:6px; }

.ac-btn { font-size:12.5px; font-weight:600; font-family:inherit; padding:8px 15px; border-radius:9px;
  border:1px solid transparent; background:linear-gradient(180deg, var(--green2), var(--green)); color:#fff; cursor:pointer;
  box-shadow:0 1px 2px rgba(11,92,85,.25), inset 0 1px 0 rgba(255,255,255,.12);
  transition:transform .12s, box-shadow .16s, filter .16s; }
.ac-btn:hover:not(:disabled) { filter:brightness(1.06); transform:translateY(-1px); box-shadow:0 3px 10px rgba(11,92,85,.28), inset 0 1px 0 rgba(255,255,255,.12); }
.ac-btn:active:not(:disabled) { transform:translateY(0); filter:brightness(.97); }
.ac-btn:focus-visible { outline:none; box-shadow:0 0 0 3px rgba(18,120,110,.3); }
.ac-btn:disabled { opacity:.55; cursor:not-allowed; }
.ac-btn:hover { background:var(--green2); }
.ac-btn:active { transform:scale(.96); }
.ac-btn:disabled { opacity:.5; cursor:default; }
.ac-btn.is-soft { background:#E6F1EC; color:var(--green); }
.ac-btn.is-soft:hover { background:#D6E9E0; }
.ac-btn.is-ghost { background:transparent; color:var(--ink2); border:1px solid var(--line); }
.ac-btn.is-ghost:hover { color:var(--neg); border-color:var(--neg); }
.ac-ghost { background:transparent; color:var(--ink2); border:1px solid var(--line); border-radius:8px; padding:7px 13px; font-size:12px; font-weight:600; font-family:inherit; cursor:pointer; }
.ac-ghost:hover { color:var(--ink); border-color:var(--ink2); }
.ac-tag { font-size:11px; color:var(--neg); font-weight:600; }
.ac-qrow { display:flex; align-items:center; gap:14px; padding:12px 10px; border-radius:12px; background:#FBF7EE; border:1px solid #EFE4C9; margin-bottom:8px; }
.ac-qmain { flex:1; display:flex; flex-direction:column; gap:2px; }
.ac-qamt { font-weight:700; font-size:14.5px; font-variant-numeric:tabular-nums; }
.ac-qmeta { font-size:11.5px; color:var(--muted); }
.ac-qsel { padding:8px 10px; font-size:12.5px; border:1px solid var(--line); border-radius:9px; font-family:inherit; max-width:220px; }
.ac-empty { font-size:13px; color:var(--ink2); padding:24px 16px; text-align:center; }

/* data tables */
.ac-thead { display:grid; gap:12px; padding:8px 20px; font-size:10.5px; letter-spacing:.06em; text-transform:uppercase; color:var(--ink2); border-bottom:1px solid var(--line); }
.ac-drow { display:grid; gap:12px; padding:13px 20px; font-size:13px; align-items:center; border-bottom:1px solid var(--paper); opacity:0; animation:rowin .4s ease forwards; }
.ac-drow:hover { background:var(--paper); }
.ac-arr-grid { grid-template-columns:1.4fr .8fr 1fr 1fr 1fr .7fr; }
.ac-etims-grid { grid-template-columns:1.2fr 1.2fr 1.3fr 1fr .8fr .8fr; }
.ac-mono { font-family:ui-monospace,'SF Mono',monospace; font-size:12px; }
.ac-pill { background:#FBF0DA; color:var(--brass); font-size:11px; font-weight:600; padding:2px 9px; border-radius:99px; }
.ac-sim { background:var(--cream); color:var(--ink2); font-size:9px; padding:1px 5px; border-radius:4px; margin-left:7px; text-transform:uppercase; letter-spacing:.04em; }

/* toast */
.ac-toast { position:fixed; bottom:26px; left:50%; transform:translateX(-50%); background:rgba(15,23,42,.9); backdrop-filter:blur(10px); color:#F1F5F9; font-size:13px; padding:13px 22px; border-radius:11px; box-shadow:0 12px 32px rgba(16,32,26,.28); z-index:50; animation:toastin .32s cubic-bezier(.2,.8,.2,1); }
@keyframes toastin { from{opacity:0; transform:translate(-50%,12px)} to{opacity:1; transform:translate(-50%,0)} }

.ac-error,.ac-loading { padding:22px; font-size:14px; color:var(--ink2); }
.ac-error { background:#FCEBEB; color:var(--neg); border-radius:14px; }
.ac-loading { font-family:'Space Grotesk','Inter',sans-serif; font-size:17px; color:var(--ink2); }

/* modal */
.ac-modal-bg { position:fixed; inset:0; background:rgba(16,32,26,.42); backdrop-filter:blur(2px); display:flex; align-items:center; justify-content:center; z-index:60; animation:fade .2s ease; }
.ac-modal { background:#fff; border-radius:18px; padding:26px; width:430px; max-width:92vw; box-shadow:0 24px 70px rgba(16,32,26,.3); animation:modalin .3s cubic-bezier(.2,.8,.2,1); }
@keyframes modalin { from{opacity:0; transform:translateY(10px) scale(.98)} to{opacity:1; transform:none} }
.ac-modal h3 { font-family:'Space Grotesk','Inter',sans-serif; font-weight:600; margin:0 0 4px; font-size:19px; }
.ac-modal-sub { margin:0 0 18px; font-size:12.5px; color:var(--ink2); }
.ac-lbl { display:flex; flex-direction:column; gap:6px; font-size:12px; font-weight:600; color:var(--ink); margin-bottom:13px; flex:1; }
.ac-in { padding:10px 13px; font-size:14px; font-family:inherit; border:1.5px solid var(--line); border-radius:10px;
  outline:none; font-weight:400; background:var(--card); color:var(--ink); box-sizing:border-box;
  box-shadow:inset 0 1px 2px rgba(23,33,31,.04); transition:border-color .15s, box-shadow .15s; }
.ac-in:hover:not(:focus) { border-color:#C6D0CB; }
.ac-in:focus { border-color:var(--green2); box-shadow:0 0 0 3px rgba(18,120,110,.14), inset 0 1px 2px rgba(23,33,31,.04); }
.ac-in::placeholder { color:#A6B0AA; }
select.ac-in { appearance:none; -webkit-appearance:none; padding-right:34px; cursor:pointer;
  background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2354655F' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  background-repeat:no-repeat; background-position:right 12px center; }
.ac-in:focus { border-color:var(--green2); box-shadow:0 0 0 3px rgba(26,138,104,.12); }
.ac-row2 { display:flex; gap:12px; }
.ac-modal-err { color:var(--neg); font-size:12px; margin:0 0 10px; }
.ac-modal-actions { display:flex; justify-content:flex-end; gap:10px; margin-top:10px; }

:focus-visible { outline:2px solid var(--brass); outline-offset:2px; border-radius:6px; }
@media (prefers-reduced-motion: reduce) { .ac *,.ac *::before,.ac *::after { animation:none !important; transition:none !important; } .ac-hero{opacity:1;transform:none} .ac-bar{transition:fill .2s} }
@media (max-width:820px){ .ac-flow-op{display:none} .ac-hero{padding:18px} .ac-grid{grid-template-columns:1fr} .ac-row{grid-template-columns:1fr auto; gap:8px} .ac-row-when{display:none} .ac-arr-grid,.ac-etims-grid{grid-template-columns:1fr 1fr} .ac-thead{display:none} .ac-hero-num{font-size:38px} }
@media (max-width:480px){
  .ac-x{font-size:17px} .ac-val{font-size:17px}
  .ac-flow{gap:6px; margin:16px 0 14px}
  .ac-flow-i{flex:1 1 100%; flex-direction:row; justify-content:space-between; align-items:center; padding:10px 12px}
  .ac-flow-i i{display:none}
  .ac-flow-i b{font-size:15px}
 .ac-hero-actions{width:100%} .ac-hero-actions > *{flex:1; text-align:center} }
`;
