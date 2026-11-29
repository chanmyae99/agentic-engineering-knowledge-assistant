import type { ReactNode } from 'react';
import './style.css';

export const metadata = { title: 'Engineering Knowledge Assistant', description: 'Explore engineering documents and inspect the evidence behind each answer.' };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
