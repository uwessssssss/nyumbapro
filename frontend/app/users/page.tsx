"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { staffStyles, rowDelay } from "@/lib/staffTheme";
import { Skeleton } from "@/components/TableKit";
import { EmptyState } from "@/components/DataViz";
import { Icon } from "@/components/Icons";
import Link from "next/link";

type UserRow = { id: string; fullName: string; email: string; role: string; status: string; lastLoginAt: string | null };
const ROLES = ["Admin", "Manager", "Accountant", "Director", "Owner", "Tenant"];

/** Team management: roles and access. Admin-only (safety rules — last admin,
 *  one Accountant — are enforced server-side). Invites live in Settings. */
export default function UsersPage() {
  const [rows, setRows] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const { toast, flash } = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  async function load() {
    try { setRows(await api.usersList()); }
    catch (e) { setErr((e as Error).message); } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    try { const r = await fn() as { message?: string }; flash(r?.message ?? "Done."); await load(); }
    catch (e) { flash((e as Error).message); } finally { setBusy(null); }
  }

  return (
    <div className="st" style={{ maxWidth: 880 }}>
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />
      <header className="st-head">
        <div>
          <p className="st-eyebrow">Team</p>
          <h1 className="st-title">Users &amp; roles</h1>
          <p className="st-sub">Change roles or suspend access. To add someone new, send an invite from <Link href="/settings" style={{ color: "var(--teal)" }}>Settings → Team invites</Link>.</p>
        </div>
      </header>

      {err && <div className="st-err" style={{ marginBottom: 14 }}>{err}</div>}

      <div className="st-card" style={{ padding: "6px 6px 10px" }}>
        <div className="st-thead st-us-grid">
          <span>Name</span><span>Email</span><span>Role</span><span>Last login</span><span>Status</span>
        </div>
        {loading && <Skeleton rows={4} cols="1.2fr 1.5fr 1fr .8fr .9fr" />}
        {!loading && rows.length === 0 && (
          <EmptyState icon={<Icon name="users" size={20} />} title="No team members yet"
            hint="Invite colleagues to give them access. Each person gets a role — Admin, Manager, Accountant or Director — that shapes what they can see and do." />
        )}
        {!loading && rows.map((u, i) => (
          <div key={u.id} className="st-row st-us-grid" style={rowDelay(i)}>
            <span className="st-strong">{u.fullName}</span>
            <span className="st-muted" style={{ fontSize: 12.5 }}>{u.email}</span>
            <span>
              <select className="st-in" style={{ maxWidth: 140, padding: "6px 8px", fontSize: 12.5 }} value={u.role}
                disabled={busy !== null}
                onChange={(e) => run("r" + u.id, () => api.changeRole(u.id, e.target.value))}>
                {ROLES.map((r) => <option key={r}>{r}</option>)}
              </select>
            </span>
            <span className="st-muted st-num" style={{ fontSize: 12 }}>
              {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleDateString("en-KE", { day: "numeric", month: "short" }) : "never"}
            </span>
            <span>
              {u.status === "Active"
                ? <button className="st-btn st-btn--danger" disabled={busy !== null} onClick={() => run("s" + u.id, () => api.changeStatus(u.id, "Suspended"))}>Suspend</button>
                : <button className="st-btn st-btn--soft" disabled={busy !== null} onClick={() => run("s" + u.id, () => api.changeStatus(u.id, "Active"))}>Reactivate</button>}
            </span>
          </div>
        ))}
      </div>

      {toast && <div className="st-toast">{toast}</div>}
      <style dangerouslySetInnerHTML={{ __html: `.st-us-grid { grid-template-columns: 1.2fr 1.5fr 1fr .8fr .9fr; }` }} />
    </div>
  );
}
