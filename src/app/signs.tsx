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
