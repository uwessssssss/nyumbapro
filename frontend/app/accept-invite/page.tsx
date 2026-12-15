"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useDialog } from "@/components/Dialogs";
import { api } from "@/lib/api";

function AcceptInner() {
  const dlg = useDialog();
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const r = await api.acceptInvite({ token, password }) as { message: string };
      await dlg.alert({ title: "You're in", body: r.message, okLabel: "Go to sign in" });
      router.push("/login");
    } catch (ex) { setErr((ex as Error).message); setBusy(false); }
  }

  return (
    <div className="ai">
      <div className="ai-card">
        <p className="ai-eyebrow">NyumbaPro</p>
        <h1>Join your team</h1>
        <p className="ai-sub">Set a password to activate your account.</p>
        {!token && <div className="ai-err">Missing invite token — use the link you were sent.</div>}
        <form onSubmit={submit}>
          <label>Password (8+ characters)</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required />
          {err && <div className="ai-err">{err}</div>}
          <button className="ai-btn" type="submit" disabled={busy || !token}>{busy ? "Joining…" : "Activate my account"}</button>
        </form>
      </div>
      <style dangerouslySetInnerHTML={{ __html: `
        .ai { min-height:100vh; display:grid; place-items:center; background:#F4F1EA; font-family:'Inter',system-ui,sans-serif; padding:24px; }
        
/* ── premium layer ── */
.ai { position:relative; overflow:hidden; }
.ai::before { content:""; position:absolute; width:480px; height:480px; left:-130px; top:-150px; border-radius:50%;
  filter:blur(70px); background:radial-gradient(circle, rgba(14,124,102,.15), transparent 65%); pointer-events:none; }
.ai input { border-width:1.5px !important; transition:border-color .15s, box-shadow .15s; }
.ai input:focus { outline:none; border-color:#0E7C66 !important; box-shadow:0 0 0 3px rgba(14,124,102,.14); }
.ai-btn { transition:transform .12s, filter .15s, box-shadow .18s; box-shadow:0 2px 10px rgba(14,124,102,.28); }
.ai-btn:hover:not(:disabled) { filter:brightness(1.06); transform:translateY(-1px); }
.ai-card { position:relative; z-index:1; background:#fff; border:1px solid #E5E0D5; border-radius:20px; padding:36px; width:100%; max-width:420px; box-shadow:0 20px 60px rgba(20,40,38,.08); }
        .ai-eyebrow { font-size:11px; letter-spacing:.14em; text-transform:uppercase; color:#0E7C66; font-weight:700; margin:0 0 6px; }
        h1 { font-size:22px; margin:0 0 6px; color:#15201D; } .ai-sub { color:#5B665F; font-size:13.5px; margin:0 0 14px; }
        label { display:block; font-size:11.5px; font-weight:600; color:#4A554E; margin:12px 0 5px; }
        input { width:100%; padding:11px 13px; border:1px solid #E0DACB; border-radius:10px; font-size:14px; font-family:inherit; box-sizing:border-box; }
        .ai-btn { width:100%; margin-top:18px; padding:13px; background:#0E7C66; color:#fff; border:none; border-radius:11px; font-size:14.5px; font-weight:700; cursor:pointer; font-family:inherit; }
        .ai-btn:disabled { opacity:.6; }
        .ai-err { margin-top:12px; background:#FDECEA; color:#B3261E; border-radius:9px; padding:10px 12px; font-size:12.5px; }
      ` }} />
    </div>
  );
}

export default function AcceptInvitePage() {
  return <Suspense><AcceptInner /></Suspense>;
}
