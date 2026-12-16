"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { staffStyles, rowDelay, kes } from "@/lib/staffTheme";
import { CountUp } from "@/components/DataViz";
import { useDialog } from "@/components/Dialogs";
import Files from "@/components/Files";
import { useRole } from "@/lib/useRole";
import Link from "next/link";

type Kyc = { id: string; docType: string; fileName: string; status: string; uploadedAt: string };
type Guar = { id: string; fullName: string; phone: string; nationalId: string | null; employerName: string | null; isVerified: boolean };
type Doc = { id: string; fileName: string; url: string; uploadedAt: string };
type Consent = { id: string; consentGiven: boolean; consentedAt: string; method: string; scopeText: string };
type Stmt = Awaited<ReturnType<typeof api.tenantStatement>>;
type Tab = "statement" | "documents" | "guarantors" | "consent";

const DEFAULT_SCOPE = "I consent to the collection and processing of my personal data (ID, contact, payment history) for tenancy administration, per the Kenya Data Protection Act 2019.";

const DOC_TYPES: { value: string; label: string }[] = [
  { value: "NationalId", label: "National ID" }, { value: "Passport", label: "Passport" },
  { value: "KraPin", label: "KRA PIN certificate" }, { value: "Payslip", label: "Payslip" },
  { value: "EmployerLetter", label: "Employer letter" }, { value: "Reference", label: "Reference letter" },
];
const docLabel = (v: string) => DOC_TYPES.find((d) => d.value === v)?.label ?? v;
const CONSENT_METHODS = [
  { value: "SignedForm", label: "Signed form" }, { value: "InPerson", label: "In person" },
  { value: "SmsOtp", label: "SMS one-time code" }, { value: "Portal", label: "Tenant portal" },
];

function chargeLabel(t: string): string {
  const map: Record<string, string> = {
    Rent: "Rent", ServiceCharge: "Service charge", Water: "Water", Penalty: "Late penalty", Deposit: "Deposit",
  };
  return map[t] ?? t;
}
const day = (d: string) => new Date(d).toLocaleDateString("en-KE", { day: "2-digit", month: "short", year: "numeric" });

/**
 * One tenant, one page. The money comes first — that's what anyone opening a
 * tenant is looking for. It used to sit at the bottom under two screens of KYC
 * paperwork; onboarding records now live one tab away.
 */
