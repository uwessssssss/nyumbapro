import type { CSSProperties } from "react";

/**
 * Staff design system — the fourth NyumbaPro identity.
 * Accountant = ink-green/brass serif. Tenant = clay/Bricolage. Owner = indigo/Instrument.
 * Staff/ops = deep teal + graphite + Space Grotesk: crisp operational tooling for
 * the people who run the buildings. One import keeps every staff page cohesive.
 */
export const staffStyles = `
@import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=swap');
.st { --ink:#0F172A; --ink2:#5B6B78; --paper:#F3F6F8; --card:#FFFFFF; --line:#E3E9EE; --teal:#0F766E; --teal2:#0D9488; --teal3:#E6F7F4; --amber:#B45309; --amberbg:#FFFBEB; --neg:#BE123C; --negbg:#FFF1F2; --ok:#0F766E;
  /* one meaning per colour, shared with the summary cards (components/Kpi) */
  --t-teal1:#14B8A6; --t-teal2:#0F766E; --t-tealbg:#F0FDFA;
  --t-rose1:#FB7185; --t-rose2:#E11D48; --t-rosebg:#FFF1F2;
  --t-amber1:#FBBF24; --t-amber2:#D97706; --t-amberbg:#FFFBEB;
  --t-violet1:#A78BFA; --t-violet2:#6366F1; --t-violetbg:#F5F3FF;
  --t-sky1:#38BDF8; --t-sky2:#0284C7; --t-skybg:#F0F9FF;
  font-family:'Inter',system-ui,sans-serif; color:var(--ink); }
/* Money is the subject of this product, so lining figures are the default on
   every data surface — rows, headers, KPI bands and totals. Digits then share a
   width and columns of KES align down the page instead of wobbling. .st-num
   stays for one-off numbers outside these contexts. */
.st-num, .st-row, .st-thead, .st-band, .st-tot { font-variant-numeric:tabular-nums; }
.st-muted { color:var(--ink2); } .st-strong { font-weight:600; } .st-r { text-align:right; }

/* page head */
.st-head { display:flex; justify-content:space-between; align-items:flex-end; gap:16px; margin-bottom:24px; flex-wrap:wrap;
  padding-bottom:18px; border-bottom:1px solid transparent;
  border-image:linear-gradient(90deg, var(--line), rgba(224,230,227,0)) 1; }
.st-eyebrow { font-size:11px; letter-spacing:.13em; text-transform:uppercase; color:var(--teal); font-weight:700; margin:0 0 3px; font-family:'Space Grotesk',sans-serif; }
.st-title { font-family:'Space Grotesk',sans-serif; font-size:27px; font-weight:600; letter-spacing:-.025em; margin:0;
  background:linear-gradient(120deg, var(--ink) 45%, var(--teal) 80%, #0891B2); -webkit-background-clip:text; background-clip:text; color:transparent; }
.st-sub { font-size:13px; color:var(--ink2); margin:5px 0 0; }

/* cards + panels */
.st-card { background:var(--card); border:1px solid var(--line); border-radius:18px; padding:20px;
  transition:box-shadow .22s ease, transform .22s ease;
  box-shadow:0 1px 2px rgba(15,23,42,.04), 0 6px 20px -14px rgba(15,23,42,.12); }

.st-card:hover { box-shadow:0 2px 4px rgba(15,23,42,.05), 0 16px 34px -20px rgba(15,23,42,.18); }
.st-card-head { display:flex; justify-content:space-between; align-items:baseline; margin-bottom:14px; }
.st-card-head h2 { font-family:'Space Grotesk',sans-serif; font-size:16px; font-weight:600; margin:0; }

/* KPI band — separate colour-coded cards, same language as components/Kpi.
   Tone by meaning: add st-fig--rose/amber/violet/sky, or let a negative figure
   (.st-neg inside) turn the card rose automatically. Default is teal. */
.st-band { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:14px; margin-bottom:22px; }
.st-fig { --c1:var(--t-teal1); --c2:var(--t-teal2); --bg:var(--t-tealbg);
  background:var(--card); padding:16px 16px 14px; position:relative; overflow:hidden; border:1px solid var(--line); border-radius:18px;
  box-shadow:0 1px 2px rgba(15,23,42,.04); animation:stFigIn .5s cubic-bezier(.2,.8,.2,1) both; transition:transform .2s, box-shadow .2s; }
.st-fig:nth-child(2){animation-delay:.05s} .st-fig:nth-child(3){animation-delay:.1s} .st-fig:nth-child(4){animation-delay:.15s}
@keyframes stFigIn { from { opacity:0; transform:translateY(8px); } to { opacity:1; transform:none; } }
.st-fig::before { content:""; position:absolute; inset:0 0 auto 0; height:3px; background:linear-gradient(90deg, var(--c1), var(--c2)); }
.st-fig::after { content:""; position:absolute; width:150px; height:150px; right:-60px; top:-70px; border-radius:50%;
  background:radial-gradient(circle, var(--bg), transparent 70%); pointer-events:none; }
.st-fig > * { position:relative; z-index:1; }
.st-fig:hover { transform:translateY(-1px); box-shadow:0 12px 26px -18px color-mix(in srgb, var(--c2) 55%, transparent); }
.st-fig:has(.st-neg), .st-fig--rose { --c1:var(--t-rose1); --c2:var(--t-rose2); --bg:var(--t-rosebg); }
.st-fig--amber  { --c1:var(--t-amber1);  --c2:var(--t-amber2);  --bg:var(--t-amberbg); }
.st-fig--violet { --c1:var(--t-violet1); --c2:var(--t-violet2); --bg:var(--t-violetbg); }
.st-fig--sky    { --c1:var(--t-sky1);    --c2:var(--t-sky2);    --bg:var(--t-skybg); }
.st-fig--teal   { --c1:var(--t-teal1);   --c2:var(--t-teal2);   --bg:var(--t-tealbg); }
.st-fig--accent { background:linear-gradient(150deg,#F0FDFA,#ECFEFF); border-color:#CCEFEA; }
.st-fig--rose .st-fig-v, .st-fig:has(.st-neg) .st-fig-v { color:#BE123C; }
.st-fig--amber .st-fig-v { color:#B45309; }
.st-fig-l { font-size:12px; font-weight:600; color:#475569; margin:0 0 9px; display:flex; align-items:center; gap:7px; }
.st-fig-l::before { content:""; width:8px; height:8px; border-radius:3px; background:linear-gradient(135deg,var(--c1),var(--c2)); flex:none; }
/* several pages build cards from <span>s — make every part a block so the
   value and its caption never run together on one line */
.st-fig-v, .st-fig-s { display:block; }
.st-fig-v { font-family:'Space Grotesk',sans-serif; font-size:24px; font-weight:700; margin:0; letter-spacing:-.02em; font-variant-numeric:tabular-nums; color:var(--ink); }
.st-fig-s { font-size:11.5px; color:var(--ink2); margin:5px 0 0; }
@media (prefers-reduced-motion:reduce){ .st-fig { animation:none; } }
.st-neg { color:var(--neg); } .st-ok { color:var(--teal2); }

/* buttons + inputs */
.st-btn { font-size:13px; font-weight:600; font-family:'Inter',sans-serif; padding:9px 17px; border-radius:10px;
  border:1px solid transparent; background:linear-gradient(180deg, #14B8A6, var(--teal)); color:#fff; cursor:pointer;
  box-shadow:0 6px 14px -8px rgba(15,118,110,.6), inset 0 1px 0 rgba(255,255,255,.18);
  transition:transform .12s, box-shadow .16s, filter .16s; display:inline-flex; align-items:center; justify-content:center; gap:7px;
  white-space:nowrap; text-decoration:none; }
.st-btn:hover:not(:disabled) { filter:brightness(1.06); box-shadow:0 3px 10px rgba(11,92,85,.28), inset 0 1px 0 rgba(255,255,255,.12); transform:translateY(-1px); }
.st-btn:active:not(:disabled) { transform:translateY(0); filter:brightness(.97); box-shadow:0 1px 2px rgba(11,92,85,.2); }
.st-btn:focus-visible { outline:none; box-shadow:0 0 0 3px rgba(18,120,110,.3); }
.st-btn:disabled { opacity:.55; cursor:not-allowed; }
.st-btn--ghost { background:var(--card); color:var(--ink2); border:1px solid var(--line); box-shadow:0 1px 2px rgba(23,33,31,.05); }
.st-btn--ghost:hover:not(:disabled) { border-color:#C6D0CB; color:var(--ink); filter:none; box-shadow:0 2px 8px rgba(23,33,31,.08); }
/* Destructive actions opt IN to red. Previously every ghost button went red on
   hover — Search, Apply, Export — which taught the danger colour to mean nothing. */
.st-btn--danger { background:var(--card); color:var(--ink2); border:1px solid var(--line); box-shadow:0 1px 2px rgba(23,33,31,.05); }
.st-btn--danger:hover:not(:disabled) { background:var(--card); color:var(--neg); border-color:var(--neg); filter:none; box-shadow:0 2px 8px rgba(168,58,50,.12); }
.st-btn--danger:focus-visible { outline:none; box-shadow:0 0 0 3px rgba(168,58,50,.28); }
.st-btn--soft { background:var(--teal3); color:var(--teal); border:1px solid #C3EAE3; box-shadow:none; }
.st-btn--soft:hover:not(:disabled) { background:#D5F2EC; filter:none; box-shadow:none; }
.st-lbl { display:block; font-size:12px; font-weight:600; color:var(--ink); margin:0 0 6px; }
.st-in { width:100%; box-sizing:border-box; padding:10px 13px; font-size:14px; font-family:'Inter',sans-serif;
  border:1.5px solid var(--line); border-radius:10px; outline:none; background:var(--card); color:var(--ink);
  box-shadow:inset 0 1px 2px rgba(23,33,31,.04); transition:border-color .15s, box-shadow .15s, background .15s; }
.st-in:hover:not(:focus) { border-color:#C6D0CB; }
.st-in:focus { border-color:var(--teal2); box-shadow:0 0 0 3px rgba(18,120,110,.14), inset 0 1px 2px rgba(23,33,31,.04); }
.st-in::placeholder { color:#A6B0AA; }
select.st-in { appearance:none; -webkit-appearance:none; padding-right:34px; cursor:pointer;
  background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2354655F' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  background-repeat:no-repeat; background-position:right 12px center; }
select.st-in:invalid, select.st-in option[value=""] { color:#A6B0AA; }
input[type="file"].st-in, input[type="file"] { font-size:12.5px; color:var(--ink2); font-family:'Inter',sans-serif; }
input[type="file"]::file-selector-button { font-family:'Inter',sans-serif; font-size:12.5px; font-weight:600;
  padding:7px 13px; margin-right:11px; border-radius:9px; border:1px solid #CBE2DD; background:var(--teal3);
  color:var(--teal); cursor:pointer; transition:background .15s; }
input[type="file"]::file-selector-button:hover { background:#D6EAE5; }

.st-gap { height:13px; }

/* data rows */
.st-thead { display:grid; gap:12px; padding:8px 14px; font-size:10.5px; letter-spacing:.06em; text-transform:uppercase; color:var(--ink2); border-bottom:1px solid var(--line); font-family:'Space Grotesk',sans-serif; }
/* Grid children default to min-width:auto, which means they refuse to shrink
   below their own content. One long unbroken string — a tenant's full name, an
   email, a journal memo — then forces its column past its 1fr and knocks that
   row out of alignment with every other row. min-width:0 lets columns hold
   their share; overflow-wrap lets the long string break instead of overflowing.
   Nothing is truncated: in a book of account, hiding data is worse than wrapping it. */
.st-row > *, .st-thead > *, .st-tot > * { min-width:0; overflow-wrap:anywhere; }

.st-row { display:grid; gap:12px; padding:13px 14px; font-size:13.5px; align-items:center; border-bottom:1px solid var(--paper); border-radius:10px; opacity:0; animation:stin .4s ease forwards; transition:background .15s;  }
.st-row:hover { background:linear-gradient(90deg, rgba(20,184,166,.07), rgba(20,184,166,0) 50%); box-shadow:inset 3px 0 0 #14B8A6; }
@keyframes stin { from{opacity:0; transform:translateY(4px)} to{opacity:1; transform:none} }
.st-tag { font-size:10.5px; font-weight:700; padding:3.5px 10px; border-radius:99px; letter-spacing:.03em;
  border:1px solid transparent; display:inline-flex; align-items:center; gap:5px; }
.st-tag--ok { color:var(--teal); background:var(--teal3); }
.st-tag--muted { color:var(--ink2); background:#EEF2F6; }
.st-tag--info { color:#0369A1; background:#E0F2FE; }
.st-tag--tax { color:#5B21B6; background:#EDE9FE; }
.st-tag--warn { color:var(--amber); background:var(--amberbg); }
.st-tag--neg { color:var(--neg); background:var(--negbg); }
.st-empty { font-size:13px; color:var(--ink2); text-align:center; padding:26px 22px; margin:8px 6px;
  border:1.5px dashed #D8E0DC; border-radius:14px; background:linear-gradient(180deg, rgba(244,246,245,.5), rgba(244,246,245,0)); }
.st-err { background:var(--negbg); color:var(--neg); border-radius:12px; padding:14px 16px; font-size:13.5px; }
.st-note { background:var(--paper); border:1px solid var(--line); border-radius:12px; padding:12px 14px; font-size:12.5px; color:var(--ink2); line-height:1.5; }

/* toast */
/* ── loading skeletons: show the SHAPE of what's coming, not a blank page ── */
/* ── record-style tabs (shared: ledger, bank, messages, receivables all use these) ── */
/* A tab strip that wraps onto a second line stops reading as tabs and starts
   reading as a form. On narrow screens it scrolls instead — the standard
   behaviour, with the scrollbar hidden and momentum on touch. */
.st-rtabs { display:inline-flex; gap:4px; padding:4px; background:#EEF2F6; border-radius:13px; margin-bottom:16px; max-width:100%;
  overflow-x:auto; overflow-y:hidden; scrollbar-width:none; -webkit-overflow-scrolling:touch; }
.st-rtabs::-webkit-scrollbar { display:none; }
.st-rtab { flex:0 0 auto; white-space:nowrap; background:none; border:none; padding:9px 15px; font-size:13px; font-weight:600; font-family:'Inter',sans-serif;
  color:var(--ink2); cursor:pointer; border-radius:10px; transition:color .15s, background .15s, box-shadow .15s; }
.st-rtab:hover { color:var(--ink); }
/* oversight (Director) read-only notice — explains the absence of write actions */
.st-readonly { display:flex; align-items:center; gap:9px; margin-bottom:14px; padding:10px 14px; border-radius:12px;
  background:#F5F7F6; border:1px solid var(--line); font-size:12.5px; color:var(--ink2); }
.st-readonly b { color:var(--ink); font-weight:600; }
.st-readonly-dot { width:7px; height:7px; border-radius:99px; background:var(--teal); flex-shrink:0; }

/* cross-entity links — the clickable spine (properties/units/tenants/owners) */
.st-prop-link { color:inherit; text-decoration:none; border-bottom:1px solid transparent; transition:color .15s, border-color .15s; }
.st-prop-link:hover { color:var(--teal); border-bottom-color:var(--teal2); }

.st-rtab.is-on { color:var(--teal); background:#fff; box-shadow:0 1px 2px rgba(15,23,42,.08), 0 4px 10px -4px rgba(15,23,42,.12); }

.st-skel { background:linear-gradient(90deg,#EDF1EF 25%,#F6F9F8 50%,#EDF1EF 75%); background-size:200% 100%;
  animation:stShimmer 1.3s ease-in-out infinite; border-radius:7px; height:13px; }
@keyframes stShimmer { 0% { background-position:200% 0 } 100% { background-position:-200% 0 } }
.st-skel-row { display:grid; gap:12px; align-items:center; padding:14px 8px; border-bottom:1px solid var(--line); }
@media (prefers-reduced-motion:reduce) { .st-skel { animation:none; } }

/* ── pagination ── */
.st-pager { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:14px 4px 2px; flex-wrap:wrap; }
.st-pager-info { font-size:12px; color:var(--ink2); font-variant-numeric:tabular-nums; }
.st-pager-btns { display:flex; gap:6px; align-items:center; }
.st-pg { min-width:32px; height:30px; padding:0 9px; border-radius:8px; border:1px solid var(--line);
  background:var(--card); color:var(--ink2); font-family:inherit; font-size:12.5px; font-weight:600;
  cursor:pointer; transition:border-color .15s, color .15s, background .15s; }
.st-pg:hover:not(:disabled) { border-color:#C6D0CB; color:var(--ink); }
.st-pg.is-on { background:linear-gradient(180deg,#14B8A6,var(--teal)); border-color:var(--teal); color:#fff; }
.st-pg:disabled { opacity:.4; cursor:not-allowed; }

.st-toast { position:fixed; bottom:24px; left:50%; transform:translateX(-50%); background:rgba(20,30,28,.86);
  backdrop-filter:blur(10px); -webkit-backdrop-filter:blur(10px); border:1px solid rgba(255,255,255,.09);
  color:#F1F4F3; font-size:13px; padding:12px 21px; border-radius:13px;
  box-shadow:0 16px 44px rgba(15,25,23,.35); z-index:90; max-width:min(620px, calc(100vw - 32px)); text-align:left;
  display:flex; align-items:center; gap:10px; animation:sttoast .32s cubic-bezier(.2,.8,.2,1); }
.st-toast::before { content:""; width:8px; height:8px; flex:none; border-radius:99px; background:#2DD4BF; box-shadow:0 0 0 4px rgba(45,212,191,.2); }
@keyframes sttoast { from{opacity:0; transform:translate(-50%,10px)} to{opacity:1; transform:translate(-50%,0)} }

/* entrance */
.st-in-block { opacity:0; transform:translateY(8px); transition:opacity .5s ease, transform .5s ease; }
.st-in-block.is-in { opacity:1; transform:none; }

:focus-visible { outline:2px solid var(--teal2); outline-offset:2px; border-radius:6px; }
@media (prefers-reduced-motion: reduce){ .st *,.st *::before{animation:none !important; transition:none !important} .st-in-block{opacity:1;transform:none} }
@media (max-width:1060px){ .st-band{grid-template-columns:repeat(2,minmax(0,1fr))} }
@media (max-width:820px){ .st-thead{display:none} }

/* ── mobile: restack table rows ──
   Above, .st-thead is hidden under 820px. Rows carry their column template as an
   INLINE style, so without this they'd keep rendering 4-6 crushed columns with no
   header left to explain them. Stack each row into a readable block instead, with
   the first cell as its title — the standard mobile list-item pattern. */
@media (max-width:820px){
  .st-row { grid-template-columns:1fr !important; gap:5px !important; align-items:flex-start !important;
    padding:13px 12px; border-radius:12px; margin-bottom:8px; border:1px solid var(--line); }
  .st-row > * { text-align:left !important; }
  .st-row > *:first-child { font-size:14px; font-weight:600; color:var(--ink); }
  .st-r { text-align:left !important; justify-content:flex-start !important; }
  /* action clusters wrap instead of overflowing. The cluster is an inline-flex
     span on most pages — without flex-wrap its buttons squeezed until labels
     broke one letter per line ("S t a t e m e n t"). */
  .st-row > .st-r:last-child { display:flex !important; flex-wrap:wrap; gap:6px; margin-top:6px; width:100%; }
  .st-row .st-btn { flex:0 0 auto; white-space:nowrap; padding:8px 13px; }
  .st-card { padding-left:10px; padding-right:10px; }
  .st-head { flex-direction:column; align-items:flex-start; gap:12px; }
  .st-title { font-size:22px; }
  /* inputs need 16px on iOS or Safari zooms the page on focus */
  .st-in, .st-row input, .st-row select { font-size:16px; }
}
@media (max-width:480px){
  .st-band{grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px}
  .st-fig{padding:13px 12px 12px; border-radius:16px}
  .st-fig-v{font-size:18px}
  .st-fig-l{font-size:11px}
}
`;

export const rowDelay = (i: number): CSSProperties => ({ animationDelay: `${Math.min(i * 40, 360)}ms` });
export const kes = (n: number) => "KES " + Math.round(n).toLocaleString("en-KE");
