"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/api";
import { Icon } from "@/components/Icons";

type Hit = { kind: string; title: string; subtitle: string; href: string };

/** ⌘K from anywhere. Backend scopes results by role, so a Manager searching a
 *  tenant in another block simply finds nothing — no leak, no error. */
export default function Search() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState(0);
  const box = useRef<HTMLInputElement>(null);
  const seq = useRef(0);
  // Show the shortcut people actually have: ⌘K on a Mac, Ctrl K everywhere else.
  const [mod, setMod] = useState("Ctrl");
  useEffect(() => { if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) setMod("⌘"); }, []);
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((v) => !v); }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => { if (open) setTimeout(() => box.current?.focus(), 40); else { setQ(""); setHits([]); setSel(0); } }, [open]);

  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    setBusy(true);
    // Debounced: a search box that fires per keystroke hammers the server.
    const t = setTimeout(() => {
      // Ignore answers that arrive after a newer query — fast typists saw stale results.
      const mine = ++seq.current;
      api.search(q).then((d) => { if (mine === seq.current) { setHits(d.items); setSel(0); } })
        .catch(() => { if (mine === seq.current) setHits([]); }).finally(() => { if (mine === seq.current) setBusy(false); });
    }, 220);
    return () => { clearTimeout(t); setBusy(false); };
  }, [q]);

  function go(h: Hit) { setOpen(false); window.location.href = h.href; }

  return (
    <>
      <button className="sb-search" onClick={() => setOpen(true)} aria-label="Search">
        <Icon name="search" size={14} />
        <span>Search</span>
        <kbd>{mod === "⌘" ? "⌘K" : "Ctrl K"}</kbd>
      </button>

      {/* Portal to <body>: on phones the search button lives inside the animated
          menu drawer, and a transformed ancestor traps position:fixed — the
          overlay used to be confined to the drawer with the footer on top. */}
      {open && typeof document !== "undefined" && createPortal(
        <div className="sq-veil" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="sq" role="dialog" aria-modal="true" aria-label="Search">
            <div className="sq-top">
              <Icon name="search" size={16} />
              <input
                ref={box} value={q} placeholder="Search tenants, units, properties, payments…"
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, hits.length - 1)); }
                  if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
                  if (e.key === "Enter" && hits[sel]) go(hits[sel]);
                }}
              />
              <kbd>esc</kbd>
              <button className="sq-cancel" onClick={() => setOpen(false)}>Cancel</button>
            </div>
            <div className="sq-body">
              {q.trim().length < 2 && (
                <div className="sq-empty">
                  <p>Find anything in a couple of keystrokes.</p>
                  <div className="sq-tries">
                    {["B-12", "Mary", "SK47", "Kileleshwa"].map((t) => <button key={t} onClick={() => setQ(t)}>{t}</button>)}
                  </div>
                  <span>Unit numbers, tenant and owner names, properties, M-Pesa codes.</span>
                </div>
              )}
              {q.trim().length >= 2 && busy && hits.length === 0 && <p className="sq-hint">Searching…</p>}
              {q.trim().length >= 2 && !busy && hits.length === 0 && <p className="sq-hint">Nothing matches &ldquo;{q}&rdquo; in what you can see.</p>}
              {hits.map((h, i) => (
                <button key={h.kind + h.title + i} className={`sq-hit ${i === sel ? "is-sel" : ""}`}
                  onMouseEnter={() => setSel(i)} onClick={() => go(h)}>
                  <span className={`sq-kind is-${h.kind.toLowerCase()}`}>{h.kind}</span>
                  <span className="sq-main"><b>{h.title}</b><em>{h.subtitle}</em></span>
                  <span className="sq-go">↵</span>
                </button>
              ))}
            </div>
          </div>
        </div>, document.body
      )}

      <style dangerouslySetInnerHTML={{ __html: `
        .sb-search { display:flex; align-items:center; gap:8px; width:100%; margin:0 0 4px; padding:8px 10px;
          background:rgba(255,255,255,.05); border:1px solid rgba(255,255,255,.09); border-radius:9px;
          color:#93A69D; font-family:inherit; font-size:12.5px; cursor:pointer; transition:border-color .15s, background .15s; }
        .sb-search:hover { background:rgba(255,255,255,.08); border-color:rgba(255,255,255,.16); color:#D6E2DC; }
        .sb-search span { flex:1; text-align:left; }
        .sb-search kbd { font-family:inherit; font-size:10px; background:rgba(255,255,255,.08);
          border:1px solid rgba(255,255,255,.1); border-radius:5px; padding:1.5px 5px; }
        .sq-veil { position:fixed; inset:0; z-index:150; display:flex; justify-content:center; align-items:flex-start;
          padding:11vh 20px 20px; background:rgba(15,23,42,.42); backdrop-filter:blur(6px) saturate(1.1);
          -webkit-backdrop-filter:blur(6px) saturate(1.1); animation:sqIn .14s ease-out; font-family:'Inter',system-ui,sans-serif; }
        @keyframes sqIn { from { opacity:0 } to { opacity:1 } }
        .sq { width:min(620px,100%); background:#fff; border-radius:20px; overflow:hidden; border:1px solid rgba(226,232,240,.9);
          box-shadow:0 40px 90px -24px rgba(15,23,42,.45), 0 10px 28px rgba(15,23,42,.1); animation:sqPop .2s cubic-bezier(.16,1,.3,1); }
        @keyframes sqPop { from { transform:translateY(-10px) scale(.985); opacity:.6 } to { transform:none; opacity:1 } }
        .sq-top { display:flex; align-items:center; gap:12px; padding:16px 18px; border-bottom:1px solid #EEF2F6; color:#0F766E;
          background:radial-gradient(400px 80px at 0% 0%, rgba(20,184,166,.08), transparent 70%); }
        .sq-top input { flex:1; border:none; outline:none; font-family:inherit; font-size:16px; color:#0F172A; background:none; }
        .sq-top input::placeholder { color:#A8B3BF; }
        .sq-top kbd { font:600 10.5px 'Inter',sans-serif; color:#64748B; background:#F1F5F9; border:1px solid #E2E8F0; border-radius:6px; padding:3px 7px; }
        .sq-body { max-height:min(54vh,440px); overflow-y:auto; padding:8px; }
        .sq-hint { font-size:13px; color:#64748B; text-align:center; padding:26px 18px; margin:0; line-height:1.55; }
        .sq-empty { text-align:center; padding:22px 18px 18px; }
        .sq-empty p { margin:0 0 12px; font:600 14px 'Space Grotesk','Inter',sans-serif; color:#0F172A; }
        .sq-empty span { display:block; margin-top:12px; font-size:12px; color:#7C8B98; }
        .sq-tries { display:flex; gap:6px; justify-content:center; flex-wrap:wrap; }
        .sq-tries button { font:600 12.5px 'Inter',sans-serif; color:#0F766E; background:#F0FDFA; border:1px solid #CCF1EA; border-radius:99px; padding:6px 12px; cursor:pointer; }
        .sq-tries button:hover { background:#CCFBF1; }
        .sq-hit { display:flex; align-items:center; gap:12px; width:100%; padding:10px 11px; border:none;
          background:none; border-radius:12px; cursor:pointer; text-align:left; font-family:inherit; transition:background .1s; }
        .sq-hit.is-sel { background:linear-gradient(90deg,#F0FDFA,#F8FAFC); box-shadow:inset 3px 0 0 #14B8A6; }
        .sq-kind { font-size:9.5px; text-transform:uppercase; letter-spacing:.08em; font-weight:800; border-radius:7px; padding:4px 7px;
          flex:none; min-width:66px; text-align:center; color:#475569; background:#F1F5F9; }
        .sq-kind.is-tenant { color:#0369A1; background:#E0F2FE; }
        .sq-kind.is-unit { color:#0F766E; background:#CCFBF1; }
        .sq-kind.is-property { color:#4338CA; background:#E0E7FF; }
        .sq-kind.is-owner { color:#6D28D9; background:#EDE9FE; }
        .sq-kind.is-payment { color:#15803D; background:#DCFCE7; }
        .sq-main { flex:1; min-width:0; }
        .sq-main b { display:block; font-size:13.5px; color:#0F172A; font-weight:600; }
        .sq-main em { display:block; font-style:normal; font-size:11.5px; color:#64748B; margin-top:2px;
          overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .sq-cancel { display:none; background:none; border:none; font:600 14px 'Inter',sans-serif; color:#0F766E; cursor:pointer; padding:4px; }
        .sq-go { font-size:12px; color:#14B8A6; opacity:0; font-weight:700; }
        .sq-hit.is-sel .sq-go { opacity:1; }
        @media (max-width:560px) {
          .sq-veil { padding:0; align-items:stretch; }
          .sq { border-radius:0; width:100%; height:100dvh; display:flex; flex-direction:column; border:none; }
          .sq-body { max-height:none; flex:1; }
          .sq-top kbd { display:none; }
          .sq-cancel { display:block; }
        }
      ` }} />
    </>
  );
}
