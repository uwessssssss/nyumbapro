"use client";
import { useToast } from "@/lib/useToast";

import { useEffect, useState } from "react";
import { useDialog } from "@/components/Dialogs";
import Files from "@/components/Files";
import { api } from "@/lib/api";
import { staffStyles, rowDelay } from "@/lib/staffTheme";

type Unit = { id: string; unitNumber: string; propertyName: string };
type Insp = { id: string; unitNumber: string; type: string; scheduledFor: string; status: string; findings: string | null };
type Key = { id: string; unitNumber: string; keyLabel: string; holderName: string; status: string; issuedAt: string; returnedAt: string | null };

/** Blueprint §5.6 — Inspections + Key register. Admin & Manager (property-scoped). */
export default function PropertyOpsPage() {
  const dlg = useDialog();
  const [photoFor, setPhotoFor] = useState<{ id: string; label: string } | null>(null);
  const [tab, setTab] = useState<"inspections" | "keys">("inspections");
  const [units, setUnits] = useState<Unit[]>([]);
  const [insps, setInsps] = useState<Insp[]>([]);
  const [keys, setKeys] = useState<Key[]>([]);
  const [iForm, setIForm] = useState({ unitId: "", type: "Routine", scheduledFor: new Date().toISOString().slice(0, 10) });
  const [kForm, setKForm] = useState({ unitId: "", keyLabel: "", holderName: "" });
  const [err, setErr] = useState<string | null>(null);
  const { toast, flash } = useToast();
  async function load() {
    try {
      const [u, i, k] = await Promise.all([api.unitsList(), api.inspections(), api.keys()]);
      setUnits(u.items); setInsps(i.items); setKeys(k.items);
      setIForm((f) => ({ ...f, unitId: f.unitId || u.items[0]?.id || "" }));
      setKForm((f) => ({ ...f, unitId: f.unitId || u.items[0]?.id || "" }));
    } catch (e) { setErr((e as Error).message); }
  }
  useEffect(() => { load(); }, []);

  async function act(fn: () => Promise<unknown>) {
    try { const r = await fn() as { message: string }; flash(r.message); await load(); }
    catch (e) { flash((e as Error).message); }
  }

  const tag = (s: string) => s === "Completed" || s === "Returned" ? "st-tag--ok" : s === "Lost" || s === "Cancelled" ? "st-tag--neg" : "st-tag--warn";

  return (
    <div className="st">
      <style dangerouslySetInnerHTML={{ __html: staffStyles }} />
      <header className="st-head">
        <div>
          <p className="st-eyebrow">Property operations</p>
          <h1 className="st-title">Inspections &amp; keys</h1>
          <p className="st-sub">Schedule inspections and track physical keys — scoped to your properties.</p>
        </div>
      </header>

      <nav className="st-rtabs">
        <button className={`st-rtab ${tab === "inspections" ? "is-on" : ""}`} onClick={() => setTab("inspections")}>Inspections</button>
        <button className={`st-rtab ${tab === "keys" ? "is-on" : ""}`} onClick={() => setTab("keys")}>Key register</button>
      </nav>

      {err && <div className="st-err" style={{ marginBottom: 14 }}>{err}</div>}

      {tab === "inspections" && (
        <>
          <div className="st-card" style={{ marginBottom: 16, display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: 160 }}>
              <label className="st-lbl">Unit</label>
              <select className="st-in" value={iForm.unitId} onChange={(e) => setIForm({ ...iForm, unitId: e.target.value })}>
                {units.map((u) => <option key={u.id} value={u.id}>{u.unitNumber} · {u.propertyName}</option>)}
              </select>
            </div>
            <div>
              <label className="st-lbl">Type</label>
              <select className="st-in" value={iForm.type} onChange={(e) => setIForm({ ...iForm, type: e.target.value })}>
                <option>Routine</option><option>MoveIn</option><option>MoveOut</option>
              </select>
            </div>
            <div>
              <label className="st-lbl">Date</label>
              <input className="st-in" type="date" value={iForm.scheduledFor} onChange={(e) => setIForm({ ...iForm, scheduledFor: e.target.value })} />
            </div>
            <button className="st-btn" disabled={!iForm.unitId} onClick={() => act(() => api.addInspection(iForm))}>Schedule</button>
          </div>
          <div className="st-card" style={{ padding: "6px 6px 10px" }}>
            <div className="st-thead st-io-grid"><span>Unit</span><span>Type</span><span>Scheduled</span><span>Status</span><span /></div>
            {insps.length === 0 && <p className="st-empty">No inspections scheduled.</p>}
            {insps.map((i, ix) => (
              <div key={i.id} className="st-row st-io-grid" style={rowDelay(ix)}>
                <span className="st-strong">{i.unitNumber}</span>
                <span>{i.type}</span>
                <span className="st-muted st-num">{new Date(i.scheduledFor).toLocaleDateString("en-KE", { day: "numeric", month: "short" })}</span>
                <span><span className={`st-tag ${tag(i.status)}`}>{i.status}</span></span>
                <span className="st-r" style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}><button className="st-btn st-btn--ghost" onClick={() => setPhotoFor({ id: i.id, label: `${i.unitNumber} · ${i.type}` })}>Photos</button>{i.status === "Scheduled" && <button className="st-btn st-btn--soft" onClick={async () => {
                  const res = await dlg.form({
                    title: "Complete inspection",
                    body: `${i.unitNumber ?? "Unit"} · ${i.type ?? "inspection"}`,
                    fields: [{ name: "findings", label: "Findings", type: "textarea", required: true,
                      placeholder: "Walls repainted, geyser leaking, keys returned…",
                      hint: "Attached to the unit's record — this is what you'll rely on at move-out." }],
                    confirmLabel: "Save findings",
                  });
                  if (res) act(() => api.completeInspection(i.id, res.findings));
                }}>Complete</button>}</span>
              </div>
            ))}
          </div>
        </>
      )}

      {tab === "keys" && (
        <>
          <div className="st-card" style={{ marginBottom: 16, display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: 140 }}>
              <label className="st-lbl">Unit</label>
              <select className="st-in" value={kForm.unitId} onChange={(e) => setKForm({ ...kForm, unitId: e.target.value })}>
                {units.map((u) => <option key={u.id} value={u.id}>{u.unitNumber} · {u.propertyName}</option>)}
              </select>
            </div>
            <div style={{ flex: 1, minWidth: 140 }}><label className="st-lbl">Key label</label><input className="st-in" value={kForm.keyLabel} onChange={(e) => setKForm({ ...kForm, keyLabel: e.target.value })} placeholder="Main + gate" /></div>
            <div style={{ flex: 1, minWidth: 140 }}><label className="st-lbl">Holder</label><input className="st-in" value={kForm.holderName} onChange={(e) => setKForm({ ...kForm, holderName: e.target.value })} placeholder="Tenant name" /></div>
            <button className="st-btn" disabled={!kForm.unitId || !kForm.keyLabel} onClick={() => act(() => api.issueKey(kForm))}>Issue key</button>
          </div>
          <div className="st-card" style={{ padding: "6px 6px 10px" }}>
            <div className="st-thead st-io-grid"><span>Unit</span><span>Key</span><span>Holder</span><span>Status</span><span /></div>
            {keys.length === 0 && <p className="st-empty">No keys issued.</p>}
            {keys.map((k, ix) => (
              <div key={k.id} className="st-row st-io-grid" style={rowDelay(ix)}>
                <span className="st-strong">{k.unitNumber}</span>
                <span>{k.keyLabel}</span>
                <span>{k.holderName}</span>
                <span><span className={`st-tag ${tag(k.status)}`}>{k.status}</span></span>
                <span className="st-r">{k.status === "Issued" && <button className="st-btn st-btn--soft" onClick={() => act(() => api.returnKey(k.id))}>Mark returned</button>}</span>
              </div>
            ))}
          </div>
        </>
      )}


      {photoFor && (
        <div className="st-card" style={{ marginTop: 14, borderColor: "var(--teal2)" }}>
          <div className="st-card-head">
            <h2>{photoFor.label} · photos</h2>
            <button className="st-btn st-btn--ghost" onClick={() => setPhotoFor(null)}>Close</button>
          </div>
          <Files entityKind="Inspection" entityId={photoFor.id} title="Inspection evidence"
            categories={["Photo", "Document"]} />
        </div>
      )}
      {toast && <div className="st-toast">{toast}</div>}
      <style dangerouslySetInnerHTML={{ __html: `
        .st-rtabs { display:flex; gap:2px; border-bottom:1px solid var(--line); margin-bottom:16px; }
        .st-rtab { background:none; border:none; padding:10px 15px; font-size:13.5px; font-family:'Inter',sans-serif; color:var(--ink2); cursor:pointer; border-bottom:2px solid transparent; margin-bottom:-1px; }
        .st-rtab.is-on { color:var(--teal); font-weight:600; border-bottom-color:var(--teal); }
        .st-io-grid { grid-template-columns: 1fr 1.2fr 1.2fr .9fr 1fr; }
      ` }} />
    </div>
  );
}
