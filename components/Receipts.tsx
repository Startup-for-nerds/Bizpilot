"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, FileText, Paperclip, Trash2, X } from "lucide-react";
import { useWorkspace, type RecordKind } from "@/lib/workspace";
import { ACCEPT_ATTR, MAX_FILES_PER_RECORD, checkPicked, formatBytes, isImage } from "@/lib/receipts";
import type { Attachment } from "@/lib/types";
import { ConfirmDialog } from "./ui";

/** Picker used while CREATING a record: files are kept in memory and uploaded right after the record is saved. */
export function PendingFiles({ files, onChange }: { files: File[]; onChange: (f: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState("");

  function pick(list: FileList | null) {
    if (!list) return;
    setProblem("");
    const next = [...files];
    for (const f of Array.from(list)) {
      const bad = checkPicked(f);
      if (bad) { setProblem(bad); continue; }
      if (next.length >= MAX_FILES_PER_RECORD) { setProblem(`You can attach up to ${MAX_FILES_PER_RECORD} files.`); break; }
      next.push(f);
    }
    onChange(next);
    if (input.current) input.current.value = "";
  }

  return (
    <div>
      <div className="mb-2 text-sm font-semibold">Receipts (optional)</div>
      <input ref={input} type="file" accept={ACCEPT_ATTR} multiple className="hidden" aria-label="Attach receipt files" onChange={(e) => pick(e.target.files)} />
      <button type="button" className="btn btn-light" onClick={() => input.current?.click()}><Camera size={15} /> Take photo / choose file</button>
      <span className="ml-3 text-xs text-slate-400">Photos or PDF, up to {MAX_FILES_PER_RECORD} files</span>
      {files.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
              <span className="truncate"><Paperclip size={13} className="mr-2 inline text-slate-400" />{f.name} <span className="text-xs text-slate-400">({formatBytes(f.size)})</span></span>
              <button type="button" aria-label={`Remove ${f.name}`} className="ml-2 text-slate-400 hover:text-rose-600" onClick={() => onChange(files.filter((_, j) => j !== i))}><X size={14} /></button>
            </li>
          ))}
        </ul>
      )}
      {problem && <p className="mt-2 text-sm text-rose-600">{problem}</p>}
    </div>
  );
}

/** Shows and manages the receipts of an EXISTING sale or expense. */
export function ReceiptList({ kind, recordId }: { kind: RecordKind; recordId: string }) {
  const { receipts, attachments, notify } = useWorkspace();
  const items = receipts.forRecord(kind, recordId);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<Attachment | null>(null);
  const [problem, setProblem] = useState("");

  async function add(list: FileList | null) {
    if (!list || list.length === 0) return;
    setBusy(true); setProblem("");
    const problems = await receipts.uploadMany(kind, recordId, Array.from(list));
    setBusy(false);
    if (input.current) input.current.value = "";
    if (problems.length) setProblem(problems.join(" "));
    else notify("Receipt added.");
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-bold">Receipts {items.length > 0 && <span className="font-normal text-slate-400">({items.length}/{MAX_FILES_PER_RECORD})</span>}</h3>
        {items.length < MAX_FILES_PER_RECORD && (
          <>
            <input ref={input} type="file" accept={ACCEPT_ATTR} multiple className="hidden" aria-label="Add receipt files" onChange={(e) => add(e.target.files)} />
            <button type="button" className="btn btn-light" disabled={busy} onClick={() => input.current?.click()}><Camera size={14} /> {busy ? "Uploading..." : "Add receipt"}</button>
          </>
        )}
      </div>
      {attachments.loading && items.length === 0 ? <p className="text-sm text-slate-400">Loading...</p> :
        items.length === 0 ? <p className="text-sm text-slate-400">No receipts attached.</p> : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {items.map((a) => <Thumb key={a.id} att={a} onRemove={() => setRemoving(a)} />)}
        </div>
      )}
      {problem && <p className="mt-2 text-sm text-rose-600">{problem}</p>}
      {removing && (
        <ConfirmDialog title="Remove receipt?" message={`"${removing.file_name}" will be permanently deleted.`} confirmLabel="Remove"
          onCancel={() => setRemoving(null)}
          onConfirm={async () => { const r = await receipts.remove(removing); setRemoving(null); notify(r.error ?? "Receipt removed."); }} />
      )}
    </div>
  );
}

function Thumb({ att, onRemove }: { att: Attachment; onRemove: () => void }) {
  const { receipts } = useWorkspace();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    receipts.url(att).then((u) => { if (!alive) return; if (u) setUrl(u); else setFailed(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [att.id]);

  return (
    <div className="group relative overflow-hidden rounded-xl border border-slate-200">
      <a href={url ?? undefined} target="_blank" rel="noopener noreferrer" className="block" aria-label={`Open ${att.file_name}`}>
        {isImage(att.mime_type) && url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt={att.file_name} className="h-28 w-full object-cover" />
        ) : (
          <div className="flex h-28 w-full flex-col items-center justify-center bg-slate-50 text-slate-400"><FileText size={26} /><span className="mt-1 text-[11px]">{failed ? "Unavailable" : att.mime_type === "application/pdf" ? "PDF" : "Loading..."}</span></div>
        )}
      </a>
      <div className="flex items-center justify-between px-2 py-1.5 text-[11px] text-slate-500">
        <span className="truncate">{att.file_name} · {formatBytes(att.size_bytes)}</span>
        <button type="button" aria-label={`Remove ${att.file_name}`} className="ml-1 shrink-0 text-slate-400 hover:text-rose-600" onClick={onRemove}><Trash2 size={13} /></button>
      </div>
    </div>
  );
}

/** Small paperclip + count for list rows. */
export function ReceiptBadge({ kind, recordId }: { kind: RecordKind; recordId: string }) {
  const { receipts } = useWorkspace();
  const n = receipts.forRecord(kind, recordId).length;
  if (!n) return null;
  return <span className="ml-2 inline-flex items-center gap-0.5 text-xs font-normal text-slate-400" title={`${n} receipt${n > 1 ? "s" : ""}`}><Paperclip size={12} />{n}</span>;
}
