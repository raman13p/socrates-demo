import styles from "./dashboard.module.css";

export default function DashboardLoading() {
  return (
    <section className={styles.card} aria-busy="true">
      <span className={styles.sectionLabel}>Dashboard</span>
      <h1>Loading your progress…</h1>
      <p className={styles.mutedNote}>Gathering your strengths, streak, trends, and next recommended case.</p>
    </section>
  );
}
