"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { staffStyles, kes } from "@/lib/staffTheme";
import { Skeleton } from "@/components/TableKit";
import { EmptyState, CountUp } from "@/components/DataViz";
import { Icon } from "@/components/Icons";
import Link from "next/link";

type Detail = Awaited<ReturnType<typeof api.propertyDetail>>;

/**
 * The hub of the spine. A property contains units; each unit has a tenant and an
 * owner. From here you can reach every related entity in one click — this is
 * what ties tenants, units, properties and owners into one system instead of
 * four separate lists.
 */
export default function PropertyDetailPage() {
  const params = useParams();
  const id = String(params.id);
  const [d, setD] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const [owners, setOwners] = useState<{ id: string; fullName: string }[] | null>(null);
  const [ownerMsg, setOwnerMsg] = useState<string | null>(null);

  const load = () => api.propertyDetail(id).then(setD).catch((e) => setErr((e as Error).message)).finally(() => setLoading(false));
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [id]);
  // Owner list for the picker. Finance-only roles get a 403 here — they just see names.
  useEffect(() => { api.ownersList().then((r) => setOwners(r.items)).catch(() => setOwners(null)); }, []);

  async function changeOwner(unitId: string, ownerId: string) {
    try {
      const r = await api.setUnitOwner(unitId, ownerId || null) as { message: string };
      setOwnerMsg(r.message); load();
    } catch (e) { setOwnerMsg((e as Error).message); }
  }

  if (loading) return <div className="st"><style dangerouslySetInnerHTML={{ __html: staffStyles }} /><div className="st-card"><Skeleton rows={8} cols="1.4fr 1fr 1fr 1fr" /></div></div>;

  if (err || !d) return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />
      <p className="st-sub"><Link href="/properties" style={{ color: "var(--teal)" }}>← Back to properties</Link></p>
      <div className="st-card"><EmptyState icon={<Icon name="building" size={20} />} title="Property not found" hint={err ?? "It may have been removed, or you don't have access to it."} /></div>
    </div>
  );

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />

      {/* breadcrumb — the spine made visible */}
      <nav className="st-crumbs">
        <Link href="/properties">Properties</Link>
        <span className="st-crumb-sep">/</span>
        <span className="st-crumb-here">{d.name}</span>
      </nav>

      <header className="st-head">
        <div>
          <p className="st-eyebrow">Property</p>
          <h1 className="st-title">{d.name}</h1>
          <p className="st-sub">
            {d.address || "No address on file"}
            {d.managerName && <> · managed by {d.managerName}</>}
          </p>
        </div>
      </header>

      {/* the numbers that matter for this one building */}
      <div className="st-band" style={{ marginBottom: 16 }}>
        <div className="st-fig st-fig--sky"><p className="st-fig-l">Occupancy</p>
          <p className="st-fig-v"><CountUp value={d.occupancyPct} format={(n) => `${Math.round(n)}%`} /></p>
          <p className="st-fig-s">{d.occupied} of {d.unitCount} units</p></div>
        <div className={`st-fig ${d.vacant > 0 ? "st-fig--amber" : "st-fig--teal"}`}><p className="st-fig-l">Vacant</p>
          <p className="st-fig-v"><CountUp value={d.vacant} /></p>
          <p className="st-fig-s">available to let</p></div>
        <div className="st-fig st-fig--teal"><p className="st-fig-l">Contracted rent</p>
          <p className="st-fig-v st-num"><CountUp value={d.contractedRentKes} format={kes} /></p>
          <p className="st-fig-s">occupied units, monthly</p></div>
        <div className="st-fig st-fig--violet"><p className="st-fig-l">Full potential</p>
          <p className="st-fig-v st-num"><CountUp value={d.potentialRentKes} format={kes} /></p>
          <p className="st-fig-s">if every unit let</p></div>
      </div>

      {/* owners of this property — each links to the owner portal view */}
      {d.owners.length > 0 && (
        <div className="st-card" style={{ marginBottom: 16 }}>
          <div className="st-card-head"><h2>Owners</h2><span className="st-muted" style={{ fontSize: 11.5 }}>landlords with units here</span></div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", paddingTop: 4 }}>
            {d.owners.map((o) => (
              <Link key={o.id} className="st-chip-link" href={`/owners/${o.id}`}>
                <Icon name="user" size={14} />
                <span>{o.fullName}</span>
                <span className="st-chip-count">{o.units} unit{o.units === 1 ? "" : "s"}</span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* the units — the heart of the hub, each a doorway to its tenant + owner */}
      <div className="st-card">
        <div className="st-card-head">
          <h2>Units</h2>
          <Link href="/units" className="st-muted" style={{ fontSize: 12, color: "var(--teal)" }}>Manage units & move-ins →</Link>
        </div>

        {d.units.length === 0 && (
          <EmptyState icon={<Icon name="door" size={20} />} title="No units yet"
            hint="Add units to this property to start tracking occupancy, rent and tenants."
            action={{ label: "Add units", href: "/units" }} />
        )}

        {d.units.length > 0 && (
          <>
            <div className="st-thead" style={{ display: "grid", gridTemplateColumns: "1fr .7fr 1fr 1.3fr 1.2fr", gap: 12 }}>
              <span>Unit</span><span>Beds</span><span className="st-r">Rent</span><span>Tenant</span><span>Owner</span>
            </div>
            {d.units.map((u) => (
              <div key={u.id} className="st-row" style={{ display: "grid", gridTemplateColumns: "1fr .7fr 1fr 1.3fr 1.2fr", gap: 12, alignItems: "center" }}>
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
                <span style={{ fontSize: 12.5 }}>
                  {owners ? (
                    // Who owns the unit drives the owner portal, payouts and MRI.
                    <select className="st-in" style={{ padding: "4px 8px", fontSize: 12.5, maxWidth: 190 }}
                      aria-label={`Owner of ${u.unitNumber}`} value={u.ownerId ?? ""}
                      onChange={(e) => changeOwner(u.id, e.target.value)}>
                      <option value="">Company-owned</option>
                      {owners.map((o) => <option key={o.id} value={o.id}>{o.fullName}</option>)}
                    </select>
                  ) : u.ownerId ? (
                    <Link href={`/owners/${u.ownerId}`} className="st-cell-link">{u.ownerName}</Link>
                  ) : (
                    <span className="st-muted">Company-owned</span>
                  )}
                </span>
              </div>
            ))}
            {ownerMsg && <div className="st-muted" role="status" style={{ fontSize: 12.5, padding: "10px 4px 0" }}>{ownerMsg}</div>}
          </>
        )}
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        .st-crumbs { display:flex; align-items:center; gap:8px; font-size:12.5px; margin-bottom:14px; }
        .st-crumbs a { color:var(--teal); text-decoration:none; }
        .st-crumbs a:hover { text-decoration:underline; }
        .st-crumb-sep { color:var(--ink3, #B6C0BB); }
        .st-crumb-here { color:var(--ink2); font-weight:500; }
        .st-cell-link { color:var(--ink); text-decoration:none; border-bottom:1px solid transparent; transition:border-color .15s, color .15s; }
        .st-cell-link:hover { color:var(--teal); border-bottom-color:var(--teal2); }
        .st-chip-link { display:inline-flex; align-items:center; gap:7px; padding:7px 12px; border:1px solid var(--line); border-radius:99px;
          text-decoration:none; color:var(--ink); font-size:12.5px; transition:border-color .15s, background .15s; }
        .st-chip-link:hover { border-color:var(--teal2); background:var(--teal3); }
        .st-chip-count { color:var(--ink2); font-size:11px; }
        .st-dot { display:inline-block; width:7px; height:7px; border-radius:99px; margin-left:8px; vertical-align:middle; }
        .st-dot--ok { background:var(--teal); }
        .st-dot--warn { background:var(--amber); }
      ` }} />
    </div>
  );
}
