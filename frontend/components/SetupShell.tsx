"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { SetupStrip, useSetupSteps } from "./SetupProgress";

/**
 * Wraps page content so the setup strip can ride above it while onboarding is
 * unfinished. Deliberately narrow: Admins only, staff pages only, and never on
 * the wizard itself or the marketing site. Dismissal lasts for the session —
 * it's a nudge, not a nag, and it stops appearing for good once setup is done.
 */
export default function SetupShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [role, setRole] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);

  // Routes that own their own canvas — the strip would be an intruder.
  // Note the exact match on "/owner": the staff owners DIRECTORY lives at
  // "/owners", and a startsWith check would wrongly swallow it.
  const hidden =
    pathname === "/welcome" ||
    pathname === "/home" ||
    pathname === "/pricing" ||
    pathname === "/login" ||
    pathname === "/signup" ||
    pathname === "/owner" ||
    pathname.startsWith("/portal") ||
    pathname.startsWith("/broker") ||
    pathname.startsWith("/platform") ||
    pathname.startsWith("/accept-invite");

  // Re-check on navigation: the layout mounts once — usually on /login, before
  // sign-in — so a one-time check left role null and the strip never appeared.
  useEffect(() => {
    if (hidden) return;
    let alive = true;
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((m) => { if (alive) setRole(m?.role ?? null); })
      .catch(() => { if (alive) setRole(null); });
    return () => { alive = false; };
  }, [pathname, hidden]);

  const steps = useSetupSteps(role === "Admin");
  const show = role === "Admin" && !hidden;

  return (
    <>
      {show && (
        <div className="stp-wrap">
          <SetupStrip steps={steps} dismissed={dismissed} onDismiss={() => setDismissed(true)} />
          <style dangerouslySetInnerHTML={{ __html: `
            /* Match the staff canvas so the strip lines up with the page below it. */
            .stp-wrap { max-width:1200px; margin:0 auto; padding:20px 30px 0; }
            @media (max-width:920px){ .stp-wrap { padding:14px 14px 0; } }
          ` }} />
        </div>
      )}
      {children}
    </>
  );
}
