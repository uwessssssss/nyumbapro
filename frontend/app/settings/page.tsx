"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { api, type CompanySettingsDto, type OutboundMsg } from "@/lib/api";
import { staffStyles } from "@/lib/staffTheme";
import Link from "next/link";

/** Blueprint §2: the knobs the billing engine reads. Change the penalty to
 *  Fixed 500, run billing + penalties, and watch the invoice lines obey. */
export default function SettingsPage() {
  const [f, setF] = useState<Omit<CompanySettingsDto, "exists"> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { toast, flash } = useToast();
  const [busy, setBusy] = useState(false);
  const [msgs, setMsgs] = useState<OutboundMsg[]>([]);
  const [sub, setSub] = useState<Awaited<ReturnType<typeof api.subscription>> | null>(null);
  const [payRef, setPayRef] = useState("");
  const [invites, setInvites] = useState<{ id: string; email: string; fullName: string; role: string; expiresAt: string; token: string }[]>([]);
  const [invForm, setInvForm] = useState({ email: "", fullName: "", role: "Manager" });
  const [charges, setCharges] = useState<{ id: string; name: string; code: string; isRecurring: boolean; defaultAmount: number; isVatApplicable: boolean }[]>([]);
  const [ctForm, setCtForm] = useState({ name: "", code: "", defaultAmount: "0", isVatApplicable: false });

  useEffect(() => {
    api.settings()
      .then((d) => setF({
        companyName: d.companyName ?? "", billingCycleDay: d.billingCycleDay ?? 1,
        gracePeriodDays: d.gracePeriodDays ?? 5, penaltyType: d.penaltyType ?? "Percent",
        penaltyValue: d.penaltyValue ?? 5, vatRatePct: d.vatRatePct ?? 16,
        mpesaPaybill: d.mpesaPaybill ?? "", whatsAppNumber: d.whatsAppNumber ?? "",
        waterRatePerUnitKes: d.waterRatePerUnitKes ?? 150,
        smsSenderId: d.smsSenderId ?? "", emailFrom: d.emailFrom ?? "",
        smsReceiptsEnabled: d.smsReceiptsEnabled ?? true,
        mpesaTill: d.mpesaTill ?? "", cashOfficeNote: d.cashOfficeNote ?? "",
      }))
      .catch((e) => setErr((e as Error).message));
    api.messages().then((d) => setMsgs(d.items)).catch(() => {});
    api.chargeTypes().then((d) => setCharges(d.items)).catch(() => {});
    api.subscription().then(setSub).catch(() => {});
    api.invites().then((d) => setInvites(d.items)).catch(() => {});
  }, []);

  async function save() {
    if (!f) return;
    setBusy(true);
    try {
      const r = await api.saveSettings(f) as { message: string };
      flash(r.message);
    } catch (e) { flash((e as Error).message); }
    finally { setBusy(false); }
  }

  if (err) return <div className="st"><style dangerouslySetInnerHTML={{ __html: staffStyles }} /><div className="st-err">{err}</div></div>;
  async function sendInvite() {
    if (!invForm.email || !invForm.fullName) return;
    try {
      const r = await api.createInvite(invForm) as { message: string; inviteUrl: string };
      setInvForm({ email: "", fullName: "", role: "Manager" });
      setInvites((await api.invites()).items);
      flash(`${r.message} Link: ${r.inviteUrl}`, true);
    } catch (e) { flash((e as Error).message); }
  }
  async function switchPlan(code: string) {
    try {
      const r = await api.changePlan(code) as { message: string };
      setSub(await api.subscription());
      flash(r.message);
    } catch (e) { flash((e as Error).message); }
  }

  async function claimPayment() {
    try {
      const r = await api.claimSubscriptionPayment(payRef) as { message: string };
      setPayRef(""); setSub(await api.subscription()); flash(r.message);
    } catch (e) { flash((e as Error).message); }
  }

  async function addCharge() {
    if (!ctForm.name || !ctForm.code) return;
    try {
      await api.addChargeType({ name: ctForm.name, code: ctForm.code, isRecurring: true, defaultAmount: Number(ctForm.defaultAmount) || 0, isVatApplicable: ctForm.isVatApplicable });
      setCtForm({ name: "", code: "", defaultAmount: "0", isVatApplicable: false });
      setCharges((await api.chargeTypes()).items);
      flash("Charge type added.");
    } catch (e) { flash((e as Error).message); }
  }
  async function delCharge(cid: string) {
    try { await api.deleteChargeType(cid); setCharges((await api.chargeTypes()).items); }
    catch (e) { flash((e as Error).message); }
  }

  if (!f) return <div className="st"><style dangerouslySetInnerHTML={{ __html: staffStyles }} /><p className="st-muted" style={{ padding: 20 }}>Loading settings…</p></div>;

  const set = (k: keyof typeof f, v: string | number | boolean) => setF({ ...f, [k]: v });

  return (
    <div className="st" style={{ maxWidth: 720 }}>
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />

      <header className="st-head">
        <div>
          <p className="st-eyebrow">Company</p>
          <h1 className="st-title">Settings</h1>
          <p className="st-sub">These knobs drive the billing engine — cycle day, grace period, penalties, VAT.</p>
        </div>
        <button className="st-btn" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save settings"}</button>
      </header>

      <div className="st-card" style={{ marginBottom: 16 }}>
        <label className="st-lbl">Company name</label>
        <input className="st-in" value={f.companyName} onChange={(e) => set("companyName", e.target.value)} />
      </div>

      <div className="st-card" style={{ marginBottom: 16 }}>
        <div className="st-card-head"><h2>Billing cycle</h2></div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          <div>
            <label className="st-lbl">Invoice day of month (1–28)</label>
            <input className="st-in" type="number" min={1} max={28} value={f.billingCycleDay}
              onChange={(e) => set("billingCycleDay", Number(e.target.value))} />
            <p className="st-fig-s" style={{ marginTop: 6 }}>Invoices are dated this day.</p>
          </div>
          <div>
            <label className="st-lbl">Grace period (days)</label>
            <input className="st-in" type="number" min={0} max={60} value={f.gracePeriodDays}
              onChange={(e) => set("gracePeriodDays", Number(e.target.value))} />
            <p className="st-fig-s" style={{ marginTop: 6 }}>Due date = invoice day + grace.</p>
          </div>
        </div>
      </div>

      <div className="st-card" style={{ marginBottom: 16 }}>
        <div className="st-card-head"><h2>Late payment penalty</h2></div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          <div>
            <label className="st-lbl">Type</label>
            <select className="st-in" value={f.penaltyType} onChange={(e) => set("penaltyType", e.target.value)}>
              <option value="Percent">Percent of balance</option>
              <option value="Fixed">Fixed amount (KES)</option>
            </select>
          </div>
          <div>
            <label className="st-lbl">{f.penaltyType === "Percent" ? "Rate (%)" : "Amount (KES)"}</label>
            <input className="st-in" type="number" min={0} value={f.penaltyValue}
              onChange={(e) => set("penaltyValue", Number(e.target.value))} />
          </div>
        </div>
      </div>

      <div className="st-card" style={{ marginBottom: 16 }}>
        <div className="st-card-head">
          <h2>How tenants pay you</h2>
          <span className="st-muted" style={{ fontSize: 11.5 }}>shown in every tenant&apos;s portal under &ldquo;How to pay&rdquo;</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14 }}>
          <div>
            <label className="st-lbl">Lipa na M-Pesa till (Buy Goods)</label>
            <input className="st-in" inputMode="numeric" placeholder="e.g. 5123456" value={f.mpesaTill ?? ""} onChange={(e) => set("mpesaTill", e.target.value)} />
          </div>
          <div>
            <label className="st-lbl">M-Pesa Paybill</label>
            <input className="st-in" inputMode="numeric" placeholder="e.g. 888880" value={f.mpesaPaybill ?? ""} onChange={(e) => set("mpesaPaybill", e.target.value)} />
            <p className="st-muted" style={{ fontSize: 11, margin: "5px 0 0" }}>Tenants are told to type their unit number as the account.</p>
          </div>
        </div>
        <label className="st-lbl" style={{ marginTop: 14 }}>Cash &amp; agent instructions</label>
        <textarea className="st-in" rows={2} style={{ resize: "vertical", fontFamily: "inherit" }}
          placeholder="Cash at the site office, ground floor, Mon–Sat 8am–5pm. Always ask for a receipt."
          value={f.cashOfficeNote ?? ""} onChange={(e) => set("cashOfficeNote", e.target.value)} />
        <p className="st-muted" style={{ fontSize: 11.5, margin: "8px 0 0" }}>
          After paying, tenants tap &ldquo;I&apos;ve paid&rdquo; and enter the code. You confirm it under Accounting — nothing touches their balance until you do.
        </p>
      </div>

      <div className="st-card">
        <div className="st-card-head"><h2>Tax &amp; channels</h2></div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 14 }}>
          <div>
            <label className="st-lbl">VAT rate (%)</label>
            <input className="st-in" type="number" min={0} value={f.vatRatePct}
              onChange={(e) => set("vatRatePct", Number(e.target.value))} />
          </div>
          <div>
            <label className="st-lbl">WhatsApp number</label>
            <input className="st-in" value={f.whatsAppNumber ?? ""} onChange={(e) => set("whatsAppNumber", e.target.value)} />
          </div>
          <div>
            <label className="st-lbl">Water rate (KES/unit)</label>
            <input className="st-in" type="number" min={0} value={f.waterRatePerUnitKes}
              onChange={(e) => set("waterRatePerUnitKes", Number(e.target.value))} />
          </div>
          <div>
            <label className="st-lbl">SMS sender ID</label>
            <input className="st-in" maxLength={11} placeholder="ACACIA" value={f.smsSenderId ?? ""}
              onChange={(e) => set("smsSenderId", e.target.value.toUpperCase())} />
            <p className="st-muted" style={{ fontSize: 11, margin: "5px 0 0" }}>
              What tenants see instead of a number. Max 11 characters, registered with Africa&apos;s Talking.
            </p>
          </div>
          <div>
            <label className="st-lbl">Email from address</label>
            <input className="st-in" placeholder="rent@acacia.co.ke" value={f.emailFrom ?? ""}
              onChange={(e) => set("emailFrom", e.target.value)} />
            <p className="st-muted" style={{ fontSize: 11, margin: "5px 0 0" }}>
              Where statements and invites appear to come from.
            </p>
          </div>
          <div>
            <label className="st-lbl">SMS receipts</label>
            <label style={{ display: "flex", alignItems: "center", gap: 9, padding: "9px 0", cursor: "pointer" }}>
              <input type="checkbox" checked={!!f.smsReceiptsEnabled}
                onChange={(e) => set("smsReceiptsEnabled", e.target.checked)}
                style={{ width: 16, height: 16, accentColor: "#12786E", cursor: "pointer" }} />
              <span style={{ fontSize: 13 }}>Text a receipt on every matched payment</span>
            </label>
            <p className="st-muted" style={{ fontSize: 11, margin: "1px 0 0" }}>
              Every competitor does this. Turning it off saves SMS cost — and goodwill.
            </p>
          </div>
        </div>
      </div>

      {sub?.exists && (
        <div className="st-card" id="subscription" style={{ marginTop: 16 }}>
          <div className="st-card-head"><h2>Subscription</h2><span className={`st-tag ${sub.status === "Active" ? "st-tag--ok" : "st-tag--warn"}`}>{sub.status}</span></div>
          <div style={{ display: "flex", gap: 20, alignItems: "center", flexWrap: "wrap" }}>
            <div>
              <div className="st-strong" style={{ fontSize: 17 }}>{sub.plan} · KES {sub.priceKes.toLocaleString("en-KE")}/mo</div>
              <div className="st-muted" style={{ fontSize: 12.5, marginTop: 4 }}>
                {sub.unitsUsed} of {sub.unitLimit ?? "∞"} units used{sub.atLimit ? " — at your limit" : ""}
              </div>
              {sub.unitLimit && (
                <div style={{ width: 240, height: 7, background: "var(--paper)", borderRadius: 99, marginTop: 8, overflow: "hidden" }}>
                  <div style={{ width: `${Math.min(100, (sub.unitsUsed / sub.unitLimit) * 100)}%`, height: "100%", background: sub.atLimit ? "#C0392B" : "var(--teal)", borderRadius: 99 }} />
                </div>
              )}
            </div>
            <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
              {["starter", "growth", "agency"].filter((c) => c !== sub.planCode).map((c) => (
                <button key={c} className="st-btn st-btn--ghost" onClick={() => switchPlan(c)}>Switch to {c}</button>
              ))}
            </div>
          </div>

          <div className="st-muted" style={{ fontSize: 12.5, marginTop: 12 }}>
            {sub.locked ? <span style={{ color: "#8A1F14", fontWeight: 600 }}>{sub.lockReason}</span>
              : sub.status === "Trialing" && sub.trialEndsAt ? <>Free trial until {new Date(sub.trialEndsAt).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" })}.</>
              : sub.currentPeriodEnd ? <>Paid until {new Date(sub.currentPeriodEnd).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" })}.</>
              : null}
          </div>

          <div style={{ marginTop: 14, padding: 14, borderRadius: 12, background: "var(--paper)" }}>
            {sub.pendingReference ? (
              <div style={{ fontSize: 13 }}>
                <span className="st-tag st-tag--warn">Awaiting confirmation</span>{" "}
                Payment <b style={{ fontFamily: "ui-monospace,monospace" }}>{sub.pendingReference}</b> is being checked — usually within a few hours.
              </div>
            ) : (
              <>
                <div className="st-strong" style={{ fontSize: 13.5, marginBottom: 6 }}>Pay KES {sub.priceKes.toLocaleString("en-KE")} by M-Pesa</div>
                <ol style={{ margin: "0 0 10px 18px", padding: 0, fontSize: 12.5, lineHeight: 1.7 }}>
                  <li>Lipa na M-Pesa → Paybill {sub.paybill ? <b>{sub.paybill}</b> : <i>(number from NyumbaPro support)</i>}</li>
                  <li>Account: <b>{sub.paybillAccount || "your company name"}</b></li>
                  <li>Enter the M-Pesa code from the SMS below.</li>
                </ol>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <input className="st-in" style={{ maxWidth: 220, textTransform: "uppercase", fontFamily: "ui-monospace,monospace" }}
                    placeholder="e.g. SLK4H7XQ2P" value={payRef} onChange={(e) => setPayRef(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} />
                  <button className="st-btn" disabled={payRef.length < 8} onClick={claimPayment}>I've paid</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <div className="st-card" style={{ marginTop: 16 }}>
        <div className="st-card-head"><h2>Team invites</h2><span className="st-muted" style={{ fontSize: 11.5 }}>token links — email them in production</span></div>
        {invites.map((i) => (
          <div key={i.id} className="st-row" style={{ display: "grid", gridTemplateColumns: "1.3fr 1.3fr .8fr 1.6fr", gap: 12, alignItems: "center" }}>
            <span className="st-strong">{i.fullName}</span>
            <span className="st-muted">{i.email}</span>
            <span><span className="st-tag st-tag--warn">{i.role}</span></span>
            <span className="st-muted" style={{ fontSize: 11.5, fontFamily: "ui-monospace,monospace", overflow: "hidden", textOverflow: "ellipsis" }}>/accept-invite?token={i.token}</span>
          </div>
        ))}
        <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1.4fr 1fr auto", gap: 10, alignItems: "flex-end", marginTop: 12 }}>
          <div><label className="st-lbl">Full name</label><input className="st-in" value={invForm.fullName} onChange={(e) => setInvForm({ ...invForm, fullName: e.target.value })} /></div>
          <div><label className="st-lbl">Email</label><input className="st-in" value={invForm.email} onChange={(e) => setInvForm({ ...invForm, email: e.target.value })} /></div>
          <div>
            <label className="st-lbl">Role</label>
            <select className="st-in" value={invForm.role} onChange={(e) => setInvForm({ ...invForm, role: e.target.value })}>
              {["Manager", "Accountant", "Director", "Admin"].map((r) => <option key={r}>{r}</option>)}
            </select>
          </div>
          <button className="st-btn" disabled={!invForm.email || !invForm.fullName} onClick={sendInvite}>+ Invite</button>
        </div>
      </div>

      <div className="st-card" style={{ marginTop: 16 }}>
        <div className="st-card-head"><h2>Charge types</h2><span className="st-muted" style={{ fontSize: 11.5 }}>billed monthly on every occupied unit · VAT added as its own line</span></div>
        {charges.map((c) => (
          <div key={c.id} className="st-row" style={{ display: "grid", gridTemplateColumns: "1.4fr .8fr 1fr .8fr auto", gap: 12, alignItems: "center" }}>
            <span className="st-strong">{c.name}</span>
            <span className="st-muted" style={{ fontFamily: "ui-monospace,monospace", fontSize: 12 }}>{c.code}</span>
            <span className="st-num">{c.defaultAmount > 0 ? `KES ${c.defaultAmount.toLocaleString("en-KE")}` : "—"}</span>
            <span>{c.isVatApplicable ? <span className="st-tag st-tag--warn">VAT</span> : <span className="st-muted" style={{ fontSize: 12 }}>no VAT</span>}</span>
            <span className="st-r"><button className="st-btn st-btn--danger" onClick={() => delCharge(c.id)}>Delete</button></span>
          </div>
        ))}
        <div style={{ display: "grid", gridTemplateColumns: "1.4fr .8fr 1fr auto auto", gap: 10, alignItems: "flex-end", marginTop: 14 }}>
          <div><label className="st-lbl">Name</label><input className="st-in" value={ctForm.name} onChange={(e) => setCtForm({ ...ctForm, name: e.target.value })} placeholder="Parking" /></div>
          <div><label className="st-lbl">Code</label><input className="st-in" value={ctForm.code} onChange={(e) => setCtForm({ ...ctForm, code: e.target.value })} placeholder="PARK" /></div>
          <div><label className="st-lbl">Default (KES)</label><input className="st-in" value={ctForm.defaultAmount} onChange={(e) => setCtForm({ ...ctForm, defaultAmount: e.target.value })} /></div>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, paddingBottom: 10 }}><input type="checkbox" checked={ctForm.isVatApplicable} onChange={(e) => setCtForm({ ...ctForm, isVatApplicable: e.target.checked })} />VAT</label>
          <button className="st-btn" disabled={!ctForm.name || !ctForm.code} onClick={addCharge}>+ Add</button>
        </div>
      </div>

      <div className="st-card" style={{ marginTop: 16 }}>
        <div className="st-card-head">
          <h2>Outbound messages</h2>
          <Link className="st-link" href="/messages" style={{ fontSize: 11.5 }}>Open the full outbox →</Link>
        </div>
        {msgs.length === 0 && <p className="st-empty">Nothing sent yet. Post a notice, run debt escalation, or simulate a Paybill payment.</p>}
        {msgs.map((m) => (
          <div key={m.id} className="st-msg">
            <span className="st-tag st-tag--warn" style={{ flex: "none" }}>{m.context}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="st-muted" style={{ fontSize: 11 }}>{m.channel} → {m.to} · {m.status}</div>
              <div style={{ fontSize: 12.5, lineHeight: 1.45 }}>{m.body}</div>
            </div>
          </div>
        ))}
      </div>

      {toast && <div className="st-toast">{toast}</div>}
      <style dangerouslySetInnerHTML={{ __html: `.st-msg { display:flex; gap:12px; align-items:flex-start; padding:10px 4px; border-bottom:1px solid var(--paper); }` }} />
    </div>
  );
}
