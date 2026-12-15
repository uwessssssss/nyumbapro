"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { staffStyles, kes } from "@/lib/staffTheme";
import { Skeleton } from "@/components/TableKit";
import { EmptyState, CountUp } from "@/components/DataViz";
import { Icon } from "@/components/Icons";
import Link from "next/link";

type Detail = Awaited<ReturnType<typeof api.ownerDetail>>;

/**
 * The owner side of the spine — a landlord's entire portfolio in one view. Units
 * across every property, who's in each, what it earns, and the payout history.
 * From here each tenant is one click away; combined with the property hub, the
 * four core entities are now fully connected.
 */
export default function OwnerDetailPage() {
  const params = useParams();
  const id = String(params.id);
  const [d, setD] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api.ownerDetail(id).then(setD).catch((e) => setErr((e as Error).message)).finally(() => setLoading(false));
  }, [id]);

  if (loading) return <div className="st"><style dangerouslySetInnerHTML={{ __html: staffStyles }} /><div className="st-card"><Skeleton rows={8} cols="1.4fr 1fr 1fr 1fr" /></div></div>;

  if (err || !d) return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />
      <p className="st-sub"><Link href="/owners" style={{ color: "var(--teal)" }}>← Back to owners</Link></p>
      <div className="st-card"><EmptyState icon={<Icon name="user" size={20} />} title="Owner not found" hint={err ?? "It may have been removed, or you don't have access."} /></div>
    </div>
  );

  // Group units by property so the portfolio reads as buildings, not a flat list.
  const byProperty = d.units.reduce<Record<string, typeof d.units>>((acc, u) => {
    (acc[u.propertyName] ??= []).push(u);
    return acc;
  }, {});

  const statusTone = (s: string) => s === "Paid" ? "st-tag--ok" : s === "Approved" ? "st-tag--warn" : "st-tag--muted";

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />

      <nav className="st-crumbs">
        <Link href="/owners">Owners</Link>
        <span className="st-crumb-sep">/</span>
        <span className="st-crumb-here">{d.fullName}</span>
      </nav>

      <header className="st-head">
        <div>
          <p className="st-eyebrow">Owner</p>
          <h1 className="st-title">{d.fullName}</h1>
          <p className="st-sub">
            {[d.phone, d.email].filter(Boolean).join(" · ") || "No contact on file"}
            {d.kraPin && <> · KRA {d.kraPin}</>}
            {d.homeCurrency !== "KES" && <> · statements in {d.homeCurrency}</>}
          </p>
        </div>
      </header>

      <div className="st-band" style={{ marginBottom: 16 }}>
        <div className="st-fig st-fig--sky"><p className="st-fig-l">Units owned</p>
          <p className="st-fig-v"><CountUp value={d.unitCount} /></p>
          <p className="st-fig-s">{d.occupied} occupied, {d.vacant} vacant</p></div>
        <div className="st-fig st-fig--sky"><p className="st-fig-l">Occupancy</p>
          <p className="st-fig-v"><CountUp value={d.occupancyPct} format={(n) => `${Math.round(n)}%`} /></p></div>
        <div className="st-fig st-fig--violet"><p className="st-fig-l">Contracted rent</p>
          <p className="st-fig-v st-num"><CountUp value={d.contractedRentKes} format={kes} /></p>
          <p className="st-fig-s">occupied units, monthly</p></div>
        <div className="st-fig st-fig--teal"><p className="st-fig-l">Collected this month</p>
          <p className="st-fig-v st-num st-ok"><CountUp value={d.collectedThisMonthKes} format={kes} /></p>
          <p className="st-fig-s">owner&apos;s share, net of water</p></div>
      </div>

      {/* the portfolio — units grouped by property, each tenant a click away */}
      <div className="st-card" style={{ marginBottom: 16 }}>
        <div className="st-card-head"><h2>Portfolio</h2><span className="st-muted" style={{ fontSize: 11.5 }}>units by property</span></div>

        {d.units.length === 0 && (
          <EmptyState icon={<Icon name="door" size={20} />} title="No units assigned"
            hint="Assign units to this owner and their portfolio — occupancy, rent and payouts — builds from there."
            action={{ label: "Go to units", href: "/units" }} />
        )}

        {Object.entries(byProperty).map(([propName, units]) => (
          <div key={propName} style={{ marginBottom: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "6px 0 8px" }}>
              <Icon name="building" size={15} />
              <span className="st-strong" style={{ fontSize: 13 }}>{propName}</span>
              <span className="st-muted" style={{ fontSize: 11.5 }}>· {units.length} unit{units.length === 1 ? "" : "s"}</span>
            </div>
            <div className="st-thead" style={{ display: "grid", gridTemplateColumns: "1fr .6fr 1fr 1.4fr", gap: 12 }}>
              <span>Unit</span><span>Beds</span><span className="st-r">Rent</span><span>Tenant</span>
            </div>
            {units.map((u) => (
              <div key={u.id} className="st-row" style={{ display: "grid", gridTemplateColumns: "1fr .6fr 1fr 1.4fr", gap: 12, alignItems: "center" }}>
                <span>
                  <b style={{ fontSize: 13 }}>{u.unitNumber}</b>
                  <span className={`st-dot ${u.occupied ? "st-dot--ok" : "st-dot--warn"}`} />
                </span>
                <span className="st-num">{u.bedrooms}</span>
                <span className="st-r st-num">{kes(u.rentKes)}</span>
                <span>
                  {u.occupied && u.tenantId ? (
                    <Link href={`/tenants/${u.tenantId}`} className="st-cell-link">{u.tenantName}</Link>
                  ) : (
                    <span className="st-tag st-tag--warn">Vacant</span>
                  )}
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>

      {/* payout history — what this owner has been paid */}
      {d.payouts.length > 0 && (
        <div className="st-card">
          <div className="st-card-head"><h2>Payout history</h2><span className="st-muted" style={{ fontSize: 11.5 }}>most recent first</span></div>
          <div className="st-thead" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr .8fr", gap: 12 }}>
            <span>Period</span><span className="st-r">Gross</span><span className="st-r">Fee</span><span className="st-r">Net</span><span>Status</span>
          </div>
          {d.payouts.map((p) => (
            <div key={p.period} className="st-row" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr .8fr", gap: 12, alignItems: "center" }}>
              <span className="st-strong">{p.period}</span>
              <span className="st-r st-num">{kes(p.grossKes)}</span>
              <span className="st-r st-num st-muted">−{kes(p.feeKes)}</span>
              <span className="st-r st-num st-strong">{kes(p.netKes)}</span>
              <span><span className={`st-tag ${statusTone(p.status)}`}>{p.status}</span></span>
            </div>
          ))}
        </div>
      )}

      <style dangerouslySetInnerHTML={{ __html: `
        .st-crumbs { display:flex; align-items:center; gap:8px; font-size:12.5px; margin-bottom:14px; }
        .st-crumbs a { color:var(--teal); text-decoration:none; }
        .st-crumbs a:hover { text-decoration:underline; }
        .st-crumb-sep { color:#B6C0BB; }
        .st-crumb-here { color:var(--ink2); font-weight:500; }
        .st-cell-link { color:var(--ink); text-decoration:none; border-bottom:1px solid transparent; transition:border-color .15s, color .15s; }
        .st-cell-link:hover { color:var(--teal); border-bottom-color:var(--teal2); }
        .st-dot { display:inline-block; width:7px; height:7px; border-radius:99px; margin-left:8px; vertical-align:middle; }
        .st-dot--ok { background:var(--teal); }
        .st-dot--warn { background:var(--amber); }
      ` }} />
    </div>
  );
}
