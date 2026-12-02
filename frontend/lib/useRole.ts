"use client";

import { useEffect, useState } from "react";

/** The signed-in user's role, fetched once. Backend [Authorize] remains the
 *  law — this only prevents showing buttons that would 403. */
export function useRole(): string | null {
  const [role, setRole] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/auth/me").then((r) => (r.ok ? r.json() : null))
      .then((m) => setRole(m?.role ?? null)).catch(() => {});
  }, []);
  return role;
}
