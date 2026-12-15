"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { staffStyles, kes } from "@/lib/staffTheme";
import { useDialog } from "@/components/Dialogs";
import { Skeleton, usePager, Pager } from "@/components/TableKit";
import { useRole } from "@/lib/useRole";

type Box = Awaited<ReturnType<typeof api.outbox>>;

/** Every message the system has attempted, and what the provider said back. */
export default function MessagesPage() {
  const dlg = useDialog();
  const role = useRole();
  const canAct = role === "Admin" || role === "Accountant" || role === "Manager";
  const [box, setBox] = useState<Box | null>(null);
  const [channel, setChannel] = useState("all");
  const [status, setStatus] = useState("all");
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const { toast, flash } = useToast();
  async function load() {
    setLoading(true);
    try { setBox(await api.outbox({ channel, status })); }
    catch (e) { flash((e as Error).message); }
    setLoading(false);
  }
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [channel, status]);

  const pg = usePager(box?.items ?? [], 25);
  const s = box?.summary;

  async function test() {
    const res = await dlg.form({
      title: "Send a test message",
      body: "The fastest way to know whether your credentials actually work.",
      fields: [
        { name: "channel", label: "Channel (SMS or Email)", required: true, defaultValue: "SMS" },
        { name: "to", label: "To", required: true, placeholder: "0712345678 or you@company.co.ke" },
      ],
      confirmLabel: "Send test",
    });
    if (!res) return;
    try { const r = await api.testMessage({ channel: res.channel, to: res.to }) as { message: string }; flash(r.message); await load(); }
    catch (e) { flash((e as Error).message); }
  }

  const tag = (st: string) => st === "Sent" ? "st-tag--ok" : st === "Failed" ? "st-tag--neg" : st === "Simulated" ? "st-tag--warn" : "";

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />
      <header className="st-head">
        <div>
          <p className="st-eyebrow">Communications</p>
          <h1 className="st-title">Outbox</h1>
          <p className="st-sub">Every SMS and email this system has attempted — and the provider&apos;s answer. When a landlord asks &ldquo;did my tenant get the receipt?&rdquo;, this is where you look.</p>
        </div>
        {canAct && (
          <div style={{ display: "flex", gap: 8 }}>
            {role === "Admin" && <button className="st-btn st-btn--ghost" onClick={test}>Send test</button>}
            <button className="st-btn" onClick={async () => {
              try { const r = await api.retryFailedMessages() as { message: string }; flash(r.message); await load(); }
              catch (e) { flash((e as Error).message); }
            }}>Retry failed</button>
          </div>
        )}
      </header>

      {box && !box.providers.smsLive && (
        <div className="st-card" style={{ marginBottom: 14, borderColor: "var(--amber)", background: "#FDF7EC" }}>
          <b style={{ fontSize: 13.5 }}>Messages are being recorded, not delivered.</b>
          <p className="st-muted" style={{ fontSize: 12.5, margin: "5px 0 0", lineHeight: 1.55 }}>
            No {!box.providers.smsLive && !box.providers.emailLive ? "SMS or email" : !box.providers.smsLive ? "SMS" : "email"} credentials are configured,
            so everything below is marked <b>Simulated</b> — the message is real and addressed correctly, but nothing left the building.
            Add your Africa&apos;s Talking key under <code>Sms</code> and SMTP details under <code>Email</code> in <code>appsettings.json</code>,
            restart, then hit <b>Retry failed</b>.
          </p>
        </div>
      )}

      {s && (
        <div className="st-band" style={{ marginBottom: 14 }}>
          <div className="st-fig st-fig--teal"><span className="st-fig-l">Delivered</span><span className="st-fig-v">{s.sent}</span>
            <span className="st-fig-s">{s.simulated} simulated</span></div>
          <div className={`st-fig ${s.failed > 0 ? "st-fig--rose" : "st-fig--teal"}`}><span className="st-fig-l">Failed</span>
            <span className="st-fig-v">{s.failed}</span>
            <span className="st-fig-s">needing a retry</span></div>
          <div className="st-fig st-fig--sky"><span className="st-fig-l">SMS / Email</span><span className="st-fig-v">{s.sms} / {s.email}</span></div>
          <div className="st-fig st-fig--violet"><span className="st-fig-l">Cost this month</span><span className="st-fig-v">{kes(s.costThisMonthKes)}</span>
            <span className="st-fig-s">SMS isn&apos;t free</span></div>
        </div>
      )}

      <nav className="st-rtabs">
        {["all", "SMS", "Email"].map((c) => (
          <button key={c} className={`st-rtab ${channel === c ? "is-on" : ""}`} onClick={() => setChannel(c)}>{c === "all" ? "All channels" : c}</button>
        ))}
        <span style={{ width: 14 }} />
        {["all", "Sent", "Simulated", "Failed"].map((st) => (
          <button key={st} className={`st-rtab ${status === st ? "is-on" : ""}`} onClick={() => setStatus(st)}>{st === "all" ? "Any status" : st}</button>
        ))}
      </nav>

      <div className="st-card">
        {loading && <Skeleton rows={6} cols=".7fr 1.2fr 2fr .9fr .9fr" />}
        {!loading && pg.slice.length === 0 && <p className="st-empty">Nothing here yet. Receipts appear the moment a payment matches; reminders when you run the escalation ladder.</p>}
        {!loading && pg.slice.length > 0 && (
          <div className="st-thead" style={{ display: "grid", gridTemplateColumns: ".7fr 1.2fr 2fr .9fr .9fr", gap: 12 }}>
            <span>Channel</span><span>To</span><span>Message</span><span>Purpose</span><span>Status</span>
          </div>
        )}
        {!loading && pg.slice.map((m) => (
          <div key={m.id}>
            <div className="st-row" style={{ display: "grid", gridTemplateColumns: ".7fr 1.2fr 2fr .9fr .9fr", gap: 12, alignItems: "center", cursor: "pointer" }}
              onClick={() => setOpen(open === m.id ? null : m.id)}>
              <span><span className="st-tag">{m.channel}</span></span>
              <span className="st-num" style={{ fontSize: 12 }}>{m.to || "—"}</span>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 12.5 }}>{m.subject ? <b>{m.subject} · </b> : null}{m.body}</span>
              <span style={{ fontSize: 12 }}>{m.purpose}</span>
              <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <span className={`st-tag ${tag(m.status)}`}>{m.status}</span>
                {canAct && m.status === "Failed" && (
                  <button className="st-btn st-btn--soft" onClick={async (e) => {
                    e.stopPropagation();
                    try { const r = await api.retryMessage(m.id) as { message: string }; flash(r.message); await load(); }
                    catch (err) { flash((err as Error).message); }
                  }}>Retry</button>
                )}
              </span>
            </div>
            {open === m.id && (
              <div style={{ padding: "12px 14px", background: "#F7F9F8", borderBottom: "1px solid var(--line)", fontSize: 12.5 }}>
                <p style={{ margin: "0 0 9px", whiteSpace: "pre-line", lineHeight: 1.55 }}>{m.body}</p>
                <div style={{ display: "flex", gap: 18, flexWrap: "wrap", color: "var(--ink2)", fontSize: 11.5 }}>
                  <span>Queued {new Date(m.createdAt).toLocaleString("en-KE")}</span>
                  {m.sentAt && <span>Sent {new Date(m.sentAt).toLocaleString("en-KE")}</span>}
                  <span>Attempts: {m.attempts}</span>
                  {m.provider && <span>Via {m.provider}</span>}
                  {m.providerRef && <span>Ref {m.providerRef}</span>}
                  {m.costKes > 0 && <span>Cost {kes(m.costKes)}</span>}
                  {m.context && <span>{m.context}</span>}
                </div>
                {m.error && <p style={{ margin: "9px 0 0", color: "var(--neg)", fontSize: 12 }}>Error: {m.error}</p>}
              </div>
            )}
          </div>
        ))}
        <Pager {...pg} label="messages" />
      </div>

      {toast && <div className="st-toast">{toast}</div>}
    </div>
  );
}
