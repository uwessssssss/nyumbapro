"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Real modals. Native alert/confirm/prompt render "localhost:3000 says" —
 * the surest sign of an unfinished product, and they can't show a rent
 * breakdown, a currency field, or two questions at once.
 *
 * Palette-neutral on purpose: one dialog language across staff, portals,
 * director and platform, so a confirmation always looks like a confirmation.
 */

export type DlgField = {
  name: string; label: string; placeholder?: string; defaultValue?: string;
  type?: "text" | "number" | "textarea" | "date" | "select"; required?: boolean; hint?: string; suffix?: string;
  /** For type "select". The first option is the default unless defaultValue says otherwise. */
  options?: { value: string; label: string }[];
  /** Sit side-by-side with the next half-width field (start date + term, etc). */
  half?: boolean;
};
export type DlgLine = { label: string; value: string; strong?: boolean; tone?: "pos" | "neg" };
type Base = {
  title: string; body?: string; lines?: DlgLine[];
  confirmLabel?: string; cancelLabel?: string; tone?: "default" | "danger";
};
type ConfirmOpts = Base;
type FormOpts = Base & { fields: DlgField[] };
type AlertOpts = { title: string; body?: string; lines?: DlgLine[]; okLabel?: string };

interface DialogApi {
  confirm(o: ConfirmOpts): Promise<boolean>;
  form(o: FormOpts): Promise<Record<string, string> | null>;
  alert(o: AlertOpts): Promise<void>;
}

const Ctx = createContext<DialogApi | null>(null);

/** Throws if used outside the provider — a loud failure beats a silent no-op. */
export function useDialog(): DialogApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("useDialog must be used inside <DialogProvider>");
  return v;
}

type State =
  | { kind: "confirm"; o: ConfirmOpts }
  | { kind: "form"; o: FormOpts }
  | { kind: "alert"; o: AlertOpts }
  | null;

