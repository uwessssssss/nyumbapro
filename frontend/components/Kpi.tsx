"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/Icons";

/**
 * The summary card used across the staff app. Colour carries ONE meaning
 * everywhere, so a glance means the same thing on every screen:
 *
 *   teal   — money in / healthy        rose   — owed / at risk
 *   amber  — needs someone's action     violet — tax & compliance
 *   sky    — neutral counts & capacity
 */
export type KpiTone = "teal" | "rose" | "amber" | "violet" | "sky";

export function useCountUp(target: number, run = true, ms = 900) {
  const [v, setV] = useState(0);
  const last = useRef(0);
  useEffect(() => {
    if (!run) return;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { setV(target); last.current = target; return; }
    const from = last.current, t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / ms);
      const val = from + (target - from) * (1 - Math.pow(1 - p, 3));
      setV(val);
      if (p < 1) raf = requestAnimationFrame(tick); else last.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [run, target, ms]);
  return v;
}

const kesFmt = (n: number) => "KES " + Math.round(n).toLocaleString("en-KE");

export function Kpi({ tone, icon, label, value, format = "kes", suffix, sub, subTone, spark, bar, barLabel, action, ready = true }: {
  tone: KpiTone; icon: string; label: string; value: number;
  format?: "kes" | "count" | "pct"; suffix?: string;
  sub?: ReactNode; subTone?: "pos" | "neg";
  spark?: number[]; bar?: number; barLabel?: string;
  action?: { label: string; onClick?: () => void; href?: string };
  ready?: boolean;
}) {
  const v = useCountUp(value, ready);
  const shown = format === "kes" ? kesFmt(v) : format === "pct" ? `${Math.round(v)}%` : Math.round(v).toLocaleString("en-KE");
  const go = () => { if (action?.onClick) action.onClick(); else if (action?.href) window.location.href = action.href; };
  return (
    <div className={`kp is-${tone} ${action ? "is-link" : ""}`} onClick={action ? go : undefined}
      role={action ? "button" : undefined} tabIndex={action ? 0 : undefined}
      onKeyDown={action ? (e) => { if (e.key === "Enter") go(); } : undefined}>
      <div className="kp-top">
        <span className="kp-ico"><Icon name={icon} size={17} /></span>
        <span className="kp-l">{label}</span>
        {action && <span className="kp-act" aria-hidden="true">{action.label} →</span>}
      </div>
      <p className="kp-v">{shown}{suffix && <small>{suffix}</small>}</p>
      {sub && <p className={`kp-s ${subTone ? `is-${subTone}` : ""}`}>{sub}</p>}
      {spark && spark.length > 1 && <Spark data={spark} />}
      {bar !== undefined && (
        <div className="kp-bar" title={barLabel} aria-label={barLabel}><span style={{ width: ready ? `${Math.round(Math.max(0, Math.min(1, bar)) * 100)}%` : 0 }} /></div>
      )}
    </div>
  );
}

export function Spark({ data }: { data: number[] }) {
  const W = 120, H = 30, max = Math.max(...data, 1), min = Math.min(...data) * 0.92;
  const pts = data.map((d, i) => [(i / (data.length - 1)) * W, H - ((d - min) / (max - min || 1)) * (H - 4) - 2]);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  return (
    <svg className="kp-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <path d={`${line} L${W},${H} L0,${H} Z`} className="kp-spark-fill" />
      <path d={line} className="kp-spark-line" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="2.6" className="kp-spark-dot" />
    </svg>
  );
}

/** A responsive row of Kpi cards (4 → 2 → 2 on phones). Carries the styles once. */
export function KpiRow({ children, cols = 4 }: { children: ReactNode; cols?: 3 | 4 }) {
  return (
    <div className={`kp-row kp-row--${cols}`}>
      {children}
      <style dangerouslySetInnerHTML={{ __html: kpiStyles }} />
    </div>
  );
}

