/**
 * Route-transition feedback. With <Link> most navigations are instant because
 * Next prefetches on hover — but on a slow mobile connection a click can still
 * hang for a beat. This gives that beat a shape instead of a frozen screen.
 *
 * Deliberately quiet: a thin progress line at the top of the canvas, no spinner,
 * no layout shift. It should read as "arriving", not "broken".
 */
export default function Loading() {
  return (
    <div className="rt" role="status" aria-label="Loading page">
      <span className="rt-bar" />
      <style dangerouslySetInnerHTML={{ __html: `
        .rt { position:fixed; top:0; left:0; right:0; height:2px; z-index:9999; overflow:hidden;
          background:rgba(11,92,85,.08); }
        .rt-bar { display:block; height:100%; width:38%;
          background:linear-gradient(90deg, transparent, #12786E, #0B5C55, transparent);
          animation:rt-slide 1.05s cubic-bezier(.4,0,.2,1) infinite; }
        @keyframes rt-slide {
          0%   { transform:translateX(-110%); }
          100% { transform:translateX(360%); }
        }
        @media (prefers-reduced-motion:reduce) {
          .rt-bar { animation:none; width:100%; opacity:.5; }
        }
      ` }} />
    </div>
  );
}
