"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useMemo, useState } from "react";
import { useRole } from "@/lib/useRole";
import { useDialog } from "@/components/Dialogs";
import { Skeleton, usePager, Pager } from "@/components/TableKit";
import { Kpi, KpiRow } from "@/components/Kpi";
import { api, type Payment } from "@/lib/api";
import { staffStyles, rowDelay, kes } from "@/lib/staffTheme";
import Link from "next/link";
import { CHANNEL_COLOR } from "@/lib/palette";

const CH_COLOR = CHANNEL_COLOR;
const dayFmt = (iso: string) => new Date(iso).toLocaleDateString("en-KE", { day: "2-digit", month: "short", year: "numeric" });

/**
 * Every payment, newest first. Answers the questions people actually ask —
 * "did Mary's payment on the 12th come in?", "how much came by Till this
 * month?" — with search, channel and month filters, and dates on every row.
 */
export default function PaymentsPage() {
  const dlg = useDialog();
  const role = useRole();
  const isFinanceR = role === "Admin" || role === "Accountant";
  const [rows, setRows] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const { toast, flash } = useToast();
  const [q, setQ] = useState("");
  const [channel, setChannel] = useState("all");
  const [month, setMonth] = useState("all");
  const [ready, setReady] = useState(false);

  async function load() {
    try { setRows((await api.payments()).items); requestAnimationFrame(() => setReady(true)); }
    catch (e) { setErr((e as Error).message); } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  async function reverse(p: Payment) {
    const res = await dlg.form({
      title: `Reverse ${kes(p.amount)} from ${p.tenantName}?`,
      body: "The original payment stays on the record — a reversal is added alongside it, so the audit trail stays honest. The tenant's balance goes back up.",
      fields: [{ name: "reason", label: "Reason", type: "textarea", required: true,
        placeholder: "Duplicate M-Pesa entry, wrong unit reference…" }],
      confirmLabel: "Reverse payment", tone: "danger",
    });
    if (!res) return;
    try { await api.reversePayment(p.id, res.reason); flash("Payment reversed — audit record kept."); await load(); }
    catch (e) { flash((e as Error).message); }
  }

  const months = useMemo(() => Array.from(new Set(rows.map((r) => r.paidAt.slice(0, 7)))).sort().reverse(), [rows]);
  const channels = useMemo(() => Array.from(new Set(rows.map((r) => r.channel))).sort(), [rows]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter((r) =>
      (channel === "all" || r.channel === channel) &&
      (month === "all" || r.paidAt.startsWith(month)) &&
      (!s || r.tenantName.toLowerCase().includes(s) || r.unitNumber.toLowerCase().includes(s) || r.reference.toLowerCase().includes(s)));
  }, [rows, q, channel, month]);
  const pg = usePager(shown, 25);

  // Summary over what's on screen (respects filters). Reversed money never counts.
  const live = shown.filter((r) => r.status !== "Reversed");
  const total = live.reduce((s, r) => s + r.amount, 0);
  const todayKey = new Date().toDateString();
  const today = live.filter((r) => new Date(r.paidAt).toDateString() === todayKey).reduce((s, r) => s + r.amount, 0);
  const reversed = shown.filter((r) => r.status === "Reversed");
  const byCh = Object.entries(live.reduce<Record<string, number>>((m, r) => { m[r.channel] = (m[r.channel] ?? 0) + r.amount; return m; }, {}))
    .sort((a, b) => b[1] - a[1]);
  const cashShare = total > 0 ? (byCh.find(([c]) => c === "Cash")?.[1] ?? 0) / total : 0;

  function exportCsv() {
    const head = "Date,Tenant,Unit,Channel,Reference,Amount,Status\n";
    const body = shown.map((r) => `"${r.paidAt.slice(0, 10)}","${r.tenantName}","${r.unitNumber}","${r.channel}","${r.reference}",${r.amount},"${r.status}"`).join("\n");
    const url = URL.createObjectURL(new Blob([head + body], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `payments${month !== "all" ? `-${month}` : ""}.csv`; a.click(); URL.revokeObjectURL(url);
  }

  const tagClass = (s: string) => s === "Matched" ? "st-tag--ok" : s === "Reversed" ? "st-tag--neg" : "st-tag--warn";
  const filtered = q || channel !== "all" || month !== "all";

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />

      <header className="st-head">
        <div>
          <p className="st-eyebrow">Money in</p>
          <h1 className="st-title">Payments</h1>
          <p className="st-sub">Every shilling received, newest first. Reversals keep the original on the record.</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="st-btn st-btn--ghost" onClick={exportCsv} disabled={shown.length === 0}>Export CSV</button>
          <Link href="/collect" className="st-btn" style={{ textDecoration: "none" }}>Cash desk</Link>
        </div>
      </header>

      {err && <div className="st-err" style={{ marginBottom: 14 }}>{err}</div>}

      <KpiRow>
        <Kpi tone="teal" icon="trending" label={filtered ? "Received · filtered" : "Received"} value={total} ready={ready}
          sub={`${live.length} payment${live.length === 1 ? "" : "s"}${month !== "all" ? ` in ${new Date(month + "-01").toLocaleDateString("en-KE", { month: "long", year: "numeric" })}` : ""}`} />
        <Kpi tone="sky" icon="calculator" label="Today" value={today} ready={ready}
          sub={today > 0 ? "received since midnight" : "nothing yet today"} action={{ label: "Cash desk", href: "/collect" }} />
        <Kpi tone="violet" icon="card" label="Paid in cash" value={cashShare * 100} format="pct" ready={ready}
          sub={byCh.length ? `Top: ${byCh[0][0]} · ${kes(byCh[0][1])}` : "no payments"} bar={cashShare} barLabel="Share of money received in cash" />
        <Kpi tone={reversed.length ? "rose" : "teal"} icon="receipt" label="Reversed" value={reversed.reduce((s, r) => s + r.amount, 0)} ready={ready}
          sub={reversed.length ? `${reversed.length} reversal${reversed.length === 1 ? "" : "s"} — check the reasons` : "No reversals"} />
      </KpiRow>

      {byCh.length > 1 && (
        <div className="py-mix" role="img" aria-label="Money received by channel">
          {byCh.map(([c, v]) => (
            <button key={c} className={`py-seg ${channel === c ? "is-on" : ""}`} style={{ flexGrow: v, background: CH_COLOR[c] ?? "#94A3B8" }}
              onClick={() => setChannel(channel === c ? "all" : c)} title={`${c} · ${kes(v)}`}>
              {v / total > 0.1 && <em>{c.replace("M-Pesa ", "")} {Math.round((v / total) * 100)}%</em>}
            </button>
          ))}
        </div>
      )}

      <div className="py-tools">
        <div className="py-search">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tenant, unit or M-Pesa code" aria-label="Search payments" />
        </div>
        <select className="st-in py-sel" value={channel} onChange={(e) => setChannel(e.target.value)} aria-label="Channel">
          <option value="all">All channels</option>
          {channels.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select className="st-in py-sel" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month">
          <option value="all">All months</option>
          {months.map((m) => <option key={m} value={m}>{new Date(m + "-01").toLocaleDateString("en-KE", { month: "long", year: "numeric" })}</option>)}
        </select>
        {filtered && <button className="st-btn st-btn--ghost" onClick={() => { setQ(""); setChannel("all"); setMonth("all"); }}>Clear</button>}
      </div>

      <div className="st-card" style={{ padding: "6px 6px 10px" }}>
        <div className="st-thead st-pay-grid">
          <span>Date</span><span>Tenant</span><span>Channel · reference</span><span className="st-r">Amount</span><span>Status</span><span />
        </div>
        {loading && <Skeleton rows={6} cols=".7fr 1.2fr 1.3fr .9fr .7fr .6fr" />}
        {pg.slice.map((p, i) => (
          <div key={p.id} className={`st-row st-pay-grid ${p.status === "Reversed" ? "py-rev" : ""}`} style={rowDelay(i)}>
            <span className="st-num" style={{ fontSize: 12.5 }}>{dayFmt(p.paidAt)}</span>
            <div>
              <span className="st-strong">{p.tenantName}</span>
              <div className="st-muted" style={{ fontSize: 11.5 }}>{p.unitNumber}</div>
            </div>
            <span style={{ fontSize: 12.5 }}>
              <i className="py-dot" style={{ background: CH_COLOR[p.channel] ?? "#94A3B8" }} />{p.channel}
              {p.reference && p.reference !== "MANUAL" && <code className="py-ref">{p.reference}</code>}
            </span>
            <span className="st-r st-num st-strong">{kes(p.amount)}</span>
            <span><span className={`st-tag ${tagClass(p.status)}`}>{p.status}</span></span>
            <span className="st-r">
              {p.status !== "Reversed" && isFinanceR && <button className="st-btn st-btn--danger" onClick={() => reverse(p)}>Reverse</button>}
            </span>
          </div>
        ))}
        <Pager {...pg} label="payments" />
        {!loading && shown.length === 0 && <p className="st-empty">{filtered ? "No payments match those filters." : "No payments yet."}</p>}
      </div>

      {toast && <div className="st-toast">{toast}</div>}
      <style dangerouslySetInnerHTML={{ __html: `
        .st-pay-grid { grid-template-columns: .75fr 1.2fr 1.4fr .9fr .7fr .7fr; }
        .py-mix { display:flex; gap:2px; height:30px; border-radius:11px; overflow:hidden; margin:-6px 0 16px; background:#EEF2F6; }
        .py-seg { border:none; padding:0; min-width:6px; cursor:pointer; display:flex; align-items:center; justify-content:center; transition:filter .15s, opacity .15s; }
        .py-seg:hover { filter:brightness(1.1); }
        .py-mix:has(.is-on) .py-seg:not(.is-on) { opacity:.35; }
        .py-seg em { font-style:normal; font:700 11px 'Inter',sans-serif; color:#fff; white-space:nowrap; }
        .py-tools { display:flex; gap:10px; flex-wrap:wrap; align-items:center; margin-bottom:14px; }
        .py-search { flex:1 1 260px; display:flex; align-items:center; gap:8px; background:#fff; border:1px solid var(--line); border-radius:12px; padding:0 12px; color:var(--ink2); }
        .py-search:focus-within { border-color:var(--teal2); box-shadow:0 0 0 3px rgba(13,148,136,.14); }
        .py-search input { flex:1; border:none; outline:none; background:none; font:inherit; font-size:14px; padding:10px 0; min-width:0; color:var(--ink); }
        .py-sel { width:auto; min-width:150px; }
        .py-dot { display:inline-block; width:8px; height:8px; border-radius:99px; margin-right:7px; vertical-align:middle; }
        .py-ref { display:block; margin-top:2px; font:600 11.5px ui-monospace,SFMono-Regular,Menlo,monospace; color:var(--ink2); letter-spacing:.03em; }
        .py-rev > * { opacity:.55; } .py-rev > *:nth-child(5) { opacity:1; }
        .py-rev .st-num.st-strong { text-decoration:line-through; }
        @media (max-width:820px){ .py-search input { font-size:16px; } .py-sel { flex:1; } }
      ` }} />
    </div>
  );
}
