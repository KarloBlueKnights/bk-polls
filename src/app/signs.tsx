import type { ReactNode } from "react";

export function Done({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="done" role="status">
      <strong>{title}</strong>
      {children}
    </section>
  );
}

export function PaperLink({ href, text }: { href: string; text: string }) {
  return (
    <a href={href} target="_blank">
      <svg viewBox="0 0 26 32" aria-hidden="true" fill="none" stroke="#1a3a6b" strokeWidth="2.4" strokeLinejoin="round">
        <path d="M2 2h14l8 8v20H2zM16 2v8h8M7 17h12M7 23h12" />
      </svg>
      {text}
    </a>
  );
}