export const kpiStyles = `
.kp-row { display:grid; gap:14px; margin:0 0 22px; }
.kp-row--4 { grid-template-columns:repeat(4,minmax(0,1fr)); }
.kp-row--3 { grid-template-columns:repeat(3,minmax(0,1fr)); }
.kp { --c1:#14B8A6; --c2:#0F766E; --bg:#F0FDFA; --ink-c:#0F766E;
  position:relative; overflow:hidden; background:#fff; border:1px solid #E6EDF3; border-radius:18px; padding:16px 16px 14px;
  box-shadow:0 1px 2px rgba(15,23,42,.04); transition:transform .2s ease, box-shadow .2s ease, border-color .2s;
  animation:kpIn .5s cubic-bezier(.2,.8,.2,1) both; font-family:'Inter',system-ui,sans-serif; }
.kp:nth-child(2){animation-delay:.06s} .kp:nth-child(3){animation-delay:.12s} .kp:nth-child(4){animation-delay:.18s}
@keyframes kpIn { from { opacity:0; transform:translateY(8px); } to { opacity:1; transform:none; } }
.kp::before { content:""; position:absolute; inset:0 0 auto 0; height:3px; background:linear-gradient(90deg,var(--c1),var(--c2)); }
.kp::after { content:""; position:absolute; width:160px; height:160px; right:-60px; top:-70px; border-radius:50%;
  background:radial-gradient(circle, var(--bg), transparent 70%); pointer-events:none; }
.kp > * { position:relative; z-index:1; }
.kp.is-link { cursor:pointer; }
.kp.is-link:hover { transform:translateY(-2px); border-color:color-mix(in srgb, var(--c1) 35%, #E6EDF3); box-shadow:0 14px 30px -18px color-mix(in srgb, var(--c2) 60%, transparent); }
.kp:focus-visible { outline:2px solid var(--c2); outline-offset:2px; }
.kp.is-rose   { --c1:#FB7185; --c2:#E11D48; --bg:#FFF1F2; --ink-c:#BE123C; }
.kp.is-amber  { --c1:#FBBF24; --c2:#D97706; --bg:#FFFBEB; --ink-c:#B45309; }
.kp.is-violet { --c1:#A78BFA; --c2:#6366F1; --bg:#F5F3FF; --ink-c:#5B21B6; }
.kp.is-sky    { --c1:#38BDF8; --c2:#0284C7; --bg:#F0F9FF; --ink-c:#0369A1; }
.kp-top { display:flex; align-items:center; gap:9px; }
.kp-ico { width:32px; height:32px; border-radius:10px; display:grid; place-items:center; color:#fff; flex:none;
  background:linear-gradient(135deg,var(--c1),var(--c2)); box-shadow:0 6px 14px -6px var(--c2); }
.kp-l { font-size:12.5px; font-weight:600; color:#475569; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.kp-act { margin-left:auto; background:var(--bg); color:var(--ink-c); border-radius:99px; padding:4px 10px; font-size:11.5px; font-weight:600; white-space:nowrap; }
.kp-v { margin:14px 0 2px; font-family:'Space Grotesk','Inter',sans-serif; font-size:25px; font-weight:700; letter-spacing:-.02em; color:#0F172A; font-variant-numeric:tabular-nums; }
.kp-v small { font-size:13px; font-weight:600; color:#64748B; margin-left:4px; letter-spacing:0; }
.kp.is-rose .kp-v { color:#BE123C; }
.kp-s { margin:0; font-size:12px; color:#64748B; }
.kp-s.is-pos { color:#0F766E; font-weight:600; } .kp-s.is-neg { color:#BE123C; font-weight:600; }
.kp-spark { display:block; width:100%; height:30px; margin-top:10px; }
.kp-spark-line { fill:none; stroke:var(--c2); stroke-width:1.8; stroke-linejoin:round; stroke-linecap:round; vector-effect:non-scaling-stroke; }
.kp-spark-fill { fill:var(--bg); } .kp-spark-dot { fill:var(--c2); }
.kp-bar { height:6px; border-radius:99px; background:var(--bg); margin-top:12px; overflow:hidden; }
.kp-bar span { display:block; height:100%; border-radius:99px; background:linear-gradient(90deg,var(--c1),var(--c2)); transition:width 1s cubic-bezier(.2,.7,.2,1) .2s; }
@media (max-width:1060px){ .kp-row--4, .kp-row--3 { grid-template-columns:repeat(2,minmax(0,1fr)); } }
@media (max-width:480px){
  .kp-row { gap:10px; }
  .kp { padding:13px 12px 12px; border-radius:16px; }
  .kp-ico { width:28px; height:28px; border-radius:9px; }
  .kp-l { font-size:11.5px; } .kp-act { display:none; }
  .kp-v { font-size:18px; margin-top:12px; } .kp-s { font-size:11px; } .kp-spark { height:24px; }
}
@media (prefers-reduced-motion:reduce){ .kp { animation:none; } .kp-bar span { transition:none; } }
`;
