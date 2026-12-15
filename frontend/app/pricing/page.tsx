"use client";

import { useState } from "react";
import { marketingStyles } from "@/lib/marketingTheme";
import { usePlans, PLAN_BLURB, PLAN_FEATURES, PLAN_EXTRAS } from "@/lib/plans";
import Link from "next/link";


const FAQ = [
  { q: "What happens after the 14 days?", a: "Nothing disappears. Your trial ends, we ask for a payment method, and your data stays exactly where it is. We don't hold your rent roll hostage." },
  { q: "What if I outgrow my plan?", a: "Move up whenever. If you try to add a unit past your limit, the app tells you which plan covers it rather than silently failing. Downgrades are refused if you'd strand units — no surprise data loss." },
  { q: "My tenants pay cash and Till, not Paybill. Does it still work?", a: "Yes — that's the normal case here. The tenant portal shows your Till, Paybill and cash-office details. After paying, the tenant enters the M-Pesa code; your accountant checks it against the statement and confirms. Cash you receive at the office is recorded in seconds with a receipt number. A code that's already on the books is refused, so nothing gets counted twice." },
  { q: "Will my accountant or auditor be happy with it?", a: "That's the point of it. Every bill and payment posts a balanced double-entry journal. You get a trial balance at any date, month-end close that locks the period, and reversals that keep the original on the record instead of editing history. Every change is audit-logged with who, when and why." },
  { q: "Do you take a cut of rent?", a: "No. You pay a flat monthly fee for the software; rent moves between your tenant and your paybill. We never sit in the money path." },
  { q: "Is my data safe under the Data Protection Act?", a: "Each company's data is isolated at the query level — one company can never read another's rows. Tenant consent is captured on record, and every action is audit-logged with an actor and a reason." },
  { q: "Can I import what I already have?", a: "Yes. Properties, units and water readings all import from CSV — export from Excel and drop the file in. Bad rows are skipped with a reason rather than failing the whole batch." },
  { q: "Does it work for a Uganda portfolio?", a: "Today the tax and payment rails are Kenya-first — M-Pesa, eTIMS, MRI. Uganda support is on the roadmap; talk to us if that's your portfolio." },
];

export default function PricingPage() {
  const plans = usePlans();
  const [open, setOpen] = useState<number | null>(0);
  const kes = (n: number) => n.toLocaleString("en-KE");

  return (
    <div className="mk">
      <style dangerouslySetInnerHTML={{ __html: marketingStyles }} />

      <nav className="mk-nav">
        <Link href="/" className="mk-brand">NyumbaPro</Link>
        <div className="mk-links">
          <Link href="/#kenya">Built for Kenya</Link>
          <Link href="/#roles">Roles</Link>
          <Link href="/pricing">Pricing</Link>
          <Link href="/login" className="mk-ghost">Sign in</Link>
          <Link href="/signup" className="mk-cta">Start free</Link>
        </div>
      </nav>

      <header className="mk-hero" style={{ paddingBottom: 20 }}>
        <span className="mk-pill">14 days free · no card</span>
        <h1 className="mk-h1" style={{ maxWidth: "18ch" }}>Priced per portfolio.</h1>
        <p className="mk-lead">
          One flat fee in shillings, and no cut of rent. Every plan includes the full books, every way
          tenants pay, KRA filing and all seven roles — the difference is how many units you carry.
        </p>
      </header>

      <section className="mk-sec" style={{ paddingTop: 10 }}>
        <div className="mk-plans">
          {plans.map((p, i) => (
            <div key={p.code} className={`mk-plan ${i === 1 ? "is-pop" : ""}`}>
              {i === 1 && <span className="mk-plan-tag">Most chosen</span>}
              <h3>{p.name}</h3>
              <p style={{ fontSize: 13, color: "var(--ink2)", margin: "0 0 4px" }}>{PLAN_BLURB[i] ?? ""}</p>
              <p className="mk-price">KES {kes(p.priceKes)}<small> /month</small></p>
              <p style={{ fontSize: 13, color: "var(--ink3)", margin: 0 }}>
                {p.unitLimit == null ? "Unlimited units" : `Up to ${p.unitLimit} units`}
              </p>
              <ul>
                {PLAN_FEATURES.map((f) => <li key={f}>{f}</li>)}
                {(PLAN_EXTRAS[i] ?? []).map((f) => <li key={f}>{f}</li>)}
              </ul>
              <Link href="/signup" className={i === 1 ? "mk-cta" : "mk-ghost"} style={{ padding: "11px 18px" }}>Start free</Link>
            </div>
          ))}
        </div>
        <p className="mk-note" style={{ marginTop: 22 }}>
          Prices are set by us and shown live from the platform — what you see here is what you&apos;ll be billed.
        </p>
      </section>

      <section className="mk-sec--tint">
        <div className="mk-sec">
          <p className="mk-eyebrow">Questions people actually ask</p>
          <h2 className="mk-h2">Straight answers.</h2>
          <div style={{ marginTop: 26, maxWidth: 780 }}>
            {FAQ.map((f, i) => (
              <div key={f.q} style={{ borderBottom: "1px solid var(--line)" }}>
                <button
                  onClick={() => setOpen(open === i ? null : i)}
                  style={{
                    width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center",
                    gap: 16, padding: "17px 4px", background: "none", border: "none", cursor: "pointer",
                    fontFamily: "inherit", fontSize: 15, fontWeight: 600, color: "var(--ink)", textAlign: "left",
                  }}>
                  {f.q}
                  <span style={{ color: "var(--teal2)", fontSize: 19, flex: "none", transform: open === i ? "rotate(45deg)" : "none", transition: "transform .2s" }}>+</span>
                </button>
                {open === i && <p className="mk-p" style={{ padding: "0 4px 18px", fontSize: 14 }}>{f.a}</p>}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mk-sec" style={{ textAlign: "center", paddingTop: 66, paddingBottom: 78 }}>
        <h2 className="mk-h2" style={{ maxWidth: "20ch", margin: "0 auto 14px" }}>Try it on one property.</h2>
        <p className="mk-p" style={{ margin: "0 auto 26px" }}>
          Import your units, run one billing cycle, and confirm a week of payments. If it doesn&apos;t save you a night at month-end, don&apos;t pay us.
        </p>
        <Link href="/signup" className="mk-cta" style={{ padding: "13px 26px", fontSize: 14.5 }}>Start your free trial</Link>
      </section>

      <footer className="mk-foot">
        <div className="mk-foot-in">
          <Link href="/" className="mk-brand" style={{ fontSize: 14 }}>NyumbaPro</Link>
          <p style={{ marginLeft: "auto" }}>Built in Nairobi for Kenyan landlords · © {new Date().getFullYear()}</p>
          <Link href="/">Home</Link>
          <Link href="/login">Sign in</Link>
        </div>
      </footer>
    </div>
  );
}
