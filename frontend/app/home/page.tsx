"use client";

import { marketingStyles } from "@/lib/marketingTheme";
import { usePlans, PLAN_BLURB, PLAN_FEATURES, PLAN_EXTRAS } from "@/lib/plans";
import { Icon } from "@/components/Icons";
import Link from "next/link";

/**
 * The front door. The pitch is the books: every Kenyan rent tool now says
 * "M-Pesa native", so that line no longer separates anyone. What does is a
 * statement an owner trusts and an auditor accepts — built for how rent is
 * actually paid here: cash, Till, agent and Paybill, not just a happy-path API.
 */
export default function HomePage() {
  const plans = usePlans();
  const kes = (n: number) => n.toLocaleString("en-KE");

  return (
    <div className="mk">
      <style dangerouslySetInnerHTML={{ __html: marketingStyles }} />

      <nav className="mk-nav">
        <Link href="/" className="mk-brand">NyumbaPro</Link>
        <div className="mk-links">
          <a href="#money" className="mk-hide-sm">How money flows</a>
          <a href="#books" className="mk-hide-sm">The books</a>
          <Link href="/pricing">Pricing</Link>
          <Link href="/login" className="mk-ghost">Sign in</Link>
          <Link href="/signup" className="mk-cta">Start free</Link>
        </div>
      </nav>

      <header className="mk-hero hm-hero">
        <div className="hm-copy">
          <span className="mk-pill">For Kenyan agencies &amp; landlords · KRA eTIMS · MRI · DPA</span>
          <h1 className="mk-h1">Property books your owners trust and your auditor accepts.</h1>
          <p className="mk-lead">
            Rent, service charge, water and deposits on one statement per tenant. Cash, Till, agent and Paybill
            payments all land in a real double-entry ledger — with month-end close, reversals that never
            erase history, owner statements, and MRI and WHT worked out per owner.
          </p>
          <div className="mk-actions">
            <Link href="/signup" className="mk-cta" style={{ padding: "12px 24px", fontSize: 14 }}>Start your 14-day trial</Link>
            <Link href="/pricing" className="mk-ghost" style={{ padding: "12px 20px", fontSize: 14 }}>See pricing</Link>
          </div>
          <p className="mk-note">No card required · Import your units from the spreadsheet you already keep</p>
        </div>

        {/* A slice of the real product: one tenant's account. */}
        <div className="hm-shot" aria-hidden="true">
          <div className="hm-shot-top">
            <span className="hm-av">MW</span>
            <div><b>Mary Wanjiku</b><span>B-12 · Kileleshwa Court</span></div>
            <em className="hm-owe">Owes KES 4,350</em>
          </div>
          <div className="hm-lines">
            {[
              ["Rent", 32000, 32000],
              ["Service charge", 4500, 4500],
              ["Water · 14 m³", 2100, 0],
              ["Late penalty", 2250, 0],
            ].map(([n, b, p]) => (
              <div key={String(n)} className="hm-line">
                <span>{n}</span>
                <div className="hm-bar"><i style={{ width: `${Math.round((Number(p) / Number(b)) * 100)}%` }} /></div>
                <b className={Number(p) < Number(b) ? "is-due" : ""}>{Number(p) < Number(b) ? `KES ${kes(Number(b) - Number(p))}` : "Paid"}</b>
              </div>
            ))}
          </div>
          <div className="hm-claim">
            <span className="hm-dot" />
            <div><b>Tenant reported KES 4,350 · M-Pesa Till</b><span>SK47H2Q1XP · waiting for you to confirm</span></div>
            <button tabIndex={-1}>Confirm</button>
          </div>
        </div>
      </header>

      <section className="mk-sec" id="money">
        <p className="mk-eyebrow">How rent is really paid</p>
        <h2 className="mk-h2">Cash at the office. Till on a Friday. An agent in Kawangware. All of it, on the record.</h2>
        <p className="mk-p">
          Most tenants don&apos;t pay through a channel that calls your software back. So NyumbaPro doesn&apos;t
          pretend they do: every way money arrives has a clean path onto the right tenant&apos;s statement —
          and a check that stops it landing twice.
        </p>
        <div className="mk-grid">
          <div className="mk-card">
            <span className="mk-ico"><Icon name="card" size={19} /></span>
            <h3>Tenants tell you they&apos;ve paid</h3>
            <p>The portal shows your Till, Paybill and cash-office details. After paying, the tenant enters the M-Pesa code; you confirm it against the statement in one click.</p>
          </div>
          <div className="mk-card">
            <span className="mk-ico clay"><Icon name="receipt" size={19} /></span>
            <h3>The same code can&apos;t count twice</h3>
            <p>Key a transaction code that&apos;s already on the books and it&apos;s refused, with who it belongs to. Backdating into a closed month is refused too.</p>
          </div>
          <div className="mk-card">
            <span className="mk-ico gold"><Icon name="shield" size={19} /></span>
            <h3>Nothing lost, nothing guessed</h3>
            <p>A payment that can&apos;t be matched to a tenant is parked and flagged — never silently dropped or credited to the wrong &ldquo;John&rdquo;.</p>
          </div>
        </div>
      </section>

      <section className="mk-sec--tint" id="books">
        <div className="mk-sec">
          <p className="mk-eyebrow">The books</p>
          <h2 className="mk-h2">An accountant built this. It shows.</h2>
          <p className="mk-p">
            Most rent tools stop at &ldquo;who paid&rdquo;. NyumbaPro keeps proper books underneath, so the number on a
            tenant&apos;s statement, the arrears list and the trial balance come from the same entries.
          </p>
          <div className="mk-grid">
            <div className="mk-card">
              <span className="mk-ico"><Icon name="book" size={19} /></span>
              <h3>Double-entry ledger</h3>
              <p>Every bill and payment posts a balanced journal. Trial balance at any date, general ledger by account, manual journals with a reason.</p>
            </div>
            <div className="mk-card">
              <span className="mk-ico gold"><Icon name="calculator" size={19} /></span>
              <h3>Month-end close</h3>
              <p>Close a month and it&apos;s locked. Corrections are reversals dated in an open month — the original stays on the record, the way an auditor expects.</p>
            </div>
            <div className="mk-card">
              <span className="mk-ico clay"><Icon name="users" size={19} /></span>
              <h3>Owner statements</h3>
              <p>Gross collected, service charge retained, repairs deducted — a payout an owner can check line by line. MRI at 7.5% and WHT worked out per owner, with the return ready to file.</p>
            </div>
            <div className="mk-card">
              <span className="mk-ico"><Icon name="receipt" size={19} /></span>
              <h3>KRA, handled</h3>
              <p>eTIMS invoices on payment. Monthly Rental Income with the 288k–15M band, WHT at 10% resident and 30% non-resident, due on the 20th.</p>
            </div>
            <div className="mk-card">
              <span className="mk-ico gold"><Icon name="calculator" size={19} /></span>
              <h3>Water, metered</h3>
              <p>Readings per unit or a whole block from CSV. Consumption bills onto the invoice at your rate and shows on the tenant&apos;s statement as its own line.</p>
            </div>
            <div className="mk-card">
              <span className="mk-ico clay"><Icon name="bank" size={19} /></span>
              <h3>Bank reconciliation</h3>
              <p>Import the bank statement, auto-match it against recorded payments, set aside charges and transfers with a reason, and see exactly what&apos;s unexplained.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="mk-sec" id="roles">
        <p className="mk-eyebrow">Everyone gets their own door</p>
        <h2 className="mk-h2">Seven roles. Each sees only its own work.</h2>
        <p className="mk-p">
          A caretaker shouldn&apos;t see the books. An accountant shouldn&apos;t approve their own write-off.
          An owner shouldn&apos;t see other owners. The server enforces it on every request.
        </p>
        <div className="mk-persona">
          <div className="mk-per"><i>Admin</i><b>The whole estate</b><span>Billing runs, users, settings, every property.</span></div>
          <div className="mk-per"><i>Manager</i><b>Their property only</b><span>Scoped so hard they can&apos;t see the next block&apos;s tenants.</span></div>
          <div className="mk-per"><i>Accountant</i><b>The books</b><span>Confirming payments, close, reversals, eTIMS, MRI — no evictions.</span></div>
          <div className="mk-per"><i>Director</i><b>Oversight, not operations</b><span>Approves write-offs and evictions. Can&apos;t issue them.</span></div>
          <div className="mk-per"><i>Owner</i><b>Their statement</b><span>What came in, what went out, what&apos;s owed. Nothing else.</span></div>
          <div className="mk-per"><i>Tenant</i><b>Pay &amp; report</b><span>Balance, how to pay, &ldquo;I&apos;ve paid&rdquo;, and a way to report the leak.</span></div>
          <div className="mk-per"><i>Broker</i><b>Vacancies &amp; leads</b><span>Their listings, their prospects, their commission.</span></div>
        </div>
        <div className="mk-band">
          <div><b>Fail-closed</b><span>A manager with no assignment sees nothing — never everything.</span></div>
          <div><b>Two-key finance</b><span>Requesting a write-off and approving it are different people.</span></div>
          <div><b>Full audit</b><span>Every change carries who, when, what and why.</span></div>
          <div><b>Your data, yours</b><span>Each company is isolated at the database query level.</span></div>
        </div>
      </section>

      <section className="mk-sec--tint">
        <div className="mk-sec">
          <p className="mk-eyebrow">Pricing</p>
          <h2 className="mk-h2">A flat fee in shillings. No cut of rent.</h2>
          <p className="mk-p">Fourteen days free. No card. Move up or down as your portfolio changes.</p>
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
                  {PLAN_FEATURES.slice(0, 4).map((f) => <li key={f}>{f}</li>)}
                  {(PLAN_EXTRAS[i] ?? []).map((f) => <li key={f}>{f}</li>)}
                </ul>
                <Link href="/signup" className={i === 1 ? "mk-cta" : "mk-ghost"} style={{ padding: "11px 18px" }}>Start free</Link>
              </div>
            ))}
          </div>
          <p className="mk-note" style={{ marginTop: 18 }}><Link href="/pricing" style={{ color: "var(--teal2)" }}>Everything that&apos;s included, and straight answers →</Link></p>
        </div>
      </section>

      <section className="mk-sec" style={{ textAlign: "center", paddingTop: 70, paddingBottom: 80 }}>
        <h2 className="mk-h2" style={{ maxWidth: "20ch", margin: "0 auto 14px" }}>Close the month without the 9pm spreadsheet.</h2>
        <p className="mk-p" style={{ margin: "0 auto 26px" }}>
          Import your units, run one billing cycle, confirm a week of payments — and see whether the books
          finally agree with the bank.
        </p>
        <div className="mk-actions" style={{ justifyContent: "center" }}>
          <Link href="/signup" className="mk-cta" style={{ padding: "13px 26px", fontSize: 14.5 }}>Start your free trial</Link>
          <Link href="/login" className="mk-ghost" style={{ padding: "13px 22px", fontSize: 14.5 }}>Sign in</Link>
        </div>
      </section>

      <footer className="mk-foot">
        <div className="mk-foot-in">
          <Link href="/" className="mk-brand" style={{ fontSize: 14 }}>NyumbaPro</Link>
          <p style={{ marginLeft: "auto" }}>Built in Nairobi for Kenyan property managers · © {new Date().getFullYear()}</p>
          <Link href="/pricing">Pricing</Link>
          <Link href="/login">Sign in</Link>
        </div>
      </footer>

      <style dangerouslySetInnerHTML={{ __html: `
        .hm-hero { display:grid; grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr); gap:clamp(28px,5vw,64px); align-items:center; }
        .hm-copy .mk-h1 { max-width:17ch; }
        .hm-shot { background:#fff; border:1px solid var(--line); border-radius:20px; padding:18px;
          box-shadow:0 1px 2px rgba(16,26,23,.05), 0 30px 60px -28px rgba(11,92,85,.35), 0 18px 36px -24px rgba(16,26,23,.25);
          transform:rotate(-.6deg); animation:hmIn .7s cubic-bezier(.2,.8,.2,1) both .1s; }
        .hm-shot-top { display:flex; align-items:center; gap:12px; padding-bottom:14px; border-bottom:1px solid #EEF2F0; }
        .hm-shot-top div { display:flex; flex-direction:column; min-width:0; }
        .hm-shot-top b { font-size:14px; color:var(--ink); }
        .hm-shot-top span { font-size:12px; color:var(--ink3); }
        .hm-av { width:38px; height:38px; border-radius:12px; display:grid; place-items:center; font-size:13px; font-weight:700; color:#fff;
          background:linear-gradient(135deg,var(--teal2),var(--teal)); flex:none; }
        .hm-owe { margin-left:auto; font-style:normal; font-weight:700; font-size:13px; color:#A83A32; background:#FAEBE9; padding:5px 10px; border-radius:99px; white-space:nowrap; }
        .hm-lines { padding:10px 0 4px; }
        .hm-line { display:grid; grid-template-columns:1.1fr 1fr auto; gap:12px; align-items:center; padding:8px 0; font-size:13px; color:var(--ink2); }
        .hm-line b { font-size:12.5px; color:var(--teal); font-variant-numeric:tabular-nums; min-width:76px; text-align:right; }
        .hm-line b.is-due { color:#A83A32; }
        .hm-bar { height:5px; border-radius:99px; background:#EEF2F0; overflow:hidden; }
        .hm-bar i { display:block; height:100%; border-radius:99px; background:linear-gradient(90deg,var(--teal2),#2FA394); }
        .hm-claim { display:flex; align-items:center; gap:11px; margin-top:12px; padding:12px; border-radius:14px; background:#F1F7F5; border:1px solid #CFE3DD; }
        .hm-claim div { display:flex; flex-direction:column; min-width:0; flex:1; }
        .hm-claim b { font-size:12.5px; color:var(--ink); }
        .hm-claim span { font-size:11.5px; color:var(--ink2); font-family:ui-monospace,SFMono-Regular,Menlo,monospace; }
        .hm-claim button { border:none; border-radius:9px; padding:8px 12px; font:600 12px 'Inter',sans-serif; color:#fff; pointer-events:none;
          background:linear-gradient(180deg,var(--teal2),var(--teal)); }
        .hm-dot { width:9px; height:9px; border-radius:99px; background:#DDA43F; box-shadow:0 0 0 4px rgba(221,164,63,.2); flex:none; }
        @keyframes hmIn { from { opacity:0; transform:translateY(14px) rotate(-.6deg); } to { opacity:1; transform:rotate(-.6deg); } }
        @media (max-width:900px) {
          .hm-hero { grid-template-columns:1fr; }
          .hm-shot { transform:none; animation:none; }
          .mk-hide-sm { display:none; }
        }
        @media (prefers-reduced-motion:reduce) { .hm-shot { animation:none; } }
      ` }} />
    </div>
  );
}
