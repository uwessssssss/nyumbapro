/** The platform console's design system — the system owner's surface.
 *  Premium LIGHT: porcelain canvas, emerald authority, ambient depth.
 *  Deliberately distinct from the staff app's teal so you always know
 *  which altitude you're flying at. Shared by every /platform/* page. */
export const platformStyles = `
.pf {
  --ink:#131B26; --ink2:#5A6672; --ink3:#8794A1;
  --line:#E4E8EC; --line2:#EEF1F4; --card:#FFFFFF;
  --em:#046C4E; --em2:#0E9F6E; --em3:#E9F7F1; --em4:#CFEBE0;
  --indigo:#4338CA; --gold:#92600B; --goldbg:#FDF5E4;
  --rose:#A8323A; --rosebg:#FCEEEC;
  min-height:100vh; color:var(--ink);
  font-family:'Inter',system-ui,-apple-system,sans-serif;
  font-feature-settings:'cv02','cv03','cv04';
  background:
    radial-gradient(900px 500px at 8% -10%, rgba(14,159,110,.09), transparent 60%),
    radial-gradient(760px 460px at 104% 2%, rgba(67,56,202,.06), transparent 55%),
    #F6F8FA;
  background-attachment:fixed;
  padding:30px clamp(18px,4vw,56px) 70px;
}
::selection { background:rgba(14,159,110,.2); }
.num { font-variant-numeric:tabular-nums; }
.r { text-align:right; }

/* ── header ── */
.pf-head { display:flex; justify-content:space-between; align-items:flex-end; gap:18px; flex-wrap:wrap;
  margin-bottom:26px; padding-bottom:18px; border-bottom:1px solid transparent;
  border-image:linear-gradient(90deg, var(--line), rgba(228,232,236,0)) 1; }
.pf-eyebrow { font-size:11px; letter-spacing:.14em; text-transform:uppercase; color:var(--em2);
  font-weight:700; margin:0 0 8px; }
.pf-h1 { font-family:'Space Grotesk','Inter',sans-serif; font-size:28px; font-weight:600; letter-spacing:-.025em;
  margin:0 0 7px; background:linear-gradient(120deg, var(--ink) 52%, var(--em2));
  -webkit-background-clip:text; background-clip:text; color:transparent; }
.pf-sub { color:var(--ink2); font-size:13.5px; margin:0; max-width:70ch; line-height:1.5; }
.pf-sub em { font-style:italic; color:var(--ink); }

/* ── KPI band ── */
.pf-kpis { display:grid; grid-template-columns:repeat(auto-fit,minmax(190px,1fr)); gap:14px; margin-bottom:20px; }
.pf-kpi { background:var(--card); border:1px solid var(--line); border-radius:14px; padding:16px 18px 14px;
  position:relative; overflow:hidden; box-shadow:0 1px 2px rgba(19,27,38,.04), 0 4px 16px rgba(19,27,38,.04);
  transition:box-shadow .22s ease, transform .22s ease; }
.pf-kpi:hover { transform:translateY(-1px); box-shadow:0 2px 4px rgba(19,27,38,.05), 0 10px 26px rgba(19,27,38,.07); }
.pf-kpi::before { content:""; position:absolute; inset:0 auto 0 0; width:3px;
  background:linear-gradient(180deg, var(--em2), var(--em4)); border-radius:0 3px 3px 0; }
.pf-kpi span { display:block; font-size:10.5px; text-transform:uppercase; letter-spacing:.09em;
  color:var(--ink3); font-weight:600; margin-bottom:8px; }
.pf-kpi b { font-family:'Space Grotesk','Inter',sans-serif; font-size:23px; font-weight:700;
  letter-spacing:-.02em; font-variant-numeric:tabular-nums; color:var(--ink); }
.pf-kpi--money { background:linear-gradient(180deg, var(--em3), #FFFFFF 70%); border-color:var(--em4); }
.pf-kpi--money b { color:var(--em); }

/* ── cards ── */
.pf-card { background:var(--card); border:1px solid var(--line); border-radius:16px; padding:20px 22px;
  margin-bottom:18px; box-shadow:0 1px 2px rgba(19,27,38,.04), 0 4px 16px rgba(19,27,38,.04);
  transition:box-shadow .22s ease; }
.pf-card:hover { box-shadow:0 2px 4px rgba(19,27,38,.05), 0 10px 28px rgba(19,27,38,.07); }
.pf-card h2 { font-size:14.5px; font-weight:700; margin:0 0 14px; color:var(--ink); letter-spacing:-.01em; }
.pf-error { border-color:#EFC9C6 !important; background:var(--rosebg); color:var(--rose); font-size:13px; }

/* ── forms ── */
.pf-form { display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:12px; align-items:flex-end; }
.pf-form label { display:block; font-size:11px; text-transform:uppercase; letter-spacing:.08em;
  color:var(--ink3); font-weight:600; margin-bottom:6px; }
.pf-form input, .pf-form select, .pf-edit {
  width:100%; box-sizing:border-box; padding:10px 13px; font-size:13.5px; font-family:inherit;
  background:var(--card); color:var(--ink); border:1.5px solid var(--line); border-radius:10px; outline:none;
  box-shadow:inset 0 1px 2px rgba(19,27,38,.03); transition:border-color .15s, box-shadow .15s; }
.pf-form input:hover:not(:focus), .pf-form select:hover:not(:focus), .pf-edit:hover:not(:focus) { border-color:#CBD3DA; }
.pf-form input:focus, .pf-form select:focus, .pf-edit:focus {
  border-color:var(--em2); box-shadow:0 0 0 3px rgba(14,159,110,.15), inset 0 1px 2px rgba(19,27,38,.03); }
.pf-form input::placeholder, .pf-edit::placeholder { color:#A8B2BC; }
.pf-form select { appearance:none; -webkit-appearance:none; padding-right:34px; cursor:pointer;
  background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%235A6672' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  background-repeat:no-repeat; background-position:right 12px center; }
.pf-edit { width:112px; padding:8px 11px; font-size:12.5px; font-variant-numeric:tabular-nums; }
.pf-form button { font-family:inherit; font-size:13px; font-weight:600; padding:10px 18px; border-radius:10px;
  border:1px solid transparent; background:linear-gradient(180deg, var(--em2), var(--em)); color:#fff; cursor:pointer;
  box-shadow:0 1px 2px rgba(4,108,78,.28), inset 0 1px 0 rgba(255,255,255,.15);
  transition:transform .12s, box-shadow .16s, filter .16s; }
.pf-form button:hover:not(:disabled) { filter:brightness(1.06); transform:translateY(-1px);
  box-shadow:0 4px 14px rgba(4,108,78,.3), inset 0 1px 0 rgba(255,255,255,.15); }
.pf-form button:active:not(:disabled) { transform:translateY(0); filter:brightness(.97); }
.pf-form button:focus-visible { outline:none; box-shadow:0 0 0 3px rgba(14,159,110,.32); }
.pf-form button:disabled { opacity:.5; cursor:not-allowed; }
.pf-note { font-size:11.5px; color:var(--ink3); margin:12px 0 0; line-height:1.55; }

/* ── ghost button ── */
.pf-ghost { font-family:inherit; font-size:12.5px; font-weight:600; padding:7px 13px; border-radius:9px;
  background:var(--card); border:1px solid var(--line); color:var(--ink2); cursor:pointer;
  box-shadow:0 1px 2px rgba(19,27,38,.04); transition:border-color .15s, color .15s, box-shadow .16s, transform .12s; }
.pf-ghost:hover:not(:disabled) { border-color:var(--em4); color:var(--em); transform:translateY(-1px);
  box-shadow:0 3px 10px rgba(19,27,38,.08); }
.pf-ghost:active:not(:disabled) { transform:translateY(0); }
.pf-ghost:focus-visible { outline:none; box-shadow:0 0 0 3px rgba(14,159,110,.28); }
.pf-ghost:disabled { opacity:.45; cursor:not-allowed; }
.pf-link { background:none; border:none; color:var(--em); font:inherit; font-weight:700; cursor:pointer;
  padding:0; text-align:left; text-decoration:none; }
.pf-link:hover { text-decoration:underline; text-underline-offset:3px; }

/* ── tables ── */
.pf-thead { display:grid; gap:12px; padding:0 8px 9px; font-size:10.5px; text-transform:uppercase;
  letter-spacing:.09em; color:var(--ink3); font-weight:700; border-bottom:1px solid var(--line); }
.pf-row { display:grid; gap:12px; align-items:center; padding:13px 8px; border-bottom:1px solid var(--line2);
  font-size:13px; transition:background .15s, box-shadow .15s; }
.pf-row:hover { background:linear-gradient(90deg, rgba(14,159,110,.05), rgba(14,159,110,0) 55%);
  box-shadow:inset 2.5px 0 0 var(--em2); }
.pf-row.is-off { opacity:.5; }
.pf-co { font-weight:700; color:var(--ink); }
.pf-mail { color:var(--ink2); font-size:12.5px; overflow:hidden; text-overflow:ellipsis; }
.pf-dot { display:inline-block; width:7px; height:7px; border-radius:99px; margin-right:7px; }
.pf-dot.on { background:var(--em2); box-shadow:0 0 0 3px rgba(14,159,110,.16); }
.pf-dot.off { background:#B6C0CA; box-shadow:0 0 0 3px rgba(182,192,202,.18); }

/* ── drawer ── */
.pf-drawer { position:fixed; inset:0; background:rgba(19,27,38,.42); backdrop-filter:blur(3px);
  -webkit-backdrop-filter:blur(3px); z-index:70; display:flex; justify-content:flex-end; }
.pf-panel { width:min(680px,94vw); background:#FBFCFD; border-left:1px solid var(--line); height:100%;
  overflow-y:auto; padding:26px 28px 44px; box-shadow:-24px 0 60px rgba(19,27,38,.14);
  animation:pfslide .24s cubic-bezier(.16,1,.3,1); }
@keyframes pfslide { from { transform:translateX(26px); opacity:.5 } to { transform:none; opacity:1 } }
.pf-panel-head { display:flex; justify-content:space-between; align-items:flex-start; gap:14px; margin-bottom:20px; }
.pf-panel-head h2 { font-family:'Space Grotesk','Inter',sans-serif; font-size:22px; color:var(--ink);
  margin:2px 0 5px; letter-spacing:-.02em; }
.pf-panel-sub { color:var(--ink2); font-size:12.5px; margin:0; }
.pf-h3 { font-size:10.5px; text-transform:uppercase; letter-spacing:.1em; color:var(--ink3);
  margin:22px 0 8px; font-weight:700; }

/* ── mini rows ── */
.pf-mini { display:grid; grid-template-columns:1.2fr 1.6fr 1fr; gap:12px; align-items:center;
  padding:10px 6px; border-bottom:1px solid var(--line2); font-size:12.5px; transition:background .15s; }
.pf-mini:hover { background:rgba(14,159,110,.035); }
.pf-mini:last-child { border-bottom:none; }
.pf-mini-name { font-weight:600; color:var(--ink); }
.pf-mini-dim { color:var(--ink2); overflow:hidden; text-overflow:ellipsis; }
.pf-money { color:var(--em); font-weight:700; font-variant-numeric:tabular-nums; }

/* ── bars, pills, states ── */
.pf-bar { height:8px; border-radius:99px; background:#EDF1F4; overflow:hidden;
  box-shadow:inset 0 1px 2px rgba(19,27,38,.05); }
.pf-bar > i { display:block; height:100%; border-radius:99px;
  background:linear-gradient(90deg, var(--em2), var(--em)); box-shadow:0 1px 4px rgba(4,108,78,.3); }
.pf-pill { border:1px solid var(--line); background:#F7F9FB; border-radius:999px; padding:3.5px 11px;
  font-size:11px; color:var(--ink2); font-weight:600; display:inline-block; }
.pf-danger { background:var(--rosebg); border-color:#F0CFCC; color:var(--rose); }
.pf-ok { color:var(--em); font-weight:600; }
.pf-no { color:var(--ink3); }
.pf-none { color:var(--ink2); font-size:12.5px; text-align:center; padding:24px 20px; margin:6px 2px;
  border:1.5px dashed #DCE3E9; border-radius:13px;
  background:linear-gradient(180deg, rgba(246,248,250,.6), rgba(246,248,250,0)); }
.pf-tabs { display:flex; gap:6px; flex-wrap:wrap; margin-bottom:18px; }

/* ── toast: dark glass reads beautifully on a light canvas ── */
.pf-toast { position:fixed; bottom:26px; left:50%; transform:translateX(-50%);
  background:rgba(19,27,38,.9); backdrop-filter:blur(10px); -webkit-backdrop-filter:blur(10px);
  border:1px solid rgba(255,255,255,.1); color:#F2F5F7; padding:13px 22px; border-radius:13px;
  font-size:13px; max-width:640px; text-align:center; z-index:90;
  box-shadow:0 18px 50px rgba(19,27,38,.3); }

@media (max-width:860px) {
  .pf-kpis { grid-template-columns:repeat(auto-fit,minmax(140px,1fr)); }
  .pf-mini { grid-template-columns:1fr; gap:4px; }
}

/* Motion is decoration; anyone who asks for less gets none. */
@media (prefers-reduced-motion:reduce) {
  .pf *, .pf *::before, .pf *::after { animation:none !important; transition:none !important; }
}
`;

export const kesP = (n: number) => `KES ${Math.round(n).toLocaleString("en-KE")}/* Grid children refuse to shrink below their content unless told otherwise,
   so one long name or reference knocks a row out of alignment. */
.pf [style*="grid"] > *, .pf [class*="grid"] > * { min-width:0; overflow-wrap:anywhere; }
`;
