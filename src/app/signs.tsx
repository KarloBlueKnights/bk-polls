import type { ReactNode } from "react";

export function Tick({ framed = false }: { framed?: boolean }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round">
      {framed && <rect width="48" height="48" rx="10" fill="#0b55a5" />}
      <rect x="4" y="4" width="40" height="40" rx="7" stroke="#fff" strokeWidth="2.5" />
      <path d="M14 25l7 7 14-16" stroke="#fff" strokeWidth="5" />
    </svg>
  );
}

export function Done({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="sign green done" role="status">
      <Tick />
      <strong>{title}</strong>
      {children}
    </section>
  );
}

export function PaperLink({ href, text }: { href: string; text: string }) {
  return (
    <a href={href} target="_blank">
      <svg viewBox="0 0 26 32" aria-hidden="true" fill="none" stroke="#0b55a5" strokeWidth="2.2" strokeLinejoin="round">
        <path d="M2 2h14l8 8v20H2zM16 2v8h8M7 17h12M7 23h12" />
      </svg>
      {text}
    </a>
  );
}
