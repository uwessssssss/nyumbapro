"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { staffStyles, kes } from "@/lib/staffTheme";
import { useDialog } from "@/components/Dialogs";
import { Skeleton } from "@/components/TableKit";
import { useRole } from "@/lib/useRole";

type Tab = "accounts" | "journal" | "trial" | "pnl" | "bs" | "export" | "periods";

/** The general ledger. Summaries told you what happened; this proves it. */
export default function LedgerPage() {
  const dlg = useDialog();
  const role = useRole();
  const canPost = role === "Admin" || role === "Accountant";
  const [tab, setTab] = useState<Tab>("accounts");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const { toast, flash } = useToast();
  const [accounts, setAccounts] = useState<Awaited<ReturnType<typeof api.ledgerAccounts>>["items"]>([]);
  const [journal, setJournal] = useState<Awaited<ReturnType<typeof api.ledgerJournal>>["items"]>([]);
  const [trial, setTrial] = useState<Awaited<ReturnType<typeof api.trialBalance>> | null>(null);
  const [pnl, setPnl] = useState<Awaited<ReturnType<typeof api.pnl>> | null>(null);
  const [bs, setBs] = useState<Awaited<ReturnType<typeof api.balanceSheet>> | null>(null);
  const [props, setProps] = useState<{ id: string; name: string }[]>([]);
  const [expFrom, setExpFrom] = useState("");
  const [expTo, setExpTo] = useState("");
  const [expPrev, setExpPrev] = useState<Awaited<ReturnType<typeof api.exportPreview>> | null>(null);
  const [periods, setPeriods] = useState<Awaited<ReturnType<typeof api.periods>> | null>(null);
  const [scope, setScope] = useState("");

  async function load() {
    setLoading(true);
    try {
      const [a, j, t, p, b] = await Promise.all([
        api.ledgerAccounts(), api.ledgerJournal(), api.trialBalance(),
        api.pnl(scope ? { propertyId: scope } : undefined), api.balanceSheet(),
      ]);
      setAccounts(a.items); setJournal(j.items); setTrial(t); setPnl(p); setBs(b);
    } catch (e) { flash((e as Error).message); }
    setLoading(false);
  }
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [scope]);
  useEffect(() => { api.properties().then((d) => setProps(d.items.map((p) => ({ id: p.id, name: p.name })))).catch(() => {}); }, []);
  // Reversing posts to the books, so it's Finance-only — same gate as the API.
  const canReverse = role === "Admin" || role === "Accountant";

  async function reverseEntry(id: string, memo: string) {
    const today = new Date().toISOString().slice(0, 10);
    const res = await dlg.form({
      title: "Reverse this entry?",
      body: `Posts the mirror image of "${memo}". The original stays on the record — books correct by adding, never by deleting.`,
      fields: [
        { name: "reason", label: "Reason", required: true, type: "textarea", hint: "Goes on the reversing entry" },
        { name: "date", label: "Reversal date", type: "date", defaultValue: today, hint: "Must fall in an open month" },
      ],
      confirmLabel: "Post reversal",
      tone: "danger",
    });
    if (!res) return;
    try { const r = await api.reverseJournal(id, res.reason, res.date || undefined); flash(r.message, true); await load(); }
    catch (e) { flash((e as Error).message, true); }
  }

  async function closeMonth(year: number, month: number, label: string) {
    const res = await dlg.form({
      title: `Close ${label}?`,
      body: "Nothing will be able to post into this month afterwards. Do this once you've filed on it.",
      fields: [{ name: "note", label: "Note (optional)", hint: "e.g. Filed URA return 15 Aug" }],
      confirmLabel: "Close month",
    });
    if (!res) return;
    try {
      const r = await api.closePeriod(year, month, res.note || undefined) as { message: string };
      flash(r.message, true);
      setPeriods(await api.periods());
    } catch (e) { flash((e as Error).message, true); }
  }

  async function reopenMonth(year: number, month: number, label: string) {
    const res = await dlg.form({
      title: `Reopen ${label}?`,
      body: "The books behind a filed return will be able to move again. The close record is kept and the reopening goes on the audit trail.",
      fields: [{ name: "reason", label: "Reason", required: true, type: "textarea", hint: "Why does this filed period need to change?" }],
      confirmLabel: "Reopen month",
      tone: "danger",
    });
    if (!res) return;
    try {
      const r = await api.reopenPeriod(year, month, res.reason) as { message: string };
      flash(r.message, true);
      setPeriods(await api.periods());
    } catch (e) { flash((e as Error).message, true); }
  }

  useEffect(() => {
    if (tab !== "periods") return;
    api.periods().then(setPeriods).catch(() => setPeriods(null));
  }, [tab]);
  useEffect(() => {
    if (tab !== "export") return;
    api.exportPreview(expFrom || undefined, expTo || undefined).then(setExpPrev).catch(() => setExpPrev(null));
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [tab, expFrom, expTo]);

  async function rebuild() {
    const ok = await dlg.confirm({
      title: "Rebuild the ledger?",
      body: "Entries derived from invoices, payments, expenses and write-offs are regenerated from scratch. Anything you posted by hand is left exactly as it is.",
      confirmLabel: "Rebuild",
    });
    if (!ok) return;
    setBusy(true);
    try { const r = await api.ledgerRebuild() as { message: string }; flash(r.message); await load(); }
    catch (e) { flash((e as Error).message); } finally { setBusy(false); }
  }

  async function manual() {
    const res = await dlg.form({
      title: "Post a journal entry",
      body: "Double-entry: debits must equal credits. The server refuses anything lopsided.",
      fields: [
        { name: "memo", label: "Memo", required: true, placeholder: "Correct misposted service charge" },
        { name: "debitCode", label: "Debit account code", required: true, placeholder: "5400", hint: "Codes are listed under Accounts." },
        { name: "creditCode", label: "Credit account code", required: true, placeholder: "1000" },
        { name: "amount", label: "Amount", type: "number", required: true, suffix: "KES" },
      ],
      confirmLabel: "Post entry",
    });
    if (!res) return;
    try {
      const r = await api.postJournal({
        memo: res.memo,
        lines: [
          { accountCode: res.debitCode, debit: Number(res.amount), credit: 0 },
          { accountCode: res.creditCode, debit: 0, credit: Number(res.amount) },
        ],
      }) as { message: string };
      flash(r.message); await load();
    } catch (e) { flash((e as Error).message); }
  }

  const TABS: [Tab, string][] = [["accounts", "Accounts"], ["journal", "Journal"], ["trial", "Trial balance"], ["pnl", "Profit & loss"], ["bs", "Balance sheet"], ["periods", "Period close"], ["export", "Export"]];

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />
      <header className="st-head">
        <div>
          <p className="st-eyebrow">Books</p>
          <h1 className="st-title">General ledger</h1>
          <p className="st-sub">Every shilling, twice — once where it came from, once where it went.</p>
        </div>
        {canPost && (
          <div style={{ display: "flex", gap: 8 }}>
            <button className="st-btn st-btn--ghost" onClick={manual}>+ Journal entry</button>
            <button className="st-btn" disabled={busy} onClick={rebuild}>{busy ? "Rebuilding…" : "Rebuild from documents"}</button>
          </div>
        )}
      </header>

      {trial && (
        <div className="st-band" style={{ marginBottom: 16 }}>
          <div className={`st-fig ${trial.balanced ? "st-fig--teal" : "st-fig--rose"}`}><p className="st-fig-l">Trial balance</p><p className="st-fig-v">{trial.balanced ? "Balanced ✓" : "Off!"}</p>
            <p className="st-muted" style={{ fontSize: 11 }}>{trial.balanced ? "Debits equal credits" : `Out by ${kes(trial.differenceKes)}`}</p></div>
          <div className="st-fig st-fig--sky"><p className="st-fig-l">Total debits</p><p className="st-fig-v">{kes(trial.totalDebits)}</p></div>
          <div className="st-fig st-fig--teal"><p className="st-fig-l">Income YTD</p><p className="st-fig-v">{kes(pnl?.totalIncomeKes ?? 0)}</p></div>
          <div className={`st-fig ${(pnl?.netKes ?? 0) >= 0 ? "st-fig--teal" : "st-fig--rose"}`}><p className="st-fig-l">Net YTD</p><p className="st-fig-v">{kes(pnl?.netKes ?? 0)}</p>
            <p className="st-muted" style={{ fontSize: 11 }}>{pnl?.marginPct ?? 0}% margin</p></div>
        </div>
      )}

      <nav className="st-rtabs">
        {TABS.map(([k, label]) => (
          <button key={k} className={`st-rtab ${tab === k ? "is-on" : ""}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </nav>

      {loading && <div className="st-card"><Skeleton rows={7} cols="1fr 2fr 1fr 1fr" /></div>}

      {!loading && tab === "accounts" && (
        <div className="st-card">
          <div className="st-card-head"><h2>Chart of accounts</h2><span className="st-muted" style={{ fontSize: 11.5 }}>seeded on first use · balances are live</span></div>
          <div className="st-thead" style={{ display: "grid", gridTemplateColumns: ".6fr 2fr .9fr 1fr 1fr 1fr", gap: 12 }}>
            <span>Code</span><span>Account</span><span>Type</span><span className="st-r">Debits</span><span className="st-r">Credits</span><span className="st-r">Balance</span>
          </div>
          {accounts.map((a) => (
            <div key={a.id} className="st-row" style={{ display: "grid", gridTemplateColumns: ".6fr 2fr .9fr 1fr 1fr 1fr", gap: 12 }}>
              <span className="st-num st-strong">{a.code}</span>
              <span>{a.name}</span>
              <span><span className={`st-tag ${a.type === "Income" ? "st-tag--ok" : a.type === "Expense" ? "st-tag--warn" : ""}`}>{a.type}</span></span>
              <span className="st-r st-num">{a.debits ? kes(a.debits) : "—"}</span>
              <span className="st-r st-num">{a.credits ? kes(a.credits) : "—"}</span>
              <span className="st-r st-num st-strong">{kes(a.balanceKes)}</span>
            </div>
          ))}
        </div>
      )}

      {!loading && tab === "journal" && (
        <div className="st-card">
          <div className="st-card-head"><h2>Journal</h2><span className="st-muted" style={{ fontSize: 11.5 }}>newest first · 60 entries</span></div>
          {journal.length === 0 && <p className="st-empty">Nothing posted yet — hit &ldquo;Rebuild from documents&rdquo; to derive the ledger from your invoices and payments.</p>}
          {journal.map((e) => (
            <div key={e.id} style={{ borderBottom: "1px solid var(--line)", padding: "12px 4px" }}>
              <div style={{ display: "flex", gap: 12, alignItems: "baseline" }}>
                <span className="st-num st-muted" style={{ fontSize: 12 }}>{new Date(e.date).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "2-digit" })}</span>
                <b style={{ fontSize: 13.5, flex: 1 }}>{e.memo}</b>
                {e.isReversal
                  ? <span className="st-tag st-tag--muted">Reversal</span>
                  : <span className={`st-tag ${e.source === "Manual" ? "st-tag--warn" : ""}`}>{e.source}</span>}
                {e.isReversed && <span className="st-tag st-tag--neg">Reversed</span>}
                <span className="st-num st-strong">{kes(e.totalKes)}</span>
                {canReverse && e.source === "Manual" && !e.isReversal && !e.isReversed && (
                  <button className="st-btn st-btn--danger" style={{ padding: "4px 10px", fontSize: 12 }} onClick={() => reverseEntry(e.id, e.memo)}>Reverse</button>
                )}
              </div>
              <div style={{ marginTop: 7, paddingLeft: 14, borderLeft: "2px solid var(--teal3)" }}>
                {e.lines.map((l, i) => (
                  <div key={i} style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: 10, fontSize: 12, padding: "3px 0", color: "var(--ink2)" }}>
                    <span>{l.account}{l.memo ? ` · ${l.memo}` : ""}</span>
                    <span className="st-r st-num">{l.debit ? kes(l.debit) : ""}</span>
                    <span className="st-r st-num">{l.credit ? kes(l.credit) : ""}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && tab === "trial" && trial && (
        <div className="st-card">
          <div className="st-card-head"><h2>Trial balance</h2>
            <span className={`st-tag ${trial.balanced ? "st-tag--ok" : "st-tag--neg"}`}>{trial.balanced ? "Balanced" : `Out by ${kes(trial.differenceKes)}`}</span></div>
          <div className="st-thead" style={{ display: "grid", gridTemplateColumns: ".6fr 2fr 1fr 1fr", gap: 12 }}>
            <span>Code</span><span>Account</span><span className="st-r">Debit</span><span className="st-r">Credit</span>
          </div>
          {trial.rows.map((r) => (
            <div key={r.code} className="st-row" style={{ display: "grid", gridTemplateColumns: ".6fr 2fr 1fr 1fr", gap: 12 }}>
              <span className="st-num st-strong">{r.code}</span><span>{r.name}</span>
              <span className="st-r st-num">{r.debits ? kes(r.debits) : "—"}</span>
              <span className="st-r st-num">{r.credits ? kes(r.credits) : "—"}</span>
            </div>
          ))}
          <div className="st-row" style={{ display: "grid", gridTemplateColumns: ".6fr 2fr 1fr 1fr", gap: 12, borderTop: "2px solid var(--ink)", fontWeight: 800 }}>
            <span /><span>Totals</span>
            <span className="st-r st-num">{kes(trial.totalDebits)}</span>
            <span className="st-r st-num">{kes(trial.totalCredits)}</span>
          </div>
        </div>
      )}

      {!loading && tab === "pnl" && pnl && (
        <div className="st-card">
          <div className="st-card-head">
            <h2>Profit &amp; loss · {pnl.scope}</h2>
            <select className="st-in" style={{ width: "auto" }} value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="">Whole portfolio</option>
              {props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <p className="st-muted" style={{ fontSize: 12, marginTop: -4 }}>
            {new Date(pnl.from).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" })} → {new Date(pnl.to).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" })}
          </p>
          <h3 style={{ fontSize: 12, textTransform: "uppercase", letterSpacing: ".08em", color: "var(--ink2)", margin: "18px 0 6px" }}>Income</h3>
          {pnl.income.map((r) => (
            <div key={r.code} className="st-row" style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 12 }}>
              <span>{r.code} · {r.name}</span><span className="st-r st-num">{kes(r.amountKes)}</span>
            </div>
          ))}
          <div className="st-row" style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 12, fontWeight: 700 }}>
            <span>Total income</span><span className="st-r st-num">{kes(pnl.totalIncomeKes)}</span>
          </div>
          <h3 style={{ fontSize: 12, textTransform: "uppercase", letterSpacing: ".08em", color: "var(--ink2)", margin: "18px 0 6px" }}>Expenses</h3>
          {pnl.expenses.map((r) => (
            <div key={r.code} className="st-row" style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 12 }}>
              <span>{r.code} · {r.name}</span><span className="st-r st-num">{kes(r.amountKes)}</span>
            </div>
          ))}
          <div className="st-row" style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 12, fontWeight: 700 }}>
            <span>Total expenses</span><span className="st-r st-num">{kes(pnl.totalExpensesKes)}</span>
          </div>
          <div className="st-row" style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 12, borderTop: "2px solid var(--ink)", fontWeight: 800, fontSize: 15 }}>
            <span>Net {pnl.netKes >= 0 ? "profit" : "loss"} · {pnl.marginPct}% margin</span>
            <span className="st-r st-num" style={{ color: pnl.netKes >= 0 ? "var(--teal)" : "var(--neg)" }}>{kes(pnl.netKes)}</span>
          </div>
        </div>
      )}

      {!loading && tab === "bs" && bs && (
        <div className="st-card">
          <div className="st-card-head"><h2>Balance sheet</h2>
            <span className={`st-tag ${bs.balanced ? "st-tag--ok" : "st-tag--neg"}`}>{bs.balanced ? "Balances" : `Out by ${kes(bs.checkKes)}`}</span></div>
          <h3 style={{ fontSize: 12, textTransform: "uppercase", letterSpacing: ".08em", color: "var(--ink2)", margin: "14px 0 6px" }}>Assets</h3>
          {bs.assets.map((r) => (
            <div key={r.code} className="st-row" style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 12 }}>
              <span>{r.code} · {r.name}</span><span className="st-r st-num">{kes(r.amountKes)}</span>
            </div>
          ))}
          <div className="st-row" style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 12, fontWeight: 700 }}>
            <span>Total assets</span><span className="st-r st-num">{kes(bs.totalAssetsKes)}</span>
          </div>
          <h3 style={{ fontSize: 12, textTransform: "uppercase", letterSpacing: ".08em", color: "var(--ink2)", margin: "18px 0 6px" }}>Liabilities &amp; equity</h3>
          {bs.liabilities.map((r) => (
            <div key={r.code} className="st-row" style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 12 }}>
              <span>{r.code} · {r.name}</span><span className="st-r st-num">{kes(r.amountKes)}</span>
            </div>
          ))}
          <div className="st-row" style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 12 }}>
            <span>Retained profit (not yet closed)</span><span className="st-r st-num">{kes(bs.retainedProfitKes)}</span>
          </div>
          <div className="st-row" style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 12, borderTop: "2px solid var(--ink)", fontWeight: 800 }}>
            <span>Total liabilities &amp; equity</span>
            <span className="st-r st-num">{kes(bs.totalLiabilitiesKes + bs.equityKes + bs.retainedProfitKes)}</span>
          </div>
        </div>
      )}

      {!loading && tab === "periods" && periods && (
        <div className="st-card">
          <div className="st-card-head">
            <h2>Period close</h2>
            <span className="st-muted" style={{ fontSize: 11.5 }}>
              {periods.closedCount} month{periods.closedCount === 1 ? "" : "s"} frozen
            </span>
          </div>

          <p className="st-muted" style={{ fontSize: 12.5, lineHeight: 1.6, marginBottom: 16 }}>
            Closing a month stops anything posting into it. Do it once you&apos;ve filed on that period —
            it&apos;s what guarantees the books behind a return still match the return a year later.
            A month won&apos;t close unless its debits and credits agree.
          </p>

          <div className="st-thead" style={{ display: "grid", gridTemplateColumns: "1.2fr .8fr 1fr 1.6fr auto", gap: 12 }}>
            <span>Month</span><span className="st-r">Entries</span><span className="st-r">Posted</span><span>Status</span><span />
          </div>

          {periods.rows.map((r) => (
            <div key={`${r.year}-${r.month}`} className="st-row" style={{ display: "grid", gridTemplateColumns: "1.2fr .8fr 1fr 1.6fr auto", gap: 12, alignItems: "center" }}>
              <span className="st-strong">{r.label}</span>
              <span className="st-r st-num">{r.entries || "—"}</span>
              <span className="st-r st-num">{r.postedKes ? kes(r.postedKes) : "—"}</span>
              <span>
                <span className={`st-tag ${r.status === "Closed" ? "st-tag--ok" : "st-tag--muted"}`}>
                  {r.status === "Closed" ? "Closed" : "Open"}
                </span>
                {r.closedBy && (
                  <div className="st-muted" style={{ fontSize: 11, marginTop: 3 }}>
                    by {r.closedBy}{r.note ? ` · ${r.note}` : ""}
                  </div>
                )}
                {r.reopenReason && (
                  <div style={{ fontSize: 11, marginTop: 3, color: "var(--neg)" }}>
                    reopened by {r.reopenedBy}: {r.reopenReason}
                  </div>
                )}
              </span>
              <span className="st-r">
                {r.status === "Open" && r.entries > 0 && (
                  <button className="st-btn st-btn--soft" onClick={() => closeMonth(r.year, r.month, r.label)}>Close month</button>
                )}
                {r.status === "Closed" && role === "Admin" && (
                  <button className="st-btn st-btn--danger" onClick={() => reopenMonth(r.year, r.month, r.label)}>Reopen</button>
                )}
              </span>
            </div>
          ))}
        </div>
      )}

      {!loading && tab === "export" && (
        <div className="st-card">
          <div className="st-card-head">
            <h2>Export to your accounting software</h2>
            <span className="st-muted" style={{ fontSize: 11.5 }}>same journal as the trial balance — it reconciles</span>
          </div>

          <div style={{ display: "flex", gap: 14, alignItems: "flex-end", flexWrap: "wrap", padding: "6px 2px 16px" }}>
            <div>
              <label className="st-lbl">From</label>
              <input className="st-in" type="date" value={expFrom} onChange={(e) => setExpFrom(e.target.value)} />
            </div>
            <div>
              <label className="st-lbl">To</label>
              <input className="st-in" type="date" value={expTo} onChange={(e) => setExpTo(e.target.value)} />
            </div>
            <span className="st-muted" style={{ fontSize: 12, paddingBottom: 9 }}>Leave blank for the whole ledger.</span>
          </div>

          {expPrev && (
            <div className="st-band" style={{ marginBottom: 16 }}>
              <div className="st-fig st-fig--sky"><p className="st-fig-l">Journal entries</p><p className="st-fig-v">{expPrev.entries}</p>
                <p className="st-fig-s">{expPrev.lines} lines across {expPrev.accounts} accounts</p></div>
              <div className="st-fig st-fig--sky"><p className="st-fig-l">Total debits</p><p className="st-fig-v st-num">{kes(expPrev.totalDebits)}</p></div>
              <div className="st-fig st-fig--sky"><p className="st-fig-l">Total credits</p><p className="st-fig-v st-num">{kes(expPrev.totalCredits)}</p></div>
              <div className={`st-fig ${expPrev.balanced ? "st-fig--teal" : "st-fig--rose"}`}><p className="st-fig-l">Balanced</p>
                <p className="st-fig-v">{expPrev.balanced ? "Yes ✓" : "OUT"}</p>
                <p className="st-fig-s">{expPrev.balanced ? "debits = credits" : "does not balance"}</p></div>
            </div>
          )}
          {expPrev && expPrev.entries === 0 && (
            <p className="st-muted" style={{ fontSize: 12.5, marginBottom: 14 }}>
              No journal entries in this range yet. Post payments, invoices and expenses — or rebuild the ledger from documents on the Journal tab — and they&apos;ll appear here to export.
            </p>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
            <a className="st-exp-card" href={api.exportUrl("quickbooks-iif", expFrom || undefined, expTo || undefined)}>
              <b>QuickBooks Desktop</b>
              <span>.IIF file — import via File → Utilities → Import → IIF Files. Chart of accounts and every journal entry.</span>
              <span className="st-exp-go">Download .IIF →</span>
            </a>
            <a className="st-exp-card" href={api.exportUrl("journal-csv", expFrom || undefined, expTo || undefined)}>
              <b>Xero · Sage · Zoho</b>
              <span>Generic journal CSV — one row per line, ready for a manual-journal import or a spreadsheet.</span>
              <span className="st-exp-go">Download .CSV →</span>
            </a>
            <a className="st-exp-card" href={api.exportUrl("workbook-xlsx", expFrom || undefined, expTo || undefined)}>
              <b>Excel workbook</b>
              <span>Formatted .XLSX — a chart-of-accounts sheet with balances plus the full journal, for review.</span>
              <span className="st-exp-go">Download .XLSX →</span>
            </a>
          </div>

          <p className="st-muted" style={{ fontSize: 11.5, marginTop: 16, lineHeight: 1.6 }}>
            These read the same double-entry journal the trial balance is built from, so what you import matches what NyumbaPro shows. QuickBooks maps each account by its type; the CSV keeps your account codes so you can map them to an existing chart.
          </p>

          <style dangerouslySetInnerHTML={{ __html: `
            .st-exp-card { display:flex; flex-direction:column; gap:7px; padding:16px; border:1px solid var(--line); border-radius:14px;
              background:linear-gradient(180deg, #fff, #FAFCFB); text-decoration:none; transition:border-color .16s, box-shadow .16s, transform .16s; }
            .st-exp-card:hover { border-color:var(--teal2); box-shadow:0 6px 20px rgba(11,92,85,.1); transform:translateY(-2px); }
            .st-exp-card b { font-size:14px; color:var(--ink); }
            .st-exp-card span { font-size:12px; color:var(--ink2); line-height:1.5; }
            .st-exp-go { color:var(--teal) !important; font-weight:600; font-size:12.5px !important; margin-top:2px; }
          ` }} />
        </div>
      )}

      {toast && <div className="st-toast">{toast}</div>}
    </div>
  );
}
