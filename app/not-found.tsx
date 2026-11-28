import { ArrowRight } from 'lucide-react';

export default function NotFound() {
  return (
    <main className="app-fallback">
      <h1>Page not found.</h1>
      <p>That route does not exist. The savings app lives on the home page.</p>
      <a className="button-gold" href="/">Back to home <ArrowRight size={17} /></a>
    </main>
  );
}