export default function TenantDetail() {
  const params = useParams();
  const id = String(params.id);
  const role = useRole();
  const dlg = useDialog();
  const canWrite = role === "Admin" || role === "Manager" || role === "Accountant";
  const canRecordPay = role === "Admin" || role === "Accountant";

  const [tab, setTab] = useState<Tab>("statement");
  const [kyc, setKyc] = useState<Kyc[]>([]);
  const [guarantors, setGuarantors] = useState<Guar[]>([]);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [consents, setConsents] = useState<Consent[]>([]);
  const [stmt, setStmt] = useState<Stmt | null>(null);
  const [stmtErr, setStmtErr] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { toast, flash } = useToast();

  // Deep links: /tenants/{id}#documents opens straight onto that tab.
  useEffect(() => {
    const h = window.location.hash.replace("#", "") as Tab;
    if (["statement", "documents", "guarantors", "consent"].includes(h)) setTab(h);
  }, []);
  function pick(t: Tab) {
    setTab(t);
    try { history.replaceState(null, "", t === "statement" ? window.location.pathname : `#${t}`); } catch { /* ignore */ }
  }

  async function load() {
    // Independent loads: a failure in one panel never blanks the others.
    api.tenantStatement(id).then((s) => { setStmt(s); setStmtErr(null); }).catch((e) => setStmtErr((e as Error).message));
    try {
      const [k, g, d, c] = await Promise.all([
        api.kycFor(id), api.guarantorsFor(id), api.documentsFor("Tenant", id), api.consentFor("Tenant", id),
      ]);
      setKyc(k.items); setGuarantors(g.items); setDocs(d.items); setConsents(c.items);
    } catch (e) { setErr((e as Error).message); }
  }
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [id]);

  async function run(fn: () => Promise<unknown>) {
    try { const r = await fn() as { message?: string }; if (r?.message) flash(r.message); await load(); }
    catch (e) { flash((e as Error).message); }
  }

  async function recordPayment() {
    if (!stmt) return;
    let channels: string[] = ["Cash", "M-Pesa Till", "M-Pesa Agent", "Bank"];
    try { channels = (await api.paymentChannels()).items; } catch { /* fall back */ }
    const res = await dlg.form({
      title: `Record a payment from ${stmt.tenantName}`,
      body: stmt.balanceKes > 0 ? `They currently owe ${kes(stmt.balanceKes)}.` : "Their account is clear — this will sit as credit.",
      fields: [
        { name: "amount", label: "Amount", type: "number", required: true, suffix: "KES", half: true,
          defaultValue: stmt.balanceKes > 0 ? String(Math.round(stmt.balanceKes)) : "" },
        { name: "channel", label: "Paid by", type: "select", options: channels.map((c) => ({ value: c, label: c, half: true })) },
        { name: "reference", label: "Reference", placeholder: "M-Pesa code or receipt no.", hint: "Two payments with the same reference are refused — it stops double-entry.", half: true },
        { name: "paidAt", label: "Received on", type: "date", defaultValue: new Date().toISOString().slice(0, 10), half: true },
      ],
      confirmLabel: "Record payment",
    });
    if (!res) return;
    await run(() => api.recordPayment({
      tenantName: stmt.tenantName, unitNumber: stmt.unitNumber ?? "", tenantId: id,
      amountKes: Number(res.amount), channel: res.channel,
      reference: res.reference || undefined, paidAt: res.paidAt || undefined,
    }));
  }

  async function addKyc() {
    const res = await dlg.form({
      title: "Add a KYC item",
      body: "Register what you've seen. Attach the scan under Files below so it's on record.",
      fields: [
        { name: "docType", label: "Document", type: "select", options: DOC_TYPES },
        { name: "fileName", label: "Number or file name", placeholder: "e.g. ID 2345 6789", required: true },
      ],
      confirmLabel: "Add",
    });
    if (res) await run(() => api.addKyc({ tenantRecordId: id, docType: res.docType, fileName: res.fileName }));
  }

  async function addGuarantor() {
    const res = await dlg.form({
      title: "Add a guarantor",
      fields: [
        { name: "fullName", label: "Full name", required: true },
        { name: "phone", label: "Phone", required: true, placeholder: "0722 000 000" },
        { name: "nationalId", label: "National ID" },
        { name: "employerName", label: "Employer" },
      ],
      confirmLabel: "Add guarantor",
    });
    if (res) await run(() => api.addGuarantorFor(id, {
      fullName: res.fullName, phone: res.phone,
      nationalId: res.nationalId || undefined, employerName: res.employerName || undefined,
    }));
  }

  async function addConsent() {
    const res = await dlg.form({
      title: "Record data-protection consent",
      body: "The exact wording is what's defensible under the Kenya Data Protection Act 2019.",
      fields: [
        { name: "method", label: "How it was given", type: "select", options: CONSENT_METHODS },
        { name: "scopeText", label: "Wording shown to the tenant", type: "textarea", defaultValue: DEFAULT_SCOPE, required: true },
      ],
      confirmLabel: "Record consent",
    });
    if (res) await run(() => api.recordConsent({ subjectType: "Tenant", subjectId: id, method: res.method, scopeText: res.scopeText }));
  }

  const kycDone = kyc.filter((k) => k.status === "Verified").length;
  const consentOk = consents.some((c) => c.consentGiven);
  const name = stmt?.tenantName ?? "Tenant";
  const initials = name.split(" ").map((w) => w[0]).slice(0, 2).join("");

  const TABS: { key: Tab; label: string; badge?: string; warn?: boolean }[] = [
    { key: "statement", label: "Statement" },
    { key: "documents", label: "Documents & KYC", badge: kyc.length ? `${kycDone}/${kyc.length}` : undefined, warn: kyc.length > 0 && kycDone < kyc.length },
    { key: "guarantors", label: "Guarantors", badge: guarantors.length ? String(guarantors.length) : undefined },
    { key: "consent", label: "Consent", badge: consentOk ? "✓" : "!", warn: !consentOk },
  ];

  return (
    <div className="st" style={{ maxWidth: 980 }}>
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />
      <nav className="td-crumbs">
        <Link href="/tenants">Tenants</Link><span aria-hidden="true">/</span><span>{name}</span>
      </nav>

      {/* ── profile header: who, where, and what they owe ── */}
      <section className="td-hero">
        <div className="td-id">
          <span className="td-av" aria-hidden="true">{initials}</span>
          <div style={{ minWidth: 0 }}>
            <h1 className="td-name">{name}</h1>
            <p className="td-meta">
              {stmt?.unitNumber ? <b>{stmt.unitNumber}</b> : <span>No active lease</span>}
              {stmt?.phone && <><span className="td-dot" />{stmt.phone}</>}
            </p>
          </div>
        </div>
        <div className="td-owe">
          {stmt ? (
            <>
              <p className="td-owe-l">{stmt.balanceKes > 0 ? "Owes" : stmt.balanceKes < 0 ? "In credit" : "Balance"}</p>
              <p className={`td-owe-v ${stmt.balanceKes > 0 ? "is-neg" : "is-ok"}`}><CountUp value={Math.abs(stmt.balanceKes)} format={kes} /></p>
            </>
          ) : <span className="st-skel" style={{ width: 140, height: 30, display: "block" }} />}
        </div>
        <div className="td-actions">
          {canRecordPay && stmt && <button className="st-btn" onClick={recordPayment}>Record payment</button>}
          <a className="st-btn st-btn--ghost" href={`/api/export/statement/${id}`}>Download statement</a>
        </div>
      </section>

      {err && <div className="st-err" style={{ marginBottom: 14 }}>{err}</div>}

      <div className="td-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} className={`td-tab ${tab === t.key ? "is-on" : ""}`} onClick={() => pick(t.key)}>
            {t.label}
            {t.badge && <span className={`td-badge ${t.warn ? "is-warn" : ""}`}>{t.badge}</span>}
          </button>
        ))}
      </div>

      {/* ── STATEMENT ── */}
      {tab === "statement" && (
        <div className="st-card td-panel">
          {stmtErr && <p className="st-empty">{stmtErr}</p>}
          {stmt && (
            <>
              <div className="st-band" style={{ marginBottom: 18 }}>
                <div className="st-fig"><p className="st-fig-l">Billed</p><p className="st-fig-v st-num"><CountUp value={stmt.totalBilledKes} format={kes} /></p><p className="st-fig-s">all time</p></div>
                <div className="st-fig"><p className="st-fig-l">Paid</p><p className="st-fig-v st-num st-ok"><CountUp value={stmt.totalPaidKes} format={kes} /></p><p className="st-fig-s">allocated to bills</p></div>
                <div className="st-fig"><p className="st-fig-l">Balance</p>
                  <p className="st-fig-v st-num" style={{ color: stmt.balanceKes > 0 ? "var(--neg)" : "var(--teal)" }}><CountUp value={stmt.balanceKes} format={kes} /></p>
                  <p className="st-fig-s">{stmt.balanceKes > 0 ? "owing" : "clear"}</p></div>
                <div className="st-fig"><p className="st-fig-l">Deposits held</p><p className="st-fig-v st-num"><CountUp value={stmt.depositsHeldKes} format={kes} /></p>
                  <p className="st-fig-s">refundable at move-out</p></div>
              </div>

              {stmt.byCharge.length > 0 && (
                <div className="td-charges">
                  {stmt.byCharge.map((c) => {
                    const pct = c.billedKes > 0 ? Math.min(100, Math.round((c.paidKes / c.billedKes) * 100)) : 100;
                    return (
                      <div key={c.chargeType} className="td-charge">
                        <div className="td-charge-top">
                          <span className="td-charge-n">{c.label ?? chargeLabel(c.chargeType)}</span>
                          <span className={`st-num ${c.balanceKes > 0 ? "st-neg" : "st-muted"}`} style={{ fontWeight: 600, fontSize: 13 }}>
                            {c.balanceKes > 0 ? `${kes(c.balanceKes)} due` : "Paid up"}
                          </span>
                        </div>
                        <div className="td-bar"><span style={{ width: `${pct}%` }} className={pct >= 100 ? "is-full" : ""} /></div>
                        <p className="td-charge-s st-num">{kes(c.paidKes)} of {kes(c.billedKes)}</p>
                      </div>
                    );
                  })}
                </div>
              )}

              <h2 className="td-h">Account history</h2>
              {stmt.ledger.length === 0 && <p className="st-empty">No bills or payments yet.</p>}
              {stmt.ledger.length > 0 && (
                <>
                  <div className="st-thead td-lg"><span>Date</span><span>Detail</span><span className="st-r">Charge</span><span className="st-r">Payment</span><span className="st-r">Balance</span></div>
                  {[...stmt.ledger].reverse().map((r, i) => (
                    <div key={i} className="st-row td-lg" style={rowDelay(i)}>
                      <span className="st-num" style={{ fontSize: 12.5 }}>{day(r.date)}</span>
                      <span style={{ fontSize: 13 }}>
                        <span className={`st-tag ${r.kind === "Payment" ? "st-tag--ok" : "st-tag--muted"}`} style={{ marginRight: 7 }}>{r.kind === "Invoice" ? "Bill" : r.kind}</span>
                        {r.detail}
                      </span>
                      <span className="st-r st-num">{r.chargeKes ? kes(r.chargeKes) : <span className="st-muted">—</span>}</span>
                      <span className="st-r st-num st-ok">{r.paymentKes ? kes(r.paymentKes) : <span className="st-muted">—</span>}</span>
                      <span className="st-r st-num st-strong">{kes(r.runningKes)}</span>
                    </div>
                  ))}
                  <p className="td-note">Newest first. Payments settle the oldest bill first — rent, then service charge, water, penalties.</p>
                </>
              )}

              {stmt.deposits.length > 0 && (
                <>
                  <h2 className="td-h">Deposits</h2>
                  {stmt.deposits.map((d, i) => (
                    <div key={i} className="st-row td-dep">
                      <span className="st-strong">{d.depositType}</span>
                      <span className="st-num st-r">{kes(d.amountKes)}</span>
                      <span><span className={`st-tag ${d.status === "Held" ? "st-tag--ok" : d.status === "Forfeited" ? "st-tag--neg" : "st-tag--muted"}`}>{d.status}</span></span>
                      <span className="st-muted" style={{ fontSize: 12 }}>{d.note ?? ""}</span>
                    </div>
                  ))}
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* ── DOCUMENTS & KYC ── */}
      {tab === "documents" && (
        <div className="td-stack">
          <div className="st-card td-panel">
            <div className="td-panel-head">
              <div><h2 className="td-h" style={{ margin: 0 }}>Identity checks</h2>
                <p className="td-sub">{kyc.length === 0 ? "Nothing registered yet." : `${kycDone} of ${kyc.length} verified`}</p></div>
              {canWrite && <button className="st-btn st-btn--soft" onClick={addKyc}>+ Add item</button>}
            </div>
            {kyc.map((k, i) => (
              <div key={k.id} className="st-row td-kyc" style={rowDelay(i)}>
                <span className="st-strong">{docLabel(k.docType)}</span>
                <span className="st-muted" style={{ fontSize: 12.5 }}>{k.fileName}</span>
                <span><span className={`st-tag ${k.status === "Verified" ? "st-tag--ok" : "st-tag--warn"}`}>{k.status}</span></span>
                <span className="st-r">{canWrite && k.status !== "Verified" && <button className="st-btn st-btn--soft" onClick={() => run(() => api.verifyKyc(k.id))}>Mark verified</button>}</span>
              </div>
            ))}
          </div>

          <div className="st-card td-panel">
            <h2 className="td-h" style={{ marginTop: 0 }}>Files</h2>
            <p className="td-sub" style={{ marginBottom: 12 }}>ID scans, the signed lease, payslips. Stored on the record, downloadable by staff.</p>
            <Files entityKind="Tenant" entityId={id} title="Attached" categories={["KYC", "Lease", "Document"]} canDelete={role === "Admin"} />
            {docs.length > 0 && (
              <>
                <p className="td-sub" style={{ margin: "16px 0 6px" }}>Older links saved before file upload existed:</p>
                {docs.map((d) => (
                  <div key={d.id} className="st-row td-kyc">
                    <span className="st-strong">{d.fileName}</span>
                    <a href={/^https?:\/\//i.test(d.url) ? d.url : undefined} target="_blank" rel="noreferrer noopener" style={{ color: "var(--teal)", fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis" }}>Open link ↗</a>
                    <span className="st-muted" style={{ fontSize: 12 }}>{day(d.uploadedAt)}</span>
                    <span className="st-r">{role === "Admin" && <button className="st-btn st-btn--ghost" onClick={() => run(() => api.deleteDocument(d.id))}>Remove</button>}</span>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      )}

      {/* ── GUARANTORS ── */}
      {tab === "guarantors" && (
        <div className="st-card td-panel">
          <div className="td-panel-head">
            <div><h2 className="td-h" style={{ margin: 0 }}>Guarantors</h2>
              <p className="td-sub">Who stands behind this lease if the rent stops.</p></div>
            {canWrite && <button className="st-btn st-btn--soft" onClick={addGuarantor}>+ Add guarantor</button>}
          </div>
          {guarantors.length === 0 && <p className="st-empty">No guarantors recorded.</p>}
          {guarantors.map((g, i) => (
            <div key={g.id} className="st-row td-gu" style={rowDelay(i)}>
              <div><span className="st-strong">{g.fullName}</span><div className="st-muted" style={{ fontSize: 12 }}>{g.phone}</div></div>
              <span className="st-muted" style={{ fontSize: 12.5 }}>{g.employerName ?? "Employer not recorded"}</span>
              <span>{g.isVerified ? <span className="st-tag st-tag--ok">Verified</span> : <span className="st-tag st-tag--warn">Not verified</span>}</span>
              <span className="st-r" style={{ display: "inline-flex", gap: 6, justifyContent: "flex-end" }}>
                {canWrite && !g.isVerified && <button className="st-btn st-btn--soft" onClick={() => run(() => api.verifyGuarantorFor(id, g.id))}>Mark verified</button>}
                {canWrite && <button className="st-btn st-btn--ghost" onClick={async () => {
                  if (await dlg.confirm({ title: `Remove ${g.fullName}?`, body: "They'll no longer be on record as a guarantor for this tenant.", confirmLabel: "Remove", tone: "danger" }))
                    await run(() => api.deleteGuarantorFor(id, g.id));
                }}>Remove</button>}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* ── CONSENT ── */}
      {tab === "consent" && (
        <div className="st-card td-panel">
          <div className="td-panel-head">
            <div><h2 className="td-h" style={{ margin: 0 }}>Data-protection consent</h2>
              <p className="td-sub">{consentOk ? "Consent is on record." : "No consent on record — capture one before processing this tenant's data."}</p></div>
            {canWrite && <button className="st-btn st-btn--soft" onClick={addConsent}>+ Record consent</button>}
          </div>
          {consents.map((c, i) => (
            <div key={c.id} className="st-row td-con" style={rowDelay(i)}>
              <span><span className={`st-tag ${c.consentGiven ? "st-tag--ok" : "st-tag--neg"}`}>{c.consentGiven ? "Given" : "Withdrawn"}</span></span>
              <span className="st-muted" style={{ fontSize: 12 }}>{CONSENT_METHODS.find((m) => m.value === c.method)?.label ?? c.method} · {day(c.consentedAt)}</span>
              <span className="st-muted" style={{ fontSize: 12.5, lineHeight: 1.55 }}>{c.scopeText}</span>
            </div>
          ))}
        </div>
      )}

      {toast && <div className="st-toast">{toast}</div>}

      <style dangerouslySetInnerHTML={{ __html: `
        .td-crumbs { display:flex; gap:8px; font-size:12.5px; margin-bottom:14px; color:#B6C0BB; }
        .td-crumbs a { color:var(--teal); text-decoration:none; } .td-crumbs a:hover { text-decoration:underline; }
        .td-crumbs span:last-child { color:var(--ink2); font-weight:500; }
        .td-hero { display:grid; grid-template-columns: 1fr auto; grid-template-areas: "id owe" "act act"; gap:16px 24px;
          background:var(--card); border:1px solid var(--line); border-radius:18px; padding:22px 24px; margin-bottom:18px;
          box-shadow:0 1px 2px rgba(23,33,31,.04), 0 10px 30px -18px rgba(11,92,85,.25); }
        .td-id { grid-area:id; display:flex; gap:14px; align-items:center; min-width:0; }
        .td-av { width:52px; height:52px; border-radius:16px; flex:none; display:grid; place-items:center; font-weight:700; font-size:17px;
          color:#fff; background:linear-gradient(135deg, var(--teal2), var(--teal)); box-shadow:0 6px 16px -6px rgba(11,92,85,.6); }
        .td-name { margin:0; font-size:24px; font-weight:700; letter-spacing:-.02em; color:var(--ink); }
        .td-meta { margin:4px 0 0; font-size:13px; color:var(--ink2); display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-variant-numeric:tabular-nums; }
        .td-meta b { color:var(--ink); }
        .td-dot { width:3px; height:3px; border-radius:9px; background:#B6C0BB; }
        .td-owe { grid-area:owe; text-align:right; }
        .td-owe-l { margin:0; font-size:11px; letter-spacing:.08em; text-transform:uppercase; color:var(--ink2); font-weight:700; }
        .td-owe-v { margin:2px 0 0; font-size:30px; font-weight:700; letter-spacing:-.02em; font-variant-numeric:tabular-nums; }
        .td-owe-v.is-neg { color:var(--neg); } .td-owe-v.is-ok { color:var(--teal); }
        .td-actions { grid-area:act; display:flex; gap:8px; flex-wrap:wrap; padding-top:14px; border-top:1px solid var(--paper); }
        .td-actions a { text-decoration:none; }
        .td-tabs { display:flex; gap:4px; border-bottom:1px solid var(--line); margin-bottom:16px; overflow-x:auto; }
        .td-tab { background:none; border:none; padding:11px 14px; font:600 13px 'Inter',system-ui,sans-serif; color:var(--ink2); cursor:pointer;
          border-bottom:2px solid transparent; margin-bottom:-1px; white-space:nowrap; display:inline-flex; align-items:center; gap:7px; transition:color .15s, border-color .15s; }
        .td-tab:hover { color:var(--ink); }
        .td-tab.is-on { color:var(--teal); border-bottom-color:var(--teal2); }
        .td-badge { font-size:10.5px; padding:2px 7px; border-radius:99px; background:var(--teal3); color:var(--teal); font-weight:700; }
        .td-badge.is-warn { background:var(--amberbg); color:var(--amber); }
        .td-panel { animation:tdIn .25s ease both; }
        .td-stack { display:grid; gap:16px; }
        .td-panel-head { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; margin-bottom:10px; flex-wrap:wrap; }
        .td-h { font-size:14.5px; font-weight:700; color:var(--ink); margin:22px 0 10px; }
        .td-sub { margin:3px 0 0; font-size:12.5px; color:var(--ink2); }
        .td-note { font-size:11.5px; color:var(--ink2); margin:10px 4px 0; }
        .td-charges { display:grid; grid-template-columns:repeat(auto-fit, minmax(190px, 1fr)); gap:10px; }
        .td-charge { border:1px solid var(--line); border-radius:12px; padding:12px 14px; background:#FBFCFB; }
        .td-charge-top { display:flex; justify-content:space-between; align-items:baseline; gap:8px; }
        .td-charge-n { font-size:13px; font-weight:600; color:var(--ink); }
        .td-bar { height:5px; border-radius:99px; background:var(--paper); margin:10px 0 7px; overflow:hidden; }
        .td-bar span { display:block; height:100%; border-radius:99px; background:linear-gradient(90deg,#C9902E,#DDA43F); transition:width .7s cubic-bezier(.2,.7,.2,1); }
        .td-bar span.is-full { background:linear-gradient(90deg,var(--teal2),#2FA394); }
        .td-charge-s { margin:0; font-size:11.5px; color:var(--ink2); }
        .td-lg { grid-template-columns: .9fr 2fr .9fr .9fr .9fr; }
        .td-dep { grid-template-columns: 1.2fr .8fr .7fr 1.4fr; }
        .td-kyc { grid-template-columns: 1.1fr 1.5fr .7fr auto; }
        .td-gu  { grid-template-columns: 1.3fr 1.2fr .8fr auto; }
        .td-con { grid-template-columns: .6fr 1fr 2.6fr; align-items:start; }
        @keyframes tdIn { from { opacity:0; transform:translateY(4px); } to { opacity:1; transform:none; } }
        @media (max-width:820px) {
          .td-hero { grid-template-columns:1fr; grid-template-areas:"id" "owe" "act"; padding:18px; }
          .td-owe { text-align:left; }
          .td-name { font-size:21px; }
        }
      ` }} />
    </div>
  );
}
