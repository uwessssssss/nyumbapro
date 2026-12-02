"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Small, self-contained data-viz + empty-state primitives, in the app's teal
 * house style (matching the analytics charts). Everything is inline SVG + inline
 * CSS so these drop into any staff page without a theme dependency.
 */

/** Mini filled area chart — for a KPI card's "last N periods" trend. */
export function Sparkline({
  data, width = 132, height = 40, tone = "teal", showDot = true,
}: {
  data: number[]; width?: number; height?: number;
  tone?: "teal" | "amber" | "rose"; showDot?: boolean;
}) {
  const [drawn, setDrawn] = useState(false);
  useEffect(() => { const t = setTimeout(() => setDrawn(true), 40); return () => clearTimeout(t); }, []);

  const stroke = tone === "amber" ? "#8E5712" : tone === "rose" ? "#B0483C" : "#0B5C55";
  const fill = tone === "amber" ? "#F6EBD6" : tone === "rose" ? "#F6DDD8" : "#DCEEEA";

  if (!data || data.length < 2) {
    return <div style={{ width, height, display: "grid", placeItems: "center", color: "#B6C0BB", fontSize: 10 }}>—</div>;
  }

  const pad = 3;
  const max = Math.max(...data), min = Math.min(...data);
  const span = max - min || 1;
  const step = (width - pad * 2) / (data.length - 1);
  const pts = data.map((v, i) => ({
    x: pad + i * step,
    y: pad + (height - pad * 2) * (1 - (v - min) / span),
  }));
  const line = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const area = `${line} L ${pts[pts.length - 1].x.toFixed(1)} ${height - pad} L ${pts[0].x.toFixed(1)} ${height - pad} Z`;
  const last = pts[pts.length - 1];
  const uid = `sg${Math.round(pts[0].y)}${data.length}${tone}`;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label="trend" style={{ display: "block" }}>
      <defs>
        <linearGradient id={uid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={fill} stopOpacity="0.9" />
          <stop offset="100%" stopColor={fill} stopOpacity="0.05" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${uid})`} opacity={drawn ? 1 : 0} style={{ transition: "opacity .5s ease .2s" }} />
      <path d={line} fill="none" stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
        style={{ strokeDasharray: 400, strokeDashoffset: drawn ? 0 : 400, transition: "stroke-dashoffset 1s ease" }} />
      {showDot && <circle cx={last.x} cy={last.y} r={2.6} fill={stroke} opacity={drawn ? 1 : 0} style={{ transition: "opacity .3s ease .9s" }} />}
    </svg>
  );
}

/** Thin horizontal proportion bar — for "X of Y" inline in a row. */
export function MiniBar({ pct, tone = "teal" }: { pct: number; tone?: "teal" | "amber" | "rose" }) {
  const [w, setW] = useState(0);
  useEffect(() => { const t = setTimeout(() => setW(Math.max(0, Math.min(100, pct))), 60); return () => clearTimeout(t); }, [pct]);
  const c = tone === "amber" ? "#8E5712" : tone === "rose" ? "#B0483C" : "#12786E";
  return (
    <span style={{ display: "block", height: 6, borderRadius: 99, background: "#EDF1EF", overflow: "hidden" }}>
      <span style={{ display: "block", height: "100%", width: `${w}%`, borderRadius: 99, background: c, transition: "width .7s cubic-bezier(.2,.7,.2,1)" }} />
    </span>
  );
}

/**
 * A considered empty state — icon, headline, one line of guidance, optional
 * action. Replaces bare "No data" text so a fresh account feels designed, not
 * broken.
 */
export function EmptyState({
  icon, title, hint, action,
}: {
  icon?: ReactNode; title: string; hint?: string; action?: { label: string; href: string };
}) {
  return (
    <div style={{
      display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center",
      padding: "40px 24px", margin: "4px 2px",
      border: "1.5px dashed #DCE3E9", borderRadius: 16,
      background: "linear-gradient(180deg, rgba(246,249,248,.6), rgba(246,249,248,0))",
    }}>
      {icon && (
        <span style={{
          width: 46, height: 46, borderRadius: 13, display: "grid", placeItems: "center", marginBottom: 14,
          background: "#E9F4F1", color: "#0B5C55", border: "1px solid #CBE2DD",
        }}>{icon}</span>
      )}
      <p style={{ fontSize: 15, fontWeight: 600, color: "#17211F", margin: "0 0 5px" }}>{title}</p>
      {hint && <p style={{ fontSize: 13, color: "#7A857F", margin: 0, maxWidth: "44ch", lineHeight: 1.55 }}>{hint}</p>}
      {action && (
        <a href={action.href} style={{
          marginTop: 16, fontSize: 13, fontWeight: 600, textDecoration: "none", color: "#fff",
          padding: "9px 18px", borderRadius: 10,
          background: "linear-gradient(180deg,#12786E,#0B5C55)",
          boxShadow: "0 1px 2px rgba(11,92,85,.25), inset 0 1px 0 rgba(255,255,255,.12)",
        }}>{action.label}</a>
      )}
    </div>
  );
}

/**
 * Ease a number from 0 to its target on mount. Respects reduced-motion.
 * Promoted from the accounting page so every KPI can animate consistently.
 */
export function useCountUp(target: number, run = true, ms = 900) {
  const [v, setV] = useState(0);
  const started = useRef(false);
  useEffect(() => {
    if (!run || started.current) return;
    started.current = true;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { setV(target); return; }
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / ms);
      setV(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, [run, target, ms]);
  return v;
}

/** A figure that counts up on mount. `format` turns the running value into text. */
export function CountUp({ value, format, run = true, ms = 900 }: {
  value: number; format?: (n: number) => string; run?: boolean; ms?: number;
}) {
  const v = useCountUp(value, run, ms);
  return <>{format ? format(v) : Math.round(v).toLocaleString("en-KE")}</>;
}
