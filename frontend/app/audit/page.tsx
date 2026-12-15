"use client";

import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { staffStyles, rowDelay } from "@/lib/staffTheme";
import { Kpi, KpiRow } from "@/components/Kpi";

type Row = { id: string; actor: string; action: string; entityType: string; detail: string | null; createdAt: string };
type Kind = "risk" | "money" | "approval" | "people" | "other";

/** What kind of change was this? Drives the colour and the filter chips. */
function kindOf(action: string): Kind {
  const a = action.toLowerCase();
  if (/reverse|delete|remove|reject|reopen|forfeit|writeoff\.request|evict/.test(a)) return "risk";
  if (/approve|writeoff|close|payout/.test(a)) return "approval";
  if (/payment|ledger|expense|invoice|receipt|claim|deposit|etims|mri|bank/.test(a)) return "money";
  if (/lease|tenant|owner|user|invite|role|unit|property|kyc|consent|guarantor/.test(a)) return "people";
  return "other";
}
const KIND: Record<Kind, { label: string; cls: string; dot: string }> = {
  risk: { label: "Reversals & removals", cls: "st-tag--neg", dot: "#E11D48" },
  money: { label: "Money", cls: "st-tag--ok", dot: "#14B8A6" },
  approval: { label: "Approvals & close", cls: "st-tag--tax", dot: "#6366F1" },
  people: { label: "Leases & people", cls: "st-tag--info", dot: "#0EA5E9" },
  other: { label: "Other", cls: "st-tag--muted", dot: "#94A3B8" },
};
const pretty = (a: string) => a.replace(/\./g, " · ").replace(/([a-z])([A-Z])/g, "$1 $2");
const dayLabel = (d: Date) => {
  const t = new Date(); const y = new Date(); y.setDate(t.getDate() - 1);
  if (d.toDateString() === t.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-KE", { weekday: "long", day: "numeric", month: "long" });
};

/** Blueprint §5.6 — the audit trail. Read-only, senior roles. Every sensitive
 *  action (reversals, write-offs, approvals) is recorded here, with who and why. */
export default function AuditPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<Kind | "all">("all");
  const [err, setErr] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  async function load(q = search) {
    try { setRows((await api.auditLogs(q.trim() || undefined)).items); requestAnimationFrame(() => setReady(true)); }
    catch (e) { setErr((e as Error).message); }
  }
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);
  // Search on the server, debounced, so it finds entries beyond the latest page.
  useEffect(() => { const t = setTimeout(() => load(search), 300); return () => clearTimeout(t); /* eslint-disable-next-line */ }, [search]);

  const shown = useMemo(() => rows.filter((r) => kind === "all" || kindOf(r.action) === kind), [rows, kind]);
  const groups = useMemo(() => {
    const m = new Map<string, Row[]>();
    for (const r of shown) { const k = dayLabel(new Date(r.createdAt)); m.set(k, [...(m.get(k) ?? []), r]); }
    return [...m.entries()];
  }, [shown]);
  const today = rows.filter((r) => new Date(r.createdAt).toDateString() === new Date().toDateString()).length;
  const risky = rows.filter((r) => kindOf(r.action) === "risk").length;
  const people = new Set(rows.map((r) => r.actor)).size;
  const counts = (k: Kind) => rows.filter((r) => kindOf(r.action) === k).length;

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />
      <header className="st-head">
        <div>
          <p className="st-eyebrow">Governance</p>
          <h1 className="st-title">Audit trail</h1>
          <p className="st-sub">Who did what, when, and why. Nothing here can be edited or deleted.</p>
        </div>
      </header>

      <KpiRow>
        <Kpi tone="sky" icon="search" label="Entries" value={rows.length} format="count" ready={ready} sub="most recent first" />
        <Kpi tone="teal" icon="target" label="Today" value={today} format="count" ready={ready} sub={today ? "changes since midnight" : "quiet so far"} />
        <Kpi tone={risky ? "rose" : "teal"} icon="receipt" label="Reversals" value={risky} format="count" ready={ready}
          sub={risky ? "reversals, deletions & rejections" : "none recorded"} action={risky ? { label: "Show", onClick: () => setKind("risk") } : undefined} />
        <Kpi tone="violet" icon="users" label="People active" value={people} format="count" ready={ready} sub="distinct users in this list" />
      </KpiRow>

      <div className="au-tools">
        <div className="au-search">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search a person, action or record" aria-label="Search the audit trail" />
        </div>
        <div className="au-chips">
          <button className={`au-chip ${kind === "all" ? "is-on" : ""}`} onClick={() => setKind("all")}>All</button>
          {(Object.keys(KIND) as Kind[]).filter((k) => counts(k) > 0).map((k) => (
            <button key={k} className={`au-chip ${kind === k ? "is-on" : ""}`} onClick={() => setKind(k)}>
              <i style={{ background: KIND[k].dot }} />{KIND[k].label} <b>{counts(k)}</b>
            </button>
          ))}
        </div>
      </div>

      {err && <div className="st-err" style={{ marginBottom: 14 }}>{err}</div>}

      <div className="st-card au-card">
        {shown.length === 0 && <p className="st-empty">{rows.length ? "Nothing of that kind." : "No audit entries yet."}</p>}
        {groups.map(([day, items]) => (
          <section key={day} className="au-day">
            <h3 className="au-dayh">{day}<span>{items.length}</span></h3>
            {items.map((r, i) => {
              const k = kindOf(r.action);
              return (
                <div key={r.id} className="au-row" style={rowDelay(i)}>
                  <span className="au-time st-num">{new Date(r.createdAt).toLocaleTimeString("en-KE", { hour: "2-digit", minute: "2-digit" })}</span>
                  <span className="au-node" style={{ background: KIND[k].dot }} />
                  <div className="au-body">
                    <div className="au-top">
                      <span className="au-av" aria-hidden="true">{r.actor.split(" ").map((w) => w[0]).slice(0, 2).join("")}</span>
                      <b>{r.actor}</b>
                      <span className={`st-tag ${KIND[k].cls}`}>{pretty(r.action)}</span>
                      <span className="au-ent">{r.entityType}</span>
                    </div>
                    {r.detail && <p className="au-detail">{r.detail}</p>}
                  </div>
                </div>
              );
            })}
          </section>
        ))}
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        .au-tools { display:flex; flex-direction:column; gap:10px; margin-bottom:14px; }
        .au-search { display:flex; align-items:center; gap:8px; background:#fff; border:1px solid var(--line); border-radius:12px; padding:0 12px; color:var(--ink2); max-width:520px; }
        .au-search:focus-within { border-color:var(--teal2); box-shadow:0 0 0 3px rgba(13,148,136,.14); }
        .au-search input { flex:1; border:none; outline:none; background:none; font:inherit; font-size:14px; padding:10px 0; min-width:0; color:var(--ink); }
        .au-chips { display:flex; gap:6px; flex-wrap:wrap; }
        .au-chip { display:inline-flex; align-items:center; gap:7px; font:600 12.5px 'Inter',sans-serif; padding:7px 12px; border-radius:99px; cursor:pointer;
          border:1px solid var(--line); background:#fff; color:var(--ink2); transition:all .15s; }
        .au-chip i { width:8px; height:8px; border-radius:99px; }
        .au-chip b { font-weight:700; color:var(--ink); font-size:11.5px; }
        .au-chip:hover { color:var(--ink); border-color:#CBD5E1; }
        .au-chip.is-on { background:#0F172A; border-color:#0F172A; color:#fff; } .au-chip.is-on b { color:#fff; }
        .au-card { padding:8px 20px 14px; }
        .au-day + .au-day { margin-top:6px; }
        .au-dayh { display:flex; align-items:center; gap:8px; margin:14px 0 4px; font:700 12px 'Space Grotesk',sans-serif; letter-spacing:.06em; text-transform:uppercase; color:var(--ink2); }
        .au-dayh span { font:600 11px 'Inter',sans-serif; color:var(--ink2); background:#EEF2F6; border-radius:99px; padding:2px 8px; letter-spacing:0; }
        .au-row { position:relative; display:grid; grid-template-columns:52px 14px 1fr; gap:12px; align-items:start; padding:10px 0; opacity:0; animation:stin .4s ease forwards; }
        .au-row::before { content:""; position:absolute; left:58px; top:0; bottom:0; width:2px; background:#EEF2F6; }
        .au-time { font-size:12px; color:var(--ink2); padding-top:3px; }
        .au-node { position:relative; z-index:1; width:12px; height:12px; border-radius:99px; margin-top:5px; box-shadow:0 0 0 4px #fff; }
        .au-top { display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:13.5px; }
        .au-top b { color:var(--ink); }
        .au-av { width:24px; height:24px; border-radius:8px; display:grid; place-items:center; font-size:10px; font-weight:700; color:#fff; background:linear-gradient(135deg,#64748B,#334155); }
        .au-ent { font-size:12px; color:var(--ink2); }
        .au-detail { margin:5px 0 0 32px; font-size:12.5px; color:#475569; line-height:1.5; background:#F8FAFC; border:1px solid #EEF2F6; border-radius:10px; padding:7px 10px; overflow-wrap:anywhere; }
        @media (max-width:640px){ .au-row { grid-template-columns:44px 12px 1fr; gap:9px; } .au-row::before { left:49px; } .au-detail { margin-left:0; } .au-search input { font-size:16px; } }
      ` }} />
    </div>
  );
}
