"use client";

import { useEffect, useState } from "react";
import { useSetupSteps } from "@/components/SetupProgress";
import { staffStyles } from "@/lib/staffTheme";
import { Icon } from "@/components/Icons";
import Link from "next/link";


/** The first ten minutes decide whether a trial converts. A new company used to
 *  land on empty tables with no idea what to do first — this is the path. */
export default function WelcomePage() {
  const steps = useSetupSteps();
  const [name, setName] = useState("");

  useEffect(() => {
    fetch("/api/auth/me").then((r) => (r.ok ? r.json() : null)).then((m) => setName(m?.fullName?.split(" ")[0] ?? "")).catch(() => {});
  }, []);

  const done = steps?.filter((s) => s.done).length ?? 0;
  const total = steps?.length ?? 5;
  const pct = Math.round((done / total) * 100);

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />
      <header className="st-head">
        <div>
          <p className="st-eyebrow">Getting started</p>
          <h1 className="st-title">{name ? `Welcome, ${name}.` : "Welcome to NyumbaPro."}</h1>
          <p className="st-sub">Five steps to your first automatic reconciliation. Ten minutes, roughly.</p>
        </div>
        <Link className="st-btn st-btn--ghost" href="/">Skip to dashboard</Link>
      </header>

      <div className="st-card" style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10 }}>
          <b style={{ fontSize: 13.5 }}>{done} of {total} done</b>
          <span className="st-muted" style={{ fontSize: 12 }}>{pct}%</span>
        </div>
        <div style={{ height: 8, borderRadius: 99, background: "#EDF1EF", overflow: "hidden" }}>
          <div style={{ width: `${pct}%`, height: "100%", borderRadius: 99, background: "linear-gradient(90deg,#12786E,#0B5C55)", transition: "width .4s ease" }} />
        </div>
      </div>

      {!steps && <p className="st-empty">Checking what you&apos;ve set up…</p>}

      <div style={{ display: "grid", gap: 12 }}>
        {steps?.map((s, i) => (
          <div key={s.key} className="st-card" style={{ display: "flex", gap: 16, alignItems: "center", opacity: s.done ? 0.72 : 1 }}>
            <span style={{
              width: 38, height: 38, borderRadius: 11, display: "grid", placeItems: "center", flex: "none",
              background: s.done ? "#E3F0EE" : "#F4F6F5", color: s.done ? "#0B5C55" : "#54655F",
              border: `1px solid ${s.done ? "#CBE2DD" : "#E0E6E3"}`,
            }}>
              {s.done ? "✓" : <Icon name={s.icon} size={18} />}
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <b style={{ fontSize: 14.5, textDecoration: s.done ? "line-through" : "none" }}>{i + 1}. {s.label}</b>
              <p className="st-muted" style={{ fontSize: 12.5, margin: "3px 0 0", lineHeight: 1.5 }}>{s.why}</p>
            </div>
            <a className={s.done ? "st-btn st-btn--ghost" : "st-btn"} href={s.href} style={{ flex: "none", textDecoration: "none" }}>
              {s.done ? "Review" : s.cta}
            </a>
          </div>
        ))}
      </div>

      <div className="st-card" style={{ marginTop: 16 }}>
        <h2 style={{ fontSize: 14.5, margin: "0 0 8px" }}>Then what?</h2>
        <p className="st-muted" style={{ fontSize: 13, margin: 0, lineHeight: 1.6 }}>
          Run your first billing cycle from <Link href="/reports" className="st-link">Reports</Link> — it raises invoices for every
          active lease. When a tenant pays your paybill, it lands matched in <Link href="/payments" className="st-link">Payments</Link>.
          Anything ambiguous waits in the unmatched queue in <Link href="/accounting" className="st-link">Accounting</Link> instead of guessing.
        </p>
      </div>
    </div>
  );
}
