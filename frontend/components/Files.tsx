"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { Icon } from "@/components/Icons";

type F = { id: string; fileName: string; category: string; contentType: string; sizeBytes: number; uploadedBy: string; uploadedAt: string };

/** Attach real files to a real record. Drop-zone, list, download, delete. */
export default function Files({ entityKind, entityId, categories = ["Document"], title = "Files", canDelete = false }: {
  entityKind: string; entityId: string; categories?: string[]; title?: string; canDelete?: boolean;
}) {
  const [items, setItems] = useState<F[]>([]);
  const [cat, setCat] = useState(categories[0]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function load() {
    try { setItems((await api.filesFor(entityKind, entityId)).items); } catch { /* empty is fine */ }
  }
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [entityKind, entityId]);

  function flash(m: string) { setMsg(m); setTimeout(() => setMsg(null), 5000); }

  async function upload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setBusy(true);
    for (const f of Array.from(files)) {
      try {
        const base64: string = await new Promise((res, rej) => {
          const r = new FileReader();
          r.onload = () => res(String(r.result ?? ""));
          r.onerror = () => rej(new Error("Couldn't read that file"));
          r.readAsDataURL(f);
        });
        const r = await api.uploadFile({
          entityKind, entityId, category: cat, fileName: f.name,
          contentType: f.type || "application/octet-stream", base64,
        }) as { message: string };
        flash(r.message);
      } catch (e) { flash((e as Error).message); }
    }
    setBusy(false);
    if (input.current) input.current.value = "";
    await load();
  }

  const kb = (n: number) => n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
  const isImg = (t: string) => t.startsWith("image/");

  return (
    <div className="fl">
      <div className="fl-head">
        <b>{title}</b>
        {categories.length > 1 && (
          <select className="st-in fl-cat" value={cat} onChange={(e) => setCat(e.target.value)}>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        )}
      </div>

      <div className={`fl-drop ${drag ? "is-over" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files); }}
        onClick={() => input.current?.click()}>
        <Icon name="receipt" size={18} />
        <span>{busy ? "Uploading…" : <>Drop a file here, or <u>choose one</u></>}</span>
        <em>Images, PDF, Word, Excel or CSV · up to 5 MB</em>
        <input ref={input} type="file" multiple hidden
          accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.csv,text/plain"
          onChange={(e) => upload(e.target.files)} />
      </div>

      {items.length === 0 && <p className="fl-none">Nothing attached yet.</p>}
      {items.map((f) => (
        <div key={f.id} className="fl-row">
          <span className={`fl-ico ${isImg(f.contentType) ? "img" : ""}`}>{isImg(f.contentType) ? "🖼" : f.contentType.includes("pdf") ? "PDF" : "DOC"}</span>
          <span className="fl-main">
            <a href={`/api/files/${f.id}`} target="_blank" rel="noreferrer"><b>{f.fileName}</b></a>
            <em>{f.category} · {kb(f.sizeBytes)} · {f.uploadedBy} · {new Date(f.uploadedAt).toLocaleDateString("en-KE", { day: "numeric", month: "short" })}</em>
          </span>
          {canDelete && (
            <button className="st-btn st-btn--ghost" onClick={async () => {
              try { const r = await api.deleteFile(f.id) as { message: string }; flash(r.message); await load(); }
              catch (e) { flash((e as Error).message); }
            }}>Delete</button>
          )}
        </div>
      ))}
      {msg && <p className="fl-msg">{msg}</p>}

      <style dangerouslySetInnerHTML={{ __html: `
        .fl-head { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:10px; }
        .fl-head b { font-size:13.5px; }
        .fl-cat { width:auto; padding:6px 30px 6px 10px; font-size:12px; }
        .fl-drop { display:flex; flex-direction:column; align-items:center; gap:5px; padding:20px 16px;
          border:1.5px dashed #D8E0DC; border-radius:13px; cursor:pointer; color:#54655F;
          background:linear-gradient(180deg, rgba(244,246,245,.5), rgba(244,246,245,0));
          transition:border-color .15s, background .15s, transform .12s; }
        .fl-drop:hover, .fl-drop.is-over { border-color:#12786E; background:#E9F4F1; }
        .fl-drop.is-over { transform:scale(1.005); }
        .fl-drop span { font-size:13px; font-weight:600; }
        .fl-drop em { font-style:normal; font-size:11px; color:#8794A1; }
        .fl-row { display:flex; align-items:center; gap:11px; padding:9px 4px; border-bottom:1px solid #F1F4F3; }
        .fl-ico { width:34px; height:34px; border-radius:9px; display:grid; place-items:center; flex:none;
          background:#F4F6F5; border:1px solid #E0E6E3; font-size:9.5px; font-weight:800; color:#54655F; }
        .fl-ico.img { font-size:14px; }
        .fl-main { flex:1; min-width:0; }
        .fl-main a { text-decoration:none; }
        .fl-main b { display:block; font-size:13px; color:#17211F; font-weight:600; }
        .fl-main a:hover b { color:#0B5C55; text-decoration:underline; }
        .fl-main em { display:block; font-style:normal; font-size:11px; color:#7A857F; margin-top:2px; }
        .fl-none { font-size:12.5px; color:#8794A1; padding:12px 4px 4px; margin:0; }
        .fl-msg { font-size:12px; color:#0B5C55; background:#E3F0EE; border-radius:8px; padding:7px 10px; margin:10px 0 0; }
      ` }} />
    </div>
  );
}
