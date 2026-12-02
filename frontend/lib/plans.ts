"use client";

import { useEffect, useState } from "react";

export type Plan = { code: string; name: string; priceKes: number; unitLimit: number | null };

/**
 * The public pages must never sit on "Loading plans…". These mirror the seeded
 * plans and are replaced the moment the live list arrives — so a cold or
 * sleeping backend still shows a real price, and a price change on the platform
 * still wins.
 */
export const FALLBACK_PLANS: Plan[] = [
  { code: "starter", name: "Starter", priceKes: 2500, unitLimit: 20 },
  { code: "growth", name: "Growth", priceKes: 6500, unitLimit: 100 },
  { code: "agency", name: "Agency", priceKes: 15000, unitLimit: null },
];

export const PLAN_BLURB: Record<number, string> = {
  0: "A landlord with a block or two.",
  1: "An agency with staff, owners and an accountant.",
  2: "Large portfolios, many directors and owners.",
};

/** What every plan includes — the honest list, in the order a buyer cares. */
export const PLAN_FEATURES: string[] = [
  "Tenant statements: rent, service charge, water, penalties",
  "Cash, Till, agent & Paybill — with tenant “I’ve paid” confirmation",
  "Double-entry ledger, trial balance & month-end close",
  "Owner statements, MRI 7.5% & WHT per owner",
  "KRA eTIMS invoices",
  "Water meter billing & CSV import",
  "All seven roles, property-scoped, full audit trail",
];
export const PLAN_EXTRAS: Record<number, string[]> = {
  1: ["Director approvals & two-key write-offs", "5-level arrears escalation"],
  2: ["Unlimited properties", "Priority support"],
};

export function usePlans() {
  const [plans, setPlans] = useState<Plan[]>(FALLBACK_PLANS);
  useEffect(() => {
    let live = true;
    fetch("/api/signup/plans").then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (live && Array.isArray(d?.items) && d.items.length > 0) setPlans(d.items); })
      .catch(() => { /* keep the fallback */ });
    return () => { live = false; };
  }, []);
  return plans;
}
