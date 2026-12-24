import Link from "next/link";
import { Theme } from "@/components/Sidebar";

export default function NotFound() {
  return <main className="dashboard">
    <Theme />
    <section className="progress">
      <div className="meta"><span>Socrates · 404</span></div>
      <h1>Page not found</h1>
      <p>This link may be out of date. Head home to choose a case.</p>
      <p><Link className="primary" href="/dashboard">Back to dashboard</Link></p>
    </section>
  </main>;
}
