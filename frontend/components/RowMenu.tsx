"use client";

import { useEffect, useRef, useState } from "react";

export type RowAction = { label: string; onClick?: () => void; href?: string; tone?: "danger"; hidden?: boolean };

/**
 * The "⋯" menu for a table row. Five equal-weight buttons per row made every
 * row shout and broke on phones; the one action people take most stays visible,
 * the rest live here. Closes on outside click, Escape, or after choosing.
 */
export default function RowMenu({ actions, label = "More actions" }: { actions: RowAction[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const shown = actions.filter((a) => !a.hidden);

  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", off);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", esc); };
  }, [open]);

  if (shown.length === 0) return null;
  return (
    <div className="rm" ref={ref}>
      <button className="rm-btn" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => {
        // Near the bottom of the screen, open upwards instead of off the edge.
        const r = ref.current?.getBoundingClientRect();
        setUp(!!r && window.innerHeight - r.bottom < 40 + shown.length * 40);
        setOpen(!open);
      }}>
        <span /><span /><span />
      </button>
      {open && (
        <div className={`rm-pop ${up ? "is-up" : ""}`} role="menu">
          {shown.map((a) => a.href ? (
            <a key={a.label} role="menuitem" href={a.href} className={`rm-item ${a.tone === "danger" ? "is-danger" : ""}`} onClick={() => setOpen(false)}>{a.label}</a>
          ) : (
            <button key={a.label} role="menuitem" className={`rm-item ${a.tone === "danger" ? "is-danger" : ""}`}
              onClick={() => { setOpen(false); a.onClick?.(); }}>{a.label}</button>
          ))}
        </div>
      )}
      <style dangerouslySetInnerHTML={{ __html: `
        .rm { position:relative; display:inline-flex; }
        /* Rows animate in, which gives each its own stacking context — so an open
           menu sat UNDER the next rows and their buttons showed through it. Lift
           the row that owns the open menu above its neighbours. */
        .st-row:has(.rm-btn[aria-expanded="true"]), .ac-row:has(.rm-btn[aria-expanded="true"]) { position:relative; z-index:40; }
        .rm-btn { width:34px; height:34px; border-radius:10px; border:1px solid #E2E8F0; background:#fff; cursor:pointer;
          display:inline-flex; align-items:center; justify-content:center; gap:3px; padding:0; transition:border-color .15s, background .15s; }
        .rm-btn span { width:3.5px; height:3.5px; border-radius:99px; background:#55635D; }
        .rm-btn:hover, .rm-btn[aria-expanded="true"] { border-color:#99E2D7; background:#F0FDFA; }
        .rm-btn:focus-visible { outline:none; box-shadow:0 0 0 3px rgba(18,120,110,.3); }
        .rm-pop { position:absolute; right:0; top:calc(100% + 6px); min-width:210px; z-index:40; padding:6px;
          background:#fff; border:1px solid #E2E8F0; border-radius:14px; box-shadow:0 22px 48px -12px rgba(15,23,42,.28), 0 4px 12px rgba(15,23,42,.06);
          animation:rmIn .14s ease both; }
        .rm-pop.is-up { top:auto; bottom:calc(100% + 6px); }
        .rm-item { display:block; width:100%; text-align:left; background:none; border:none; padding:9px 11px; border-radius:8px;
          font:500 13px/1.2 'Inter',system-ui,sans-serif; color:#0F172A; cursor:pointer; text-decoration:none; }
        .rm-item:hover, .rm-item:focus-visible { background:#F0FDFA; color:#0F766E; outline:none; }
        .rm-item.is-danger { color:#BE123C; margin-top:4px; border-top:1px solid #F1F5F9; border-radius:0 0 8px 8px; padding-top:11px; }
        .rm-item.is-danger:hover { background:#FFF1F2; color:#BE123C; }
        @keyframes rmIn { from { opacity:0; transform:translateY(-4px); } to { opacity:1; transform:none; } }
        @media (max-width:820px) { .rm-pop { right:auto; left:0; } }
      ` }} />
    </div>
  );
}