export function DialogProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(null);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const resolver = useRef<((v: unknown) => void) | null>(null);
  const firstInput = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [dirty, setDirty] = useState(false);
  const [nudge, setNudge] = useState(false);

  const close = useCallback((result: unknown) => {
    resolver.current?.(result);
    resolver.current = null;
    setState(null); setVals({}); setErr(null); setDirty(false);
  }, []);

  const api: DialogApi = {
    confirm: (o) => new Promise((res) => { resolver.current = res as (v: unknown) => void; setState({ kind: "confirm", o }); }),
    alert: (o) => new Promise((res) => { resolver.current = res as (v: unknown) => void; setState({ kind: "alert", o }); }),
    form: (o) => new Promise((res) => {
      resolver.current = res as (v: unknown) => void;
      setVals(Object.fromEntries(o.fields.map((f) => [f.name, f.defaultValue ?? (f.type === "select" ? f.options?.[0]?.value ?? "" : "")])));
      setState({ kind: "form", o });
    }),
  };

  useEffect(() => {
    if (!state) return;
    const t = setTimeout(() => (firstInput.current ?? boxRef.current?.querySelector<HTMLElement>(".dlg-btn:not(.dlg-btn--ghost)"))?.focus(), 40);
    // The page behind must not scroll while a decision is pending.
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { cancel(); return; }
      // Keep Tab inside the dialog — it used to wander onto the page behind.
      if (e.key === "Tab" && boxRef.current) {
        const f = Array.from(boxRef.current.querySelectorAll<HTMLElement>("input,select,textarea,button:not([disabled])"));
        if (f.length === 0) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => { clearTimeout(t); window.removeEventListener("keydown", onKey); document.body.style.overflow = prevOverflow; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, close]);

  function cancel() {
    if (!state) return;
    close(state.kind === "form" ? null : state.kind === "alert" ? undefined : false);
  }
  // A stray click outside used to close a half-filled form and lose it. Now an
  // outside click only closes an untouched dialog; otherwise the box nudges.
  function outside() {
    if (state?.kind === "form" && dirty) { setNudge(true); setTimeout(() => setNudge(false), 400); return; }
    cancel();
  }

  function submitForm() {
    if (state?.kind !== "form") return;
    const missing = state.o.fields.find((f) => f.required && !String(vals[f.name] ?? "").trim());
    if (missing) { setErr(`${missing.label} is required.`); return; }
    // Number fields: accept "12,000" and "12000"; refuse anything that isn't a number.
    const out = { ...vals };
    for (const f of state.o.fields) {
      if (f.type !== "number") continue;
      const raw = String(out[f.name] ?? "").replace(/[,\s]/g, "");
      if (raw === "") { out[f.name] = ""; continue; }
      if (!/^-?\d*\.?\d+$/.test(raw)) { setErr(`${f.label} must be a number.`); return; }
      out[f.name] = raw;
    }
    close(out);
  }

  const o = state?.o as Base | undefined;
  const danger = o?.tone === "danger";
  const kind = state?.kind;
  const icon = danger ? "warn" : kind === "form" ? "edit" : kind === "alert" ? "ok" : "ask";

  // Pair consecutive half-width fields into rows.
  const rows: DlgField[][] = [];
  if (state?.kind === "form") for (const f of state.o.fields) {
    const last = rows[rows.length - 1];
    if (f.half && last && last.length === 1 && last[0].half) last.push(f); else rows.push([f]);
  }
  let fieldIndex = 0;

  const setVal = (name: string, v: string) => { setErr(null); setDirty(true); setVals((x) => ({ ...x, [name]: v })); };

  return (
    <Ctx.Provider value={api}>
      {children}
      {state && (
        <div className="dlg-veil" onMouseDown={(e) => { if (e.target === e.currentTarget) outside(); }}>
          <div ref={boxRef} className={`dlg ${danger ? "is-danger" : ""} ${nudge ? "is-nudge" : ""}`} role={danger ? "alertdialog" : "dialog"} aria-modal="true" aria-labelledby="dlg-title">
            <div className="dlg-grip" aria-hidden="true" />
            <div className="dlg-head">
              <span className={`dlg-ico is-${icon}`} aria-hidden="true">
                {icon === "warn" && <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4 2.8 19.5h18.4L12 4Z" /><path d="M12 10v4.2M12 17.2h.01" /></svg>}
                {icon === "edit" && <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14" /></svg>}
                {icon === "ok" && <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>}
                {icon === "ask" && <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9.3 9a2.8 2.8 0 1 1 3.9 2.6c-.8.4-1.2 1-1.2 1.9v.4M12 17.2h.01" /></svg>}
              </span>
              <div className="dlg-head-t">
                <h3 className="dlg-title" id="dlg-title">{state.o.title}</h3>
                {state.o.body && <p className="dlg-text">{state.o.body}</p>}
              </div>
              <button className="dlg-x" onClick={cancel} aria-label="Close">×</button>
            </div>

            <div className="dlg-body">
              {state.o.lines && state.o.lines.length > 0 && (
                <div className="dlg-lines">
                  {state.o.lines.map((l) => (
                    <div key={l.label} className={`dlg-line ${l.strong ? "is-strong" : ""}`}>
                      <span>{l.label}</span>
                      <b className={l.tone === "neg" ? "neg" : l.tone === "pos" ? "pos" : ""}>{l.value}</b>
                    </div>
                  ))}
                </div>
              )}

              {state.kind === "form" && (
                <div className="dlg-fields">
                  {rows.map((row, ri) => (
                    <div key={ri} className={row.length > 1 ? "dlg-pair" : undefined}>
                      {row.map((f) => {
                        const i = fieldIndex++;
                        const ref = i === 0 ? (el: HTMLInputElement | HTMLTextAreaElement | null) => { firstInput.current = el; } : undefined;
                        return (
                          <label key={f.name} className="dlg-field">
                            <span className="dlg-label">{f.label}{f.required && <i className="dlg-req" aria-hidden="true">*</i>}</span>
                            {f.type === "select" ? (
                              <select className="dlg-in" value={vals[f.name] ?? ""} onChange={(e) => setVal(f.name, e.target.value)}>
                                {(f.options ?? []).map((op) => <option key={op.value} value={op.value}>{op.label}</option>)}
                              </select>
                            ) : f.type === "textarea" ? (
                              <textarea ref={ref} className="dlg-in" rows={3} placeholder={f.placeholder}
                                value={vals[f.name] ?? ""} onChange={(e) => setVal(f.name, e.target.value)} />
                            ) : (
                              <span className="dlg-wrap">
                                <input ref={ref} className={`dlg-in ${f.suffix ? "has-suffix" : ""}`} placeholder={f.placeholder}
                                  type={f.type === "date" ? "date" : "text"}
                                  inputMode={f.type === "number" ? "decimal" : undefined}
                                  value={vals[f.name] ?? ""}
                                  onChange={(e) => setVal(f.name, e.target.value)}
                                  onKeyDown={(e) => { if (e.key === "Enter") submitForm(); }} />
                                {f.suffix && <span className="dlg-suffix">{f.suffix}</span>}
                              </span>
                            )}
                            {f.hint && <span className="dlg-hint">{f.hint}</span>}
                          </label>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}

              {err && <p className="dlg-err" role="alert">{err}</p>}
            </div>

            <div className="dlg-actions">
              {state.kind !== "alert" && (
                <button className="dlg-btn dlg-btn--ghost" onClick={cancel}>{state.o.cancelLabel ?? "Cancel"}</button>
              )}
              <button className={`dlg-btn ${danger ? "dlg-btn--danger" : ""}`}
                onClick={() => {
                  if (state.kind === "form") submitForm();
                  else if (state.kind === "alert") close(undefined);
                  else close(true);
                }}>
                {state.kind === "alert" ? ((state.o as AlertOpts).okLabel ?? "Got it") : (state.o.confirmLabel ?? "Confirm")}
              </button>
            </div>
          </div>
        </div>
      )}

      <style dangerouslySetInnerHTML={{ __html: `
        .dlg-veil { position:fixed; inset:0; z-index:200; display:grid; place-items:center; padding:20px;
          background:rgba(15,23,42,.42); backdrop-filter:blur(6px) saturate(1.1); -webkit-backdrop-filter:blur(6px) saturate(1.1);
          animation:dlgFade .18s ease-out; font-family:'Inter',system-ui,sans-serif; }
        @keyframes dlgFade { from { opacity:0 } to { opacity:1 } }
        .dlg { position:relative; width:min(480px,100%); max-height:min(88vh,760px); display:flex; flex-direction:column;
          background:#fff; border-radius:22px; overflow:hidden; border:1px solid rgba(226,232,240,.9);
          box-shadow:0 40px 90px -24px rgba(15,23,42,.45), 0 10px 28px rgba(15,23,42,.12);
          animation:dlgPop .24s cubic-bezier(.16,1,.3,1); }
        .dlg::before { content:""; position:absolute; inset:0 0 auto 0; height:120px; pointer-events:none;
          background:radial-gradient(420px 120px at 0% 0%, rgba(20,184,166,.10), transparent 70%); }
        .dlg.is-danger::before { background:radial-gradient(420px 120px at 0% 0%, rgba(244,63,94,.10), transparent 70%); }
        @keyframes dlgPop { from { transform:translateY(12px) scale(.97); opacity:.4 } to { transform:none; opacity:1 } }
        .dlg.is-nudge { animation:dlgNudge .38s ease; }
        @keyframes dlgNudge { 20% { transform:translateX(-6px) } 45% { transform:translateX(5px) } 70% { transform:translateX(-3px) } }
        .dlg-grip { display:none; }
        .dlg-head { position:relative; display:flex; gap:13px; align-items:flex-start; padding:22px 22px 4px; }
        .dlg-ico { width:38px; height:38px; flex:none; border-radius:12px; display:grid; place-items:center; color:#fff;
          background:linear-gradient(135deg,#2DD4BF,#0F766E); box-shadow:0 8px 18px -8px rgba(15,118,110,.7); }
        .dlg-ico.is-warn { background:linear-gradient(135deg,#FB7185,#E11D48); box-shadow:0 8px 18px -8px rgba(225,29,72,.7); }
        .dlg-ico.is-ask { background:linear-gradient(135deg,#38BDF8,#0284C7); box-shadow:0 8px 18px -8px rgba(2,132,199,.7); }
        .dlg-head-t { flex:1; min-width:0; padding-top:1px; }
        .dlg-title { font-family:'Space Grotesk','Inter',sans-serif; font-size:18.5px; font-weight:700; letter-spacing:-.02em; margin:0; color:#0F172A; line-height:1.25; }
        .dlg-text { font-size:13.5px; line-height:1.55; color:#5B6B78; margin:6px 0 0; white-space:pre-line; }
        .dlg-x { flex:none; width:32px; height:32px; margin:-4px -6px 0 0; border:none; border-radius:10px; background:transparent;
          color:#94A3B8; font-size:22px; line-height:1; cursor:pointer; transition:background .15s, color .15s; }
        .dlg-x:hover { background:#F1F5F9; color:#0F172A; }
        .dlg-x:focus-visible { outline:2px solid #14B8A6; outline-offset:1px; }
        .dlg-body { position:relative; padding:4px 22px 6px 73px; overflow-y:auto; }
        .dlg-lines { margin:14px 0 4px; border:1px solid #E6EDF3; border-radius:14px; overflow:hidden; background:#FBFCFD; }
        .dlg-line { display:flex; justify-content:space-between; align-items:center; gap:14px;
          padding:10px 14px; font-size:13px; color:#5B6B78; border-bottom:1px solid #EEF2F6; }
        .dlg-line:last-child { border-bottom:none; }
        .dlg-line b { color:#0F172A; font-variant-numeric:tabular-nums; }
        .dlg-line b.neg { color:#BE123C; } .dlg-line b.pos { color:#0F766E; }
        .dlg-line.is-strong { background:linear-gradient(90deg,#F0FDFA,#fff); }
        .dlg-line.is-strong span { color:#0F172A; font-weight:600; }
        .dlg-line.is-strong b { font-size:15px; }
        .dlg-fields { display:grid; gap:14px; margin:16px 0 4px; }
        .dlg-pair { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
        .dlg-field { display:block; min-width:0; }
        .dlg-label { display:block; font-size:12.5px; color:#334155; font-weight:600; margin-bottom:6px; }
        .dlg-req { color:#E11D48; font-style:normal; margin-left:3px; }
        .dlg-wrap { position:relative; display:block; }
        .dlg-suffix { position:absolute; right:12px; top:50%; transform:translateY(-50%);
          font-size:11.5px; color:#94A3B8; font-weight:700; letter-spacing:.03em; pointer-events:none; }
        .dlg-in { width:100%; box-sizing:border-box; padding:10.5px 13px; font-size:14px;
          font-family:inherit; color:#0F172A; background:#fff; border:1.5px solid #E2E8F0; border-radius:11px;
          outline:none; box-shadow:inset 0 1px 2px rgba(15,23,42,.04); transition:border-color .15s, box-shadow .15s, background .15s; resize:vertical; }
        .dlg-in.has-suffix { padding-right:52px; }
        .dlg-in:hover:not(:focus) { border-color:#CBD5E1; }
        .dlg-in:focus { border-color:#14B8A6; box-shadow:0 0 0 4px rgba(20,184,166,.15); }
        .dlg.is-danger .dlg-in:focus { border-color:#FB7185; box-shadow:0 0 0 4px rgba(244,63,94,.13); }
        .dlg-in::placeholder { color:#A8B3BF; }
        select.dlg-in { appearance:none; -webkit-appearance:none; padding-right:34px; cursor:pointer;
          background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2364748B' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
          background-repeat:no-repeat; background-position:right 12px center; }
        .dlg-hint { display:block; font-size:11.5px; color:#7C8B98; margin-top:6px; line-height:1.45; }
        .dlg-err { font-size:12.5px; color:#BE123C; background:#FFF1F2; border:1px solid #FECDD3; border-radius:10px;
          padding:9px 12px; margin:12px 0 0; }
        .dlg-actions { display:flex; justify-content:flex-end; gap:9px; padding:14px 22px 18px; margin-top:8px;
          border-top:1px solid #EEF2F6; background:linear-gradient(180deg,#fff,#FBFCFD); }
        .dlg-btn { font-family:inherit; font-size:13.5px; font-weight:600; padding:10px 18px; border-radius:11px;
          border:1px solid transparent; cursor:pointer; color:#fff; white-space:nowrap;
          background:linear-gradient(180deg,#14B8A6,#0F766E);
          box-shadow:0 8px 18px -10px rgba(15,118,110,.8), inset 0 1px 0 rgba(255,255,255,.2);
          transition:transform .12s, filter .15s, box-shadow .16s; }
        .dlg-btn:hover { filter:brightness(1.05); transform:translateY(-1px); box-shadow:0 12px 22px -10px rgba(15,118,110,.8), inset 0 1px 0 rgba(255,255,255,.2); }
        .dlg-btn:active { transform:translateY(0); filter:brightness(.97); }
        .dlg-btn:focus-visible { outline:none; box-shadow:0 0 0 4px rgba(20,184,166,.3); }
        .dlg-btn--danger { background:linear-gradient(180deg,#F43F5E,#BE123C); box-shadow:0 8px 18px -10px rgba(190,18,60,.8), inset 0 1px 0 rgba(255,255,255,.18); }
        .dlg-btn--danger:hover { box-shadow:0 12px 22px -10px rgba(190,18,60,.8); }
        .dlg-btn--danger:focus-visible { box-shadow:0 0 0 4px rgba(244,63,94,.28); }
        .dlg-btn--ghost { background:#fff; color:#475569; border-color:#E2E8F0; box-shadow:0 1px 2px rgba(15,23,42,.04); }
        .dlg-btn--ghost:hover { border-color:#CBD5E1; color:#0F172A; filter:none; box-shadow:0 4px 10px -4px rgba(15,23,42,.12); }
        /* Phones: a bottom sheet — reachable with a thumb, and the keyboard can't hide the buttons. */
        @media (max-width:560px) {
          .dlg-veil { place-items:end center; padding:0; }
          .dlg { width:100%; max-height:92dvh; border-radius:24px 24px 0 0; border-bottom:none; animation:dlgSheet .3s cubic-bezier(.2,.8,.2,1); }
          @keyframes dlgSheet { from { transform:translateY(40px); opacity:.5 } to { transform:none; opacity:1 } }
          .dlg-grip { display:block; width:40px; height:4px; border-radius:99px; background:#E2E8F0; margin:10px auto 0; }
          .dlg-head { padding:14px 18px 4px; }
          .dlg-body { padding:4px 18px 6px; }
          .dlg-pair { grid-template-columns:1fr; }
          .dlg-in { font-size:16px; }
          .dlg-actions { flex-direction:column-reverse; padding:12px 18px calc(16px + env(safe-area-inset-bottom)); }
          .dlg-btn { width:100%; padding:13px 18px; font-size:15px; }
        }
        @media (prefers-reduced-motion:reduce) { .dlg, .dlg-veil, .dlg.is-nudge { animation:none; } }
      ` }} />
    </Ctx.Provider>
  );
}
