import type { Metadata, Viewport } from 'next';
import './globals.css';
import './motion.css';

const title = 'AjoNova · Save together. Grow together.';
const description = 'A new chapter for community savings. Explore on-chain savings circles on Stellar.';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'),
  title: { default: title, template: '%s · AjoNova' },
  description,
  applicationName: 'AjoNova',
  icons: { icon: '/ajonova-logo.jpeg', apple: '/ajonova-logo.jpeg' },
  openGraph: { title, description, type: 'website', images: [{ url: '/ajonova-logo.jpeg' }] },
  twitter: { card: 'summary_large_image', title, description, images: ['/ajonova-logo.jpeg'] },
};

export const viewport: Viewport = { themeColor: '#080808', colorScheme: 'dark' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
