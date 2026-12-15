"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { api } from "@/lib/api";
import { Icon } from "@/components/Icons";
import Search from "@/components/Search";
import Link from "next/link";

interface Me { fullName: string; email: string; role: string; }

const HIDDEN_ON = ["/login", "/signup", "/accept-invite", "/home", "/pricing"];

export default function NavBar() {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  // Phone menu. Closes itself on navigation so a tapped link never leaves the
  // drawer covering the page it just opened.
  const [menu, setMenu] = useState(false);
  useEffect(() => { setMenu(false); }, [pathname]);
  useEffect(() => {
    document.body.style.overflow = menu ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [menu]);

  useEffect(() => {
    if (HIDDEN_ON.includes(pathname)) return;
    fetch("/api/auth/me").then((r) => (r.ok ? r.json() : null)).then(setMe).catch(() => {});
  }, [pathname]);

  if (HIDDEN_ON.includes(pathname)) return null;

  const role = me?.role;
  const isTenant = role === "Tenant";
  const isFinance = role === "Admin" || role === "Accountant";
  const canCollect = isFinance || role === "Manager";
  const isDirector = role === "Director";
  // Blueprint §3.7: Director is oversight-only — reports/analytics/finance/audit,
  // but not the operational CRUD screens. Managers/Accountants/Admin get those.
  const canOperate = role === "Admin" || role === "Manager" || role === "Accountant";
  const canSeeReports = canOperate || isDirector;
  const isPlatform = role === "SuperAdmin";
  const isBrokerRole = role === "Broker";

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  // ── PLATFORM CONSOLE: the system owner's own sidebar ──────────────────
  if (isPlatform) {
    const pfGroups: { title: string; items: { href: string; label: string; icon: string; exact?: boolean }[] }[] = [
      { title: "Console", items: [
        { href: "/platform", label: "Overview", icon: "target", exact: true },
        { href: "/platform/companies", label: "Companies", icon: "building" },
      ] },
      { title: "Business", items: [
        { href: "/platform/revenue", label: "Revenue", icon: "trending" },
        { href: "/platform/plans", label: "Plans & pricing", icon: "card" },
      ] },
      { title: "Operate", items: [
        { href: "/platform/team", label: "Platform team", icon: "users" },
        { href: "/platform/activity", label: "Activity", icon: "search" },
        { href: "/platform/health", label: "System health", icon: "shield" },
      ] },
    ];
    const ini = (me?.fullName ?? "").split(" ").map((w) => w[0]).slice(0, 2).join("");
    return (
      <>
        <aside className="sb sb--pf">
          <div className="sb-brand"><Link href="/platform">NyumbaPro <em>Platform</em></Link></div>
          <nav className="sb-nav">
            {pfGroups.map((g) => (
              <div key={g.title} className="sb-group">
                <p className="sb-group-title">{g.title}</p>
                {g.items.map((i) => {
                  const active = i.exact ? pathname === i.href : pathname.startsWith(i.href);
                  return (
                    <Link key={i.href} href={i.href} className={`sb-link ${active ? "is-on" : ""}`}>
                      <span className="sb-icon"><Icon name={i.icon} /></span>{i.label}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>
          <div className="sb-user">
            {me && (
              <div className="sb-user-row">
                <span className="sb-avatar">{ini}</span>
                <span className="sb-user-meta"><b>{me.fullName}</b><em>System owner</em></span>
              </div>
            )}
            <button className="sb-out" onClick={logout}>Sign out</button>
          </div>
        </aside>
        <style dangerouslySetInnerHTML={{ __html: `
          body { padding-left: 234px; background: #F6F8FA; }
          ::selection { background: rgba(52,211,153,.3); }
          .sb { position: fixed; inset: 0 auto 0 0; width: 234px; color: #C3CDDB;
                background: linear-gradient(180deg, #1B2637 0%, #131C2B 58%, #0D1421 100%);
                box-shadow: inset -1px 0 0 rgba(255,255,255,.05);
                display: flex; flex-direction: column; font-family: 'Inter', system-ui, sans-serif; z-index: 50; }
          .sb-brand { display: flex; align-items: center; padding: 18px 18px 14px; }
          .sb-brand > a { color: #F9FAFB; font-weight: 800; font-size: 15.5px; text-decoration: none;
                        display: flex; align-items: center; gap: 8px; }
          .sb-brand > a em { font-style: normal; font-weight: 600; font-size: 11px; color: #34D399;
                           border: 1px solid #1F5F4C; background: rgba(5,150,105,.14); padding: 2px 7px; border-radius: 999px; }
          .sb-brand > a::before { content: ""; width: 9px; height: 9px; border-radius: 3px; flex: none;
                                background: linear-gradient(135deg, #6EE7B7, #059669); box-shadow: 0 0 10px rgba(52,211,153,.55); }
          .sb-nav { flex: 1; overflow-y: auto; padding: 4px 12px 10px; }
          .sb-group { margin-bottom: 14px; }
          .sb-group-title { font-size: 10px; text-transform: uppercase; letter-spacing: .14em; color: #5C6B80; margin: 10px 8px 6px; font-weight: 700; }
          .sb-link { display: flex; align-items: center; gap: 10px; padding: 8.5px 10px; border-radius: 9px;
                     color: #AEBACB; font-size: 13px; text-decoration: none; margin-bottom: 2px;
                     transition: background .15s, color .15s, transform .15s; }
          .sb-link:hover { background: rgba(255,255,255,.05); color: #F1F5F9; transform: translateX(2px); }
          .sb-link.is-on { background: linear-gradient(135deg, #0E9F6E, #046C4E); color: #fff; font-weight: 600;
                           box-shadow: 0 4px 14px rgba(4,108,78,.4), inset 0 1px 0 rgba(255,255,255,.15); }
          .sb-icon { width: 20px; display: grid; place-items: center; opacity: .85; }
          .sb-link.is-on .sb-icon { opacity: 1; }
          .sb-user { padding: 14px 16px 16px; position: relative; }
          .sb-user::before { content: ""; position: absolute; top: 0; left: 14px; right: 14px; height: 1px;
                             background: linear-gradient(90deg, transparent, rgba(255,255,255,.14), transparent); }
          .sb-user-row { display: flex; align-items: center; gap: 10px; margin-bottom: 11px; }
          .sb-avatar { width: 34px; height: 34px; border-radius: 99px; color: #fff;
                       background: linear-gradient(135deg, #6EE7B7, #05715A);
                       box-shadow: 0 3px 10px rgba(5,150,105,.4), inset 0 1px 0 rgba(255,255,255,.25);
                       display: grid; place-items: center; font-size: 12.5px; font-weight: 800; flex: none; }
          .sb-user-meta { min-width: 0; }
          .sb-user-meta b { display: block; color: #F1F5F9; font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
          .sb-user-meta em { font-style: normal; font-size: 10.5px; color: #7A8AA0; text-transform: uppercase; letter-spacing: .08em; }
          .sb-out { width: 100%; background: none; border: 1px solid #2E3E55; color: #A7B6C9; border-radius: 9px;
                    padding: 8px; font-size: 12.5px; cursor: pointer; font-family: inherit; }
          .sb-out:hover { border-color: #4A6280; color: #F1F5F9; }
          .pf { padding: 26px 30px 72px !important; max-width: 1280px; margin: 0 auto; }
          @media (max-width: 920px) {
            body { padding-left: 0; }
            .sb { position: sticky; top: 0; inset: auto; width: 100%; flex-direction: row; align-items: center; height: auto; }
            .sb-brand { padding: 12px 14px; }
            .sb-nav { display: flex; overflow-x: auto; padding: 8px 6px; }
            .sb-group { display: flex; margin: 0; }
            .sb-group-title { display: none; }
            .sb-link { white-space: nowrap; padding: 7px 10px; }
            .sb-user { padding: 8px 12px; } .sb-user-row { display: none; }
            .pf { padding: 16px 14px 56px !important; }
          }
        ` }} />
      </>
    );
  }

  if (isBrokerRole) {
    return (
      <nav style={{ display: "flex", alignItems: "center", gap: 18, padding: "14px 26px", background: "#FDFCF8", borderBottom: "1px solid #ECE7DA", fontFamily: "'Inter',sans-serif" }}>
        <Link href="/broker" style={{ fontWeight: 800, fontSize: 15, color: "#15201D", textDecoration: "none" }}>NyumbaPro · Broker</Link>
        <div style={{ marginLeft: "auto", display: "flex", gap: 12, alignItems: "center", fontSize: 13 }}>
          {me && <span style={{ color: "#54655F" }}>{me.fullName} <span style={{ background: "#7A4E12", color: "#fff", padding: "2px 9px", borderRadius: 999, fontSize: 11, fontWeight: 600, marginLeft: 4 }}>{me.role}</span></span>}
          <button onClick={logout} style={{ background: "none", border: "1px solid #E0E6E3", borderRadius: 8, padding: "5px 11px", color: "#54655F", cursor: "pointer", fontSize: 12.5 }}>Sign out</button>
        </div>
      </nav>
    );
  }

  // Tenants get a minimal, warm-branded bar — not the staff toolbar.
  if (isTenant) {
    return (
      <nav style={{ borderBottom: "1px solid #EBE2D6", background: "#FFFCF8", padding: "12px 20px", display: "flex", alignItems: "center", maxWidth: 560, margin: "0 auto" }}>
        <span style={{ fontWeight: 700, color: "#C56A3E", fontFamily: "system-ui" }}>◆ NyumbaPro</span>
        <div style={{ marginLeft: "auto", display: "flex", gap: 12, alignItems: "center", fontSize: 13 }}>
          {me && <span style={{ color: "#756458" }}>{me.fullName.split(" ")[0]}</span>}
          <button onClick={logout} style={{ background: "none", border: "none", color: "#C56A3E", cursor: "pointer", fontSize: 13 }}>Sign out</button>
        </div>
      </nav>
    );
  }

  // Owners get a minimal indigo-branded bar — an investor's statement, not staff tooling.
  if (role === "Owner") {
    return (
      <nav style={{ borderBottom: "1px solid #E3E6EF", background: "#FBFBFD", padding: "12px 20px", display: "flex", alignItems: "center", maxWidth: 760, margin: "0 auto" }}>
        <span style={{ fontWeight: 700, color: "#232B4A", fontFamily: "system-ui" }}>◆ NyumbaPro</span>
        <div style={{ marginLeft: "auto", display: "flex", gap: 12, alignItems: "center", fontSize: 13 }}>
          {me && <span style={{ color: "#5C6478" }}>{me.fullName}</span>}
          <button onClick={logout} style={{ background: "none", border: "none", color: "#232B4A", cursor: "pointer", fontSize: 13 }}>Sign out</button>
        </div>
      </nav>
    );
  }

  // ── STAFF APP SHELL: fixed sidebar, grouped features, content offset ──────
  type Item = { href: string; label: string; icon: string; show: boolean; exact?: boolean };
  const groups: { title: string; items: Item[] }[] = [
    {
      title: "Operate",
      items: [
        { href: "/", label: "Operations", icon: "home", show: canOperate, exact: true },
        { href: "/properties", label: "Properties", icon: "building", show: canOperate || isDirector },
        { href: "/tenants", label: "Tenants", icon: "users", show: canOperate || isDirector },
        { href: "/owners", label: "Owners", icon: "users", show: canOperate || isDirector },
        { href: "/units", label: "Units", icon: "door", show: canOperate || isDirector },
        { href: "/leasing", label: "Leasing", icon: "megaphone", show: canOperate },
      ],
    },
    {
      title: "Money",
      items: [
        { href: "/payments", label: "Payments", icon: "card", show: canCollect },
        { href: "/collect", label: "Cash desk", icon: "receipt", show: canCollect },
        { href: "/accounting", label: "Accounting", icon: "book", show: isFinance },
        { href: "/workorders", label: "Work orders", icon: "wrench", show: canOperate || isDirector },
        { href: "/tenant-requests", label: "Requests", icon: "book", show: canOperate },
        { href: "/messages", label: "Outbox", icon: "megaphone", show: canOperate || isDirector },
        { href: "/receivables", label: "Receivables & rent roll", icon: "chart", show: isFinance || isDirector },
        { href: "/ledger", label: "General ledger", icon: "bank", show: isFinance || isDirector },
        { href: "/bank", label: "Bank reconciliation", icon: "calculator", show: isFinance || isDirector },
        { href: "/finance", label: "Write-offs & payouts", icon: "bank", show: isFinance || isDirector },
        { href: "/expenses", label: "Expenses", icon: "calculator", show: canOperate },
      ],
    },
    {
      title: "Oversight",
      items: [
        { href: "/director", label: "My dashboard", icon: "target", show: isDirector },
        { href: "/reports", label: "Reports", icon: "chart", show: canSeeReports },
        { href: "/analytics", label: "Analytics", icon: "trending", show: canSeeReports },
        { href: "/audit", label: "Audit trail", icon: "search", show: isFinance || isDirector },
        { href: "/compliance", label: "Compliance", icon: "shield", show: isFinance },
      ],
    },
    {
      title: "Admin",
      items: [
        { href: "/welcome", label: "Getting started", icon: "target", show: role === "Admin" },
        { href: "/users", label: "Users & roles", icon: "user", show: role === "Admin" },
        { href: "/property-ops", label: "Inspections & keys", icon: "wrench", show: role === "Admin" || role === "Manager" },
        { href: "/settings", label: "Settings", icon: "settings", show: role === "Admin" },
      ],
    },
  ];
  const initials = (me?.fullName ?? "").split(" ").map((w) => w[0]).slice(0, 2).join("");

  return (
    <>
      <aside className={`sb ${menu ? "is-open" : ""}`}>
        <div className="sb-brand">
          <Link href={isDirector ? "/director" : "/"}>NyumbaPro</Link>
          <div className="sb-brand-tools">
            {me && <Bell />}
            <button className="sb-burger" onClick={() => setMenu(!menu)}
              aria-label={menu ? "Close menu" : "Open menu"} aria-expanded={menu}>
              <span /><span /><span />
            </button>
          </div>
        </div>
        <nav className="sb-nav">
          <Search />
          {groups.map((g) => {
            const visible = g.items.filter((i) => i.show);
            if (visible.length === 0) return null;
            return (
              <div key={g.title} className="sb-group">
                <p className="sb-group-title">{g.title}</p>
                {visible.map((i) => {
                  const active = i.exact ? pathname === i.href : pathname.startsWith(i.href);
                  return (
                    <Link key={i.href} href={i.href} className={`sb-link ${active ? "is-on" : ""}`}>
                      <span className="sb-icon"><Icon name={i.icon} /></span>{i.label}
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>
        <div className="sb-user">
          {me && (
            <div className="sb-user-row">
              <span className="sb-avatar">{initials}</span>
              <span className="sb-user-meta">
                <b>{me.fullName}</b>
                <em>{me.role}</em>
              </span>
            </div>
          )}
          <button className="sb-out" onClick={logout}>Sign out</button>
        </div>
      </aside>

      <style dangerouslySetInnerHTML={{ __html: `
        /* ── app shell: offset the page content and make it fit well ── */
        body { padding-left: 234px;
          background:
            radial-gradient(900px 480px at 12% -8%, rgba(18,120,110,.07), transparent 60%),
            radial-gradient(800px 460px at 105% 0%, rgba(142,87,18,.05), transparent 55%),
            #F4F6F5;
          background-attachment: fixed; }
        ::selection { background: rgba(18,120,110,.22); }
        *::-webkit-scrollbar { width: 9px; height: 9px; }
        *::-webkit-scrollbar-thumb { background: #C9D3CE; border-radius: 99px; border: 2px solid #F4F6F5; }
        *::-webkit-scrollbar-thumb:hover { background: #AEBCB5; }
        *::-webkit-scrollbar-track { background: transparent; }
        .st { max-width: 1200px; margin: 0 auto; padding: 26px 30px 72px; }
        .dx { max-width: 1320px; margin: 0 auto; }

        .sb { position: fixed; inset: 0 auto 0 0; width: 234px; color: #C8D4CE;
              background: linear-gradient(180deg, #13251F 0%, #0E1C17 58%, #0B1713 100%);
              box-shadow: inset -1px 0 0 rgba(255,255,255,.045);
              display: flex; flex-direction: column; font-family: 'Inter', system-ui, sans-serif; z-index: 50; }
        .sb-brand { display: flex; align-items: center; justify-content: space-between; padding: 18px 18px 14px; }
        .sb-brand > a { color: #F2F6F3; font-weight: 800; font-size: 15.5px; text-decoration: none; letter-spacing: .01em;
                      display: flex; align-items: center; gap: 8px; }
        .sb-brand > a::before { content: ""; width: 9px; height: 9px; border-radius: 3px; flex: none;
                              background: linear-gradient(135deg, #2FBF9C, #0E7C66);
                              box-shadow: 0 0 10px rgba(47,191,156,.5); }
        .sb-nav { flex: 1; overflow-y: auto; padding: 4px 12px 10px; scrollbar-width: thin; }
        .sb-group { margin-bottom: 14px; }
        .sb-group-title { font-size: 10px; text-transform: uppercase; letter-spacing: .14em; color: #5F7A6F; margin: 10px 8px 6px; font-weight: 700; }
        .sb-link { display: flex; align-items: center; gap: 10px; padding: 8.5px 10px; border-radius: 9px;
                   color: #B7C6BF; font-size: 13px; text-decoration: none; margin-bottom: 2px;
                   transition: background .15s, color .15s, transform .15s; }
        .sb-link:hover { background: rgba(255,255,255,.05); color: #EAF1ED; transform: translateX(2px); }
        .sb-link.is-on { background: linear-gradient(135deg, #12907A, #0C6D59); color: #fff; font-weight: 600;
                         box-shadow: 0 4px 14px rgba(14,124,102,.35), inset 0 1px 0 rgba(255,255,255,.14); }
        .sb-icon { width: 20px; display: grid; place-items: center; opacity: .85; }
        .sb-link.is-on .sb-icon { opacity: 1; }
        .sb-user { padding: 14px 16px 16px; position: relative; }
        .sb-user::before { content: ""; position: absolute; top: 0; left: 14px; right: 14px; height: 1px;
                           background: linear-gradient(90deg, transparent, rgba(255,255,255,.14), transparent); }
        .sb-user-row { display: flex; align-items: center; gap: 10px; margin-bottom: 11px; }
        .sb-avatar { width: 34px; height: 34px; border-radius: 99px; color: #fff;
                     background: linear-gradient(135deg, #2FBF9C, #0B5C4A);
                     box-shadow: 0 3px 10px rgba(14,124,102,.4), inset 0 1px 0 rgba(255,255,255,.25);
                     display: grid; place-items: center; font-size: 12.5px; font-weight: 800; flex: none; }
        .sb-user-meta { min-width: 0; }
        .sb-user-meta b { display: block; color: #EDF3EF; font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .sb-user-meta em { font-style: normal; font-size: 10.5px; color: #7E958A; text-transform: uppercase; letter-spacing: .08em; }
        .sb-out { width: 100%; background: none; border: 1px solid #2C443C; color: #A9BCB2; border-radius: 9px;
                  padding: 8px; font-size: 12.5px; cursor: pointer; font-family: inherit; }
        .sb-out:hover { border-color: #4B6A5E; color: #EAF1ED; }

        .sb-brand-tools { display: flex; align-items: center; gap: 8px; }
        .sb-burger { display: none; width: 34px; height: 34px; border-radius: 10px; cursor: pointer;
                     background: #1A2E28; border: 1px solid #2C443C; padding: 0;
                     flex-direction: column; align-items: center; justify-content: center; gap: 4px; }
        .sb-burger span { display: block; width: 15px; height: 1.6px; border-radius: 2px; background: #DDE7E2;
                          transition: transform .22s ease, opacity .18s ease; }
        .sb.is-open .sb-burger span:nth-child(1) { transform: translateY(5.6px) rotate(45deg); }
        .sb.is-open .sb-burger span:nth-child(2) { opacity: 0; }
        .sb.is-open .sb-burger span:nth-child(3) { transform: translateY(-5.6px) rotate(-45deg); }
        .sb-burger:focus-visible, .sb-link:focus-visible, .sb-out:focus-visible { outline: 2px solid #2FBF9C; outline-offset: 2px; }

        /* ── phone & small tablet: a calm top bar; everything else lives in a
              full-height menu. The old sideways-scrolling strip clipped the
              search box and hid 20+ links off-screen with no hint they existed. */
        @media (max-width: 920px) {
          body { padding-left: 0; }
          .st { padding: 16px 14px 56px; }
          .sb { position: sticky; top: 0; inset: auto; width: 100%; height: auto; }
          .sb-brand { padding: 10px 14px; }
          .sb-burger { display: flex; }
          .sb-nav, .sb-user { display: none; }
          .sb.is-open { position: fixed; inset: 0; height: 100dvh; }
          .sb.is-open .sb-nav { display: block; padding: 6px 14px 12px; animation: sbIn .22s ease both; }
          .sb.is-open .sb-user { display: block; }
          .sb.is-open .sb-link { padding: 11px 12px; font-size: 14.5px; }
          .sb-link:hover { transform: none; }
          .sb-search kbd { display: none; }
        }
        @keyframes sbIn { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }
        @media (prefers-reduced-motion: reduce) { .sb.is-open .sb-nav { animation: none; } .sb-burger span { transition: none; } }
      ` }} />
    </>
  );
}

/** "What needs me today" — role-aware feed, refreshed each minute. */
function Bell() {
  const [open, setOpen] = useState(false);
  const [feed, setFeed] = useState<{ count: number; items: { severity: string; title: string; detail: string; href: string }[] } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    const load = () => api.notifications().then((d) => { if (live) setFeed(d); }).catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => { live = false; clearInterval(t); };
  }, []);

  // It used to stay open until you clicked the bell again. Close on an outside
  // click or Escape, like every other popover.
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", off); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", esc); };
  }, [open]);

  const count = feed?.count ?? 0;
  const urgent = feed?.items.filter((n) => n.severity === "urgent").length ?? 0;

  return (
    <div ref={wrap} style={{ position: "relative" }}>
      <button className={`bl-btn ${open ? "is-on" : ""}`} onClick={() => setOpen(!open)} aria-label={`Notifications${count ? `, ${count}` : ""}`} aria-expanded={open}>
        <Icon name="bell" size={16} />
        {count > 0 && <span className={`bl-count ${urgent ? "is-urgent" : ""}`}>{count > 99 ? "99+" : count}</span>}
      </button>
      {open && (
        <div className="bell-pop" role="dialog" aria-label="Needs your attention">
          <div className="bl-head">
            <b>Needs your attention</b>
            {count > 0 ? <span>{urgent > 0 ? `${urgent} urgent · ` : ""}{count} total</span> : <span>all clear</span>}
          </div>
          <div className="bl-list">
            {(!feed || feed.items.length === 0) && (
              <div className="bl-empty"><span>✓</span>Nothing needs you right now.</div>
            )}
            {feed?.items.map((n, i) => (
              <Link key={i} href={n.href} className={`bl-item is-${n.severity}`} onClick={() => setOpen(false)}>
                <span className="bl-dot" />
                <span className="bl-txt"><b>{n.title}</b><em>{n.detail}</em></span>
                <span className="bl-go">→</span>
              </Link>
            ))}
          </div>
        </div>
      )}
      <style dangerouslySetInnerHTML={{ __html: `
        .bl-btn { position:relative; width:34px; height:34px; border-radius:11px; display:grid; place-items:center; cursor:pointer;
          background:#1A2E28; border:1px solid #2C443C; color:#C8D4CE; transition:background .15s, border-color .15s, color .15s; }
        .bl-btn:hover, .bl-btn.is-on { background:#21392F; border-color:#3E5E52; color:#fff; }
        .bl-btn:focus-visible { outline:2px solid #2FBF9C; outline-offset:2px; }
        .bl-count { position:absolute; top:-6px; right:-6px; min-width:18px; height:18px; padding:0 5px; border-radius:99px; display:grid; place-items:center;
          font:700 10px 'Inter',sans-serif; color:#fff; background:linear-gradient(135deg,#FBBF24,#D97706); box-shadow:0 0 0 2px #13251F; }
        .bl-count.is-urgent { background:linear-gradient(135deg,#FB7185,#E11D48); }
        .bell-pop { position:fixed; left:244px; top:12px; width:380px; max-width:calc(100vw - 24px); z-index:80; overflow:hidden;
          background:#fff; border:1px solid #E2E8F0; border-radius:18px; font-family:'Inter',sans-serif;
          box-shadow:0 30px 70px -20px rgba(15,23,42,.4), 0 8px 20px rgba(15,23,42,.08); animation:blIn .16s cubic-bezier(.16,1,.3,1); }
        @keyframes blIn { from { opacity:0; transform:translateY(-6px) scale(.98); } to { opacity:1; transform:none; } }
        .bl-head { display:flex; justify-content:space-between; align-items:baseline; gap:10px; padding:14px 16px 12px; border-bottom:1px solid #EEF2F6;
          background:radial-gradient(300px 80px at 0% 0%, rgba(20,184,166,.08), transparent 70%); }
        .bl-head b { font:700 14px 'Space Grotesk','Inter',sans-serif; color:#0F172A; }
        .bl-head span { font-size:11.5px; color:#64748B; }
        .bl-list { max-height:min(62vh,460px); overflow-y:auto; padding:6px; }
        .bl-item { position:relative; display:flex; gap:11px; align-items:flex-start; padding:11px 12px 11px 14px; border-radius:12px; text-decoration:none; transition:background .12s; }
        .bl-item:hover { background:#F8FAFC; }
        .bl-item::before { content:""; position:absolute; left:4px; top:12px; bottom:12px; width:3px; border-radius:99px; background:var(--sev); }
        .bl-item.is-urgent { --sev:#E11D48; } .bl-item.is-warn { --sev:#F59E0B; } .bl-item.is-info { --sev:#14B8A6; }
        .bl-dot { display:none; }
        .bl-txt { flex:1; min-width:0; }
        .bl-txt b { display:block; font-size:13px; color:#0F172A; font-weight:600; }
        .bl-txt em { display:block; font-style:normal; font-size:11.8px; color:#64748B; line-height:1.45; margin-top:2px; }
        .bl-go { color:#CBD5E1; font-weight:700; transition:color .12s, transform .12s; }
        .bl-item:hover .bl-go { color:#14B8A6; transform:translateX(2px); }
        .bl-empty { display:flex; flex-direction:column; align-items:center; gap:8px; padding:26px 16px; font-size:13px; color:#64748B; }
        .bl-empty span { width:36px; height:36px; border-radius:12px; display:grid; place-items:center; font-weight:800; color:#fff; background:linear-gradient(135deg,#2DD4BF,#0F766E); }
        @media (max-width: 920px) { .bell-pop { left:12px; right:12px; top:60px; width:auto; } }
      ` }} />
    </div>
  );
}
