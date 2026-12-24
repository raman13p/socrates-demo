import Link from "next/link";
import GuestButton from "@/components/GuestButton";
import { REPO_URL } from "@/lib/demo";
import styles from "./site.module.css";

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={styles.wrapper}>
      <div className={styles.site}>
        <header className={styles.header}>
          <Link href="/" className={styles.brand}>
            <span className={styles.brandMark} aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 32 32" fill="currentColor">
                <path d="M2 10 16 2l14 8v2H2zm4 4h4v12H6zm8 0h4v12h-4zm8 0h4v12h-4zM3 28h26v2H3z" />
              </svg>
            </span>
            Socrates
          </Link>
          <nav aria-label="Main" className={styles.navPill}>
            <Link href="/#how">How it works</Link>
            <Link href="/#tracks">Tracks</Link>
            <Link href="/#faq">FAQ</Link>
            <Link href="/about">About</Link>
          </nav>
          <GuestButton className={styles.ctaLight}>Try the demo <span aria-hidden="true">↗</span></GuestButton>
        </header>
        <main className={styles.main}>{children}</main>
        <footer className={styles.footer}>
          <span className={styles.footerBrand}>Socrates · Demo</span>
          <div className={styles.footerLinks}>
            <Link href="/dashboard">Dashboard</Link>
            <a href={REPO_URL}>Code</a>
            <Link href="/about">About</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
          </div>
        </footer>
      </div>
    </div>
  );
}
