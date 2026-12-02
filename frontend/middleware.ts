import { NextRequest, NextResponse } from "next/server";

/**
 * Route protection. Reads the np_token cookie; if missing, bounces to /login.
 * Role-gating is enforced on the backend (every API call is [Authorize]'d), and
 * here we do a lightweight decode of the JWT payload to hide pages a role
 * shouldn't see. The cookie is httpOnly so JS can't read it — but middleware
 * runs on the server edge and CAN, which is exactly where this check belongs.
 */
// Public surface — the front door. A stranger must be able to learn what
// NyumbaPro is and what it costs without an account.
const PUBLIC = ["/login", "/signup", "/accept-invite", "/home", "/pricing"];

// Which roles may see which path prefix.
const RULES: { prefix: string; roles: string[] }[] = [
  { prefix: "/portal", roles: ["Tenant"] },
  { prefix: "/owner", roles: ["Owner"] },
  { prefix: "/accounting", roles: ["Admin", "Accountant"] },
  { prefix: "/welcome", roles: ["Admin"] },   // the setup wizard is an owner-of-the-company screen
  { prefix: "/workorders", roles: ["Admin", "Manager", "Accountant", "Director"] },
  { prefix: "/tenant-requests", roles: ["Admin", "Manager", "Accountant"] },
  { prefix: "/messages", roles: ["Admin", "Manager", "Accountant", "Director"] },
  { prefix: "/receivables", roles: ["Admin", "Accountant", "Director"] },
  { prefix: "/ledger", roles: ["Admin", "Accountant", "Director"] },
  { prefix: "/bank", roles: ["Admin", "Accountant", "Director"] },
  { prefix: "/reports", roles: ["Admin", "Manager", "Accountant", "Director"] },
  { prefix: "/analytics", roles: ["Admin", "Manager", "Accountant", "Director"] },
  { prefix: "/settings", roles: ["Admin"] },
  { prefix: "/leasing", roles: ["Admin", "Manager", "Accountant"] },
  { prefix: "/audit", roles: ["Admin", "Accountant", "Director"] },
  { prefix: "/expenses", roles: ["Admin", "Manager", "Accountant"] },
  { prefix: "/units", roles: ["Admin", "Manager", "Accountant", "Director"] },
  { prefix: "/users", roles: ["Admin"] },
  { prefix: "/platform", roles: ["SuperAdmin"] },
  { prefix: "/director", roles: ["Director", "Admin"] },
  { prefix: "/broker", roles: ["Broker"] },
  { prefix: "/property-ops", roles: ["Admin", "Manager"] },
  { prefix: "/finance", roles: ["Admin", "Accountant", "Director"] },
  { prefix: "/compliance", roles: ["Admin", "Accountant"] },
  { prefix: "/payments", roles: ["Admin", "Accountant", "Manager"] },
  { prefix: "/collect", roles: ["Admin", "Accountant", "Manager"] },
  { prefix: "/properties", roles: ["Admin", "Manager", "Accountant", "Director"] },
  { prefix: "/tenants", roles: ["Admin", "Manager", "Accountant", "Director"] },
  { prefix: "/owners", roles: ["Admin", "Manager", "Accountant", "Director"] },
  { prefix: "/", roles: ["Admin", "Manager", "Accountant", "Director", "Owner", "Tenant", "Broker", "SuperAdmin"] },
];

function roleFromToken(token: string): string | null {
  try {
    // JWT uses base64URL, not standard base64. Decoded with atob, not Buffer:
    // middleware runs on the Edge runtime, where Node's Buffer isn't part of the
    // guaranteed API — and if this throws, the catch returns null and every user
    // loses role-based routing at once.
    const seg = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = seg + "=".repeat((4 - (seg.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
    const payload = JSON.parse(new TextDecoder().decode(bytes));
    return payload["http://schemas.microsoft.com/ws/2008/06/identity/claims/role"]
        ?? payload.role ?? null;
  } catch {
    return null;
  }
}

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.includes(pathname) || pathname.startsWith("/_next") || pathname.startsWith("/api")) {
    return NextResponse.next();
  }

  const token = req.cookies.get("np_token")?.value;
  if (!token) {
    // A signed-out visitor at the root gets the marketing site — REWRITTEN, not
    // redirected, so the URL stays "nyumbapro.app" and not "/home".
    if (pathname === "/") {
      const home = req.nextUrl.clone();
      home.pathname = "/home";
      return NextResponse.rewrite(home);
    }
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  const role = roleFromToken(token);
  // A token that won't decode is not trustworthy — send to login, don't allow through.
  if (!role) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  // Match on PATH BOUNDARIES, not raw prefixes: "/owner" must match "/owner" and
  // "/owner/statements" but NOT "/owners" — those are different features (the
  // landlord's own portal vs the staff owner directory). A raw startsWith sent
  // every staff member who clicked "Owners" to the operations dashboard, because
  // the first matching rule was the tenant-of-one owner portal.
  //
  // Longest match wins, so a specific rule always beats a more general one no
  // matter what order the rules are declared in.
  const matches = (pathname: string, prefix: string) =>
    pathname === prefix || pathname.startsWith(prefix.endsWith("/") ? prefix : prefix + "/");

  const rule = RULES
    .filter((r) => r.prefix !== "/" && matches(pathname, r.prefix))
    .sort((a, b) => b.prefix.length - a.prefix.length)[0]
    ?? RULES.find((r) => r.prefix === "/");
  if (rule && !rule.roles.includes(role)) {
    // Authenticated but not allowed → send to THIS ROLE's home. Never redirect a
    // path to itself — that's how ERR_TOO_MANY_REDIRECTS is born.
    const home =
      role === "SuperAdmin" ? "/platform" :
      role === "Broker" ? "/broker" :
      role === "Tenant" ? "/portal" :
      role === "Owner" ? "/owner" :
      role === "Director" ? "/director" : "/";
    if (home === pathname) return NextResponse.next();  // fail open to the page; APIs stay gated
    const url = req.nextUrl.clone();
    url.pathname = home;
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
