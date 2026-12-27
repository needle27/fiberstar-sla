import Link from "next/link";

export default function NotFound() {
  return (
    <main className="status-page">
      <div className="status-card panel">
        <h1>Halaman tidak ditemukan</h1>
        <p>Alamat ini tidak tersedia di aplikasi.</p>
        <Link className="btn primary" href="/">
          Kembali ke dashboard
        </Link>
      </div>
    </main>
  );
}
