// Dev-mode probe: React's full hydration warning (exact text + component stack).
//   node hydration.mjs http://localhost:3001 > hydration.log
import { chromium } from "playwright";
const BASE = process.argv[2] || "http://localhost:3001";
const browser = await chromium.launch();
const ctx = await browser.newContext();
async function visit(path) {
  const page = await ctx.newPage();
  const msgs = [];
  page.on("console", (m) => { if (["error", "warning"].includes(m.type())) msgs.push(`[${m.type()}] ${m.text()}`); });
  page.on("pageerror", (e) => msgs.push(`[pageerror] ${e.message}`));
  await page.goto(BASE + path, { waitUntil: "load", timeout: 120000 }).catch((e) => msgs.push(`[nav] ${e.message}`));
  await page.waitForTimeout(4000);
  console.log(`\n===== ${path} =====\n` + msgs.filter((m) => /hydrat|did not match|server|Warning/i.test(m)).map((m) => m.slice(0, 1500)).join("\n---\n"));
  await page.close();
}
await visit("/login");
await visit("/pricing");
await ctx.request.post(`${BASE}/api/auth/login`, { data: { email: "admin@acacia.co.ke", password: "Password123!" } });
await visit("/");
await visit("/tenants");
await browser.close();
