// Visual + runtime audit: every page, every role, desktop and phone.
// Run in CI after the API (demo seed) and `next start` are up:
//   node tools/audit/screens.mjs http://localhost:3000 ci-out/screens
// Writes one JPEG per page × viewport and report.md / report.json.
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const BASE = process.argv[2] || "http://localhost:3000";
const OUT = process.argv[3] || "screens";
fs.mkdirSync(OUT, { recursive: true });
const PASSWORD = "Password123!";

const ROLES = [
  { role: "public", email: null, pages: ["/login", "/signup", "/pricing", "/home"] },
  { role: "admin", email: "admin@acacia.co.ke", pages: [
    "/", "/welcome", "/properties", "/properties/:property", "/units", "/tenants", "/tenants/:tenant",
    "/owners", "/owners/:owner", "/leasing", "/payments", "/collect", "/receivables", "/accounting",
    "/ledger", "/bank", "/expenses", "/finance", "/reports", "/analytics", "/messages", "/workorders",
    "/property-ops", "/tenant-requests", "/compliance", "/audit", "/users", "/settings"] },
  { role: "accountant", email: "accountant@acacia.co.ke", pages: ["/", "/payments", "/accounting", "/ledger", "/receivables", "/bank"] },
  { role: "director", email: "director@acacia.co.ke", pages: ["/director", "/receivables", "/analytics"] },
  { role: "manager", email: "manager@acacia.co.ke", pages: ["/", "/properties", "/tenants", "/workorders", "/property-ops", "/tenant-requests"] },
  { role: "tenant", email: "mary@example.co.ke", pages: ["/portal"] },
  { role: "owner", email: "susan@example.com", pick: "Owner", pages: ["/owner"] },
  { role: "broker", email: "kevin@broker.co.ke", pages: ["/broker"] },
  { role: "platform", email: "root@nyumbapro.app", pages: [
    "/platform", "/platform/companies", "/platform/plans", "/platform/revenue", "/platform/health",
    "/platform/team", "/platform/activity"] },
];

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844, isMobile: true, hasTouch: true },
];

async function login(ctx, email, pick) {
  let r = await ctx.request.post(`${BASE}/api/auth/login`, { data: { email, password: PASSWORD } });
  let body = await r.json().catch(() => ({}));
  if (body.needsCompanySelection && pick) {
    const c = (body.companies || []).find((x) => x.role === pick);
    r = await ctx.request.post(`${BASE}/api/auth/login`, { data: { email, password: PASSWORD, companyId: c?.id } });
    body = await r.json().catch(() => ({}));
  }
  if (!r.ok()) throw new Error(`login ${email}: HTTP ${r.status()}`);
}

async function firstId(ctx, url) {
  const r = await ctx.request.get(`${BASE}${url}`);
  if (!r.ok()) return null;
  const j = await r.json();
  const list = Array.isArray(j) ? j : j.items || j.data || [];
  return list[0]?.id ?? null;
}

const results = [];
const browser = await chromium.launch();

for (const vp of VIEWPORTS) {
  for (const R of ROLES) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.isMobile, hasTouch: vp.hasTouch, deviceScaleFactor: 1 });
    try { if (R.email) await login(ctx, R.email, R.pick); }
    catch (e) { results.push({ role: R.role, vp: vp.name, page: "(login)", problems: [String(e.message)] }); await ctx.close(); continue; }

    const ids = {};
    if (R.pages.some((p) => p.includes(":"))) {
      ids.property = await firstId(ctx, "/api/properties");
      ids.tenant = await firstId(ctx, "/api/tenants");
      ids.owner = await firstId(ctx, "/api/owners");
    }

    for (const tpl of R.pages) {
      const url = tpl.replace(/:(\w+)/g, (_, k) => ids[k] ?? "missing");
      const page = await ctx.newPage();
      const problems = [];
      page.on("pageerror", (e) => problems.push(`JS crash: ${e.message.split("\n")[0]}`));
      page.on("console", (m) => { if (m.type() === "error" && !/favicon|Download the React DevTools|Failed to load resource/.test(m.text())) problems.push(`console: ${m.text().slice(0, 160)}`); });
      page.on("response", (res) => {
        const u = res.url();
        if (u.includes("/api/") && res.status() >= 400 && !(R.role === "public" && res.status() === 401))
          problems.push(`API ${res.status()} ${res.request().method()} ${u.replace(BASE, "").slice(0, 90)}`);
        else if (!u.includes("/api/") && res.status() >= 400)
          problems.push(`file ${res.status()} ${u.replace(BASE, "").slice(0, 90)}`);
      });
      let status = 0;
      try {
        const resp = await page.goto(`${BASE}${url}`, { waitUntil: "load", timeout: 30000 });
        status = resp?.status() ?? 0;
        await page.waitForTimeout(1800); // client fetches settle (no networkidle: pages poll)
      } catch (e) { problems.push(`navigation: ${e.message.split("\n")[0]}`); }

      const finalPath = new URL(page.url()).pathname;
      if (R.email && finalPath === "/login") problems.push("bounced to /login");
      if (status >= 400) problems.push(`page HTTP ${status}`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth).catch(() => 0);
      if (vp.name === "phone" && overflow > 2) problems.push(`sideways scroll on phone: ${overflow}px too wide`);
      const blank = await page.evaluate(() => (document.body?.innerText || "").trim().length < 20).catch(() => false);
      if (blank) problems.push("page is (nearly) empty");

      const file = `${vp.name}__${R.role}__${(tpl === "/" ? "home" : tpl.slice(1)).replace(/[/:]/g, "_")}.jpg`;
      await page.screenshot({ path: path.join(OUT, file), fullPage: true, type: "jpeg", quality: 55 }).catch(() => {});
      results.push({ role: R.role, vp: vp.name, page: tpl, url, finalPath, file, problems: [...new Set(problems)] });
      await page.close();
    }
    await ctx.close();
  }
}
await browser.close();

fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(results, null, 2));
const bad = results.filter((r) => r.problems.length);
const md = [`# Screen audit — ${results.length} page views, ${bad.length} with problems`, ""];
for (const r of bad) md.push(`- **${r.vp} · ${r.role} · ${r.page}**: ${r.problems.join(" · ")}`);
fs.writeFileSync(path.join(OUT, "report.md"), md.join("\n") + "\n");
console.log(md.slice(0, 80).join("\n"));
