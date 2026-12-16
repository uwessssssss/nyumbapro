"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api, type Tenant, type Payment } from "@/lib/api";
import { staffStyles, kes } from "@/lib/staffTheme";
import { useToast } from "@/lib/useToast";
import { useRole } from "@/lib/useRole";
import Link from "next/link";

/**
 * The cash desk. Most rent in this market arrives as cash at the office, a Till
 * payment or an agent deposit — not as a callback from an API. This is the
 * screen for the person taking that money: find the tenant, see what they owe,
 * record it with its code or receipt number, and watch today's takings add up.
 *
 * Every entry goes through the same backend checks as everywhere else: a code
 * already on the books is refused, and nothing can be dated into a closed month.
 */
export default function CashDesk() {
  const role = useRole();
  const canRecord = role === "Admin" || role === "Accountant";
  const { toast, flash } = useToast();

  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Tenant[]>([]);
  const [picked, setPicked] = useState<Tenant | null>(null);
  const [amount, setAmount] = useState("");
  const [channel, setChannel] = useState("Cash");
  const [channels, setChannels] = useState<string[]>(["Cash", "M-Pesa Till", "M-Pesa Agent", "M-Pesa Send", "Bank", "Cheque"]);
  const [ref, setRef] = useState("");
  const [when, setWhen] = useState(new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [today, setToday] = useState<Payment[]>([]);
  const amountRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  async function loadToday() {
    try {
      const r = await api.payments();
      const d = new Date().toDateString();
      setToday(r.items.filter((p) => new Date(p.paidAt).toDateString() === d));
    } catch { /* the desk still works without the tally */ }
  }
  useEffect(() => {
    loadToday();
    api.paymentChannels().then((c) => setChannels(c.items.filter((x) => x !== "M-Pesa Paybill"))).catch(() => {});
  }, []);

  // Live tenant search — name, phone or unit.
  useEffect(() => {
    if (picked || q.trim().length < 2) { setHits([]); return; }
    const mine = ++seq.current;
    const t = setTimeout(() => {
      api.tenants({ search: q.trim(), pageSize: 8 })
        .then((r) => { if (mine === seq.current) setHits(r.items); })
        .catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [q, picked]);

  function choose(t: Tenant) {
    setPicked(t); setHits([]); setQ(t.fullName); setErr(null);
    setAmount(t.balanceKes > 0 ? String(Math.round(t.balanceKes)) : "");
    setTimeout(() => amountRef.current?.focus(), 30);
  }
  function reset() {
    setPicked(null); setQ(""); setAmount(""); setRef(""); setErr(null); setChannel("Cash");
    setWhen(new Date().toISOString().slice(0, 10));
  }

  async function record() {
    if (!picked) { setErr("Find the tenant first."); return; }
    const amt = Number(amount);
    if (!amt || amt <= 0) { setErr("Enter the amount received."); return; }
    if (channel !== "Cash" && ref.trim().length < 6) { setErr("Enter the transaction code from the M-Pesa or bank message."); return; }
    setBusy(true); setErr(null);
    try {
      const r = await api.recordPayment({
        tenantName: picked.fullName, unitNumber: picked.unitNumber ?? "", tenantId: picked.id,
        amountKes: amt, channel, reference: ref.trim() || undefined, paidAt: when,
      }) as { message: string };
      flash(r.message);
      reset();
      loadToday();
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  }

  const tally = useMemo(() => {
    const by: Record<string, number> = {};
    for (const p of today) by[p.channel] = (by[p.channel] ?? 0) + p.amount;
    return { total: today.reduce((s, p) => s + p.amount, 0), by };
  }, [today]);

  const after = picked ? picked.balanceKes - (Number(amount) || 0) : 0;
  const isCash = channel === "Cash";

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />
      <header className="st-head">
        <div>
          <p className="st-eyebrow">Money in</p>
          <h1 className="st-title">Cash desk</h1>
          <p className="st-sub">Cash at the office, Till, agent and bank deposits — recorded against the right tenant, once.</p>
        </div>
      </header>

      {!canRecord && role && (
        <div className="st-readonly">
          <span className="st-readonly-dot" />
          <span><b>Recording is for finance.</b> Hand cash to your accountant with the tenant&apos;s name and unit — they record it here and the receipt goes to the tenant&apos;s statement.</span>
        </div>
      )}

      <div className="cd-grid">
        <section className="st-card cd-form" aria-disabled={!canRecord}>
          <label className="st-lbl">Who paid?</label>
          <div className="cd-find">
            <input className="st-in" value={q} placeholder="Name, phone or unit — e.g. B-12" disabled={!canRecord}
              onChange={(e) => { setQ(e.target.value); if (picked) setPicked(null); }} autoComplete="off" />
            {hits.length > 0 && (
              <div className="cd-hits" role="listbox">
                {hits.map((t) => (
                  <button key={t.id} role="option" aria-selected={false} className="cd-hit" onClick={() => choose(t)}>
                    <span><b>{t.fullName}</b><em>{t.unitNumber ?? "no lease"} · {t.phone}</em></span>
                    <span className={t.balanceKes > 0 ? "cd-owe" : "cd-clear"}>{t.balanceKes > 0 ? `owes ${kes(t.balanceKes)}` : "clear"}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {picked && (
            <div className="cd-picked">
              <div>
                <b>{picked.fullName}</b>
                <span>{picked.unitNumber ?? "No active lease"} · {picked.phone}</span>
              </div>
              <div className="cd-picked-bal">
                <em>Balance</em>
                <b className={picked.balanceKes > 0 ? "st-neg" : "st-ok"}>{kes(picked.balanceKes)}</b>
              </div>
              <Link href={`/tenants/${picked.id}`} className="cd-open">Statement →</Link>
            </div>
          )}

          <div className="cd-row">
            <div>
              <label className="st-lbl">Amount received</label>
              <div className="cd-amt">
                <span>KES</span>
                <input ref={amountRef} className="st-in" inputMode="numeric" value={amount} disabled={!canRecord}
                  onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} onKeyDown={(e) => { if (e.key === "Enter") record(); }} />
              </div>
            </div>
            <div>
              <label className="st-lbl">Received on</label>
              <input className="st-in" type="date" value={when} max={new Date().toISOString().slice(0, 10)} disabled={!canRecord} onChange={(e) => setWhen(e.target.value)} />
            </div>
          </div>

          <label className="st-lbl" style={{ marginTop: 14 }}>How</label>
          <div className="cd-seg">
            {channels.map((c) => (
              <button key={c} className={`cd-seg-b ${channel === c ? "is-on" : ""}`} disabled={!canRecord} onClick={() => setChannel(c)}>{c.replace("M-Pesa ", "")}</button>
            ))}
          </div>

          <label className="st-lbl" style={{ marginTop: 14 }}>{isCash ? "Receipt number" : "Transaction code"}{isCash && <span className="st-muted" style={{ fontWeight: 400 }}> · optional</span>}</label>
          <input className="st-in cd-code" value={ref} disabled={!canRecord} placeholder={isCash ? "e.g. 0458" : "e.g. SK47H2Q1XP"}
            onChange={(e) => setRef(e.target.value.toUpperCase().replace(/\s/g, ""))} onKeyDown={(e) => { if (e.key === "Enter") record(); }} spellCheck={false} />

          {picked && Number(amount) > 0 && (
            <p className="cd-after">
              After this, {picked.fullName.split(" ")[0]}&apos;s balance is <b className={after > 0 ? "st-neg" : "st-ok"}>{after > 0 ? kes(after) : after < 0 ? `${kes(-after)} in credit` : "clear"}</b>.
            </p>
          )}
          {err && <div className="st-err" style={{ marginTop: 12 }}>{err}</div>}

          <button className="st-btn cd-go" onClick={record} disabled={!canRecord || busy || !picked || !(Number(amount) > 0)}>
            {busy ? "Recording…" : picked && Number(amount) > 0 ? `Record ${kes(Number(amount))} from ${picked.fullName.split(" ")[0]}` : "Record payment"}
          </button>
        </section>

        <aside className="st-card cd-today">
          <p className="cd-today-l">Taken today</p>
          <p className="cd-today-v st-num">{kes(tally.total)}</p>
          <div className="cd-chans">
            {Object.entries(tally.by).sort((a, b) => b[1] - a[1]).map(([c, v]) => (
              <span key={c}><em>{c}</em><b className="st-num">{kes(v)}</b></span>
            ))}
          </div>
          <div className="cd-list">
            {today.length === 0 && <p className="st-empty" style={{ padding: "18px 0" }}>Nothing recorded yet today.</p>}
            {today.map((p) => (
              <div key={p.id} className="cd-li">
                <div><b>{p.tenantName}</b><span>{p.unitNumber} · {p.channel}{p.reference && p.reference !== "MANUAL" ? ` · ${p.reference}` : ""}</span></div>
                <b className="st-num">{kes(p.amount)}</b>
              </div>
            ))}
          </div>
          <p className="cd-foot">Tenants who pay by Till or agent can also report it themselves — those wait for you under <Link href="/accounting#claims">Accounting</Link>.</p>
        </aside>
      </div>

      {toast && <div className="st-toast">{toast}</div>}

      <style dangerouslySetInnerHTML={{ __html: `
        .cd-grid { display:grid; grid-template-columns:minmax(0,1.35fr) minmax(0,1fr); gap:18px; align-items:start; }
        .cd-form[aria-disabled="true"] { opacity:.7; }
        .cd-find { position:relative; }
        .cd-hits { position:absolute; left:0; right:0; top:calc(100% + 6px); z-index:30; background:#fff; border:1px solid var(--line);
          border-radius:14px; box-shadow:0 18px 40px rgba(20,40,38,.16); padding:5px; animation:cdIn .14s ease both; }
        .cd-hit { width:100%; display:flex; justify-content:space-between; align-items:center; gap:12px; background:none; border:none; text-align:left;
          padding:10px 11px; border-radius:10px; cursor:pointer; font-family:inherit; }
        .cd-hit:hover, .cd-hit:focus-visible { background:var(--paper); outline:none; }
        .cd-hit b { display:block; font-size:13.5px; color:var(--ink); }
        .cd-hit em { font-style:normal; font-size:12px; color:var(--ink2); }
        .cd-owe { font-size:12px; font-weight:600; color:var(--neg); white-space:nowrap; }
        .cd-clear { font-size:12px; color:var(--ink2); }
        .cd-picked { display:flex; align-items:center; gap:14px; margin-top:12px; padding:13px 14px; border-radius:14px;
          background:linear-gradient(135deg,#F2F8F6,#EAF4F2); border:1px solid #CBE2DD; flex-wrap:wrap; }
        .cd-picked > div:first-child { display:flex; flex-direction:column; min-width:0; flex:1; }
        .cd-picked b { font-size:14px; color:var(--ink); }
        .cd-picked span { font-size:12px; color:var(--ink2); }
        .cd-picked-bal { text-align:right; display:flex; flex-direction:column; }
        .cd-picked-bal em { font-style:normal; font-size:10.5px; text-transform:uppercase; letter-spacing:.08em; color:var(--ink2); font-weight:700; }
        .cd-picked-bal b { font-size:17px; font-variant-numeric:tabular-nums; }
        .cd-open { font-size:12.5px; font-weight:600; color:var(--teal2); text-decoration:none; }
        .cd-row { display:grid; grid-template-columns:1.3fr 1fr; gap:12px; margin-top:16px; }
        .cd-amt { display:flex; align-items:center; gap:8px; }
        .cd-amt span { font-weight:700; color:var(--ink2); font-size:13px; }
        .cd-amt .st-in { font-size:20px; font-weight:700; font-variant-numeric:tabular-nums; }
        .cd-seg { display:flex; flex-wrap:wrap; gap:6px; margin-top:6px; }
        .cd-seg-b { font:600 12.5px 'Inter',system-ui,sans-serif; padding:8px 13px; border-radius:10px; cursor:pointer;
          border:1px solid var(--line); background:#fff; color:var(--ink2); transition:all .15s; }
        .cd-seg-b:hover:not(:disabled) { border-color:#9FC7C1; color:var(--ink); }
        .cd-seg-b.is-on { background:var(--teal); border-color:var(--teal); color:#fff; box-shadow:0 2px 8px rgba(11,92,85,.25); }
        .cd-code { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; letter-spacing:.06em; }
        .cd-after { margin:12px 0 0; font-size:13px; color:var(--ink2); }
        .cd-go { width:100%; margin-top:16px; padding:13px 18px; font-size:14px; }
        .cd-today { position:sticky; top:18px; }
        .cd-today-l { margin:0; font-size:11px; letter-spacing:.08em; text-transform:uppercase; color:var(--ink2); font-weight:700; }
        .cd-today-v { margin:4px 0 10px; font-size:28px; font-weight:700; color:var(--teal); letter-spacing:-.02em; }
        .cd-chans { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:12px; }
        .cd-chans span { display:inline-flex; gap:6px; align-items:center; font-size:11.5px; padding:4px 9px; border-radius:99px; background:var(--paper); }
        .cd-chans em { font-style:normal; color:var(--ink2); }
        .cd-chans b { color:var(--ink); }
        .cd-list { border-top:1px solid var(--line); max-height:420px; overflow-y:auto; }
        .cd-li { display:flex; justify-content:space-between; gap:10px; align-items:center; padding:10px 2px; border-bottom:1px solid var(--paper); }
        .cd-li div { display:flex; flex-direction:column; min-width:0; }
        .cd-li div b { font-size:13px; color:var(--ink); }
        .cd-li span { font-size:11.5px; color:var(--ink2); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .cd-li > b { font-size:13px; color:var(--ink); }
        .cd-foot { font-size:11.5px; color:var(--ink2); margin:12px 0 0; line-height:1.5; }
        .cd-foot a { color:var(--teal2); }
        @keyframes cdIn { from { opacity:0; transform:translateY(-4px); } to { opacity:1; transform:none; } }
        @media (max-width:900px) {
          .cd-grid { grid-template-columns:1fr; }
          .cd-today { position:static; }
          .cd-row { grid-template-columns:1fr; }
          .cd-amt .st-in, .cd-code { font-size:16px; }
        }
      ` }} />
    </div>
  );
}
