import type { ReactNode } from "react";

/** Shown in the place of the drawing when there is none. */
export function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="notice">
      <h2>{title}</h2>
      {children}
    </section>
  );
}
