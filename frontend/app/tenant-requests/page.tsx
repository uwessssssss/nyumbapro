"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { staffStyles } from "@/lib/staffTheme";
import { useDialog } from "@/components/Dialogs";
import { EmptyState } from "@/components/DataViz";
import { Icon } from "@/components/Icons";

type Tab = "renewals" | "messages";

/**
 * Staff workspace for the two tenant-portal conversations: lease renewal requests
 * and general messages. Pending/open items float to the top so nothing a tenant
 * asked for lapses silently. Manager-scoped on the backend.
 */
export default function TenantRequestsPage() {
  const dlg = useDialog();
  const [tab, setTab] = useState<Tab>("renewals");
  const [renewals, setRenewals] = useState<Awaited<ReturnType<typeof api.staffRenewals>> | null>(null);
  const [messages, setMessages] = useState<Awaited<ReturnType<typeof api.staffMessages>> | null>(null);
  const [loading, setLoading] = useState(true);
  const { toast, flash } = useToast();
  async function load() {
    setLoading(true);
    try {
      const [r, m] = await Promise.all([api.staffRenewals(), api.staffMessages()]);
      setRenewals(r); setMessages(m);
    } catch (e) { flash((e as Error).message); }
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function decide(id: string, approve: boolean, tenant: string) {
    const res = await dlg.form({
      title: approve ? `Approve renewal for ${tenant}?` : `Decline renewal for ${tenant}?`,
      body: approve
        ? "Records the approval. Action the new term with a rent review on their lease."
        : "The tenant will see this decision and your note.",
      fields: [{ name: "note", label: approve ? "Note (optional)" : "Reason (optional)", type: "textarea", hint: "Shown to the tenant" }],
      confirmLabel: approve ? "Approve" : "Decline",
      tone: approve ? "default" : "danger",
    });
    if (!res) return;
    try {
      const r = approve ? await api.approveRenewal(id, res.note || undefined) : await api.declineRenewal(id, res.note || undefined);
      flash((r as { message: string }).message); await load();
    } catch (e) { flash((e as Error).message); }
  }

  async function reply(id: string, tenant: string) {
    const res = await dlg.form({
      title: `Reply to ${tenant}`,
      fields: [{ name: "reply", label: "Your reply", type: "textarea", required: true }],
      confirmLabel: "Send reply",
    });
    if (!res) return;
    try { const r = await api.replyToMessage(id, res.reply); flash((r as { message: string }).message); await load(); }
    catch (e) { flash((e as Error).message); }
  }

  async function closeThread(id: string) {
    try { const r = await api.closeMessage(id); flash((r as { message: string }).message); await load(); }
    catch (e) { flash((e as Error).message); }
  }

  const dt = (iso: string) => new Date(iso).toLocaleDateString("en-KE", { day: "2-digit", month: "short", year: "2-digit" });

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />
      <header className="st-head">
        <div>
          <p className="st-eyebrow">Tenant requests</p>
          <h1 className="st-title">Renewals &amp; messages</h1>
          <p className="st-sub">What tenants have asked for from their portal — extensions and questions. Pending items are up top.</p>
        </div>
      </header>

      <div className="st-rtabs">
        <button className={`st-rtab ${tab === "renewals" ? "is-on" : ""}`} onClick={() => setTab("renewals")}>
          Renewals{renewals && renewals.pending > 0 && <span className="st-badge">{renewals.pending}</span>}
        </button>
        <button className={`st-rtab ${tab === "messages" ? "is-on" : ""}`} onClick={() => setTab("messages")}>
          Messages{messages && messages.open > 0 && <span className="st-badge">{messages.open}</span>}
        </button>
      </div>

      {loading && <div className="st-card"><p className="st-empty">Loading…</p></div>}

      {/* ── Renewals ── */}
      {!loading && tab === "renewals" && renewals && (
        <div className="st-card">
          {renewals.items.length === 0 ? (
            <EmptyState icon={<Icon name="book" size={20} />} title="No renewal requests"
              hint="When a tenant asks to extend their lease from the portal, it shows up here for you to approve or decline." />
          ) : (
            <>
              <div className="st-thead" style={{ display: "grid", gridTemplateColumns: "1.4fr .8fr 1fr 1.1fr auto", gap: 12 }}>
                <span>Tenant</span><span>Unit</span><span>Extend</span><span>Status</span><span />
              </div>
              {renewals.items.map((r) => (
                <div key={r.id} className="st-row" style={{ display: "grid", gridTemplateColumns: "1.4fr .8fr 1fr 1.1fr auto", gap: 12, alignItems: "center" }}>
                  <div>
                    <span className="st-strong">{r.tenantName}</span>
                    {r.tenantNote && <div className="st-muted" style={{ fontSize: 11.5, marginTop: 2 }}>&ldquo;{r.tenantNote}&rdquo;</div>}
                    {r.staffNote && <div className="st-muted" style={{ fontSize: 11.5, marginTop: 2, fontStyle: "italic" }}>You: {r.staffNote}</div>}
                  </div>
                  <span className="st-num">{r.unitNumber}</span>
                  <span style={{ fontSize: 12.5 }}>+{r.requestedMonths}mo<div className="st-muted" style={{ fontSize: 11 }}>to {dt(r.proposedEndDate)}</div></span>
                  <span>
                    <span className={`st-tag ${r.status === "Approved" ? "st-tag--ok" : r.status === "Declined" ? "st-tag--neg" : "st-tag--warn"}`}>{r.status}</span>
                    <div className="st-muted" style={{ fontSize: 10.5, marginTop: 2 }}>{dt(r.createdAt)}</div>
                  </span>
                  <span className="st-r" style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                    {r.status === "Pending" ? (
                      <>
                        <button className="st-btn st-btn--soft" onClick={() => decide(r.id, true, r.tenantName)}>Approve</button>
                        <button className="st-btn st-btn--danger" onClick={() => decide(r.id, false, r.tenantName)}>Decline</button>
                      </>
                    ) : <span className="st-muted" style={{ fontSize: 11.5 }}>Resolved</span>}
                  </span>
                </div>
              ))}
            </>
          )}
        </div>
      )}

      {/* ── Messages ── */}
      {!loading && tab === "messages" && messages && (
        <div className="st-card">
          {messages.items.length === 0 ? (
            <EmptyState icon={<Icon name="megaphone" size={20} />} title="No messages"
              hint="General questions tenants send from the portal land here. Repairs go to Work orders instead." />
          ) : (
            messages.items.map((m) => (
              <div key={m.id} className="st-msg">
                <div className="st-msg-head">
                  <div>
                    <span className="st-strong">{m.subject}</span>
                    <span className="st-muted" style={{ fontSize: 12, marginLeft: 8 }}>{m.tenantName} · {m.unitNumber}</span>
                  </div>
                  <span className={`st-tag ${m.status === "Open" ? "st-tag--warn" : m.status === "Answered" ? "st-tag--ok" : "st-tag--muted"}`}>{m.status}</span>
                </div>
                <p className="st-msg-body">{m.body}</p>
                {m.staffReply && (
                  <div className="st-msg-reply">
                    <span className="st-msg-reply-by">{m.repliedBy} replied</span>
                    <p>{m.staffReply}</p>
                  </div>
                )}
                <div className="st-msg-actions">
                  <span className="st-muted" style={{ fontSize: 11 }}>{dt(m.createdAt)}</span>
                  <div style={{ display: "flex", gap: 6 }}>
                    {m.status !== "Closed" && <button className="st-btn st-btn--soft" onClick={() => reply(m.id, m.tenantName)}>{m.staffReply ? "Reply again" : "Reply"}</button>}
                    {m.status !== "Closed" && <button className="st-btn st-btn--ghost" onClick={() => closeThread(m.id)}>Close</button>}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {toast && <div className="st-toast">{toast}</div>}

      <style dangerouslySetInnerHTML={{ __html: `
        .st-badge { display:inline-flex; align-items:center; justify-content:center; min-width:18px; height:18px; padding:0 5px; margin-left:7px; border-radius:99px; background:var(--clay, #C56A3E); color:#fff; font-size:11px; font-weight:700; }
        .st-msg { border:1px solid var(--line); border-radius:14px; padding:15px 16px; margin-bottom:12px; }
        .st-msg-head { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; margin-bottom:8px; }
        .st-msg-body { font-size:13px; color:var(--ink); line-height:1.55; margin:0; white-space:pre-wrap; }
        .st-msg-reply { margin-top:12px; padding:11px 13px; background:var(--teal3, #EAF4F2); border-radius:11px; }
        .st-msg-reply-by { font-size:11px; font-weight:700; color:var(--teal, #0B5C55); }
        .st-msg-reply p { font-size:12.5px; color:var(--ink); margin:4px 0 0; line-height:1.5; white-space:pre-wrap; }
        .st-msg-actions { display:flex; justify-content:space-between; align-items:center; margin-top:12px; }
      ` }} />
    </div>
  );
}
