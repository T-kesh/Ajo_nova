import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'AjoNova · Save together. Grow together.',
  description: 'A new chapter for community savings. Explore on-chain savings circles on Stellar.',
  icons: { icon: '/ajonova-logo.jpeg' },
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
