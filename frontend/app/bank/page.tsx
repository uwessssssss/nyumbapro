"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { staffStyles, kes } from "@/lib/staffTheme";
import { useDialog } from "@/components/Dialogs";
import { Skeleton } from "@/components/TableKit";
import { useRole } from "@/lib/useRole";

type Board = Awaited<ReturnType<typeof api.bankBoard>>;

/** The statement is the truth. Our records are a claim. This is where they meet. */
export default function BankPage() {
  const dlg = useDialog();
  const role = useRole();
  const canAct = role === "Admin" || role === "Accountant";
  const [board, setBoard] = useState<Board | null>(null);
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const { toast, flash } = useToast();
  async function load() {
    setLoading(true);
    try { setBoard(await api.bankBoard(filter === "all" ? undefined : filter)); }
    catch (e) { flash((e as Error).message); }
    setLoading(false);
  }
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [filter]);

  function onCsv(file: File | null) {
    if (!file) return;
    const r = new FileReader();
    r.onload = async () => {
      const rows = String(r.result ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
        .map((l) => l.split(",").map((c) => c.trim().replace(/^"|"$/g, "")));
      const data = rows[0] && /date|desc|ref|amount/i.test(rows[0].join(",")) ? rows.slice(1) : rows;
      const items = data.map((c) => ({
        date: c[0] ?? "", description: c[1] ?? "", reference: c[2] ?? "",
        amount: Number(c[3]) || 0, direction: (c[4] || (Number(c[3]) < 0 ? "Out" : "In")),
      }));
      setBusy(true);
      try { const res = await api.bankImport(items) as { message: string }; flash(res.message); await load(); }
      catch (e) { flash((e as Error).message); } finally { setBusy(false); }
    };
    r.readAsText(file);
  }

  function template() {
    const body = "date,description,reference,amount,direction\n2026-07-03,MPESA RECEIVED JOHN,SJ63KL9MN1,55000,In\n2026-07-04,BANK CHARGE,,350,Out";
    const a = document.createElement("a");
    a.href = "data:text/csv;charset=utf-8," + encodeURIComponent(body);
    a.download = "bank-statement-template.csv";
    a.click();
  }

  async function matchLine(id: string, refText: string) {
    try {
      const c = await api.bankCandidates(id);
      if (c.items.length === 0) { flash("No unclaimed payment looks like that line."); return; }
      const res = await dlg.form({
        title: "Match this line",
        body: `${refText} — pick the payment it belongs to. Closest amount first.`,
        fields: [{
          name: "n", label: "Which payment?", required: true, defaultValue: "1",
          hint: c.items.map((p, i) => `${i + 1}. ${p.tenantName} · ${p.unitNumber} · ${kes(p.amountKes)}${p.deltaKes ? ` (${p.deltaKes > 0 ? "+" : ""}${kes(p.deltaKes)})` : " (exact)"} · ${p.daysApart}d apart · ${p.reference || "no ref"}`).join("\n"),
        }],
        confirmLabel: "Match",
      });
      if (!res) return;
      const pick = c.items[Number(res.n) - 1];
      if (!pick) { flash("That wasn't one of the options."); return; }
      const r = await api.bankMatch(id, pick.id) as { message: string };
      flash(r.message); await load();
    } catch (e) { flash((e as Error).message); }
  }

  async function ignoreLine(id: string) {
    const res = await dlg.form({
      title: "Set this line aside",
      body: "Bank charges, float top-ups and transfers aren't rent — but they still need a reason on record.",
      fields: [{ name: "reason", label: "Reason", type: "textarea", required: true, placeholder: "Monthly bank charge" }],
      confirmLabel: "Set aside",
    });
    if (!res) return;
    try { const r = await api.bankIgnore(id, res.reason) as { message: string }; flash(r.message); await load(); }
    catch (e) { flash((e as Error).message); }
  }

  const s = board?.summary;
  const pct = s && s.lines > 0 ? Math.round((s.matched / s.lines) * 100) : 0;

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />
      <header className="st-head">
        <div>
          <p className="st-eyebrow">Books</p>
          <h1 className="st-title">Bank reconciliation</h1>
          <p className="st-sub">Import the paybill statement. Anything that arrived but was never recorded shows up here — that&apos;s the money you&apos;d otherwise never miss.</p>
        </div>
        {canAct && (
          <div style={{ display: "flex", gap: 8 }}>
            <button className="st-btn st-btn--ghost" onClick={template}>Template</button>
            <label className="st-btn" style={{ cursor: "pointer" }}>
              {busy ? "Importing…" : "Import statement"}
              <input type="file" accept=".csv,text/csv" hidden onChange={(e) => { onCsv(e.target.files?.[0] ?? null); e.target.value = ""; }} />
            </label>
            <button className="st-btn st-btn--soft" onClick={async () => {
              try { const r = await api.bankAutoMatch() as { message: string }; flash(r.message); await load(); }
              catch (e) { flash((e as Error).message); }
            }}>Auto-match</button>
          </div>
        )}
      </header>

      {s && (
        <>
          <div className="st-band" style={{ marginBottom: 14 }}>
            <div className="st-fig st-fig--teal"><span className="st-fig-l">Reconciled</span><span className="st-fig-v">{pct}%</span>
              <span className="st-fig-s">{s.matched} of {s.lines} lines</span></div>
            <div className="st-fig st-fig--sky"><span className="st-fig-l">On the statement</span><span className="st-fig-v">{kes(s.bankInKes)}</span>
              <span className="st-fig-s">money in</span></div>
            <div className={`st-fig ${s.unexplainedKes > 0 ? "st-fig--rose" : "st-fig--teal"}`}><span className="st-fig-l">Unexplained</span>
              <span className="st-fig-v">{kes(s.unexplainedKes)}</span>
              <span className="st-fig-s">arrived, never recorded</span></div>
            <div className={`st-fig ${s.unbackedPayments > 0 ? "st-fig--amber" : "st-fig--teal"}`}><span className="st-fig-l">Unbacked payments</span>
              <span className="st-fig-v">{s.unbackedPayments}</span>
              <span className="st-fig-s">recorded, not on statement</span></div>
          </div>

          <div className="st-card" style={{ marginBottom: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
              <b style={{ fontSize: 13 }}>Reconciliation progress</b>
              <span className="st-muted" style={{ fontSize: 12 }}>{s.unmatched} still to explain · {s.ignored} set aside</span>
            </div>
            <div style={{ height: 9, borderRadius: 99, background: "#EDF1EF", overflow: "hidden" }}>
              <div style={{ width: `${pct}%`, height: "100%", borderRadius: 99, background: "linear-gradient(90deg,#12786E,#0B5C55)", transition: "width .4s ease" }} />
            </div>
          </div>
        </>
      )}

      <nav className="st-rtabs">
        {["all", "Unmatched", "Matched", "Ignored"].map((f) => (
          <button key={f} className={`st-rtab ${filter === f ? "is-on" : ""}`} onClick={() => setFilter(f)}>
            {f === "all" ? "All lines" : f}
          </button>
        ))}
      </nav>

      <div className="st-card">
        {loading && <Skeleton rows={6} cols="1fr 2fr 1fr 1fr 1.2fr" />}
        {!loading && board && board.items.length === 0 && (
          <p className="st-empty">
            {filter === "all"
              ? "No statement imported yet. Export your paybill statement to CSV — date, description, reference, amount, direction — and drop it in."
              : `Nothing ${filter.toLowerCase()}.`}
          </p>
        )}
        {!loading && board && board.items.length > 0 && (
          <div className="st-thead" style={{ display: "grid", gridTemplateColumns: ".8fr 1.6fr 1fr .9fr 1.4fr", gap: 12 }}>
            <span>Date</span><span>Description</span><span>Reference</span><span className="st-r">Amount</span><span>Status</span>
          </div>
        )}
        {!loading && board?.items.map((l) => (
          <div key={l.id} className="st-row" style={{ display: "grid", gridTemplateColumns: ".8fr 1.6fr 1fr .9fr 1.4fr", gap: 12, alignItems: "center" }}>
            <span className="st-num st-muted" style={{ fontSize: 12 }}>{new Date(l.date).toLocaleDateString("en-KE", { day: "numeric", month: "short" })}</span>
            <span>
              <b style={{ fontSize: 13 }}>{l.description || "—"}</b>
              {l.payment && <span className="st-muted" style={{ display: "block", fontSize: 11.5 }}>→ {l.payment.tenantName} · {l.payment.unitNumber}</span>}
              {l.status === "Ignored" && l.matchNote && <span className="st-muted" style={{ display: "block", fontSize: 11.5 }}>{l.matchNote}</span>}
            </span>
            <span className="st-num" style={{ fontSize: 12 }}>{l.reference || "—"}</span>
            <span className="st-r st-num st-strong" style={{ color: l.direction === "Out" ? "var(--neg)" : undefined }}>
              {l.direction === "Out" ? "−" : ""}{kes(l.amountKes)}
            </span>
            <span style={{ display: "flex", gap: 7, alignItems: "center" }}>
              <span className={`st-tag ${l.status === "Matched" ? "st-tag--ok" : l.status === "Ignored" ? "" : "st-tag--warn"}`}>{l.status}</span>
              {canAct && l.status === "Unmatched" && (
                <>
                  <button className="st-btn st-btn--soft" onClick={() => matchLine(l.id, `${l.description} · ${kes(l.amountKes)}`)}>Match</button>
                  <button className="st-btn st-btn--ghost" onClick={() => ignoreLine(l.id)}>Set aside</button>
                </>
              )}
              {canAct && l.status !== "Unmatched" && (
                <button className="st-btn st-btn--ghost" onClick={async () => {
                  try { const r = await api.bankUnmatch(l.id) as { message: string }; flash(r.message); await load(); }
                  catch (e) { flash((e as Error).message); }
                }}>Undo</button>
              )}
            </span>
          </div>
        ))}
      </div>

      {toast && <div className="st-toast">{toast}</div>}
    </div>
  );
}
