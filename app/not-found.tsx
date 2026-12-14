import Link from "next/link";

export default function NotFound() {
  return (
    <main className="login-page">
      <div className="login">
        <h1>Page not found</h1>
        <p>This address does not exist in the app.</p>
        <Link className="btn primary" href="/">
          Back to dashboard
        </Link>
      </div>
    </main>
  );
}
