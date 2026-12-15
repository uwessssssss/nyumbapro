"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { useDialog } from "@/components/Dialogs";
import { useRole } from "@/lib/useRole";
import { api } from "@/lib/api";
import { staffStyles, kes } from "@/lib/staffTheme";
import { Skeleton } from "@/components/TableKit";
import { EmptyState, CountUp } from "@/components/DataViz";
import { Icon } from "@/components/Icons";

type Tab = "aged" | "roll";
type Aged = Awaited<ReturnType<typeof api.agedReceivables>>;
type Roll = Awaited<ReturnType<typeof api.rentRoll>>;

/** Aged receivables + rent roll — the two reports auditors and owners ask for by name. */
export default function ReceivablesPage() {
  const [tab, setTab] = useState<Tab>("aged");
  const [aged, setAged] = useState<Aged | null>(null);
  const [roll, setRoll] = useState<Roll | null>(null);
  const [props, setProps] = useState<{ id: string; name: string }[]>([]);
  const [scope, setScope] = useState("");
  const [loading, setLoading] = useState(true);
  const dlg = useDialog();
  const role = useRole();
  // Directors read the arrears list; sending is an operating action.
  const canSend = role === "Admin" || role === "Accountant";
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);
  const { toast, flash } = useToast();

  async function load() {
    setLoading(true);
    try {
      const [a, r] = await Promise.all([
        api.agedReceivables(scope || undefined),
        api.rentRoll(scope || undefined),
      ]);
      setAged(a); setRoll(r);
    } catch { /* surfaced as empty */ }
    setLoading(false);
  }
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [scope]);
  useEffect(() => { api.properties().then((d) => setProps(d.items.map((p) => ({ id: p.id, name: p.name })))).catch(() => {}); }, []);

  const csvAged = () => {
    if (!aged) return;
    const head = "Tenant,Unit,Current,0-30,31-60,61-90,90+,Total,Oldest (days)";
    const body = aged.rows.map((r) => [r.tenant, r.unit, r.current, r.d0_30, r.d31_60, r.d61_90, r.d90_plus, r.totalKes, r.oldestDays].join(",")).join("\n");
    dl("aged-receivables.csv", head + "\n" + body);
  };
  const csvRoll = () => {
    if (!roll) return;
    const head = "Property,Unit,Beds,Status,Tenant,Contracted rent,Service charge,Balance,Lease ends";
    const body = roll.rows.map((r) => [r.property, r.unit, r.bedrooms, r.status, r.tenant ?? "", r.contractedRentKes, r.serviceChargeKes, r.balanceKes, r.leaseEnds ? new Date(r.leaseEnds).toLocaleDateString("en-KE") : ""].join(",")).join("\n");
    dl("rent-roll.csv", head + "\n" + body);
  };
  async function sendReminders() {
    if (picked.size === 0) return;
    const res = await dlg.form({
      title: `Send reminders to ${picked.size} tenant${picked.size === 1 ? "" : "s"}?`,
      body: "Each tenant gets their own balance, taken from the same figures as their statement. Leave the message blank to use the default wording.",
      fields: [{
        name: "message", label: "Custom message (optional)", type: "textarea",
        hint: "Placeholders: {name} {unit} {balance} {company}",
      }],
      confirmLabel: "Send reminders",
    });
    if (!res) return;
    setSending(true);
    try {
      const r = await api.remindArrears([...picked], res.message || undefined);
      // The result is multi-part ("12 sent · 3 already clear · 1 with no phone")
      // and worth reading properly, so it holds longer than a plain confirmation.
      flash(r.message, true);
      setPicked(new Set());
    } catch (e) { flash((e as Error).message); }
    setSending(false);
  }

  function dl(name: string, body: string) {
    const a = document.createElement("a");
    a.href = "data:text/csv;charset=utf-8," + encodeURIComponent(body);
    a.download = name; a.click();
  }

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />
      <header className="st-head">
        <div>
          <p className="st-eyebrow">Books</p>
          <h1 className="st-title">Receivables &amp; rent roll</h1>
          <p className="st-sub">The two reports an auditor or owner asks for by name — aged debt by bucket, and every unit at a glance.</p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <select className="st-in" style={{ width: "auto" }} value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="">All properties</option>
            {props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button className="st-btn st-btn--ghost" onClick={tab === "aged" ? csvAged : csvRoll}>Export CSV</button>
        </div>
      </header>

      <nav className="st-rtabs">
        <button className={`st-rtab ${tab === "aged" ? "is-on" : ""}`} onClick={() => setTab("aged")}>Aged receivables</button>
        <button className={`st-rtab ${tab === "roll" ? "is-on" : ""}`} onClick={() => setTab("roll")}>Rent roll</button>
      </nav>

      {loading && <div className="st-card"><Skeleton rows={7} cols="1.6fr 1fr 1fr 1fr 1fr 1fr" /></div>}

      {!loading && tab === "aged" && aged && (
        <>
          <div className="st-band" style={{ marginBottom: 14 }}>
            <div className="st-fig st-fig--rose"><span className="st-fig-l">Total owed</span><span className="st-fig-v"><CountUp value={aged.totals.totalKes} format={kes} /></span>
              <span className="st-fig-s">{aged.totals.tenantsOwing} tenants</span></div>
            <div className="st-fig st-fig--sky"><span className="st-fig-l">0–30 days</span><span className="st-fig-v">{kes(aged.totals.current)}</span>
              <span className="st-fig-s">recent — a reminder usually clears it</span></div>
            <div className="st-fig st-fig--amber"><span className="st-fig-l">31–90 days</span><span className="st-fig-v">{kes(aged.totals.d31_60 + aged.totals.d61_90)}</span>
              <span className="st-fig-s">escalate: notice, then demand</span></div>
            <div className={`st-fig ${aged.totals.d90_plus > 0 ? "st-fig--rose" : "st-fig--teal"}`}><span className="st-fig-l">90+ days</span>
              <span className={`st-fig-v ${aged.totals.d90_plus > 0 ? "st-neg" : ""}`}>{kes(aged.totals.d90_plus)}</span>
              <span className="st-fig-s">at real risk</span></div>
          </div>
          {/* The shape of the debt in one line — where the money is stuck. */}
          {aged.totals.totalKes > 0 && (
            <div className="rv-age" role="img" aria-label="Debt by age">
              {[
                ["0–30", aged.totals.current, "#38BDF8"],
                ["31–60", aged.totals.d31_60, "#FBBF24"],
                ["61–90", aged.totals.d61_90, "#F97316"],
                ["90+", aged.totals.d90_plus, "#E11D48"],
              ].filter(([, v]) => Number(v) > 0).map(([l, v, c]) => (
                <span key={String(l)} style={{ flexGrow: Number(v), background: String(c) }} title={`${l} days · ${kes(Number(v))}`}>
                  {Number(v) / aged.totals.totalKes > 0.12 && <em>{l} · {Math.round((Number(v) / aged.totals.totalKes) * 100)}%</em>}
                </span>
              ))}
            </div>
          )}
          <div className="st-card">
            {aged.rows.length === 0 && (
              <EmptyState icon={<Icon name="shield" size={20} />} title="Nobody owes anything"
                hint="Every invoice in this scope is settled as of today. When rent falls due and goes unpaid, aged balances will appear here bucketed by how late they are." />
            )}
            {aged.rows.length > 0 && (
              <>
                {canSend && (
                  <div className="st-chase">
                    <span className="st-chase-txt">
                      {picked.size === 0
                        ? "Tick the tenants you want to chase, then send them an SMS reminder."
                        : `${picked.size} tenant${picked.size === 1 ? "" : "s"} selected`}
                    </span>
                    <button className="st-btn" disabled={picked.size === 0 || sending} onClick={sendReminders}>
                      {sending ? "Sending…" : "Send SMS reminders"}
                    </button>
                  </div>
                )}
                <div className="st-thead" style={{ display: "grid", gridTemplateColumns: "auto 1.6fr .9fr .9fr .9fr .9fr 1fr", gap: 10 }}>
                  <span>{canSend ? (
                    <input type="checkbox" aria-label="Select all tenants in arrears"
                      checked={picked.size > 0 && picked.size === new Set(aged.rows.filter((x) => x.totalKes > 0).map((x) => x.tenantId)).size}
                      onChange={(e) => setPicked(e.target.checked
                        ? new Set(aged.rows.filter((x) => x.totalKes > 0).map((x) => x.tenantId))
                        : new Set())} />
                  ) : null}</span>
                  <span>Tenant</span><span className="st-r">Current</span><span className="st-r">0–30</span><span className="st-r">31–60</span><span className="st-r">61–90</span><span className="st-r">90+ / Total</span>
                </div>
                {aged.rows.map((r) => (
                  <div key={r.tenantId + r.unit} className="st-row" style={{ display: "grid", gridTemplateColumns: "auto 1.6fr .9fr .9fr .9fr .9fr 1fr", gap: 10, alignItems: "center" }}>
                    <span>{canSend && r.totalKes > 0 ? (
                      <input type="checkbox" aria-label={`Select ${r.tenant}`}
                        checked={picked.has(r.tenantId)}
                        onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(r.tenantId); else n.delete(r.tenantId); setPicked(n); }} />
                    ) : null}</span>
                    <span><b style={{ fontSize: 13 }}>{r.tenant}</b><span className="st-muted" style={{ display: "block", fontSize: 11.5 }}>{r.unit} · oldest {r.oldestDays}d</span></span>
                    <span className="st-r st-num">{r.current ? kes(r.current) : "—"}</span>
                    <span className="st-r st-num">{r.d0_30 ? kes(r.d0_30) : "—"}</span>
                    <span className="st-r st-num">{r.d31_60 ? kes(r.d31_60) : "—"}</span>
                    <span className="st-r st-num" style={{ color: r.d61_90 > 0 ? "var(--amber)" : undefined }}>{r.d61_90 ? kes(r.d61_90) : "—"}</span>
                    <span className="st-r st-num st-strong" style={{ color: r.d90_plus > 0 ? "var(--neg)" : undefined }}>
                      {r.d90_plus > 0 ? kes(r.d90_plus) : kes(r.totalKes)}
                    </span>
                  </div>
                ))}
                <div className="st-row" style={{ display: "grid", gridTemplateColumns: "auto 1.6fr .9fr .9fr .9fr .9fr 1fr", gap: 10, borderTop: "2px solid var(--ink)", fontWeight: 800 }}>
                  <span />
                  <span>Totals</span>
                  <span className="st-r st-num">{kes(aged.totals.current)}</span>
                  <span className="st-r st-num">{kes(aged.totals.d0_30)}</span>
                  <span className="st-r st-num">{kes(aged.totals.d31_60)}</span>
                  <span className="st-r st-num">{kes(aged.totals.d61_90)}</span>
                  <span className="st-r st-num">{kes(aged.totals.totalKes)}</span>
                </div>
              </>
            )}
          </div>
        </>
      )}

      {!loading && tab === "roll" && roll && (
        <>
          <div className="st-band" style={{ marginBottom: 14 }}>
            <div className="st-fig st-fig--sky"><span className="st-fig-l">Occupancy</span><span className="st-fig-v"><CountUp value={roll.summary.occupancyPct} format={(n) => `${Math.round(n)}%`} /></span>
              <span className="st-fig-s">{roll.summary.occupied}/{roll.summary.units} units</span></div>
            <div className="st-fig"><span className="st-fig-l">Contracted rent</span><span className="st-fig-v"><CountUp value={roll.summary.contractedRentKes} format={kes} /></span>
              <span className="st-fig-s">occupied units, monthly</span></div>
            <div className="st-fig st-fig--violet"><span className="st-fig-l">Full potential</span><span className="st-fig-v">{kes(roll.summary.potentialRentKes)}</span>
              <span className="st-fig-s">if every unit let</span></div>
            <div className={`st-fig ${roll.summary.outstandingKes > 0 ? "st-fig--rose" : ""}`}><span className="st-fig-l">Outstanding</span>
              <span className={`st-fig-v ${roll.summary.outstandingKes > 0 ? "st-neg" : ""}`}>{kes(roll.summary.outstandingKes)}</span>
              <span className="st-fig-s">{roll.summary.outstandingKes > 0 ? "across the roll" : "nothing owed"}</span></div>
          </div>
          <div className="st-card">
            {roll.rows.length === 0 && (
              <EmptyState icon={<Icon name="door" size={20} />} title="No units yet"
                hint="Add a property and import your units, and every door will appear here with its rent, occupancy and balance."
                action={{ label: "Add units", href: "/units" }} />
            )}
            {roll.rows.length > 0 && (
              <>
                <div className="st-thead" style={{ display: "grid", gridTemplateColumns: "1.3fr .8fr .8fr 1.3fr 1fr 1fr", gap: 10 }}>
                  <span>Unit</span><span>Beds</span><span>Status</span><span>Tenant</span><span className="st-r">Rent</span><span className="st-r">Balance</span>
                </div>
                {roll.rows.map((r, i) => (
                  <div key={r.property + r.unit + i} className="st-row" style={{ display: "grid", gridTemplateColumns: "1.3fr .8fr .8fr 1.3fr 1fr 1fr", gap: 10, alignItems: "center" }}>
                    <span><b style={{ fontSize: 13 }}>{r.unit}</b><span className="st-muted" style={{ display: "block", fontSize: 11 }}>{r.property}</span></span>
                    <span className="st-num">{r.bedrooms}</span>
                    <span><span className={`st-tag ${r.status === "Occupied" ? "st-tag--ok" : "st-tag--warn"}`}>{r.status}</span></span>
                    <span style={{ fontSize: 12.5 }}>{r.tenant ?? <span className="st-muted">—</span>}</span>
                    <span className="st-r st-num">{kes(r.contractedRentKes)}</span>
                    <span className="st-r st-num st-strong" style={{ color: r.balanceKes > 0 ? "var(--neg)" : undefined }}>{r.balanceKes ? kes(r.balanceKes) : "—"}</span>
                  </div>
                ))}
              </>
            )}
          </div>
        </>
      )}
      {toast && <div className="st-toast">{toast}</div>}
      <style dangerouslySetInnerHTML={{ __html: `
        .rv-age { display:flex; height:30px; border-radius:11px; overflow:hidden; gap:2px; margin:-6px 0 18px; background:#EEF2F6; }
        .rv-age span { display:flex; align-items:center; justify-content:center; min-width:6px; transition:flex-grow .8s cubic-bezier(.2,.7,.2,1); }
        .rv-age em { font-style:normal; font-size:11px; font-weight:700; color:#fff; white-space:nowrap; text-shadow:0 1px 2px rgba(0,0,0,.18); }
        .st-chase { display:flex; justify-content:space-between; align-items:center; gap:14px; flex-wrap:wrap;
          margin-bottom:12px; padding:11px 14px; border-radius:12px;
          background:linear-gradient(135deg,#F2F8F6,#EAF4F2); border:1px solid var(--teal2,#9FC7C1); }
        .st-chase-txt { font-size:12.5px; color:var(--ink2); }
      ` }} />
    </div>
  );
}
