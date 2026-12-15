"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, type Ops, type StaffFixItem, type NoticeItem } from "@/lib/api";
import { staffStyles, rowDelay, kes } from "@/lib/staffTheme";
import { Kpi, KpiRow } from "@/components/Kpi";
import { useDialog } from "@/components/Dialogs";
import Link from "next/link";

/**
 * The staff command center — a Manager/Admin's operational home. The signature
 * is the unit board: every unit as a live tile (occupied / vacant / lease
 * ending), because a manager thinks in doors, not tables. Beside it, the
 * "needs attention" rail turns data into a morning worklist.
 */
export default function OpsDashboard() {
  const router = useRouter();
  const [ops, setOps] = useState<Ops | null>(null);
  const [fixes, setFixes] = useState<StaffFixItem[]>([]);
  const [vendors, setVendors] = useState<{ id: string; name: string; trades: string }[]>([]);
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [noticeForm, setNoticeForm] = useState({ title: "", body: "" });
  const [posting, setPosting] = useState(false);
  const { toast, flash } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [propFilter, setPropFilter] = useState<string>("all");
  const [err, setErr] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [cashTrend, setCashTrend] = useState<number[]>([]);
  const [who, setWho] = useState<string>("");
  const [status, setStatus] = useState<"all" | "vacant" | "ending">("all");
  const dlg = useDialog();

  useEffect(() => {
    fetch("/api/auth/me").then((r) => r.ok ? r.json() : null).then((me) => {
      if (me?.role === "Tenant") { router.replace("/portal"); return; }
      if (me?.role === "Owner") { router.replace("/owner"); return; }
      if (me?.role === "Director") { router.replace("/director"); return; }
      if (me?.role === "SuperAdmin") { router.replace("/platform"); return; }
      if (me?.role === "Broker") { router.replace("/broker"); return; }
      setWho((me?.fullName ?? "").split(" ")[0]);
      loadAll();
    }).catch(() => loadAll());
    function loadAll() {
      api.revenueTrend().then((d) => setCashTrend(d.months.map((m) => m.collectedKes))).catch(() => {});
      Promise.all([api.ops(), api.fixes(), api.vendors(), api.notices()])
        .then(([d, f, v, n]) => { setOps(d); setFixes(f.items); setVendors(v.items); setNotices(n.items); requestAnimationFrame(() => setReady(true)); })
        .catch((e) => setErr(e.message));
    }
    // Run once. Depending on `router` re-ran every load whenever the router
    // object's identity changed — a request storm waiting to happen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function reload() {
    const [d, f] = await Promise.all([api.ops(), api.fixes()]);
    setOps(d); setFixes(f.items);
  }
  async function assign(id: string, vendorName: string) {
    if (!vendorName) return;
    setBusyId(id);
    try { const r = await api.fixAssign(id, vendorName); flash(r.message); await reload(); }
    catch (e) { flash((e as Error).message); } finally { setBusyId(null); }
  }
  async function postNotice() {
    if (!noticeForm.title.trim()) return;
    setPosting(true);
    try {
      const r = await api.noticeCreate(noticeForm);
      flash(r.message); setNoticeForm({ title: "", body: "" });
      setNotices((await api.notices()).items);
    } catch (e) { flash((e as Error).message); } finally { setPosting(false); }
  }
  async function removeNotice(id: string, title: string) {
    const ok = await dlg.confirm({ title: `Take down "${title}"?`, body: "Residents will stop seeing it in their portal.", confirmLabel: "Take down", tone: "danger" });
    if (!ok) return;
    try { await api.noticeDelete(id); setNotices((await api.notices()).items); flash("Notice removed."); }
    catch (e) { flash((e as Error).message); }
  }
  async function done(id: string) {
    setBusyId(id);
    try { await api.fixDone(id); flash("Job closed."); await reload(); }
    catch (e) { flash((e as Error).message); } finally { setBusyId(null); }
  }

  if (err) return <div className="st"><style dangerouslySetInnerHTML={{ __html: staffStyles }} /><div className="st-err">Couldn’t load operations: {err}. Is the backend running?</div></div>;
  if (!ops) return <div className="st"><style dangerouslySetInnerHTML={{ __html: staffStyles }} /><p className="st-muted" style={{ padding: 20 }}>Loading operations…</p></div>;

  const k = ops.kpis;
  const soon = (iso: string | null) => iso !== null && new Date(iso).getTime() - Date.now() < 90 * 864e5;
  const propNames = Array.from(new Set(ops.board.map((u) => u.property)));
  const inProp = propFilter === "all" ? ops.board : ops.board.filter((u) => u.property === propFilter);
  // What needs a decision first: empty doors, then leases about to end, then the rest.
  const rank = (u: typeof ops.board[number]) => !u.occupied ? 0 : soon(u.leaseEnds) ? 1 : 2;
  const shownBoard = inProp
    .filter((u) => status === "all" || (status === "vacant" ? !u.occupied : u.occupied && soon(u.leaseEnds)))
    .slice().sort((a, b) => rank(a) - rank(b) || a.unitNumber.localeCompare(b.unitNumber, undefined, { numeric: true }));
  const unitToProp = new Map(ops.board.map((u) => [u.unitNumber, u.property]));
  const shownFixes = propFilter === "all" ? fixes : fixes.filter((f) => unitToProp.get(f.unitNumber) === propFilter);
  const openFixes = shownFixes.filter((f) => f.status !== "Done").length;

  // The KPIs follow the property filter — they used to stay company-wide while
  // the board below showed one building, so the numbers and the tiles disagreed.
  const filtered = propFilter !== "all";
  const units = filtered ? inProp.length : k.units;
  const occupied = filtered ? inProp.filter((u) => u.occupied).length : k.occupied;
  const occPct = filtered ? (units ? (occupied / units) * 100 : 0) : k.occupancyPct;
  const vacancyLoss = filtered ? inProp.filter((u) => !u.occupied).reduce((s, u) => s + u.rentKes, 0) : k.vacancyLossKes;
  const vacantCount = inProp.filter((u) => !u.occupied).length;
  const endingCount = inProp.filter((u) => u.occupied && soon(u.leaseEnds)).length;
  const hr = new Date().getHours();
  const greet = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />

      <header className="st-head">
        <div>
          <p className="st-eyebrow">Operations{filtered ? ` · ${propFilter}` : ""}</p>
          <h1 className="st-title">{greet}{who ? `, ${who}` : ""}. Here’s the estate.</h1>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Link href="/collect" className="st-btn st-btn--soft" style={{ textDecoration: "none" }}>Cash desk</Link>
          <Link href="/properties" className="st-btn" style={{ textDecoration: "none" }}>+ Property</Link>
        </div>
      </header>

      {/* First run: a wall of zeros helps nobody. Point them at the wizard. */}
      {k.properties === 0 && (
        <div className="st-firstrun">
          <div>
            <p className="st-firstrun-t">Let&rsquo;s get your estate set up</p>
            <p className="st-firstrun-s">Add your first property and its units, then bring tenants on. The guided setup walks you through it in a few minutes.</p>
          </div>
          <Link href="/welcome"><button className="st-btn">Start setup →</button></Link>
        </div>
      )}

      <KpiRow>
        <Kpi tone="sky" icon="building" label="Occupancy" value={occPct} format="pct" ready={ready}
          sub={`${occupied} of ${units} units let${filtered ? "" : ` · ${k.properties} propert${k.properties === 1 ? "y" : "ies"}`}`}
          bar={units ? occupied / units : 0} barLabel={`${Math.round(occPct)}% occupied`} />
        <Kpi tone="teal" icon="trending" label={filtered ? "Collected · all" : "Collected"} value={k.collectedThisMonthKes} ready={ready}
          sub={cashTrend.length > 1 ? `this month · trend over ${cashTrend.length} months` : "this month so far"} spark={cashTrend}
          action={{ label: "Books", href: "/accounting" }} />
        <Kpi tone="rose" icon="door" label="Vacancy loss" value={vacancyLoss} ready={ready}
          sub={vacantCount === 0 ? "Every door is let" : `${vacantCount} vacant · per month`}
          action={vacantCount > 0 ? { label: "Show", onClick: () => setStatus("vacant") } : undefined} />
        <Kpi tone="amber" icon="target" label="Needs attention" value={ops.attention.length + openFixes} format="count" ready={ready}
          sub={`${openFixes} open repair${openFixes === 1 ? "" : "s"} · ${endingCount} lease${endingCount === 1 ? "" : "s"} ending`}
          action={endingCount > 0 ? { label: "Leases", onClick: () => setStatus("ending") } : undefined} />
      </KpiRow>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 300px", gap: 18, alignItems: "start" }} className="st-ops-grid">
        {/* ── left column: unit board + maintenance ── */}
        <div>
        <section className={`st-card st-in-block ${ready ? "is-in" : ""}`}>
          <div className="st-card-head">
            <h2>Unit board</h2>
            <div className="st-stat" role="tablist" aria-label="Filter units">
              {([["all", `All ${inProp.length}`], ["vacant", `Vacant ${vacantCount}`], ["ending", `Ending ${endingCount}`]] as const).map(([key, label]) => (
                <button key={key} role="tab" aria-selected={status === key} className={`st-stat-b is-${key} ${status === key ? "is-on" : ""}`} onClick={() => setStatus(key)}>{label}</button>
              ))}
            </div>
          </div>
          {propNames.length > 1 && (
            <div className="st-propsel">
              <button className={`st-pchip ${propFilter === "all" ? "is-on" : ""}`} onClick={() => setPropFilter("all")}>All properties</button>
              {propNames.map((n) => (
                <button key={n} className={`st-pchip ${propFilter === n ? "is-on" : ""}`} onClick={() => setPropFilter(n)}>{n}</button>
              ))}
            </div>
          )}
          {shownBoard.length === 0 && <p className="st-empty">{status === "vacant" ? "No vacant units — every door is let." : status === "ending" ? "No leases ending in the next 90 days." : "No units yet."}</p>}
          <div className="st-board">
            {shownBoard.map((u, i) => (
              <div key={u.id} className={`st-tile ${!u.occupied ? "is-vac" : soon(u.leaseEnds) ? "is-end" : "is-occ"}`} style={rowDelay(i)}>
                <div className="st-tile-top">
                  <span className="st-tile-no">{u.unitNumber}</span>
                  {!u.occupied && <span className="st-tag st-tag--neg">Vacant</span>}
                  {u.occupied && soon(u.leaseEnds) && <span className="st-tag st-tag--warn">Lease ending</span>}
                  {u.occupied && !soon(u.leaseEnds) && <span className="st-tag st-tag--ok">Let</span>}
                </div>
                <span className="st-tile-prop">{u.property}{u.block ? ` · ${u.block}` : ""}</span>
                <span className="st-tile-who">{u.occupied ? u.tenantName : `${u.bedrooms}-bed available`}</span>
                <div className="st-tile-foot">
                  <span className="st-num st-strong">{kes(u.rentKes)}</span>
                  <span className="st-muted" style={{ fontSize: 11 }}>{u.ownerName ? `owner: ${u.ownerName.split(" ").slice(-1)}` : "company-owned"}</span>
                </div>
              </div>
            ))}
          </div>
        </section>

          <section className={`st-card st-in-block ${ready ? "is-in" : ""}`} style={{ marginTop: 18, transitionDelay: "60ms" }}>
            <div className="st-card-head">
              <h2>Maintenance</h2>
              {openFixes > 0
                ? <span className="st-tag st-tag--warn">{openFixes} open</span>
                : <span className="st-muted" style={{ fontSize: 12 }}>all clear</span>}
            </div>
            {shownFixes.length === 0 && <p className="st-empty">No reports. Tenants can raise issues from their portal.</p>}
            {shownFixes.map((f, i) => (
              <div key={f.id} className="st-fixrow" style={rowDelay(i)}>
                <div className="st-fixmain">
                  <span className="st-strong">{f.unitNumber} · {f.title}</span>
                  <span className="st-muted" style={{ fontSize: 11.5 }}>
                    {f.category} · {f.tenantName}{f.vendorName ? ` · assigned to ${f.vendorName}` : ""}
                  </span>
                </div>
                {f.status === "Open" && (
                  <select className="st-in st-fixsel" defaultValue="" disabled={busyId === f.id}
                    onChange={(e) => assign(f.id, e.target.value)}>
                    <option value="" disabled>Assign vendor…</option>
                    {vendors.map((v) => <option key={v.id} value={v.name}>{v.name} ({v.trades.split(",")[0]})</option>)}
                  </select>
                )}
                {f.status === "InProgress" && (
                  <button className="st-btn st-btn--soft" onClick={() => done(f.id)} disabled={busyId === f.id}>Mark done</button>
                )}
                {f.status === "Done" && <span className="st-tag st-tag--ok">Done</span>}
              </div>
            ))}
          </section>
        </div>

        {/* needs-attention rail */}
        <aside className={`st-card st-in-block ${ready ? "is-in" : ""}`} style={{ transitionDelay: "90ms" }}>
          <div className="st-card-head">
            <h2>Needs attention</h2>
            {ops.attention.length > 0 && <span className="st-tag st-tag--warn">{ops.attention.length}</span>}
          </div>
          {ops.attention.length === 0 && <p className="st-empty">All quiet. Nothing needs you right now.</p>}
          {ops.attention.map((a, i) => (
            <a key={i} href={a.href} className="st-att" style={rowDelay(i)}>
              <span className={`st-att-dot ${a.kind}`} />
              <span className="st-att-text">{a.text}</span>
              <span className="st-att-go">→</span>
            </a>
          ))}

          <div className="st-nsep" />
          <div className="st-card-head" style={{ marginTop: 4 }}>
            <h2>Noticeboard</h2>
            <span className="st-muted" style={{ fontSize: 11.5 }}>residents see these</span>
          </div>
          <input className="st-in" placeholder="Title — e.g. Water off Saturday" value={noticeForm.title}
            onChange={(e) => setNoticeForm({ ...noticeForm, title: e.target.value })} />
          <div style={{ height: 8 }} />
          <textarea className="st-in st-nta" placeholder="Details residents should know…" rows={2} value={noticeForm.body}
            onChange={(e) => setNoticeForm({ ...noticeForm, body: e.target.value })} />
          <button className="st-btn" style={{ width: "100%", marginTop: 10 }} onClick={postNotice} disabled={posting || !noticeForm.title.trim()}>
            {posting ? "Posting…" : "Post to residents"}
          </button>
          {notices.map((n) => (
            <div key={n.id} className="st-nrow">
              <div style={{ flex: 1 }}>
                <span className="st-strong" style={{ fontSize: 12.5 }}>{n.title}</span>
                <div className="st-muted" style={{ fontSize: 11 }}>{n.postedBy}</div>
              </div>
              <button className="st-nx" onClick={() => removeNotice(n.id, n.title)} aria-label="Remove notice">×</button>
            </div>
          ))}
        </aside>
      </div>

      {toast && <div className="st-toast">{toast}</div>}
      <style dangerouslySetInnerHTML={{ __html: `
        .st-firstrun { display:flex; justify-content:space-between; align-items:center; gap:18px; flex-wrap:wrap;
          margin-bottom:16px; padding:18px 20px; border-radius:16px;
          background:linear-gradient(135deg,#F0FDFA,#ECFEFF); border:1px solid #C3EAE3; }
        .st-firstrun-t { font-size:15px; font-weight:700; color:var(--teal, #0B5C55); margin:0 0 4px; }
        .st-firstrun-s { font-size:12.5px; color:var(--ink2); margin:0; line-height:1.55; max-width:56ch; }
        .st-board { display:grid; grid-template-columns:repeat(auto-fill,minmax(210px,1fr)); gap:12px; }
        .st-tile { --edge:#14B8A6; position:relative; overflow:hidden; border:1px solid var(--line); border-radius:14px; padding:14px 15px 13px 17px; display:flex; flex-direction:column; gap:5px; opacity:0; animation:stin .4s ease forwards; transition:transform .15s, box-shadow .2s, border-color .2s; background:var(--card); }
        .st-tile::before { content:""; position:absolute; inset:0 auto 0 0; width:4px; background:var(--edge); }
        .st-tile:hover { transform:translateY(-2px); box-shadow:0 14px 28px -18px rgba(15,23,42,.35); }
        .st-tile.is-vac { --edge:#F43F5E; background:linear-gradient(150deg,#FFF5F6,#FFF1F2); border-color:#FBD5DB; }
        .st-tile.is-end { --edge:#F59E0B; background:linear-gradient(150deg,#FFFDF5,#FFFBEB); border-color:#FDE7B0; }
        .st-stat { display:inline-flex; gap:3px; padding:3px; background:#EEF2F6; border-radius:11px; }
        .st-stat-b { border:none; background:none; padding:6px 11px; border-radius:8px; font:600 12px 'Inter',sans-serif; color:var(--ink2); cursor:pointer; white-space:nowrap; transition:all .15s; }
        .st-stat-b:hover { color:var(--ink); }
        .st-stat-b.is-on { background:#fff; color:var(--ink); box-shadow:0 1px 2px rgba(15,23,42,.08), 0 3px 8px -3px rgba(15,23,42,.12); }
        .st-stat-b.is-vacant.is-on { color:#BE123C; } .st-stat-b.is-ending.is-on { color:#B45309; }
        .st-tile-top { display:flex; justify-content:space-between; align-items:center; }
        .st-tile-no { font-family:'Space Grotesk',sans-serif; font-size:17px; font-weight:600; letter-spacing:-.01em; }
        .st-tile-prop { font-size:11px; color:var(--ink2); }
        .st-tile-who { font-size:13px; margin-top:2px; }
        .st-tile-foot { display:flex; justify-content:space-between; align-items:baseline; margin-top:8px; padding-top:9px; border-top:1px solid var(--paper); }
        .st-att { display:flex; align-items:center; gap:10px; padding:11px 8px; border-radius:11px; text-decoration:none; color:var(--ink); font-size:12.5px; line-height:1.4; opacity:0; animation:stin .4s ease forwards; transition:background .15s; }
        .st-att:hover { background:var(--paper); }
        .st-att-dot { width:8px; height:8px; border-radius:50%; flex:none; }
        .st-att-dot.vacancy { background:#F43F5E; } .st-att-dot.money { background:#F59E0B; } .st-att-dot.lease { background:#14B8A6; } .st-att-dot.fix { background:#8B5CF6; } .st-att-dot.renewal { background:#F97316; } .st-att-dot.message { background:#0EA5E9; }
        .st-fixrow { display:flex; align-items:center; gap:14px; padding:12px 8px; border-radius:11px; opacity:0; animation:stin .4s ease forwards; transition:background .15s; }
        .st-fixrow:hover { background:var(--paper); }
        .st-fixmain { flex:1; display:flex; flex-direction:column; gap:2px; font-size:13.5px; }
        .st-fixsel { width:200px; padding:8px 10px; font-size:12.5px; }
        .st-propsel { display:flex; gap:8px; flex-wrap:wrap; margin:-4px 0 14px; }
        .st-pchip { background:var(--paper); border:1px solid var(--line); border-radius:99px; padding:6px 13px; font-size:12px; font-weight:600; font-family:'Inter',sans-serif; color:var(--ink2); cursor:pointer; transition:all .15s; }
        .st-pchip:hover { border-color:var(--teal2); color:var(--teal); }
        .st-pchip.is-on { background:linear-gradient(180deg,#14B8A6,var(--teal)); border-color:var(--teal); color:#fff; }
        .st-nsep { height:1px; background:var(--line); margin:16px 0 10px; }
        .st-nta { resize:vertical; font-family:'Inter',sans-serif; }
        .st-nrow { display:flex; align-items:center; gap:8px; padding:9px 4px; border-bottom:1px solid var(--paper); }
        .st-nx { background:none; border:none; color:var(--ink2); font-size:16px; cursor:pointer; padding:2px 7px; border-radius:6px; }
        .st-nx:hover { background:var(--negbg); color:var(--neg); }
        .st-att-text { flex:1; }
        .st-att-go { color:var(--ink2); }
        @media (max-width:900px){ .st-ops-grid{grid-template-columns:1fr !important} }
      ` }} />
    </div>
  );
}
