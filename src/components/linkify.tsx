import type { ReactNode } from "react";

const URL_RE = /(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])/g;

/** Turns web addresses in a message into tappable links. Only http(s) links; everything else stays plain text. */
export function Linkify({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  text.split(URL_RE).forEach((p, i) => {
    parts.push(i % 2 === 1
      ? <a key={i} href={p} target="_blank" rel="noopener noreferrer nofollow" className="break-all underline underline-offset-2">{p}</a>
      : p);
  });
  return <>{parts}</>;
}
