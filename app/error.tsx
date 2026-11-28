'use client';

import { AlertTriangle } from 'lucide-react';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="app-fallback">
      <span className="modal-icon"><AlertTriangle size={24} /></span>
      <h1>Something went wrong.</h1>
      <p>This screen could not be loaded. Your wallet and funds are untouched.</p>
      <div className="fallback-actions">
        <button className="button-gold" onClick={reset}>Try again</button>
        <a className="button-text" href="/">Back to home</a>
      </div>
      {error.digest && <small>Reference: {error.digest}</small>}
    </main>
  );
}
