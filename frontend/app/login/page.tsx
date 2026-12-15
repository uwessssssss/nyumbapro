"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { staffStyles } from "@/lib/staffTheme";
import Link from "next/link";

/**
 * The front door. One login, four different products behind it — so the demo
 * chips matter: one tap fills a role's credentials and shows a visitor how
 * differently each person experiences NyumbaPro.
 */
// Demo chips only on a deliberately-marked demo deployment. On a real one they
// advertised working logins with a password published in the repository.
const SHOW_DEMO = process.env.NEXT_PUBLIC_DEMO === "true" || process.env.NODE_ENV === "development";

const DEMO_GROUPS = [
  {
    title: "Company staff",
    items: [
      { label: "Admin", email: "admin@acacia.co.ke", desc: "Full operations" },
      { label: "Accountant", email: "accountant@acacia.co.ke", desc: "Books & eTIMS" },
      { label: "Director", email: "director@acacia.co.ke", desc: "Executive oversight" },
      { label: "Mgr · Kileleshwa", email: "manager@acacia.co.ke", desc: "Sees one property" },
      { label: "Mgr · Westlands", email: "james@acacia.co.ke", desc: "Sees the other" },
    ],
  },
  {
    title: "Portals",
    items: [
      { label: "Tenant", email: "mary@example.co.ke", desc: "Resident portal" },
      { label: "Owner", email: "susan@example.com", desc: "Landlord statement" },
      { label: "Broker", email: "kevin@broker.co.ke", desc: "Agent portal" },
    ],
  },
  {
    title: "Platform",
    items: [{ label: "System Admin", email: "root@nyumbapro.app", desc: "Runs NyumbaPro itself" }],
  },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("admin@acacia.co.ke");
  const [password, setPassword] = useState("Password123!");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const [companies, setCompanies] = useState<{ id: string; name: string; role: string }[] | null>(null);

  async function submit(e: React.FormEvent, companyId?: string) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, companyId }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error ?? "Login failed.");
      }
      const data = await res.json().catch(() => ({}));
      if (data.needsCompanySelection) { setCompanies(data.companies); setBusy(false); return; }
      router.push("/");
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="st lg-wrap">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />
      <style dangerouslySetInnerHTML={{ __html: loginStyles }} />

      <div className="lg-card">
        {/* brand panel */}
        <div className="lg-brand">
          <div className="lg-brand-glow" />
          <span className="lg-logo">NyumbaPro</span>
          <h1 className="lg-pitch">Property books your owners trust.</h1>
          <p className="lg-pitch-sub">Staff run the estate, accountants close the month, tenants see what they owe and how to pay, landlords watch their payout land — each through their own door.</p>
          <div className="lg-peek" aria-hidden="true">
            <div className="lg-peek-row"><span>Collected · Nov</span><b>KES 2,184,500</b><i className="up">▲ 9%</i></div>
            <div className="lg-peek-bar"><span style={{ width: "91%" }} /></div>
            <div className="lg-peek-mini">
              <span><em style={{ background: "#2DD4BF" }} />91% let</span>
              <span><em style={{ background: "#FB7185" }} />KES 286k owed</span>
              <span><em style={{ background: "#FBBF24" }} />3 to confirm</span>
            </div>
          </div>
          <div className="lg-badges">
            <span>Cash · Till · Agent</span><span>Double-entry</span><span>KRA eTIMS</span>
          </div>
        </div>

        {/* form panel */}
        <div className="lg-form">
          <h2 className="lg-h">Sign in</h2>
          <p className="lg-s">{SHOW_DEMO ? "Pick a demo role, or use your credentials." : "Welcome back. Use the email you were invited with."}</p>

          {SHOW_DEMO && DEMO_GROUPS.map((g) => (
            <div key={g.title} className="lg-grp">
              <p className="lg-grp-title">{g.title}</p>
              <div className="lg-chips">
                {g.items.map((d) => (
                  <button key={d.label} type="button"
                    className={`lg-chip ${email === d.email ? "is-on" : ""}`}
                    onClick={() => { setEmail(d.email); setPassword("Password123!"); }}>
                    <b>{d.label}</b><span>{d.desc}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}

          {companies && (
            <div className="lg-cos">
              <p className="lg-s" style={{ marginBottom: 10 }}>You belong to more than one company — pick one:</p>
              {companies.map((c) => (
                <button key={c.id} type="button" className="lg-chip lg-co" onClick={(e) => submit(e as unknown as React.FormEvent, c.id)}>
                  <b>{c.name}</b><span>as {c.role}</span>
                </button>
              ))}
            </div>
          )}

          <form onSubmit={submit}>
            <label className="st-lbl" htmlFor="lg-email">Email</label>
            <input id="lg-email" className="st-in" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" />
            <div className="st-gap" />
            <label className="st-lbl" htmlFor="lg-pass">Password</label>
            <div className="lg-pw">
              <input id="lg-pass" className="st-in" type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
              <button type="button" className="lg-eye" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"}>{show ? "Hide" : "Show"}</button>
            </div>
            {err && <p className="lg-err">{err}</p>}
            <button className="st-btn lg-go" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
          </form>

          <p className="lg-hint" style={{ marginBottom: 8 }}>New company? <Link href="/signup" style={{ color: "#0F766E", fontWeight: 600 }}>Start a free trial</Link></p>
          {SHOW_DEMO && <p className="lg-hint">All demo accounts use <code>Password123!</code></p>}
        </div>
      </div>
    </div>
  );
}

const loginStyles = `
.lg-wrap { min-height:96vh; display:flex; align-items:center; justify-content:center; position:relative; overflow:hidden; padding:22px 0; }
.lg-wrap::before, .lg-wrap::after { content:""; position:absolute; border-radius:50%; filter:blur(70px); pointer-events:none; }
.lg-wrap::before { width:560px; height:560px; left:-140px; top:-180px; background:radial-gradient(circle, rgba(45,212,191,.22), transparent 65%); }
.lg-wrap::after { width:500px; height:500px; right:-120px; bottom:-160px; background:radial-gradient(circle, rgba(129,140,248,.18), transparent 65%); }
.lg-card { display:grid; grid-template-columns:1fr 1fr; width:860px; max-width:96vw; background:var(--card); border:1px solid var(--line); border-radius:22px; overflow:hidden; box-shadow:0 1px 0 rgba(255,255,255,.7) inset, 0 34px 80px -34px rgba(23,33,31,.42), 0 6px 22px rgba(23,33,31,.07); position:relative; z-index:1; animation:lgin .5s ease; }
@keyframes lgin { from{opacity:0; transform:translateY(10px)} to{opacity:1; transform:none} }
.lg-brand { position:relative; background:linear-gradient(155deg,#0F766E 0%,#115E59 45%,#0F172A 100%); color:#ECFEFF; padding:34px 32px; display:flex; flex-direction:column; overflow:hidden; }
.lg-brand-glow { position:absolute; inset:0; pointer-events:none; background:radial-gradient(90% 70% at 100% -10%, rgba(45,212,191,.35), transparent 55%), radial-gradient(80% 60% at -10% 110%, rgba(129,140,248,.32), transparent 60%); }
.lg-logo { position:relative; font-family:'Space Grotesk',sans-serif; font-weight:700; font-size:16px; display:flex; align-items:center; gap:9px; }
.lg-logo::before { content:""; width:10px; height:10px; border-radius:3px; background:linear-gradient(135deg,#5EEAD4,#14B8A6); box-shadow:0 0 12px rgba(94,234,212,.7); }
.lg-pitch { position:relative; font-family:'Space Grotesk',sans-serif; font-weight:700; font-size:31px; line-height:1.12; letter-spacing:-.025em; margin:34px 0 0; }
.lg-pitch-sub { position:relative; font-size:13px; line-height:1.6; color:rgba(235,243,241,.72); margin:16px 0 0; }
.lg-badges { position:relative; display:flex; gap:8px; margin-top:auto; padding-top:28px; flex-wrap:wrap; }
.lg-badges span { font-size:10.5px; font-weight:700; letter-spacing:.05em; text-transform:uppercase; border:1px solid rgba(235,243,241,.25); color:rgba(235,243,241,.8); padding:5px 11px; border-radius:99px; }
.lg-form { padding:32px 34px; }
.lg-h { font-family:'Space Grotesk',sans-serif; font-size:21px; font-weight:600; margin:0 0 3px; }
.lg-s { font-size:13px; color:var(--ink2); margin:0 0 16px; }
.lg-chips { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; }
.lg-grp { margin-bottom:13px; }
.lg-grp-title { font-size:10px; letter-spacing:.13em; text-transform:uppercase; color:#9AA39C; font-weight:700; margin:0 0 6px 2px; }
.lg-chip { display:flex; flex-direction:column; gap:2px; align-items:flex-start; background:var(--paper); border:1px solid var(--line); border-radius:11px; padding:9px 11px; cursor:pointer; font-family:'Inter',sans-serif; text-align:left; transition:border-color .15s, background .15s; }
.lg-chip b { font-size:12.5px; color:var(--ink); }
.lg-chip span { font-size:10px; color:var(--ink2); }
.lg-chip:hover { border-color:#5EEAD4; background:#fff; }
.lg-chip.is-on { background:linear-gradient(150deg,#F0FDFA,#ECFEFF); border-color:#14B8A6; box-shadow:0 0 0 3px rgba(20,184,166,.14); }
.lg-pw { position:relative; }
.lg-pw .st-in { padding-right:64px; }
.lg-eye { position:absolute; right:8px; top:50%; transform:translateY(-50%); background:none; border:none; font:600 12px 'Inter',sans-serif; color:#0F766E; cursor:pointer; padding:6px 8px; border-radius:7px; }
.lg-eye:hover { background:#F0FDFA; }
.lg-peek { position:relative; margin-top:26px; padding:14px 15px; border-radius:16px; background:rgba(255,255,255,.08); border:1px solid rgba(255,255,255,.14); backdrop-filter:blur(6px); }
.lg-peek-row { display:flex; align-items:baseline; gap:10px; font-size:11.5px; color:rgba(236,254,255,.7); }
.lg-peek-row b { font:700 18px 'Space Grotesk',sans-serif; color:#fff; letter-spacing:-.01em; }
.lg-peek-row i { font-style:normal; font-weight:700; color:#5EEAD4; margin-left:auto; }
.lg-peek-bar { height:6px; border-radius:99px; background:rgba(255,255,255,.12); margin:10px 0; overflow:hidden; }
.lg-peek-bar span { display:block; height:100%; border-radius:99px; background:linear-gradient(90deg,#5EEAD4,#38BDF8); }
.lg-peek-mini { display:flex; gap:12px; flex-wrap:wrap; font-size:11px; color:rgba(236,254,255,.8); }
.lg-peek-mini span { display:inline-flex; align-items:center; gap:6px; }
.lg-peek-mini em { width:7px; height:7px; border-radius:99px; }
.lg-err { color:var(--neg); font-size:12.5px; margin:10px 0 0; }
.lg-go { width:100%; margin-top:16px; padding:12px; font-size:14px; }
.lg-hint { font-size:11.5px; color:var(--ink2); margin:14px 0 0; text-align:center; }
.lg-hint code { background:var(--paper); padding:2px 6px; border-radius:5px; }
.lg-cos { display:flex; flex-direction:column; gap:8px; margin-bottom:16px; }
.lg-co { width:100%; }
@media (max-width:760px){ .lg-card{grid-template-columns:1fr} .lg-brand{padding:26px 24px} .lg-pitch{margin-top:18px; font-size:24px} .lg-peek{display:none} .lg-chips{grid-template-columns:repeat(2,1fr)} .lg-pw .st-in{font-size:16px} }
`;
