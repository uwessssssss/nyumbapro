"use client";

import { useState } from "react";

/** The shape of the table that's coming — a blank page reads as "broken",
 *  a skeleton reads as "one second". */
export function Skeleton({ rows = 5, cols = "1.4fr 1fr 1fr .8fr" }: { rows?: number; cols?: string }) {
  return (
    <div aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="st-skel-row" style={{ gridTemplateColumns: cols, opacity: 1 - i * 0.13 }}>
          {cols.split(" ").map((_, c) => (
            <span key={c} className="st-skel" style={{ width: c === 0 ? "72%" : `${44 + ((i + c) % 3) * 14}%` }} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Client-side paging: keeps long lists usable now. (Server-side paging is the
 *  next step once these tables run past a few thousand rows.) */
export function usePager<T>(rows: T[], size = 25) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const safe = Math.min(page, pages);
  const slice = rows.slice((safe - 1) * size, safe * size);
  return { slice, page: safe, pages, setPage, total: rows.length, size };
}

export function Pager({ page, pages, total, size, setPage, label = "rows" }: {
  page: number; pages: number; total: number; size: number;
  setPage: (n: number) => void; label?: string;
}) {
  if (total <= size) return null;
  const from = (page - 1) * size + 1;
  const to = Math.min(page * size, total);
  const nums: number[] = [];
  for (let i = Math.max(1, page - 2); i <= Math.min(pages, page + 2); i++) nums.push(i);

  return (
    <div className="st-pager">
      <span className="st-pager-info">{from}–{to} of {total} {label}</span>
      <span className="st-pager-btns">
        <button className="st-pg" disabled={page === 1} onClick={() => setPage(page - 1)}>‹</button>
        {nums[0] > 1 && <><button className="st-pg" onClick={() => setPage(1)}>1</button><span className="st-pager-info">…</span></>}
        {nums.map((n) => (
          <button key={n} className={`st-pg ${n === page ? "is-on" : ""}`} onClick={() => setPage(n)}>{n}</button>
        ))}
        {nums[nums.length - 1] < pages && <><span className="st-pager-info">…</span><button className="st-pg" onClick={() => setPage(pages)}>{pages}</button></>}
        <button className="st-pg" disabled={page === pages} onClick={() => setPage(page + 1)}>›</button>
      </span>
    </div>
  );
}
