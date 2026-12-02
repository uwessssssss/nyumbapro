"use client";

/**
 * A tiny, zero-dependency icon set — clean 1.8px-stroke line icons in the
 * lucide style, rendered in currentColor so they inherit link/button states.
 * Hand-rolled so the build never depends on a package fetch.
 */
export function Icon({ name, size = 17 }: { name: string; size?: number }) {
  const paths: Record<string, React.ReactNode> = {
    home: <><path d="M3 10.5 12 3l9 7.5" /><path d="M5.5 9.5V20a1 1 0 0 0 1 1H10v-5.5h4V21h3.5a1 1 0 0 0 1-1V9.5" /></>,
    building: <><rect x="4.5" y="3.5" width="15" height="17" rx="1.2" /><path d="M8.5 7.5h2m3 0h2m-7 4h2m3 0h2m-7 4h2m3 0h2M10 21v-3h4v3" /></>,
    users: <><circle cx="9" cy="8" r="3.2" /><path d="M3.5 19.5c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" /><path d="M15.5 5.4a3.2 3.2 0 1 1 .6 6.1M17 14.7c2 .5 3.3 2.1 3.7 4.4" /></>,
    door: <><path d="M4 21h16" /><path d="M6.5 21V4.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1V21" /><circle cx="14.4" cy="12.4" r="1" fill="currentColor" stroke="none" /></>,
    megaphone: <><path d="M4 10.5v3a1.5 1.5 0 0 0 1.5 1.5H7l7.5 4V5.5L7 9.5H5.5A1.5 1.5 0 0 0 4 10.5Z" /><path d="M17.5 9.5a3.5 3.5 0 0 1 0 5M8.5 15.5l1 4.5H12l-1-4.3" /></>,
    card: <><rect x="3" y="5.5" width="18" height="13" rx="2" /><path d="M3 10h18M6.5 14.5H11" /></>,
    receipt: <><path d="M6 3.5h12V21l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 21V3.5Z" /><path d="M9 8h6M9 11.5h6M9 15h3.5" /></>,
    book: <><path d="M5 4.5A2 2 0 0 1 7 3h12v15.5H7A2 2 0 0 0 5 20V4.5Z" /><path d="M5 18.5A2 2 0 0 1 7 17h12" /><path d="M9.5 7.5h5" /></>,
    bank: <><path d="M3.5 9.5 12 4l8.5 5.5H3.5Z" /><path d="M5.5 9.5V17m4.3-7.5V17m4.4-7.5V17m4.3-7.5V17M3.5 20.5h17M3.5 17.5h17" /></>,
    calculator: <><rect x="5" y="3.5" width="14" height="17" rx="1.8" /><path d="M8.5 7.5h7" /><path d="M8.6 12h.01M12 12h.01M15.4 12h.01M8.6 15.2h.01M12 15.2h.01M15.4 15.2h.01M8.6 18h.01M12 18h.01M15.4 18h.01" strokeLinecap="round" strokeWidth="2.3" /></>,
    target: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.8" /><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" /></>,
    chart: <><path d="M4 4v15.5A.5.5 0 0 0 4.5 20H20" /><path d="M8 16v-5m4.5 5V8m4.5 8v-3" strokeLinecap="round" /></>,
    trending: <><path d="M3.5 17.5 9 12l3.5 3.5L20.5 7" /><path d="M15 7h5.5v5.5" /></>,
    search: <><circle cx="10.8" cy="10.8" r="6.3" /><path d="m15.5 15.5 5 5" /></>,
    shield: <><path d="M12 3.5 5 6v5.5c0 4.6 3 7.8 7 9.5 4-1.7 7-4.9 7-9.5V6l-7-2.5Z" /><path d="m9 11.8 2.1 2.2 3.9-4.2" /></>,
    user: <><circle cx="12" cy="8.2" r="3.6" /><path d="M4.8 20.5c.8-3.9 3.6-6 7.2-6s6.4 2.1 7.2 6" /></>,
    wrench: <><path d="M14.5 6.5a4.2 4.2 0 0 1 5.6-4L17 5.6 18.4 7l3.1-3.1a4.2 4.2 0 0 1-5.5 5.6L8.5 17a2 2 0 1 1-2.8-2.8l7.3-7.7Z" /><circle cx="6.4" cy="17.6" r=".7" fill="currentColor" stroke="none" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="M12 3.5v2.2m0 12.6v2.2M3.5 12h2.2m12.6 0h2.2M6 6l1.6 1.6m8.8 8.8L18 18M18 6l-1.6 1.6M7.6 16.4 6 18" /></>,
    bell: <><path d="M6 15.5V10a6 6 0 0 1 12 0v5.5l1.7 2.3a.5.5 0 0 1-.4.8H4.7a.5.5 0 0 1-.4-.8L6 15.5Z" /><path d="M9.8 19.5a2.3 2.3 0 0 0 4.4 0" /></>,
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
      style={{ flex: "none", display: "block" }}>
      {paths[name] ?? <circle cx="12" cy="12" r="8" />}
    </svg>
  );
}
