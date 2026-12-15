"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { api, type TenantMe, type FixItem, type NoticeItem } from "@/lib/api";

export default function TenantPortal() {
  const [me, setMe] = useState<TenantMe | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [fixes, setFixes] = useState<FixItem[]>([]);
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [reportOpen, setReportOpen] = useState(false);
  const { toast, flash } = useToast();
  const [stmt, setStmt] = useState<Awaited<ReturnType<typeof api.myStatement>> | null>(null);
  const [stmtOpen, setStmtOpen] = useState(false);
  const [lease, setLease] = useState<Awaited<ReturnType<typeof api.myLease>> | null>(null);
  const [leaseOpen, setLeaseOpen] = useState(false);
  const [renewals, setRenewals] = useState<Awaited<ReturnType<typeof api.myRenewals>>["items"]>([]);
  const [msgs, setMsgs] = useState<Awaited<ReturnType<typeof api.myManagerMessages>>["items"]>([]);
  const [renewOpen, setRenewOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [claims, setClaims] = useState<Awaited<ReturnType<typeof api.myPaymentClaims>>["items"]>([]);

  async function load() {
    try {
      const [d, f, n] = await Promise.all([api.portalMe(), api.portalFixes(), api.portalNotices()]);
      setMe(d); setFixes(f.items); setNotices(n.items); requestAnimationFrame(() => setReady(true));
    } catch (e) { setErr((e as Error).message); }
    // Statement + lease load independently — a hiccup here shouldn't blank the home.
    api.myStatement().then(setStmt).catch(() => setStmt(null));
    api.myLease().then(setLease).catch(() => setLease(null));
    api.myRenewals().then((r) => setRenewals(r.items)).catch(() => setRenewals([]));
    api.myManagerMessages().then((r) => setMsgs(r.items)).catch(() => setMsgs([]));
    api.myPaymentClaims().then((r) => setClaims(r.items)).catch(() => setClaims([]));
  }
  useEffect(() => { load(); }, []);

  if (err) return <div className="tp"><style dangerouslySetInnerHTML={{ __html: styles }} /><div className="tp-error">Couldn’t load your home: {err}</div></div>;
  if (!me) return <div className="tp"><style dangerouslySetInnerHTML={{ __html: styles }} /><div className="tp-load">Opening your home…</div></div>;

  const paidUp = me.isPaidUp;
  const owed = Math.max(0, me.balanceKes);

  return (
    <div className="tp">
      <style dangerouslySetInnerHTML={{ __html: styles }} />

      {/* ── SIGNATURE HERO — "am I okay?" answered instantly ── */}
      <section className={`tp-hero ${paidUp ? "is-ok" : "is-owed"} ${ready ? "is-in" : ""}`}>
        <div className="tp-hero-sky" />
        <span className="tp-hero-mark" aria-hidden>{paidUp ? "✓" : money(owed).replace("KES ", "")}</span>
        <div className="tp-hero-top">
          <div>
            <p className="tp-hi">Karibu nyumbani,</p>
            <p className="tp-name">{me.name.split(" ")[0]}</p>
          </div>
          <DueRing days={me.daysToDue} ready={ready} />
        </div>

        <div className="tp-status">
          {paidUp ? (
            <>
              <p className="tp-status-line">You’re all paid up.</p>
              <p className="tp-status-sub">Nothing due right now. Your next rent is in {me.daysToDue} days.</p>
            </>
          ) : (
            <>
              <p className="tp-status-line">You owe <span className="tp-owed">{money(owed)}</span></p>
              <p className="tp-status-sub">Due {me.daysToDue <= 0 ? "now" : `in ${me.daysToDue} days`} · pay by Till, Paybill, agent or cash.</p>
            </>
          )}
          <button className="tp-pay" onClick={() => setPayOpen(true)}>
            {owed > 0 ? `How to pay ${money(owed)}` : "How to pay"}
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </section>

      {/* ── reported payments waiting on the office ── */}
      {claims.filter((c) => c.status === "Pending" || (c.status === "Rejected" && Date.now() - new Date(c.createdAt).getTime() < 14 * 864e5)).length > 0 && (
        <section className={`tp-card tp-claims ${ready ? "is-in" : ""}`} style={{ transitionDelay: "60ms" }}>
          {claims.filter((c) => c.status === "Pending").map((c) => (
            <div key={c.id} className="tp-claim">
              <span className="tp-claim-dot is-wait" />
              <div className="tp-claim-main">
                <b>{money(c.amountKes)} · {c.channel}</b>
                <span>{c.reference ? `${c.reference} · ` : ""}waiting for the office to confirm</span>
              </div>
            </div>
          ))}
          {claims.filter((c) => c.status === "Rejected" && Date.now() - new Date(c.createdAt).getTime() < 14 * 864e5).map((c) => (
            <div key={c.id} className="tp-claim">
              <span className="tp-claim-dot is-no" />
              <div className="tp-claim-main">
                <b>{money(c.amountKes)} not confirmed</b>
                <span>{c.rejectReason ?? "The office couldn't find this payment."}</span>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* home card */}
      {me.lease && (
        <section className={`tp-card tp-home ${ready ? "is-in" : ""}`} style={{ transitionDelay: "80ms" }}>
          <div className="tp-home-key">
            <span className="tp-home-unit">{me.lease.unit}</span>
            <span className="tp-home-prop">{me.lease.property}</span>
          </div>
          <div className="tp-home-facts">
            <Fact label="Monthly rent" value={money(me.rentKes)} />
            <Fact label="Lease ends" value={fmtDate(me.lease.endDate)} />
            <Fact label="Type" value={leaseLabel(me.lease.occupancy)} />
          </div>
        </section>
      )}

      {/* noticeboard */}
      {notices.length > 0 && (
        <section className={`tp-card tp-notice ${ready ? "is-in" : ""}`} style={{ transitionDelay: "95ms" }}>
          {notices.map((n) => (
            <div key={n.id} className="tp-note">
              <span className="tp-note-pin">📌</span>
              <div>
                <p className="tp-note-title">{n.title}</p>
                <p className="tp-note-body">{n.body}</p>
                <p className="tp-note-by">{n.postedBy} · {fmtDate(n.createdAt)}</p>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* repairs */}
      <section className={`tp-card ${ready ? "is-in" : ""}`} style={{ transitionDelay: "110ms" }}>
        <div className="tp-card-head">
          <h2>Repairs</h2>
          <button className="tp-report" onClick={() => setReportOpen(true)}>Report an issue</button>
        </div>
        {fixes.length === 0 && <p className="tp-empty">Nothing reported. If something breaks, tell us here — your manager sees it instantly.</p>}
        {fixes.map((f, i) => (
          <div key={f.id} className="tp-fix" style={{ animationDelay: `${Math.min(i * 50, 300)}ms` }}>
            <div className="tp-fix-main">
              <span className="tp-fix-title">{f.title}</span>
              <span className="tp-fix-meta">{f.category}{f.vendorName ? ` · ${f.vendorName} is on it` : ""}</span>
            </div>
            <span className={`tp-fix-tag is-${f.status.toLowerCase()}`}>
              {f.status === "InProgress" ? "In progress" : f.status}
            </span>
          </div>
        ))}
      </section>

      {/* receipts */}
      <section className={`tp-card ${ready ? "is-in" : ""}`} style={{ transitionDelay: "140ms" }}>
        <div className="tp-card-head">
          <h2>Your receipts</h2>
          <span className="tp-card-sub">last 12</span>
        </div>
        <div className="tp-receipts">
          {me.payments.length === 0 && <p className="tp-empty">No payments yet. Your first receipt will appear here.</p>}
          {me.payments.map((p, i) => (
            <div key={p.id} className={`tp-receipt ${p.isReversed ? "is-rev" : ""}`} style={{ animationDelay: `${Math.min(i * 50, 400)}ms` }}>
              <div className="tp-receipt-icon">{p.channel === "M-Pesa" ? "M" : p.channel[0]}</div>
              <div className="tp-receipt-main">
                <span className="tp-receipt-amt">{money(p.amount)}</span>
                <span className="tp-receipt-meta">{p.channel} · {p.reference}</span>
              </div>
              <div className="tp-receipt-right">
                <span className="tp-receipt-when">{fmtDate(p.paidAt)}</span>
                {p.isReversed ? <span className="tp-rev-tag">Reversed</span> : <span className="tp-ok-tag">Paid</span>}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ── YOUR LEASE — the terms of your tenancy, in plain terms ── */}
      {lease?.hasLease && (
        <section className={`tp-card ${ready ? "is-in" : ""}`} style={{ transitionDelay: "155ms" }}>
          <div className="tp-card-head">
            <h2>Your lease</h2>
            <span className="tp-card-sub">{lease.occupancyLabel}</span>
          </div>

          <div className="tp-lease-head">
            <div>
              <span className="tp-lease-unit">{lease.property} · {lease.unitNumber}</span>
              {lease.propertyAddress && <span className="tp-lease-addr">{lease.propertyAddress}</span>}
              <span className="tp-lease-by">Managed by {lease.managedBy}</span>
            </div>
            <div className="tp-lease-beds">{lease.bedrooms} bd</div>
          </div>

          {/* term progress — where you are in the tenancy */}
          <div className="tp-lease-term">
            <div className="tp-lease-term-top">
              <span>{fmtDate(lease.startDate!)}</span>
              <span className="tp-lease-remaining">{(lease.daysRemaining ?? 0) > 0 ? `${lease.daysRemaining} days left` : "Term ended"}</span>
              <span>{fmtDate(lease.endDate!)}</span>
            </div>
            <div className="tp-lease-bar"><div style={{ width: `${Math.min(100, lease.progressPct ?? 0)}%` }} /></div>
          </div>

          {/* the money terms */}
          <div className="tp-lease-facts">
            <div className="tp-fact"><span className="tp-fact-l">Monthly rent</span><span className="tp-fact-v">{money(lease.rentKes ?? 0)}</span></div>
            <div className="tp-fact"><span className="tp-fact-l">Service charge</span><span className="tp-fact-v">{(lease.serviceChargeKes ?? 0) > 0 ? money(lease.serviceChargeKes!) : "—"}</span></div>
            <div className="tp-fact"><span className="tp-fact-l">Deposit held</span><span className="tp-fact-v">{money(lease.depositKes ?? 0)}</span></div>
          </div>

          {/* billing terms — expandable, so the calm default stays calm */}
          <button className="tp-stmt-toggle" onClick={() => setLeaseOpen((v) => !v)}>
            {leaseOpen ? "Hide payment terms" : "Payment terms & who to pay"}
            <span className={`tp-stmt-arrow ${leaseOpen ? "is-open" : ""}`}>⌄</span>
          </button>
          {leaseOpen && (
            <div className="tp-lease-terms">
              <div className="tp-lease-term-row">
                <span>Rent due</span>
                <span>Day {lease.billingCycleDay} of each month</span>
              </div>
              <div className="tp-lease-term-row">
                <span>Grace period</span>
                <span>{lease.gracePeriodDays} days after due</span>
              </div>
              <div className="tp-lease-term-row">
                <span>Late penalty</span>
                <span>{lease.penaltyType === "Percent" ? `${lease.penaltyValue}% of overdue balance` : `${money(lease.penaltyValue ?? 0)} fixed`}</span>
              </div>
              <p className="tp-lease-legal">These are your current terms as recorded by {lease.managedBy}. For the signed agreement or any change, contact your property manager.</p>
            </div>
          )}

          {/* lease actions — renew or reach your manager */}
          <div className="tp-lease-actions">
            {renewals.some((r) => r.status === "Pending") ? (
              <div className="tp-renew-pending">
                <span className="tp-renew-dot" />
                Renewal request pending — your manager will be in touch
              </div>
            ) : (
              <button className="tp-act-btn" onClick={() => setRenewOpen(true)}>Request renewal</button>
            )}
            <button className="tp-act-btn tp-act-btn--ghost" onClick={() => setContactOpen(true)}>Contact manager</button>
          </div>

          {/* recent renewal decisions */}
          {renewals.filter((r) => r.status !== "Pending").slice(0, 2).map((r) => (
            <div key={r.id} className={`tp-renew-note ${r.status === "Approved" ? "is-ok" : "is-no"}`}>
              <b>Renewal {r.status.toLowerCase()}</b>
              {r.staffNote && <span> — {r.staffNote}</span>}
            </div>
          ))}
        </section>
      )}

      {/* ── YOUR STATEMENT — the whole account, in plain terms ── */}
      {stmt && (
        <section className={`tp-card ${ready ? "is-in" : ""}`} style={{ transitionDelay: "170ms" }}>
          <div className="tp-card-head">
            <h2>Your statement</h2>
            <span className="tp-card-sub">what you&apos;ve been billed &amp; paid</span>
          </div>

          {/* charge-type breakdown — rent / service / water / penalty */}
          {stmt.byCharge.length > 0 ? (
            <div className="tp-stmt">
              {stmt.byCharge.map((c) => {
                const owing = c.balanceKes > 0.5;
                return (
                  <div key={c.chargeType} className="tp-stmt-row">
                    <div className="tp-stmt-left">
                      <span className="tp-stmt-charge">{c.label ?? portalChargeLabel(c.chargeType)}</span>
                      <span className="tp-stmt-sub">{money(c.paidKes)} paid of {money(c.billedKes)}</span>
                    </div>
                    <span className={`tp-stmt-bal ${owing ? "is-owed" : "is-clear"}`}>
                      {owing ? money(c.balanceKes) : "Clear"}
                    </span>
                  </div>
                );
              })}
              <div className="tp-stmt-total">
                <span>Total balance</span>
                <span className={stmt.balanceKes > 0.5 ? "is-owed" : "is-clear"}>
                  {stmt.balanceKes > 0.5 ? money(stmt.balanceKes) : "All clear ✓"}
                </span>
              </div>
            </div>
          ) : (
            <p className="tp-empty">No charges yet. When rent is billed, it&apos;ll appear here.</p>
          )}

          {/* deposits held — the tenant's money, safe */}
          {stmt.deposits.length > 0 && (
            <div className="tp-deposits">
              <div className="tp-deposits-head">
                <span>Deposits held for you</span>
                <b>{money(stmt.depositsHeldKes)}</b>
              </div>
              <p className="tp-deposits-note">Refundable when you move out, less any amount owing.</p>
            </div>
          )}

          {/* expandable full account history */}
          {stmt.ledger.length > 0 && (
            <>
              <button className="tp-stmt-toggle" onClick={() => setStmtOpen((v) => !v)}>
                {stmtOpen ? "Hide account history" : "See full account history"}
                <span className={`tp-stmt-arrow ${stmtOpen ? "is-open" : ""}`}>⌄</span>
              </button>
              {stmtOpen && (
                <div className="tp-ledger">
                  {stmt.ledger.slice().reverse().map((r, i) => (
                    <div key={i} className="tp-ledger-row">
                      <span className="tp-ledger-when">{fmtDate(r.date)}</span>
                      <div className="tp-ledger-mid">
                        <span className={`tp-ledger-kind is-${r.kind.toLowerCase()}`}>{r.kind === "Payment" ? "Paid" : "Charged"}</span>
                        <span className="tp-ledger-detail">{r.detail}</span>
                      </div>
                      <span className={`tp-ledger-amt ${r.paymentKes ? "is-credit" : "is-charge"}`}>
                        {r.paymentKes ? "−" + money(r.paymentKes) : money(r.chargeKes)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {payOpen && <PaySheet me={me} onClose={() => setPayOpen(false)} onDone={(msg) => { setPayOpen(false); flash(msg); load(); }} />}
      {reportOpen && <ReportModal onClose={() => setReportOpen(false)} onDone={(msg) => { setReportOpen(false); flash(msg); load(); }} />}
      {renewOpen && <RenewModal endDate={lease?.endDate} onClose={() => setRenewOpen(false)} onDone={(msg) => { setRenewOpen(false); flash(msg); load(); }} />}
      {contactOpen && <ContactModal onClose={() => setContactOpen(false)} onDone={(msg) => { setContactOpen(false); flash(msg); load(); }} />}
      {toast && <div className="tp-toast">{toast}</div>}
    </div>
  );
}

function DueRing({ days, ready }: { days: number; ready: boolean }) {
  const span = 30;
  const pct = Math.max(0, Math.min(1, (span - Math.max(0, days)) / span));
  const r = 26, c = 2 * Math.PI * r;
  return (
    <div className="tp-ring">
      <svg viewBox="0 0 64 64" width="64" height="64">
        <circle cx="32" cy="32" r={r} className="tp-ring-bg" />
        <circle cx="32" cy="32" r={r} className="tp-ring-fg"
          strokeDasharray={c} strokeDashoffset={ready ? c - c * pct : c}
          transform="rotate(-90 32 32)" />
      </svg>
      <div className="tp-ring-label"><b>{Math.max(0, days)}</b><span>days</span></div>
    </div>
  );
}

/**
 * How to pay, then "I've paid". Tenants here pay by Till, Paybill, an agent or
 * cash — not by a prompt pushed to their phone — so the sheet shows THIS
 * company's numbers with the exact account reference to type, and then lets the
 * tenant report the transaction code so the office can confirm it.
 */
function PaySheet({ me, onClose, onDone }: { me: TenantMe; onClose: () => void; onDone: (m: string) => void }) {
  const [info, setInfo] = useState<Awaited<ReturnType<typeof api.howToPay>> | null>(null);
  const [step, setStep] = useState<"how" | "report">("how");
  const preset = Math.max(0, me.balanceKes) || me.rentKes;
  const [amount, setAmount] = useState(String(Math.round(preset)));
  const [channel, setChannel] = useState("M-Pesa Till");
  const [code, setCode] = useState("");
  const [when, setWhen] = useState(new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    api.howToPay().then((i) => {
      setInfo(i);
      setChannel(i.till ? "M-Pesa Till" : i.paybill ? "M-Pesa Paybill" : "Cash");
    }).catch(() => setInfo({ companyName: "", till: null, paybill: null, accountRef: null, cashNote: null, channels: ["M-Pesa Till", "M-Pesa Paybill", "M-Pesa Agent", "M-Pesa Send", "Bank", "Cash"] }));
  }, []);

  function copy(v: string) {
    try { navigator.clipboard?.writeText(v); setCopied(v); setTimeout(() => setCopied(null), 1600); } catch { /* ignore */ }
  }

  async function report() {
    const amt = Number(amount);
    if (!amt || amt <= 0) { setErr("Enter the amount you paid."); return; }
    if (channel !== "Cash" && code.trim().length < 6) { setErr("Enter the code from your M-Pesa or bank message."); return; }
    setBusy(true); setErr(null);
    try {
      const r = await api.submitPaymentClaim({ amountKes: amt, channel, reference: code.trim() || undefined, paidAt: when });
      onDone(r.message);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  const nothingSet = info && !info.till && !info.paybill && !info.cashNote;
  const isCash = channel === "Cash";

  return (
    <div className="tp-modal-bg" onClick={onClose}>
      <div className="tp-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Pay rent">
        <div className="tp-modal-grip" />
        {step === "how" ? (
          <>
            <h3>Pay {me.balanceKes > 0 ? money(me.balanceKes) : "rent"}</h3>
            <p className="tp-modal-sub">Use whichever is easiest. Then tell us, so we can match it to your account.</p>
            {!info && <div className="tp-way tp-way--skel" />}
            {info?.till && (
              <div className="tp-way">
                <div className="tp-way-top"><span className="tp-way-tag">Lipa na M-Pesa</span><span className="tp-way-k">Buy Goods · Till</span></div>
                <button className="tp-way-num" onClick={() => copy(info.till!)}>{info.till}<em>{copied === info.till ? "Copied" : "Copy"}</em></button>
                <p className="tp-way-how">M-Pesa → Lipa na M-Pesa → Buy Goods → enter till {info.till}.</p>
              </div>
            )}
            {info?.paybill && (
              <div className="tp-way">
                <div className="tp-way-top"><span className="tp-way-tag">M-Pesa</span><span className="tp-way-k">Paybill</span></div>
                <div className="tp-way-pair">
                  <button className="tp-way-num" onClick={() => copy(info.paybill!)}><small>Business no.</small>{info.paybill}<em>{copied === info.paybill ? "Copied" : "Copy"}</em></button>
                  {info.accountRef && <button className="tp-way-num" onClick={() => copy(info.accountRef!)}><small>Account no.</small>{info.accountRef}<em>{copied === info.accountRef ? "Copied" : "Copy"}</em></button>}
                </div>
                <p className="tp-way-how">Type your unit <b>{info.accountRef ?? "number"}</b> as the account so it reaches you.</p>
              </div>
            )}
            {info?.cashNote && (
              <div className="tp-way">
                <div className="tp-way-top"><span className="tp-way-tag tp-way-tag--cash">Cash or agent</span></div>
                <p className="tp-way-how" style={{ marginTop: 6 }}>{info.cashNote}</p>
              </div>
            )}
            {nothingSet && <p className="tp-empty" style={{ margin: "10px 0 0" }}>Your manager hasn&apos;t added payment details yet. Use Contact manager below and ask how to pay.</p>}
            <button className="tp-pay tp-pay--full" onClick={() => setStep("report")}>I&apos;ve paid — tell the office</button>
            <button className="tp-modal-cancel" onClick={onClose}>Not now</button>
          </>
        ) : (
          <>
            <button className="tp-back" onClick={() => { setStep("how"); setErr(null); }}>← How to pay</button>
            <h3>Tell us you&apos;ve paid</h3>
            <p className="tp-modal-sub">The office checks it against the M-Pesa statement or cash book. Your balance updates once they confirm.</p>
            <label className="tp-modal-lbl">Amount paid (KES)</label>
            <input className="tp-modal-in" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} />
            <div className="tp-chips">
              {me.balanceKes > 0 && <button className="tp-chip" onClick={() => setAmount(String(Math.round(me.balanceKes)))}>Full balance</button>}
              <button className="tp-chip" onClick={() => setAmount(String(Math.round(me.rentKes)))}>One month</button>
            </div>
            <label className="tp-modal-lbl" style={{ display: "block", marginTop: 14 }}>How you paid</label>
            <div className="tp-seg">
              {(info?.channels ?? ["M-Pesa Till", "M-Pesa Paybill", "M-Pesa Agent", "M-Pesa Send", "Bank", "Cash"]).map((c) => (
                <button key={c} className={`tp-seg-b ${channel === c ? "is-on" : ""}`} onClick={() => setChannel(c)}>{c.replace("M-Pesa ", "")}</button>
              ))}
            </div>
            <label className="tp-modal-lbl" style={{ display: "block", marginTop: 14 }}>
              {isCash ? "Receipt number (optional)" : "Transaction code"}
            </label>
            <input className="tp-modal-in tp-modal-in--code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s/g, ""))}
              placeholder={isCash ? "e.g. 0458" : "e.g. SK47H2Q1XP"} autoCapitalize="characters" spellCheck={false} />
            {!isCash && <p className="tp-hint">It&apos;s the 10-character code at the start of your M-Pesa SMS.</p>}
            <label className="tp-modal-lbl" style={{ display: "block", marginTop: 14 }}>Date paid</label>
            <input className="tp-modal-in tp-modal-in--date" type="date" value={when} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setWhen(e.target.value)} />
            {err && <p className="tp-modal-err">{err}</p>}
            <button className="tp-pay tp-pay--full" onClick={report} disabled={busy}>
              {busy ? "Sending…" : `Send to the office · ${money(Number(amount) || 0)}`}
            </button>
            <button className="tp-modal-cancel" onClick={onClose}>Cancel</button>
          </>
        )}
      </div>
    </div>
  );
}

function ReportModal({ onClose, onDone }: { onClose: () => void; onDone: (m: string) => void }) {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Plumbing");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit() {
    if (!title.trim()) { setErr("Tell us what's wrong in a few words."); return; }
    setBusy(true); setErr(null);
    try { const r = await api.portalReport({ title, category, description: description || undefined }); onDone(r.message); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="tp-modal-bg" onClick={onClose}>
      <div className="tp-modal" onClick={(e) => e.stopPropagation()}>
        <div className="tp-modal-grip" />
        <h3>Report an issue</h3>
        <p className="tp-modal-sub">Your property manager is notified the moment you send this.</p>
        <div className="tp-chips" style={{ margin: "0 0 14px" }}>
          {["Plumbing", "Electrical", "Security", "Other"].map((c) => (
            <button key={c} className={`tp-chip ${category === c ? "is-on" : ""}`} onClick={() => setCategory(c)}>{c}</button>
          ))}
        </div>
        <label className="tp-modal-lbl">What&rsquo;s wrong?</label>
        <input className="tp-modal-in" style={{ fontSize: 16 }} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Kitchen tap leaking" autoFocus />
        <label className="tp-modal-lbl" style={{ display: "block", marginTop: 13 }}>Details (optional)</label>
        <textarea className="tp-modal-in tp-modal-ta" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} placeholder="Anything that helps the fundi fix it faster" />
        {err && <p className="tp-modal-err">{err}</p>}
        <button className="tp-pay tp-pay--full" onClick={submit} disabled={busy}>{busy ? "Sending…" : "Send report"}</button>
        <button className="tp-modal-cancel" onClick={onClose}>Not now</button>
      </div>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return <div className="tp-fact"><span className="tp-fact-l">{label}</span><span className="tp-fact-v">{value}</span></div>;
}

function RenewModal({ endDate, onClose, onDone }: { endDate?: string; onClose: () => void; onDone: (m: string) => void }) {
  const [months, setMonths] = useState(12);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const proposedEnd = endDate ? new Date(new Date(endDate).setMonth(new Date(endDate).getMonth() + months)) : null;
  async function submit() {
    setBusy(true); setErr(null);
    try { const r = await api.requestRenewal(months, note || undefined); onDone(r.message); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="tp-modal-bg" onClick={onClose}>
      <div className="tp-modal" onClick={(e) => e.stopPropagation()}>
        <div className="tp-modal-grip" />
        <h3>Request a renewal</h3>
        <p className="tp-modal-sub">Let your manager know you&rsquo;d like to stay. They&rsquo;ll confirm the new terms with you.</p>
        <label className="tp-modal-lbl">Extend by</label>
        <div className="tp-chips" style={{ margin: "0 0 6px" }}>
          {[6, 12, 24].map((m) => (
            <button key={m} className={`tp-chip ${months === m ? "is-on" : ""}`} onClick={() => setMonths(m)}>{m} months</button>
          ))}
        </div>
        {proposedEnd && <p className="tp-renew-preview">New term would run to <b>{proposedEnd.toLocaleDateString("en-KE", { day: "numeric", month: "long", year: "numeric" })}</b></p>}
        <label className="tp-modal-lbl" style={{ display: "block", marginTop: 13 }}>Anything to add? (optional)</label>
        <textarea className="tp-modal-in tp-modal-ta" value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="e.g. happy to stay, hoping to keep the same rent" />
        {err && <p className="tp-modal-err">{err}</p>}
        <button className="tp-pay tp-pay--full" onClick={submit} disabled={busy}>{busy ? "Sending…" : "Send request"}</button>
        <button className="tp-modal-cancel" onClick={onClose}>Not now</button>
      </div>
    </div>
  );
}

function ContactModal({ onClose, onDone }: { onClose: () => void; onDone: (m: string) => void }) {
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit() {
    if (!body.trim()) { setErr("Write a short message first."); return; }
    setBusy(true); setErr(null);
    try { const r = await api.sendManagerMessage(subject, body); onDone(r.message); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="tp-modal-bg" onClick={onClose}>
      <div className="tp-modal" onClick={(e) => e.stopPropagation()}>
        <div className="tp-modal-grip" />
        <h3>Contact your manager</h3>
        <p className="tp-modal-sub">A general question or note — not a repair. For repairs, use &ldquo;Report an issue&rdquo; so it reaches the fundi.</p>
        <label className="tp-modal-lbl">Subject</label>
        <input className="tp-modal-in" style={{ fontSize: 16 }} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Question about my water bill" autoFocus />
        <label className="tp-modal-lbl" style={{ display: "block", marginTop: 13 }}>Message</label>
        <textarea className="tp-modal-in tp-modal-ta" value={body} onChange={(e) => setBody(e.target.value)} rows={4} placeholder="Type your message…" />
        {err && <p className="tp-modal-err">{err}</p>}
        <button className="tp-pay tp-pay--full" onClick={submit} disabled={busy}>{busy ? "Sending…" : "Send message"}</button>
        <button className="tp-modal-cancel" onClick={onClose}>Not now</button>
      </div>
    </div>
  );
}

const money = (n: number) => "KES " + Math.round(n).toLocaleString("en-KE");
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "2-digit" });
const leaseLabel = (o: string) => o === "TenantOfCompany" ? "Managed" : o === "TenantOfOwner" ? "Direct" : o;
const portalChargeLabel = (t: string) => ({ Rent: "Rent", ServiceCharge: "Service charge", Water: "Water", Penalty: "Late penalty", Deposit: "Deposit" } as Record<string, string>)[t] ?? t;

const styles = `
@import url('https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,600;12..96,700&family=Inter:wght@400;500;600&display=swap');
.tp { --ink:#2A211C; --ink2:#756458; --sand:#F6F0E8; --card:#FFFFFF; --line:#EBE2D6; --clay:#C56A3E; --clay2:#E0824F; --plum:#5B3A4A; --leaf:#3E7A5E; --gold:#C99A3F;
  font-family:'Inter',system-ui,sans-serif; color:var(--ink); max-width:560px; margin:0 auto; padding:10px 16px 46px; }
.tp-load,.tp-error { padding:26px; font-size:15px; color:var(--ink2); }
.tp-load { font-family:'Bricolage Grotesque','Segoe UI',system-ui,sans-serif; font-size:18px; }
.tp-error { background:#FBEBE6; color:var(--clay); border-radius:16px; }

/* ── HERO ── */
.tp-hero { position:relative; border-radius:26px; padding:24px 24px 26px; overflow:hidden; margin-bottom:16px; color:#FDF8F2;
  opacity:0; transform:translateY(10px); transition:opacity .6s ease, transform .6s ease; box-shadow:0 20px 44px -26px rgba(120,60,30,.5); }
.tp-hero.is-in { opacity:1; transform:none; }
.tp-hero.is-ok { background:linear-gradient(150deg,#3E7A5E 0%,#356B54 55%,#2F5F4A 100%); }
.tp-hero.is-owed { background:linear-gradient(150deg,#BC5E34 0%,#A84E2A 55%,#934027 100%); }
.tp-hero-sky { position:absolute; inset:0; background:radial-gradient(90% 70% at 90% -10%, rgba(255,255,255,.18), transparent 60%); pointer-events:none; }
.tp-hero-mark { position:absolute; right:-8px; bottom:-30px; font-family:'Bricolage Grotesque','Segoe UI',system-ui,sans-serif; font-weight:700; font-size:150px; line-height:1; color:rgba(253,248,242,.07); letter-spacing:-.04em; pointer-events:none; user-select:none; white-space:nowrap; }
.tp-hero-top { display:flex; justify-content:space-between; align-items:flex-start; position:relative; }
.tp-hi { margin:0; font-size:13px; opacity:.8; }
.tp-name { margin:2px 0 0; font-family:'Bricolage Grotesque','Segoe UI',system-ui,sans-serif; font-weight:700; font-size:26px; letter-spacing:-.02em; }
.tp-status { position:relative; margin-top:22px; }
.tp-status-line { font-family:'Bricolage Grotesque','Segoe UI',system-ui,sans-serif; font-weight:600; font-size:24px; margin:0; letter-spacing:-.01em; }
.tp-owed { border-bottom:3px solid rgba(253,248,242,.5); padding-bottom:1px; }
.tp-status-sub { margin:8px 0 0; font-size:13.5px; opacity:.82; line-height:1.4; }
.tp-pay { display:flex; align-items:center; justify-content:center; gap:10px; margin-top:20px; width:100%; box-sizing:border-box; background:#FDF8F2; color:#1A6B3E; border:none; border-radius:15px; padding:16px 22px; font-family:'Inter',sans-serif;
  transition:transform .12s, box-shadow .18s, filter .16s; font-size:15.5px; font-weight:700; cursor:pointer; box-shadow:0 8px 20px -8px rgba(0,0,0,.3); transition:transform .12s, box-shadow .2s; }
.tp-hero.is-owed .tp-pay { color:#A34E2C; }
/* The glow follows the button's own state: leaf-green when the account is
   clear, clay when there's a balance owing. Previously it was hardcoded green,
   so an owing tenant saw clay text under a green halo. */
.tp-pay:hover { transform:translateY(-1px); filter:brightness(1.02); box-shadow:0 6px 18px -4px rgba(62,122,94,.34); }
.tp-hero.is-owed .tp-pay:hover { box-shadow:0 6px 18px -4px rgba(197,106,62,.36); }
.tp-pay:active { transform:translateY(0) scale(.98); }
.tp-pay:focus-visible { outline:none; box-shadow:0 0 0 3px rgba(197,106,62,.35); }
.tp-pay-mpesa { background:#1A9E4B; color:#fff; font-size:10px; font-weight:800; letter-spacing:.04em; padding:3px 7px; border-radius:6px; }

/* due ring */
.tp-ring { position:relative; width:64px; height:64px; flex:none; }
.tp-ring-bg { fill:none; stroke:rgba(253,248,242,.25); stroke-width:5; }
.tp-ring-fg { fill:none; stroke:#FDF8F2; stroke-width:5; stroke-linecap:round; transition:stroke-dashoffset 1.1s cubic-bezier(.2,.7,.2,1) .2s; }
.tp-ring-label { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; line-height:1; }
.tp-ring-label b { font-family:'Bricolage Grotesque','Segoe UI',system-ui,sans-serif; font-size:19px; font-weight:700; }
.tp-ring-label span { font-size:9px; opacity:.8; margin-top:2px; text-transform:uppercase; letter-spacing:.06em; }

/* cards */
.tp-card { background:var(--card); border:1px solid var(--line); border-radius:22px; padding:20px; margin-bottom:16px;
  opacity:0; transform:translateY(10px); transition:opacity .5s ease, transform .5s ease; }
.tp-card.is-in { opacity:1; transform:none; }
.tp-home-key { display:flex; align-items:baseline; gap:10px; margin-bottom:16px; }
.tp-home-unit { font-family:'Bricolage Grotesque','Segoe UI',system-ui,sans-serif; font-weight:700; font-size:22px; letter-spacing:-.01em; }
.tp-home-prop { font-size:14px; color:var(--ink2); }
.tp-home-facts { display:grid; grid-template-columns:repeat(3,1fr); gap:12px; }
.tp-fact { display:flex; flex-direction:column; gap:4px; }
.tp-fact-l { font-size:11px; color:var(--ink2); }
.tp-fact-v { font-size:14px; font-weight:600; font-variant-numeric:tabular-nums; }
.tp-card-head { display:flex; justify-content:space-between; align-items:baseline; margin-bottom:14px; }
.tp-card-head h2 { font-family:'Bricolage Grotesque','Segoe UI',system-ui,sans-serif; font-weight:600; font-size:17px; margin:0; }
.tp-card-sub { font-size:12px; color:var(--ink2); }

/* receipts */
.tp-receipts { display:flex; flex-direction:column; gap:4px; }
.tp-receipt { display:flex; align-items:center; gap:13px; padding:11px 8px; border-radius:14px; opacity:0; animation:rin .45s ease forwards; transition:background .15s; }
@keyframes rin { from{opacity:0; transform:translateY(5px)} to{opacity:1; transform:none} }
.tp-receipt:hover { background:var(--sand); }
.tp-receipt.is-rev { opacity:.5; }
.tp-receipt-icon { width:38px; height:38px; border-radius:12px; background:linear-gradient(150deg,#E9F3ED,#D6EADE); color:var(--leaf); font-weight:800; font-size:15px; display:flex; align-items:center; justify-content:center; flex:none; }
.tp-receipt-main { flex:1; display:flex; flex-direction:column; gap:2px; }
.tp-receipt-amt { font-size:15px; font-weight:700; font-variant-numeric:tabular-nums; }
.tp-receipt-meta { font-size:11.5px; color:var(--ink2); }
.tp-receipt-right { text-align:right; display:flex; flex-direction:column; gap:3px; align-items:flex-end; }
.tp-receipt-when { font-size:12px; color:var(--ink2); font-variant-numeric:tabular-nums; }
.tp-ok-tag { font-size:10px; font-weight:700; color:var(--leaf); background:#E9F3ED; padding:2px 8px; border-radius:99px; letter-spacing:.02em; }
.tp-rev-tag { font-size:10px; font-weight:700; color:var(--clay); background:#FBEBE6; padding:2px 8px; border-radius:99px; }
.tp-empty { font-size:13px; color:var(--ink2); text-align:center; padding:18px; }

/* modal — mobile sheet feel */
.tp-modal-bg { position:fixed; inset:0; background:rgba(42,33,28,.44); backdrop-filter:blur(3px); display:flex; align-items:flex-end; justify-content:center; z-index:60; animation:bgin .25s ease; }
@keyframes bgin { from{opacity:0} to{opacity:1} }
.tp-modal { background:var(--card); border-radius:26px 26px 0 0; padding:12px 24px 26px; width:100%; max-width:560px; box-shadow:0 -12px 44px rgba(42,33,28,.24); animation:sheetin .34s cubic-bezier(.2,.8,.2,1); }
@keyframes sheetin { from{transform:translateY(100%)} to{transform:none} }
@media(min-width:560px){ .tp-modal-bg{align-items:center} .tp-modal{border-radius:26px; padding-top:24px} }
.tp-modal-grip { width:40px; height:4px; background:var(--line); border-radius:99px; margin:4px auto 16px; }
.tp-modal h3 { font-family:'Bricolage Grotesque','Segoe UI',system-ui,sans-serif; font-weight:700; font-size:22px; margin:0 0 4px; }
.tp-modal-sub { font-size:13px; color:var(--ink2); margin:0 0 18px; }
.tp-modal-lbl { font-size:12px; font-weight:600; color:var(--ink2); }
.tp-modal-in { width:100%; box-sizing:border-box; margin-top:7px; padding:14px 16px; font-size:22px; font-family:'Bricolage Grotesque','Segoe UI',system-ui,sans-serif; font-weight:600; border:1.5px solid var(--line); border-radius:14px; outline:none; font-variant-numeric:tabular-nums; transition:border-color .18s, box-shadow .18s; }
.tp-modal-in:focus { border-color:var(--clay2); box-shadow:0 0 0 4px rgba(224,130,79,.14); }
.tp-chips { display:flex; gap:8px; margin:12px 0 4px; flex-wrap:wrap; }
.tp-chip { background:var(--sand); border:1px solid var(--line); color:var(--ink); font-size:12.5px; font-weight:600; padding:8px 14px; border-radius:99px; cursor:pointer; font-family:inherit; transition:background .15s, border-color .15s; }
.tp-chip:hover { background:#EFE6D9; border-color:var(--clay2); }
.tp-modal-err { color:var(--clay); font-size:12.5px; margin:12px 0 0; }
.tp-pay--full { width:100%; justify-content:center; margin-top:20px; background:var(--leaf); color:#fff; font-size:16px; padding:16px; }
.tp-pay--full:hover { background:#356B54; }
.tp-pay:disabled { opacity:.6; cursor:not-allowed; }
.tp-way { border:1px solid var(--line); border-radius:16px; padding:13px 15px; margin-top:10px; background:#FFFDFA; }
.tp-way--skel { height:86px; background:linear-gradient(90deg,#F6EFE6,#FBF6F0,#F6EFE6); background-size:200% 100%; animation:tpsk 1.2s linear infinite; }
@keyframes tpsk { from { background-position:200% 0; } to { background-position:0 0; } }
.tp-way-top { display:flex; align-items:center; gap:8px; }
.tp-way-tag { font-size:10.5px; font-weight:800; letter-spacing:.04em; padding:3px 8px; border-radius:6px; background:#1A9E4B; color:#fff; }
.tp-way-tag--cash { background:var(--ink); }
.tp-way-k { font-size:12.5px; color:var(--ink2); font-weight:600; }
.tp-way-pair { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
.tp-way-num { display:flex; flex-direction:column; align-items:flex-start; width:100%; margin-top:9px; padding:10px 12px; border-radius:12px; border:1.5px dashed #D9C9B6;
  background:#fff; cursor:pointer; font-family:'Bricolage Grotesque','Segoe UI',system-ui,sans-serif; font-size:22px; font-weight:700; color:var(--ink);
  letter-spacing:.04em; font-variant-numeric:tabular-nums; text-align:left; position:relative; transition:border-color .15s, background .15s; }
.tp-way-num small { font-family:'Inter',sans-serif; font-size:10.5px; font-weight:600; color:var(--ink2); letter-spacing:.02em; }
.tp-way-num em { position:absolute; right:10px; top:50%; transform:translateY(-50%); font-style:normal; font-family:'Inter',sans-serif; font-size:11px; font-weight:700; color:var(--clay); letter-spacing:0; }
.tp-way-num:hover { border-color:var(--clay2); background:#FFFBF6; }
.tp-way-how { margin:8px 0 0; font-size:12.5px; color:var(--ink2); line-height:1.5; }
.tp-back { background:none; border:none; color:var(--clay); font:600 13px 'Inter',sans-serif; padding:0; margin:2px 0 8px; cursor:pointer; }
.tp-seg { display:flex; flex-wrap:wrap; gap:6px; margin-top:7px; }
.tp-seg-b { background:#fff; border:1.5px solid var(--line); color:var(--ink); font:600 13px 'Inter',sans-serif; padding:9px 13px; border-radius:11px; cursor:pointer; transition:all .15s; }
.tp-seg-b.is-on { border-color:var(--clay); background:#FFF4EC; color:#8E3F1C; }
.tp-modal-in--code { font-size:19px; letter-spacing:.08em; text-transform:uppercase; }
.tp-modal-in--date { font-size:16px; font-family:'Inter',sans-serif; }
.tp-hint { font-size:11.5px; color:var(--ink2); margin:6px 2px 0; }
.tp-claims { padding:6px 18px !important; }
.tp-claim { display:flex; gap:12px; align-items:flex-start; padding:12px 0; border-bottom:1px dashed var(--line); }
.tp-claim:last-child { border-bottom:none; }
.tp-claim-dot { width:9px; height:9px; border-radius:99px; margin-top:6px; flex:none; }
.tp-claim-dot.is-wait { background:#DDA43F; box-shadow:0 0 0 4px rgba(221,164,63,.18); animation:tppulse 1.8s ease-in-out infinite; }
.tp-claim-dot.is-no { background:#C25A4D; }
@keyframes tppulse { 50% { box-shadow:0 0 0 7px rgba(221,164,63,.06); } }
.tp-claim-main { display:flex; flex-direction:column; gap:2px; font-size:13px; }
.tp-claim-main b { color:var(--ink); font-weight:650; }
.tp-claim-main span { color:var(--ink2); font-size:12.5px; }
@media (prefers-reduced-motion: reduce) { .tp-claim-dot.is-wait, .tp-way--skel { animation:none; } }
.tp-modal-cancel { width:100%; background:none; border:none; color:var(--ink2); font-size:14px; font-family:inherit; padding:14px; margin-top:6px; cursor:pointer; }

.tp-notice { background:linear-gradient(160deg,#FFFDF7,#FBF5E7); border-color:#EFE4C9; }
.tp-note { display:flex; gap:12px; align-items:flex-start; padding:4px 2px; }
.tp-note + .tp-note { margin-top:14px; padding-top:14px; border-top:1px dashed #EFE4C9; }
.tp-note-pin { font-size:16px; line-height:1.4; }
.tp-note-title { font-family:'Bricolage Grotesque','Segoe UI',system-ui,sans-serif; font-weight:700; font-size:15px; margin:0 0 4px; }
.tp-note-body { font-size:13px; line-height:1.55; color:var(--ink); margin:0 0 6px; }
.tp-note-by { font-size:11px; color:var(--ink2); margin:0; }
.tp-report { background:var(--sand); border:1px solid var(--line); color:var(--clay); font-size:12.5px; font-weight:700; padding:8px 14px; border-radius:99px; cursor:pointer; font-family:inherit; transition:background .15s, border-color .15s; }
.tp-report:hover { background:#EFE6D9; border-color:var(--clay2); }
.tp-fix { display:flex; justify-content:space-between; align-items:center; gap:12px; padding:11px 8px; border-radius:14px; opacity:0; animation:rin .45s ease forwards; transition:background .15s; }
.tp-fix:hover { background:var(--sand); }
.tp-fix-main { display:flex; flex-direction:column; gap:2px; }
.tp-fix-title { font-size:14px; font-weight:600; }
.tp-fix-meta { font-size:11.5px; color:var(--ink2); }
.tp-fix-tag { font-size:10px; font-weight:700; padding:3px 9px; border-radius:99px; letter-spacing:.02em; flex:none; }
.tp-fix-tag.is-open { color:var(--clay); background:#FBEBE6; }
.tp-fix-tag.is-inprogress { color:#7A5A12; background:#FAF0DA; }
.tp-fix-tag.is-done { color:var(--leaf); background:#E9F3ED; }
.tp-chip.is-on { background:#F6E3D8; border-color:var(--clay2); color:var(--clay); }
.tp-modal-ta { resize:vertical; font-family:'Inter',sans-serif; font-size:14px; font-weight:400; margin-top:7px; }

/* ── premium layer ── */
body { background: radial-gradient(700px 420px at 50% -10%, rgba(197,106,62,.09), transparent 60%), #F8F3EC; }
::selection { background: rgba(197,106,62,.25); }

.tp-card:hover { box-shadow: 0 10px 30px rgba(42,33,28,.09); transform: translateY(-1px); }



.tp-modal-in, .tp-modal-ta { border-width: 1.5px !important; transition: border-color .15s, box-shadow .15s; }
.tp-modal-in:focus, .tp-modal-ta:focus { border-color: var(--clay) !important; box-shadow: 0 0 0 3px rgba(197,106,62,.15); outline: none; }
.tp-toast { position:fixed; bottom:22px; left:50%; transform:translateX(-50%); background:var(--ink); color:#FDF8F2; font-size:13px; padding:13px 22px; border-radius:13px; box-shadow:0 12px 32px rgba(42,33,28,.3); z-index:70; max-width:90vw; text-align:center; animation:tin .3s cubic-bezier(.2,.8,.2,1); }
@keyframes tin { from{opacity:0; transform:translate(-50%,10px)} to{opacity:1; transform:translate(-50%,0)} }

/* ── lease ── */
.tp-lease-head { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; margin-bottom:16px; }
.tp-lease-unit { display:block; font-size:15px; font-weight:700; color:var(--ink); }
.tp-lease-addr { display:block; font-size:12px; color:var(--ink2); margin-top:2px; }
.tp-lease-by { display:block; font-size:11.5px; color:var(--ink2); margin-top:5px; }
.tp-lease-beds { background:var(--sand); border:1px solid var(--line); border-radius:11px; padding:8px 12px; font-size:13px; font-weight:700; color:var(--plum); flex-shrink:0; }
.tp-lease-term { margin-bottom:16px; }
.tp-lease-term-top { display:flex; justify-content:space-between; align-items:center; font-size:11px; color:var(--ink2); margin-bottom:6px; font-variant-numeric:tabular-nums; }
.tp-lease-remaining { font-weight:700; color:var(--clay); }
.tp-lease-bar { height:7px; border-radius:99px; background:var(--sand); overflow:hidden; }
.tp-lease-bar > div { height:100%; border-radius:99px; background:linear-gradient(90deg,var(--clay2),var(--clay)); transition:width .8s cubic-bezier(.2,.7,.2,1); }
.tp-lease-facts { display:grid; grid-template-columns:repeat(3,1fr); gap:12px; padding:14px 0 4px; border-top:1px solid var(--line); }
.tp-lease-terms { margin-top:6px; animation:tin .25s ease; }
.tp-lease-term-row { display:flex; justify-content:space-between; align-items:center; padding:10px 0; border-bottom:1px solid var(--line); font-size:13px; }
.tp-lease-term-row > span:first-child { color:var(--ink2); }
.tp-lease-term-row > span:last-child { font-weight:600; color:var(--ink); font-variant-numeric:tabular-nums; }
.tp-lease-legal { font-size:11px; color:var(--ink2); line-height:1.55; margin:12px 0 0; }
.tp-lease-actions { display:flex; gap:10px; margin-top:16px; }
.tp-act-btn { flex:1; padding:12px; border-radius:12px; border:none; background:var(--clay); color:#fff; font-size:13.5px; font-weight:700; font-family:inherit; cursor:pointer; transition:filter .15s, transform .1s; }
.tp-act-btn:hover { filter:brightness(1.05); }
.tp-act-btn:active { transform:scale(.98); }
.tp-act-btn--ghost { background:transparent; color:var(--clay); border:1.5px solid var(--line); }
.tp-act-btn--ghost:hover { border-color:var(--clay); background:var(--sand); filter:none; }
.tp-renew-pending { flex:1; display:flex; align-items:center; gap:9px; padding:12px 14px; border-radius:12px; background:var(--sand); border:1px solid var(--line); font-size:12.5px; color:var(--ink); }
.tp-renew-dot { width:8px; height:8px; border-radius:99px; background:var(--clay); flex-shrink:0; animation:tp-pulse 1.8s ease-in-out infinite; }
@keyframes tp-pulse { 0%,100%{opacity:1} 50%{opacity:.4} }
.tp-renew-note { margin-top:10px; padding:11px 14px; border-radius:11px; font-size:12.5px; }
.tp-renew-note.is-ok { background:#E4F0E9; color:var(--leaf); }
.tp-renew-note.is-no { background:#F5E7E2; color:var(--clay); }
.tp-renew-note b { font-weight:700; }
.tp-renew-preview { font-size:12.5px; color:var(--ink2); margin:8px 0 0; }
.tp-renew-preview b { color:var(--plum); }

/* ── statement ── */
.tp-stmt { display:flex; flex-direction:column; gap:2px; margin-bottom:4px; }
.tp-stmt-row { display:flex; justify-content:space-between; align-items:center; padding:11px 0; border-bottom:1px solid var(--line); }
.tp-stmt-left { display:flex; flex-direction:column; gap:3px; }
.tp-stmt-charge { font-size:14px; font-weight:600; color:var(--ink); }
.tp-stmt-sub { font-size:11.5px; color:var(--ink2); font-variant-numeric:tabular-nums; }
.tp-stmt-bal { font-size:14px; font-weight:700; font-variant-numeric:tabular-nums; }
.tp-stmt-bal.is-owed { color:var(--clay); }
.tp-stmt-bal.is-clear { color:var(--leaf); font-weight:600; font-size:13px; }
.tp-stmt-total { display:flex; justify-content:space-between; align-items:center; padding:14px 0 4px; font-size:14.5px; font-weight:700; }
.tp-stmt-total .is-owed { color:var(--clay); font-variant-numeric:tabular-nums; }
.tp-stmt-total .is-clear { color:var(--leaf); }
.tp-deposits { margin-top:14px; background:var(--sand); border:1px solid var(--line); border-radius:14px; padding:14px 16px; }
.tp-deposits-head { display:flex; justify-content:space-between; align-items:baseline; font-size:13.5px; color:var(--ink); }
.tp-deposits-head b { font-size:15px; color:var(--plum); font-variant-numeric:tabular-nums; }
.tp-deposits-note { font-size:11.5px; color:var(--ink2); margin:5px 0 0; line-height:1.5; }
.tp-stmt-toggle { width:100%; margin-top:14px; background:none; border:none; color:var(--clay); font-size:13px; font-weight:600; font-family:inherit; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:6px; padding:8px; }
.tp-stmt-arrow { display:inline-block; transition:transform .2s; }
.tp-stmt-arrow.is-open { transform:rotate(180deg); }
.tp-ledger { display:flex; flex-direction:column; margin-top:6px; animation:tin .25s ease; }
.tp-ledger-row { display:flex; align-items:center; gap:10px; padding:10px 0; border-bottom:1px solid var(--line); }
.tp-ledger-when { font-size:11px; color:var(--ink2); width:52px; flex-shrink:0; font-variant-numeric:tabular-nums; }
.tp-ledger-mid { flex:1; display:flex; flex-direction:column; gap:2px; min-width:0; }
.tp-ledger-kind { font-size:10px; font-weight:700; letter-spacing:.04em; text-transform:uppercase; width:fit-content; padding:1.5px 7px; border-radius:99px; }
.tp-ledger-kind.is-payment { background:#E4F0E9; color:var(--leaf); }
.tp-ledger-kind.is-invoice { background:var(--sand); color:var(--ink2); }
.tp-ledger-detail { font-size:12px; color:var(--ink); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.tp-ledger-amt { font-size:13px; font-weight:600; font-variant-numeric:tabular-nums; flex-shrink:0; }
.tp-ledger-amt.is-credit { color:var(--leaf); }
.tp-ledger-amt.is-charge { color:var(--ink); }

:focus-visible { outline:2px solid var(--clay); outline-offset:2px; border-radius:8px; }
@media (prefers-reduced-motion: reduce){ .tp *,.tp *::before{animation:none !important; transition:none !important} .tp-hero,.tp-card{opacity:1;transform:none} .tp-ring-fg{transition:none} }
`;
