"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * One line above every staff page when the account is read-only, or close to it.
 * Silent for tenants, owners, brokers and the platform (the endpoint 403s for them),
 * and silent when everything is paid up.
 */
type State = { status: string; locked: boolean; reason: string | null; daysLeft: number | null; pending: boolean; canPay: boolean };

const HIDDEN_ON = ["/login", "/signup", "/accept-invite", "/home", "/pricing", "/owner"];
const HIDDEN_PREFIX = ["/portal", "/broker", "/platform"]; // not staff: no subscription to show

export default function SubscriptionBanner() {
  const pathname = usePathname();
  const [s, setS] = useState<State | null>(null);

  const hidden = HIDDEN_ON.includes(pathname) || HIDDEN_PREFIX.some((p) => pathname.startsWith(p));
  useEffect(() => {
    if (hidden) return;
    fetch("/api/subscription/state", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then(setS)
      .catch(() => {});
  }, [pathname, hidden]);

  if (!s || hidden) return null;

  const soon = !s.locked && s.daysLeft !== null && s.daysLeft <= (s.status === "Trialing" ? 3 : 7);
  if (!s.locked && !soon) return null;

  const tone = s.locked ? "is-locked" : "is-soon";
  const text = s.pending
    ? "Payment received for confirmation — you'll be fully active once it's checked."
    : s.locked
      ? s.reason
      : s.status === "Trialing"
        ? `Your free trial ends in ${s.daysLeft} day${s.daysLeft === 1 ? "" : "s"}.`
        : `Your subscription is due — ${s.daysLeft} day${s.daysLeft === 1 ? "" : "s"} before the account turns read-only.`;

  return (
    <div className={`sub-bn ${tone}`} role="status">
      <span className="sub-bn-dot" aria-hidden />
      <span className="sub-bn-txt">{text}</span>
      {!s.pending && (s.canPay
        ? <Link className="sub-bn-cta" href="/settings#subscription">Pay now</Link>
        : <span className="sub-bn-note">Ask your administrator to renew.</span>)}
      <style dangerouslySetInnerHTML={{ __html: BANNER_CSS }} />
    </div>
  );
}

const BANNER_CSS = `
        .sub-bn { display: flex; align-items: center; gap: 10px; padding: 10px 22px; font-size: 13px;
          border-bottom: 1px solid; line-height: 1.4; }
        .is-soon { background: #FFF7E6; color: #7A4E12; border-color: #F1DDB4; }
        .is-locked { background: #FDECEA; color: #8A1F14; border-color: #F3C7C1; }
        .sub-bn-dot { width: 8px; height: 8px; border-radius: 99px; background: currentColor; flex: none; }
        .sub-bn-txt { flex: 1; min-width: 0; }
        .sub-bn .sub-bn-cta { flex: none; font-weight: 600; color: inherit; text-decoration: none;
          border: 1px solid currentColor; border-radius: 8px; padding: 5px 12px; }
        .sub-bn-note { flex: none; font-size: 12px; opacity: .85; }
        @media (max-width: 560px) { .sub-bn { padding: 10px 14px; font-size: 12.5px; } }
      `;
