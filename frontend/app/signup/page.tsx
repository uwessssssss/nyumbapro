"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useDialog } from "@/components/Dialogs";
import { api } from "@/lib/api";
import Link from "next/link";

type PlanRow = { code: string; name: string; priceKes: number; unitLimit: number | null };

/** Public self-serve signup: company + admin + a 14-day trial in one shot. */
export default function SignupPage() {
  const dlg = useDialog();
  const router = useRouter();
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [f, setF] = useState({ companyName: "", adminName: "", email: "", password: "", planCode: "growth" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.signupPlans().then((d) => setPlans(d.items)).catch(() => {}); }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const r = await api.signup(f) as { message: string };
      await dlg.alert({ title: "Your company is live", body: `${r.message}\n\nSign in and we'll walk you through the first five steps.`, okLabel: "Go to sign in" });
      router.push("/login");
    } catch (ex) { setErr((ex as Error).message); setBusy(false); }
  }

  return (
    <div className="su">
      <div className="su-card">
        <p className="su-eyebrow">NyumbaPro</p>
        <h1>Start managing your properties</h1>
        <p className="su-sub">14-day free trial. No card needed — pay by M-Pesa when you're ready.</p>

        <div className="su-plans">
          {plans.map((p) => (
            <button key={p.code} type="button" className={`su-plan ${f.planCode === p.code ? "is-on" : ""}`} onClick={() => setF({ ...f, planCode: p.code })}>
              <b>{p.name}</b>
              <span>KES {p.priceKes.toLocaleString("en-KE")}/mo</span>
              <em>{p.unitLimit ? `up to ${p.unitLimit} units` : "unlimited units"}</em>
            </button>
          ))}
        </div>

        <form onSubmit={submit}>
          <label>Company name</label>
          <input value={f.companyName} onChange={(e) => setF({ ...f, companyName: e.target.value })} placeholder="Acacia Property Management" required />
          <label>Your name</label>
          <input value={f.adminName} onChange={(e) => setF({ ...f, adminName: e.target.value })} placeholder="Jane Wanjiku" required />
          <label>Email</label>
          <input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
          <label>Password (8+ characters)</label>
          <input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} minLength={8} required />
          {err && <div className="su-err">{err}</div>}
          <button className="su-btn" type="submit" disabled={busy}>{busy ? "Creating…" : "Create my company"}</button>
        </form>
        <p className="su-foot">Already have an account? <Link href="/login">Log in</Link></p>
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        .su { min-height:100vh; display:grid; place-items:center; background:#F4F1EA; font-family:'Inter',system-ui,sans-serif; padding:24px; }
        
/* ── premium layer ── */
.su { position:relative; overflow:hidden; }
.su::before, .su::after { content:""; position:absolute; border-radius:50%; filter:blur(70px); pointer-events:none; }
.su::before { width:480px; height:480px; left:-130px; top:-150px; background:radial-gradient(circle, rgba(14,124,102,.15), transparent 65%); }
.su::after { width:420px; height:420px; right:-110px; bottom:-140px; background:radial-gradient(circle, rgba(197,106,62,.10), transparent 65%); }
.su input { border-width:1.5px !important; transition:border-color .15s, box-shadow .15s; }
.su input:focus { outline:none; border-color:#0E7C66 !important; box-shadow:0 0 0 3px rgba(14,124,102,.14); }
.su-btn { transition:transform .12s, filter .15s, box-shadow .18s; box-shadow:0 2px 10px rgba(14,124,102,.28); }
.su-btn:hover:not(:disabled) { filter:brightness(1.06); transform:translateY(-1px); box-shadow:0 7px 20px rgba(14,124,102,.32); }
.su-btn:active:not(:disabled) { transform:translateY(0); }
::selection { background: rgba(14,124,102,.22); }
.su-card { position:relative; z-index:1; background:#fff; border:1px solid #E5E0D5; border-radius:20px; padding:36px; width:100%; max-width:520px; box-shadow:0 20px 60px rgba(20,40,38,.08); }
        .su-eyebrow { font-size:11px; letter-spacing:.14em; text-transform:uppercase; color:#0E7C66; font-weight:700; margin:0 0 6px; }
        h1 { font-size:24px; margin:0 0 6px; color:#15201D; }
        .su-sub { color:#5B665F; font-size:13.5px; margin:0 0 18px; }
        .su-plans { display:grid; grid-template-columns:repeat(3,1fr); gap:10px; margin-bottom:20px; }
        .su-plan { border:1.5px solid #E5E0D5; background:#FBFAF6; border-radius:12px; padding:12px 10px; text-align:left; cursor:pointer; display:flex; flex-direction:column; gap:3px; font-family:inherit; }
        .su-plan b { font-size:13.5px; color:#15201D; } .su-plan span { font-size:12px; color:#0E7C66; font-weight:600; } .su-plan em { font-style:normal; font-size:10.5px; color:#8A948D; }
        .su-plan.is-on { border-color:#0E7C66; background:#EDF6F3; }
        label { display:block; font-size:11.5px; font-weight:600; color:#4A554E; margin:12px 0 5px; }
        input { width:100%; padding:11px 13px; border:1px solid #E0DACB; border-radius:10px; font-size:14px; font-family:inherit; box-sizing:border-box; }
        .su-btn { width:100%; margin-top:18px; padding:13px; background:#0E7C66; color:#fff; border:none; border-radius:11px; font-size:14.5px; font-weight:700; cursor:pointer; font-family:inherit; }
        .su-btn:disabled { opacity:.6; }
        .su-err { margin-top:12px; background:#FDECEA; color:#B3261E; border-radius:9px; padding:10px 12px; font-size:12.5px; }
        .su-foot { text-align:center; font-size:12.5px; color:#5B665F; margin:16px 0 0; } .su-foot a { color:#0E7C66; font-weight:600; }
      ` }} />
    </div>
  );
}
