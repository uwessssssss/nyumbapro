"use client";

import { useEffect, useRef, useState } from "react";
import { useDialog } from "@/components/Dialogs";
import { Skeleton, Pager } from "@/components/TableKit";
import RowMenu from "@/components/RowMenu";
import { useRole } from "@/lib/useRole";
import { api, type Tenant } from "@/lib/api";
import { staffStyles, rowDelay, kes } from "@/lib/staffTheme";
import Link from "next/link";

type Filter = "" | "owing" | "kyc" | "nolease";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "", label: "Everyone" },
  { key: "owing", label: "Owes money" },
  { key: "kyc", label: "KYC incomplete" },
  { key: "nolease", label: "No active lease" },
];
const PAGE = 25;

export default function TenantsPage() {
  const dlg = useDialog();
  const role = useRole();
  // Directors are oversight-only: they can see tenants and their statements,
  // but not create, renew or move anyone out.
  const canWrite = role === "Admin" || role === "Manager" || role === "Accountant";

  const [rows, setRows] = useState<Tenant[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const seq = useRef(0);   // drop out-of-order responses while someone types

  async function load(p = page, s = search, f = filter) {
    const mine = ++seq.current;
    setLoading(true);
    try {
      const r = await api.tenants({ search: s.trim(), filter: f, page: p, pageSize: PAGE });
      if (mine !== seq.current) return;
      setRows(r.items); setTotal(r.total); setErr(null);
    } catch (e) { if (mine === seq.current) setErr((e as Error).message); }
    if (mine === seq.current) setLoading(false);
  }

  // Search is debounced; filters and paging load at once.
  useEffect(() => {
    const t = setTimeout(() => { setPage(1); load(1, search, filter); }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, filter]);

  function goTo(p: number) { setPage(p); load(p); }

  async function addTenant() {
    const res = await dlg.form({
      title: "Add a tenant",
      body: "Just the person for now. You'll link them to a unit when you move them in.",
      fields: [
        { name: "fullName", label: "Full name", placeholder: "Mary Achieng", required: true },
        { name: "phone", label: "Phone", placeholder: "0722 000 000", required: true },
        { name: "email", label: "Email", placeholder: "optional" },
      ],
      confirmLabel: "Add tenant",
    });
    if (!res) return;
    try {
      await api.createTenant({ fullName: res.fullName, phone: res.phone, email: res.email });
      await load(1);
    } catch (e) { setErr((e as Error).message); }
  }

  async function renew(leaseId: string, name: string) {
    // One modal, two questions — the old flow asked twice and you could not
    // see the first answer while giving the second.
    const res = await dlg.form({
      title: `Renew ${name}'s lease`,
      body: "The new term starts the day the current one ends.",
      fields: [
        { name: "months", label: "Extend by", type: "number", defaultValue: "12", required: true, suffix: "months", half: true },
        { name: "rent", label: "New monthly rent", type: "number", placeholder: "Leave blank to keep the current rent", suffix: "KES", half: true },
      ],
      confirmLabel: "Renew lease",
    });
    if (!res) return;
    try {
      const r = await api.renewLease(leaseId, {
        months: Number(res.months),
        ...(res.rent ? { newRentKes: Number(res.rent) } : {}),
      }) as { message: string };
      await dlg.alert({ title: "Lease renewed", body: r.message });
      await load();
    } catch (e) { setErr((e as Error).message); }
  }

  async function moveOut(leaseId: string) {
    try {
      const p = await api.moveOutPreview(leaseId);
      // A deposit settlement deserves a real statement, not a text blob.
      const ok = await dlg.confirm({
        title: `Move out ${p.tenantName}?`,
        body: `${p.unitNumber} · this ends the lease and settles the deposit.`,
        lines: [
          { label: "Deposits held", value: kes(p.depositsHeldKes) },
          { label: "Outstanding", value: kes(p.outstandingKes), tone: p.outstandingKes > 0 ? "neg" : undefined },
          { label: "Refund to tenant", value: kes(p.refundKes), strong: true, tone: "pos" },
          ...(p.shortfallKes > 0
            ? [{ label: "Shortfall to chase", value: kes(p.shortfallKes), strong: true, tone: "neg" as const }]
            : []),
        ],
        confirmLabel: "Move out & settle",
        tone: "danger",
      });
      if (!ok) return;
      const r = await api.moveOut(leaseId) as { message: string };
      setErr(null);
      await dlg.alert({ title: "Move-out complete", body: r.message });
      await load();
    } catch (e) { setErr((e as Error).message); }
  }

  const pages = Math.max(1, Math.ceil(total / PAGE));
  const owingOnPage = rows.filter((r) => r.balanceKes > 0).length;

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />

      <header className="st-head">
        <div>
          <p className="st-eyebrow">People</p>
          <h1 className="st-title">Tenants</h1>
        </div>
        {canWrite && <button className="st-btn" onClick={addTenant}>+ Add tenant</button>}
      </header>

      {!canWrite && (
        <div className="st-readonly">
          <span className="st-readonly-dot" />
          <span><b>Oversight view</b> — you can review everything here, but changes are made by the operating team.</span>
        </div>
      )}

      <div className="tn-tools">
        <div className="tn-search">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
          </svg>
          <input value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, phone or unit" aria-label="Search tenants" />
          {search && <button onClick={() => setSearch("")} aria-label="Clear search">×</button>}
        </div>
        <div className="tn-chips" role="tablist" aria-label="Filter tenants">
          {FILTERS.map((f) => (
            <button key={f.key} role="tab" aria-selected={filter === f.key}
              className={`tn-chip ${filter === f.key ? "is-on" : ""}`} onClick={() => setFilter(f.key)}>
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {err && <div className="st-err" style={{ marginBottom: 14 }}>{err}</div>}

      <div className="st-card" style={{ padding: "6px 6px 10px" }}>
        <div className="st-thead tn-grid">
          <span>Tenant</span><span>Unit</span><span className="st-r">Balance</span><span>KYC</span><span>Pays on time</span><span />
        </div>
        {loading && rows.length === 0 && <Skeleton rows={6} cols="1.5fr .6fr .8fr .6fr 1fr .9fr" />}

        <div style={{ opacity: loading && rows.length > 0 ? 0.55 : 1, transition: "opacity .15s" }}>
          {rows.map((t, i) => (
            <div key={t.id} className="st-row tn-grid" style={rowDelay(i)}>
              <div className="tn-who">
                <span className="tn-av" aria-hidden="true">{t.fullName.split(" ").map((w) => w[0]).slice(0, 2).join("")}</span>
                <span style={{ minWidth: 0 }}>
                  <Link href={`/tenants/${t.id}`} className="tn-name">{t.fullName}</Link>
                  <span className="tn-phone">{t.phone}</span>
                </span>
              </div>
              <span>{t.unitNumber ? <b className="tn-unit">{t.unitNumber}</b> : <span className="st-muted" style={{ fontSize: 12 }}>No lease</span>}</span>
              <span className="st-r st-num tn-bal">
                {t.balanceKes > 0
                  ? <span className="st-neg"><span className="tn-m">Owes </span>{kes(t.balanceKes)}</span>
                  : t.balanceKes < 0
                    ? <span className="st-ok"><span className="tn-m">In credit </span>{kes(-t.balanceKes)}</span>
                    : <span className="st-muted">Clear</span>}
              </span>
              <span>
                {t.kycTotal === 0
                  ? <span className="st-tag st-tag--muted"><span className="tn-m">KYC: </span>None yet</span>
                  : <span className={`st-tag ${t.kycVerified === t.kycTotal ? "st-tag--ok" : "st-tag--warn"}`}><span className="tn-m">KYC </span>{t.kycVerified} of {t.kycTotal}</span>}
              </span>
              <div className="st-scorewrap">
                {t.scorePct === null ? <span className="st-muted" style={{ fontSize: 12 }}><span className="tn-m">Pays on time: </span>No history</span> : (
                  <>
                    <span className="tn-m st-muted" style={{ fontSize: 12, whiteSpace: "nowrap" }}>Pays on time</span>
                    <div className="st-scorebar"><div className={t.scorePct >= 80 ? "hi" : t.scorePct >= 50 ? "mid" : "lo"} style={{ width: `${t.scorePct}%` }} /></div>
                    <span className="st-num" style={{ fontSize: 12 }}>{t.scorePct}%</span>
                  </>
                )}
              </div>
              <span className="st-r tn-act">
                <Link href={`/tenants/${t.id}`} className="st-btn st-btn--soft tn-open">Open</Link>
                <RowMenu actions={[
                  { label: "Download statement", href: `/api/export/statement/${t.id}` },
                  { label: "Documents & KYC", href: `/tenants/${t.id}#documents` },
                  { label: "Renew lease", onClick: () => renew(t.leaseId!, t.fullName), hidden: !canWrite || !t.leaseId },
                  { label: "Move out & settle deposit", onClick: () => moveOut(t.leaseId!), tone: "danger", hidden: !canWrite || !t.leaseId },
                ]} />
              </span>
            </div>
          ))}
        </div>

        <Pager page={page} pages={pages} total={total} size={PAGE} setPage={goTo} label="tenants" />

        {!loading && rows.length === 0 && (
          <div className="st-empty">
            {search || filter
              ? <>Nobody matches that. <button className="tn-link" onClick={() => { setSearch(""); setFilter(""); }}>Clear filters</button></>
              : canWrite ? <>No tenants yet. <button className="tn-link" onClick={addTenant}>Add your first</button></> : "No tenants yet."}
          </div>
        )}
      </div>
      {filter === "owing" && rows.length > 0 && (
        <p className="tn-foot">Sorted by who owes most. {owingOnPage} on this page — balances match each tenant's statement.</p>
      )}

      <style dangerouslySetInnerHTML={{ __html: `
        .tn-grid { grid-template-columns: 1.6fr .55fr .85fr .6fr 1fr .8fr; }
        .tn-tools { display:flex; gap:12px; align-items:center; flex-wrap:wrap; margin:0 0 14px; }
        .tn-search { flex:1 1 280px; display:flex; align-items:center; gap:8px; background:#fff; border:1px solid var(--line);
          border-radius:12px; padding:0 12px; color:var(--ink2); transition:border-color .15s, box-shadow .15s; }
        .tn-search:focus-within { border-color:var(--teal2); box-shadow:0 0 0 3px rgba(18,120,110,.14); }
        .tn-search input { flex:1; border:none; outline:none; background:none; font:inherit; font-size:14px; padding:11px 0; color:var(--ink); min-width:0; }
        .tn-search button { background:none; border:none; font-size:18px; line-height:1; color:var(--ink2); cursor:pointer; padding:2px 4px; }
        .tn-chips { display:flex; gap:6px; flex-wrap:wrap; }
        .tn-chip { font:600 12.5px 'Inter',system-ui,sans-serif; padding:8px 13px; border-radius:999px; cursor:pointer;
          border:1px solid var(--line); background:#fff; color:var(--ink2); transition:all .15s; }
        .tn-chip:hover { border-color:#9FC7C1; color:var(--ink); }
        .tn-chip.is-on { background:var(--teal); border-color:var(--teal); color:#fff; box-shadow:0 2px 8px rgba(11,92,85,.25); }
        .tn-who { display:flex; align-items:center; gap:11px; min-width:0; }
        .tn-av { width:34px; height:34px; border-radius:99px; flex:none; display:grid; place-items:center; font-size:12px; font-weight:700;
          color:var(--teal); background:var(--teal3); }
        .tn-name { display:block; color:var(--ink); font-weight:600; text-decoration:none; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        .tn-name:hover { color:var(--teal2); text-decoration:underline; text-underline-offset:3px; }
        .tn-phone { display:block; font-size:12px; color:var(--ink2); font-variant-numeric:tabular-nums; }
        .tn-unit { font-weight:600; color:var(--ink); }
        .tn-bal { font-weight:600; }
        .tn-m { display:none; font-weight:500; }
        .tn-act { display:inline-flex; gap:6px; justify-content:flex-end; align-items:center; }
        .tn-open { text-decoration:none; padding:8px 14px; }
        .tn-link { background:none; border:none; color:var(--teal2); font:inherit; font-weight:600; cursor:pointer; text-decoration:underline; padding:0; }
        .tn-foot { font-size:12px; color:var(--ink2); margin:10px 4px 0; }
        .st-scorewrap { display:flex; align-items:center; gap:10px; }
        .st-scorebar { flex:1; max-width:110px; height:6px; border-radius:99px; background:var(--paper); overflow:hidden; }
        .st-scorebar div { height:100%; border-radius:99px; transition:width .8s cubic-bezier(.2,.7,.2,1); }
        .st-scorebar .hi { background:linear-gradient(90deg,var(--teal2),#2FA394); }
        .st-scorebar .mid { background:linear-gradient(90deg,#C9902E,#DDA43F); }
        .st-scorebar .lo { background:linear-gradient(90deg,#B0483C,#C25A4D); }
        @media (max-width:820px) {
          .tn-m { display:inline; }
          .tn-chips { overflow-x:auto; flex-wrap:nowrap; width:100%; padding-bottom:2px; }
          .tn-chip { white-space:nowrap; }
          .tn-search input { font-size:16px; }
        }
      ` }} />
    </div>
  );
}
