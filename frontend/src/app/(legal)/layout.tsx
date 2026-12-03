import type { ReactNode } from 'react';
import './legal.css';

export default function LegalLayout({ children }: { children: ReactNode }) {
  return <article className="legal-document">{children}</article>;
}
