"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import Link from "next/link";

export type SetupStep = {
  key: string;
  label: string;
  why: string;
  href: string;
  cta: string;
  done: boolean;
  icon: string;
};

/**
 * One definition of "what setup is left", shared by the wizard and the strip
 * that follows you around while it's unfinished. Kept in one place so the two
 * can never disagree about whether you're done.
 */
export function useSetupSteps(enabled = true) {
  const [steps, setSteps] = useState<SetupStep[] | null>(null);

  useEffect(() => {
    // Admin-only data: fetching it for other roles just produced four 403s per page.
    if (!enabled) return;
    let alive = true;
    (async () => {
      const [props, units, tenants, settings] = await Promise.all([
        api.properties().catch(() => ({ items: [] as unknown[] })),
        api.unitsList().catch(() => ({ items: [] as unknown[] })),
        api.tenants({ pageSize: 1 }).catch(() => ({ items: [] as unknown[] })),
        api.settings().catch(() => null),
      ]);
      if (!alive) return;
      const paybill = (settings as { mpesaPaybill?: string } | null)?.mpesaPaybill;
      setSteps([
        { key: "prop", label: "Add your first property", why: "Everything hangs off a property — units, leases, statements.",
          href: "/properties", cta: "Add a property", done: props.items.length > 0, icon: "building" },
        { key: "unit", label: "Bring in your units", why: "Import the spreadsheet you already keep — CSV, skips bad rows with a reason.",
          href: "/units", cta: "Import units", done: units.items.length > 0, icon: "door" },
        { key: "paybill", label: "Connect your M-Pesa paybill", why: "Without it, payments can't auto-match — this is the one that saves your evenings.",
          href: "/settings", cta: "Add paybill", done: !!paybill, icon: "card" },
        { key: "tenant", label: "Move in a tenant", why: "A lease turns a unit into rent: billing, arrears and the tenant's portal all start here.",
          href: "/units", cta: "Move someone in", done: tenants.items.length > 0, icon: "users" },
        { key: "team", label: "Invite your team", why: "Managers see only their property; accountants see the books. Nobody shares a login.",
          href: "/users", cta: "Invite people", done: false, icon: "user" },
      ]);
    })();
    return () => { alive = false; };
  }, [enabled]);

  return steps;
}

/**
 * The return path. Leaving the wizard to add a property used to strand you on
 * the properties page with no sense of progress and no way back except
 * remembering the nav link. This strip rides along until setup is finished:
 * it says what's done, names the next thing, and links straight to it.
 *
 * It shows only for Admins with setup outstanding, and never on the wizard
 * itself. Once every step is done it disappears for good.
 */
export function SetupStrip({ steps, dismissed, onDismiss }: {
  steps: SetupStep[] | null;
  dismissed: boolean;
  onDismiss: () => void;
}) {
  if (!steps || dismissed) return null;

  const done = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);
  if (!next) return null; // fully set up — nothing to nag about

  const pct = Math.round((done / steps.length) * 100);

  return (
    <div className="stp">
      <div className="stp-bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
      <div className="stp-body">
        <span className="stp-count">{done} of {steps.length} set up</span>
        <span className="stp-next">
          Next: <b>{next.label}</b>
        </span>
        <a className="stp-go" href={next.href}>{next.cta} →</a>
        <Link className="stp-all" href="/welcome">See all steps</Link>
        <button className="stp-x" onClick={onDismiss} aria-label="Hide setup progress for now">×</button>
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        .stp { position:relative; margin:0 0 14px; border:1px solid #CBE2DD; border-radius:13px;
          background:linear-gradient(135deg,#F2F8F6,#EAF4F2); overflow:hidden; }
        .stp-bar { height:3px; background:#DCEAE6; }
        .stp-bar > span { display:block; height:100%; background:linear-gradient(90deg,#12786E,#0B5C55);
          transition:width .6s cubic-bezier(.2,.7,.2,1); }
        .stp-body { display:flex; align-items:center; gap:14px; flex-wrap:wrap; padding:10px 14px; }
        .stp-count { font-size:11px; font-weight:700; letter-spacing:.05em; text-transform:uppercase; color:#0B5C55; }
        .stp-next { font-size:12.5px; color:#4A5754; }
        .stp-next b { color:#17211F; font-weight:600; }
        .stp-go { margin-left:auto; font-size:12.5px; font-weight:600; color:#0B5C55; text-decoration:none;
          padding:5px 11px; border-radius:8px; background:#fff; border:1px solid #CBE2DD; transition:border-color .15s, box-shadow .15s; }
        .stp-go:hover { border-color:#9FC7C1; box-shadow:0 2px 8px rgba(11,92,85,.12); }
        .stp-all { font-size:12px; color:#6B7772; text-decoration:none; }
        .stp-all:hover { color:#0B5C55; text-decoration:underline; }
        .stp-x { background:none; border:none; color:#8B958F; font-size:17px; line-height:1; cursor:pointer;
          padding:2px 4px; border-radius:6px; font-family:inherit; }
        .stp-x:hover { color:#17211F; }
        .stp-x:focus-visible, .stp-go:focus-visible { outline:2px solid #12786E; outline-offset:2px; }
        @media (max-width:620px){
          .stp-body { gap:9px; }
          .stp-go { margin-left:0; }
          .stp-all { display:none; }
        }
      ` }} />
    </div>
  );
}
