/** The public face of NyumbaPro. Warmer and bolder than the app — a stranger
 *  has eight seconds to understand what this is and who it's for. */
export const marketingStyles = `
.mk { --ink:#101A17; --ink2:#4C5C56; --ink3:#7E8C86; --line:#E4EAE7; --card:#FFFFFF;
  --teal:#0B5C55; --teal2:#12786E; --teal3:#E4F1EE; --clay:#B4551F; --gold:#8E5712;
  color:var(--ink); font-family:'Inter',system-ui,-apple-system,sans-serif;
  background:#FBFAF7; overflow-x:hidden; }
.mk * { box-sizing:border-box; }
::selection { background:rgba(18,120,110,.2); }

/* ── top bar ── */
.mk-nav { position:sticky; top:0; z-index:40; display:flex; align-items:center; gap:26px;
  padding:16px clamp(18px,5vw,60px); background:rgba(251,250,247,.82);
  backdrop-filter:blur(12px); -webkit-backdrop-filter:blur(12px); border-bottom:1px solid rgba(228,234,231,.8); }
.mk-brand { display:flex; align-items:center; gap:9px; font-weight:800; font-size:16px;
  color:var(--ink); text-decoration:none; letter-spacing:-.01em; }
.mk-brand::before { content:""; width:10px; height:10px; border-radius:3px;
  background:linear-gradient(135deg,#2FBF9C,var(--teal)); box-shadow:0 0 12px rgba(47,191,156,.5); }
.mk-links { display:flex; gap:22px; margin-left:auto; align-items:center; }
.mk-links a { color:var(--ink2); font-size:13.5px; text-decoration:none; font-weight:500; }
.mk-links a:hover { color:var(--ink); }
.mk-cta { font-size:13px; font-weight:600; padding:9px 17px; border-radius:10px; text-decoration:none;
  color:#fff !important; background:linear-gradient(180deg,var(--teal2),var(--teal));
  box-shadow:0 1px 2px rgba(11,92,85,.25), inset 0 1px 0 rgba(255,255,255,.12);
  transition:transform .12s, filter .15s, box-shadow .16s; }
.mk-cta:hover { filter:brightness(1.07); transform:translateY(-1px); box-shadow:0 5px 16px rgba(11,92,85,.3); }
.mk-ghost { font-size:13px; font-weight:600; padding:9px 15px; border-radius:10px; text-decoration:none;
  color:var(--ink2) !important; border:1px solid var(--line); background:#fff; transition:border-color .15s, color .15s; }
.mk-ghost:hover { border-color:#C6D2CD; color:var(--ink) !important; }

/* ── hero ── */
.mk-hero { position:relative; padding:clamp(48px,8vw,96px) clamp(18px,5vw,60px) clamp(40px,6vw,72px);
  max-width:1180px; margin:0 auto; overflow:hidden; }
.mk-hero::before, .mk-hero::after { content:""; position:absolute; border-radius:50%; filter:blur(80px); pointer-events:none; z-index:0; }
.mk-hero::before { width:560px; height:560px; left:-180px; top:-200px; background:radial-gradient(circle, rgba(18,120,110,.16), transparent 65%); }
.mk-hero::after { width:480px; height:480px; right:-160px; top:-60px; background:radial-gradient(circle, rgba(180,85,31,.11), transparent 65%); }
.mk-hero > * { position:relative; z-index:1; }
.mk-pill { display:inline-flex; align-items:center; gap:8px; font-size:12px; font-weight:600;
  color:var(--teal); background:var(--teal3); border:1px solid #CBE2DD; border-radius:999px; padding:6px 14px; margin-bottom:22px; }
.mk-h1 { font-family:'Space Grotesk','Inter',sans-serif; font-size:clamp(32px,5.4vw,56px); font-weight:600;
  line-height:1.06; letter-spacing:-.035em; margin:0 0 20px; max-width:15ch;
  background:linear-gradient(120deg, var(--ink) 48%, var(--teal2)); -webkit-background-clip:text; background-clip:text; color:transparent; }
.mk-lead { font-size:clamp(15px,1.7vw,18.5px); line-height:1.6; color:var(--ink2); max-width:56ch; margin:0 0 30px; }
.mk-lead b { color:var(--ink); font-weight:600; }
.mk-actions { display:flex; gap:12px; flex-wrap:wrap; align-items:center; }
.mk-note { font-size:12.5px; color:var(--ink3); margin:16px 0 0; }

/* ── sections ── */
.mk-sec { max-width:1180px; margin:0 auto; padding:clamp(44px,6vw,76px) clamp(18px,5vw,60px); }
.mk-sec--tint { background:linear-gradient(180deg, #F4F7F6, #FBFAF7); border-top:1px solid var(--line); border-bottom:1px solid var(--line); max-width:none; }
.mk-sec--tint > div { max-width:1180px; margin:0 auto; }
.mk-eyebrow { font-size:11px; letter-spacing:.15em; text-transform:uppercase; color:var(--teal2); font-weight:700; margin:0 0 12px; }
.mk-h2 { font-family:'Space Grotesk','Inter',sans-serif; font-size:clamp(24px,3.2vw,34px); font-weight:600;
  letter-spacing:-.025em; margin:0 0 14px; color:var(--ink); }
.mk-p { font-size:15px; line-height:1.65; color:var(--ink2); max-width:62ch; margin:0 0 8px; }

/* ── cards ── */
.mk-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(268px,1fr)); gap:18px; margin-top:32px; }
.mk-card { background:var(--card); border:1px solid var(--line); border-radius:18px; padding:24px;
  box-shadow:0 1px 2px rgba(16,26,23,.04), 0 4px 16px rgba(16,26,23,.04);
  transition:transform .22s ease, box-shadow .22s ease; }
.mk-card:hover { transform:translateY(-3px); box-shadow:0 3px 6px rgba(16,26,23,.06), 0 16px 36px rgba(16,26,23,.09); }
.mk-card h3 { font-size:16px; font-weight:700; margin:14px 0 8px; letter-spacing:-.01em; }
.mk-card p { font-size:13.5px; line-height:1.6; color:var(--ink2); margin:0; }
.mk-ico { width:38px; height:38px; border-radius:11px; display:grid; place-items:center;
  background:var(--teal3); color:var(--teal); border:1px solid #CBE2DD; }
.mk-ico.clay { background:#FBEFE7; color:var(--clay); border-color:#F0D9C8; }
.mk-ico.gold { background:#FBF3E2; color:var(--gold); border-color:#EDDCB8; }

/* ── persona strip ── */
.mk-persona { display:grid; grid-template-columns:repeat(auto-fit,minmax(210px,1fr)); gap:14px; margin-top:30px; }
.mk-per { border:1px solid var(--line); border-radius:15px; padding:18px; background:var(--card); }
.mk-per b { display:block; font-size:14px; margin-bottom:6px; }
.mk-per span { font-size:12.5px; color:var(--ink2); line-height:1.55; display:block; }
.mk-per i { font-style:normal; font-size:10.5px; text-transform:uppercase; letter-spacing:.08em;
  color:var(--teal); font-weight:700; display:block; margin-bottom:9px; }

/* ── stat band ── */
.mk-band { display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr));
  background:#101A17; border-radius:20px; overflow:hidden; margin-top:36px; }
.mk-band > div { padding:24px; border-right:1px solid #1F2E29; }
.mk-band > div:last-child { border-right:none; }
.mk-band b { display:block; font-family:'Space Grotesk','Inter',sans-serif; font-size:26px;
  color:#F2F6F4; font-weight:700; letter-spacing:-.02em; margin-bottom:6px; }
.mk-band span { font-size:12.5px; color:#8FA69E; line-height:1.5; }

/* ── pricing ── */
.mk-plans { display:grid; grid-template-columns:repeat(auto-fit,minmax(260px,1fr)); gap:18px; margin-top:34px; }
.mk-plan { background:var(--card); border:1px solid var(--line); border-radius:20px; padding:26px;
  display:flex; flex-direction:column; box-shadow:0 1px 2px rgba(16,26,23,.04), 0 4px 16px rgba(16,26,23,.04);
  transition:transform .22s ease, box-shadow .22s ease; }
.mk-plan:hover { transform:translateY(-3px); box-shadow:0 16px 40px rgba(16,26,23,.1); }
.mk-plan.is-pop { border-color:var(--teal2); box-shadow:0 0 0 1px var(--teal2), 0 16px 44px rgba(11,92,85,.14); }
.mk-plan-tag { align-self:flex-start; font-size:10.5px; font-weight:700; letter-spacing:.08em; text-transform:uppercase;
  color:#fff; background:linear-gradient(135deg,var(--teal2),var(--teal)); border-radius:999px; padding:4px 11px; margin-bottom:14px; }
.mk-plan h3 { font-size:18px; font-weight:700; margin:0 0 6px; }
.mk-price { font-family:'Space Grotesk','Inter',sans-serif; font-size:34px; font-weight:700;
  letter-spacing:-.03em; margin:12px 0 2px; color:var(--ink); }
.mk-price small { font-size:13px; font-weight:500; color:var(--ink3); letter-spacing:0; }
.mk-plan ul { list-style:none; padding:0; margin:18px 0 22px; }
.mk-plan li { font-size:13.5px; color:var(--ink2); padding:7px 0 7px 24px; position:relative; line-height:1.5; }
.mk-plan li::before { content:"✓"; position:absolute; left:0; top:7px; color:var(--teal2); font-weight:800; font-size:12px; }
.mk-plan .mk-cta, .mk-plan .mk-ghost { text-align:center; margin-top:auto; display:block; }

/* ── footer ── */
.mk-foot { border-top:1px solid var(--line); background:#F4F7F6; padding:38px clamp(18px,5vw,60px) 44px; }
.mk-foot-in { max-width:1180px; margin:0 auto; display:flex; gap:24px; flex-wrap:wrap; align-items:center; }
.mk-foot p { font-size:12.5px; color:var(--ink3); margin:0; }
.mk-foot a { color:var(--ink2); font-size:12.5px; text-decoration:none; }
.mk-foot a:hover { color:var(--ink); }

@media (max-width:760px) {
  .mk-links a:not(.mk-cta):not(.mk-ghost) { display:none; }
  .mk-band > div { border-right:none; border-bottom:1px solid #1F2E29; }
}

/* Visible keyboard focus on the public site — it's the first page anyone meets. */
a:focus-visible, button:focus-visible { outline:2px solid #0B5C55; outline-offset:3px; border-radius:8px; }

/* Motion is decoration; anyone who asks for less gets none. */
@media (prefers-reduced-motion:reduce) {
  *, *::before, *::after { animation:none !important; transition:none !important; scroll-behavior:auto !important; }
}
`;
