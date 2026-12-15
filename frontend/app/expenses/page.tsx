"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { staffStyles, rowDelay, kes } from "@/lib/staffTheme";
import { EmptyState } from "@/components/DataViz";
import { Icon } from "@/components/Icons";
import { Kpi, KpiRow } from "@/components/Kpi";
import { useDialog } from "@/components/Dialogs";
import { useRole } from "@/lib/useRole";

type Expense = Awaited<ReturnType<typeof api.expenses>>["items"][number];
const CATS = ["Repairs", "Maintenance", "Service charge", "Water", "Electricity", "Security", "Cleaning", "Salaries", "Insurance", "General"];
const CAT_COLOR: Record<string, string> = {
  Repairs: "#F97316", Maintenance: "#FB923C", "Service charge": "#14B8A6", Water: "#0EA5E9", Electricity: "#FACC15",
  Security: "#6366F1", Cleaning: "#22C55E", Salaries: "#A855F7", Insurance: "#64748B", General: "#94A3B8", Utilities: "#38BDF8",
};

/**
 * Operating expenses. Entries start as drafts (anyone on staff can log one);
 * finance posts them, which is what puts them in the ledger, the P&L and the
 * owners' statements. Expenses tied to a property land on THAT building's books.
 */
export default function ExpensesPage() {
  const dlg = useDialog();
  const role = useRole();
  const canPost = role === "Admin" || role === "Accountant";
  const [rows, setRows] = useState<Expense[]>([]);
  const [props, setProps] = useState<{ id: string; name: string }[]>([]);
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"all" | "draft" | "posted">("all");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [err, setErr] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const { toast, flash } = useToast();

  async function load() {
    try { setRows((await api.expenses()).items); requestAnimationFrame(() => setReady(true)); }
    catch (e) { setErr((e as Error).message); }
  }
  useEffect(() => {
    load();
    api.properties().then((d) => setProps(d.items.map((p) => ({ id: p.id, name: p.name })))).catch(() => {});
  }, []);

  async function add() {
    const res = await dlg.form({
      title: "Record an expense",
      body: "Saved as a draft. Finance posts it to put it on the books.",
      fields: [
        { name: "description", label: "What for", placeholder: "Borehole pump repair", required: true },
        { name: "amount", label: "Amount", type: "number", suffix: "KES", required: true, half: true },
        { name: "category", label: "Category", type: "select", options: CATS.map((c) => ({ value: c, label: c, half: true })) },
        { name: "propertyId", label: "Charged to", type: "select",
          options: [{ value: "", label: "Company-wide (no property)" }, ...props.map((p) => ({ value: p.id, label: p.name }))],
          hint: "Choose the building so the cost shows on its P&L and its owners' statements." },
        { name: "date", label: "Date incurred", type: "date", defaultValue: new Date().toISOString().slice(0, 10) },
      ],
      confirmLabel: "Save draft",
    });
    if (!res) return;
    const amt = Number(res.amount);
    if (!(amt > 0)) { flash("Enter an amount greater than zero."); return; }
    try {
      const r = await api.addExpense({ description: res.description, category: res.category, amountKes: amt,
        propertyId: res.propertyId || undefined, incurredAt: res.date || undefined }) as { message: string };
      flash(r.message); await load();
    } catch (e) { flash((e as Error).message); }
  }

  async function post(ids: string[]) {
    const items = rows.filter((r) => ids.includes(r.id));
    const total = items.reduce((t, r) => t + r.amount, 0);
    const ok = await dlg.confirm({
      title: `Post ${items.length} expense${items.length === 1 ? "" : "s"}?`,
      body: "Posted expenses go into the ledger and the P&L. They can't be edited or deleted afterwards — only reversed.",
      lines: [{ label: "Total", value: kes(total), strong: true }],
      confirmLabel: "Post to the books",
    });
    if (!ok) return;
    try { const r = await api.postExpenses(ids); flash(r.message); setPicked(new Set()); await load(); }
    catch (e) { flash((e as Error).message); }
  }

  async function del(e: Expense) {
    const ok = await dlg.confirm({ title: `Delete "${e.description}"?`, body: `${kes(e.amount)} draft. This can't be undone.`, confirmLabel: "Delete", tone: "danger" });
    if (!ok) return;
    try { await api.deleteExpense(e.id); flash("Draft deleted."); await load(); }
    catch (er) { flash((er as Error).message); }
  }

  const q = search.trim().toLowerCase();
  const shown = useMemo(() => rows.filter((r) =>
    (view === "all" || (view === "draft" ? r.status === "Draft" : r.status !== "Draft")) &&
    (!q || r.description.toLowerCase().includes(q) || r.category.toLowerCase().includes(q) || (r.propertyName ?? "").toLowerCase().includes(q))), [rows, view, q]);

  const monthKey = new Date().toISOString().slice(0, 7);
  const posted = rows.filter((r) => r.status !== "Draft");
  const drafts = rows.filter((r) => r.status === "Draft");
  const thisMonth = posted.filter((r) => r.incurredAt.startsWith(monthKey)).reduce((t, r) => t + r.amount, 0);
  const draftTotal = drafts.reduce((t, r) => t + r.amount, 0);
  const byCat = Object.entries(posted.reduce<Record<string, number>>((m, r) => { m[r.category] = (m[r.category] ?? 0) + r.amount; return m; }, {})).sort((a, b) => b[1] - a[1]);
  const catTotal = byCat.reduce((t, [, v]) => t + v, 0);
  const unassigned = rows.filter((r) => !r.propertyId).reduce((t, r) => t + r.amount, 0);
  const draftIds = shown.filter((r) => r.status === "Draft").map((r) => r.id);

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />
      <header className="st-head">
        <div>
          <p className="st-eyebrow">Money out</p>
          <h1 className="st-title">Expenses</h1>
          <p className="st-sub">Log a cost as a draft; finance posts it to the books. Charge it to a building so its owners see it.</p>
        </div>
        <button className="st-btn" onClick={add}>+ Record expense</button>
      </header>

      {err && <div className="st-err" style={{ marginBottom: 14 }}>{err}</div>}

      <KpiRow>
        <Kpi tone="rose" icon="receipt" label="Posted this month" value={thisMonth} ready={ready}
          sub={new Date().toLocaleDateString("en-KE", { month: "long", year: "numeric" })} />
        <Kpi tone={drafts.length ? "amber" : "teal"} icon="book" label="Drafts to post" value={draftTotal} ready={ready}
          sub={drafts.length ? `${drafts.length} not on the books yet` : "everything is posted"}
          action={drafts.length ? { label: "Review", onClick: () => setView("draft") } : undefined} />
        <Kpi tone="violet" icon="chart" label="Biggest category" value={byCat[0]?.[1] ?? 0} ready={ready}
          sub={byCat[0] ? `${byCat[0][0]} · ${Math.round((byCat[0][1] / (catTotal || 1)) * 100)}% of posted` : "nothing posted yet"} />
        <Kpi tone={unassigned ? "amber" : "sky"} icon="building" label="Not tied to a property" value={unassigned} ready={ready}
          sub={unassigned ? "won't show on any owner's statement" : "every cost is on a building"} />
      </KpiRow>

      {byCat.length > 1 && (
        <div className="ex-mix" role="img" aria-label="Posted spend by category">
          {byCat.map(([c, v]) => (
            <span key={c} style={{ flexGrow: v, background: CAT_COLOR[c] ?? "#94A3B8" }} title={`${c} · ${kes(v)}`}>
              {v / catTotal > 0.1 && <em>{c} {Math.round((v / catTotal) * 100)}%</em>}
            </span>
          ))}
        </div>
      )}

      <div className="ex-tools">
        <div className="st-rtabs" style={{ marginBottom: 0 }}>
          {([["all", `All ${rows.length}`], ["draft", `Drafts ${drafts.length}`], ["posted", `Posted ${posted.length}`]] as const).map(([k, l]) => (
            <button key={k} className={`st-rtab ${view === k ? "is-on" : ""}`} onClick={() => { setView(k); setPicked(new Set()); }}>{l}</button>
          ))}
        </div>
        <input className="st-in ex-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search description, category or property" />
        {canPost && draftIds.length > 0 && (
          <button className="st-btn" onClick={() => post(picked.size ? [...picked] : draftIds)}>
            {picked.size ? `Post ${picked.size} selected` : `Post all ${draftIds.length} drafts`}
          </button>
        )}
      </div>

      <div className="st-card" style={{ padding: "6px 6px 10px" }}>
        <div className="st-thead st-exp-grid">
          <span />{/* select */}<span>Description</span><span>Property</span><span>Date</span><span className="st-r">Amount</span><span>Status</span><span />
        </div>
        {rows.length === 0 && (
          <EmptyState icon={<Icon name="receipt" size={20} />} title="No expenses recorded"
            hint="Log repairs, utilities, salaries and other costs here. Once posted they flow into the ledger and each property's P&L." />
        )}
        {rows.length > 0 && shown.length === 0 && <p className="st-empty">Nothing matches.</p>}
        {shown.map((e, i) => (
          <div key={e.id} className={`st-row st-exp-grid ${e.status === "Draft" ? "ex-draft" : ""}`} style={rowDelay(i)}>
            <span>
              {canPost && e.status === "Draft" && (
                <input type="checkbox" aria-label={`Select ${e.description}`} checked={picked.has(e.id)}
                  onChange={(ev) => { const n = new Set(picked); if (ev.target.checked) n.add(e.id); else n.delete(e.id); setPicked(n); }} />
              )}
            </span>
            <div>
              <span className="st-strong">{e.description}</span>
              <div style={{ fontSize: 11.5, marginTop: 2 }}><i className="ex-dot" style={{ background: CAT_COLOR[e.category] ?? "#94A3B8" }} /><span className="st-muted">{e.category}</span></div>
            </div>
            <span className={e.propertyName ? "" : "st-muted"} style={{ fontSize: 12.5 }}>{e.propertyName ?? "Company-wide"}</span>
            <span className="st-muted st-num" style={{ fontSize: 12 }}>{new Date(e.incurredAt).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" })}</span>
            <span className="st-r st-num st-strong">{kes(e.amount)}</span>
            <span><span className={`st-tag ${e.status === "Draft" ? "st-tag--warn" : "st-tag--ok"}`}>{e.status}</span></span>
            <span className="st-r" style={{ display: "inline-flex", gap: 6, justifyContent: "flex-end" }}>
              {e.status === "Draft" && canPost && <button className="st-btn st-btn--soft" onClick={() => post([e.id])}>Post</button>}
              {e.status === "Draft" && <button className="st-btn st-btn--danger" onClick={() => del(e)}>Delete</button>}
            </span>
          </div>
        ))}
      </div>

      {toast && <div className="st-toast">{toast}</div>}
      <style dangerouslySetInnerHTML={{ __html: `
        .st-exp-grid { grid-template-columns: 24px 1.7fr 1.1fr .8fr .9fr .6fr 1fr; }
        .ex-tools { display:flex; gap:10px; align-items:center; flex-wrap:wrap; margin-bottom:14px; }
        .ex-search { flex:1 1 240px; width:auto; }
        .ex-mix { display:flex; gap:2px; height:30px; border-radius:11px; overflow:hidden; margin:-6px 0 16px; background:#EEF2F6; }
        .ex-mix span { display:flex; align-items:center; justify-content:center; min-width:6px; }
        .ex-mix em { font-style:normal; font:700 11px 'Inter',sans-serif; color:#fff; white-space:nowrap; text-shadow:0 1px 2px rgba(0,0,0,.2); }
        .ex-dot { display:inline-block; width:7px; height:7px; border-radius:99px; margin-right:6px; vertical-align:middle; }
        .ex-draft { background:linear-gradient(90deg, rgba(251,191,36,.07), transparent 55%); }
        .st-exp-grid input[type=checkbox] { width:16px; height:16px; accent-color:#0F766E; cursor:pointer; }
      ` }} />
    </div>
  );
}
