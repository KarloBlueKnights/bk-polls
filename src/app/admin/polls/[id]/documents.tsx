"use client";

import { useState, useTransition } from "react";
import { addDocument, removeDocument, renameDocument, type Result } from "@/app/admin/actions";

type Item = { id: number; title: string; size: number };

export function Documents({ pollId, documents }: { pollId: number; documents: Item[] }) {
  const [result, setResult] = useState<Result | null>(null);
  const [pending, start] = useTransition();

  const run = (task: () => Promise<Result>) =>
    start(async () => setResult(await task().catch(() => ({ ok: false, text: "That did not work. Files can be up to 20 MB." }))));

  return (
    <section className="card">
      <h2>Documents</h2>
      {documents.length === 0 && <p className="muted">No documents attached.</p>}
      {documents.map((item) => (
        <div key={item.id} className="document">
          <label>
            Name shown to voters
            <input
              defaultValue={item.title}
              maxLength={200}
              onBlur={(event) => {
                const title = event.target.value.trim();
                if (!title) event.target.value = item.title;
                else if (title !== item.title) run(() => renameDocument(item.id, title));
              }}
            />
          </label>
          <div className="row">
            <span>
              <a href={`/admin/documents/${item.id}`} target="_blank">Open PDF</a>{" "}
              <span className="muted">({Math.max(1, Math.round(item.size / 1024))} KB)</span>
            </span>
            <button type="button" className="quiet" disabled={pending} onClick={() => run(() => removeDocument(item.id))}>Remove</button>
          </div>
        </div>
      ))}
      <label>
        Attach a PDF file
        <span className="hint">Up to 20 MB. The file is attached as soon as you choose it.</span>
        <input
          type="file"
          accept="application/pdf,.pdf"
          disabled={pending}
          onChange={(event) => {
            const input = event.target;
            const file = input.files?.[0];
            if (!file) return;
            const data = new FormData();
            data.set("file", file);
            input.value = "";
            run(() => addDocument(pollId, data));
          }}
        />
      </label>
      <p role="status" className={result && !result.ok ? "error" : "muted"}>{pending ? "Working …" : result?.text}</p>
    </section>
  );
}
