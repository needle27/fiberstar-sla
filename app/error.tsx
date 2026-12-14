"use client";

import { useEffect } from "react";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="login-page">
      <div className="login">
        <h1>Something went wrong</h1>
        <p>The page could not be loaded. Try again, then reload if it keeps happening.</p>
        <button className="btn primary" onClick={reset}>
          Try again
        </button>
      </div>
    </main>
  );
}
