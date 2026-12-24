import Link from "next/link";
import GuestButton from "@/components/GuestButton";
import { CASES_NOTE, REPO_URL } from "@/lib/demo";
import styles from "./site.module.css";

const questions = [
  ["Who can sign in?", "Anyone can open this demo as a guest. The full version is a private project for IIM Bangalore students."],
  ["Which tracks are supported?", `Consulting and Product Management, both with AI interviews. ${CASES_NOTE}`],
  ["Can I use my phone?", "Yes. Speak through your microphone or type your answers from desktop or phone. A larger screen helps when inspecting exhibits."],
  ["Is my voice stored?", "Audio is discarded immediately after transcription. Only the text transcript and performance metrics are kept under your private account."],
  ["How is my interview scored?", "Socrates computes timing, talk ratio, fillers, hints and maths accuracy in code, and evaluates structure, hypothesis, analysis and synthesis with quote-backed evidence."],
];

const waveHeights = [14, 24, 38, 18, 30, 42, 22, 34, 20, 28, 36, 16, 26, 14];

export default function Landing() {
  return (
    <>
      <section className={styles.hero}>
        <span className={styles.eyebrow}>IIM Bangalore · Consulting & PM Prep</span>
        <h1 className={styles.heroTitle}>
          Think through every case{" "}
          <em>out loud.</em>
        </h1>
        <p className={styles.heroLead}>
          Practise case interviews with a voice AI interviewer that probes weak structure, releases exhibits on demand,
          checks your maths, and tracks every skill across sessions.
        </p>
        <div className={styles.heroActions}>
          <GuestButton className={styles.ctaLight}>Try the demo <span aria-hidden="true">↗</span></GuestButton>
          <a href={REPO_URL} className={styles.ctaGhost}>View the code</a>
          <Link href="/#how" className={styles.ctaGhost}>
            See how it works
          </Link>
        </div>

        <div className={styles.previewShell} aria-label="Preview of the Socrates dashboard">
          <div className={styles.previewNav} aria-hidden="true">
            <span className={`${styles.previewNavItem} ${styles.previewNavActive}`}>Dashboard</span>
            <span className={styles.previewNavItem}>Consulting</span>
            <span className={styles.previewNavItem}>Product Mgmt</span>
            <span className={styles.previewNavItem}>Learn</span>
            <span className={styles.previewNavItem}>Interview</span>
            <span className={styles.previewNavItem}>Analytics</span>
            <span className={styles.previewNavItem}>Settings</span>
          </div>
          <div className={styles.previewGrid}>
            <div className={styles.previewCard}>
              <span className={styles.previewLabel}>Interview Performance Score</span>
              <div className={styles.previewScoreRow}>
                <div>
                  <div className={styles.previewBig}>85%</div>
                  <div className={styles.previewSub}>3.4 / 4 · Profitability</div>
                </div>
                <svg width="78" height="78" viewBox="0 0 88 88" aria-hidden="true">
                  <circle cx="44" cy="44" r="34" fill="none" stroke="rgba(148,163,184,0.2)" strokeWidth="8" />
                  <circle
                    cx="44"
                    cy="44"
                    r="34"
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray="213.6"
                    strokeDashoffset="32"
                    transform="rotate(-90 44 44)"
                  />
                  <text x="44" y="48" textAnchor="middle" fill="#ffffff" fontSize="14" fontWeight="700">85%</text>
                </svg>
              </div>
            </div>

            <div className={styles.previewCard}>
              <span className={styles.previewLabel}>Live Signal Analysis</span>
              <div className={styles.waveBars} aria-hidden="true">
                {waveHeights.map((h, i) => (
                  <span key={i} style={{ height: `${h}px` }} />
                ))}
              </div>
              <div className={styles.previewSub}>Maths accuracy 92% · 1 hint · 24 min</div>
            </div>

            <div className={styles.previewCard}>
              <span className={styles.previewLabel}>Quote-Backed Feedback</span>
              <ul className={styles.previewList}>
                <li>• Clear MECE split between price and volume drivers</li>
                <li>• Lead your synthesis with the headline recommendation</li>
                <li>• Check unit conversion before stating margin impact</li>
              </ul>
            </div>

            <div className={styles.previewCard}>
              <span className={styles.previewLabel}>Up Next · Recommended</span>
              <ul className={styles.previewList}>
                <li>✓ Retail Pricing · Fresh context retest</li>
                <li>✓ Airline Turnaround · Heavy maths</li>
                <li>✓ Quick-commerce Market Entry</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <div className={styles.statsRibbon} aria-label="Platform highlights">
        <div className={styles.statItem}>
          <span className={styles.statNum}>20</span>
          <span className={styles.statCaption}>Demo cases, 683 more hidden</span>
        </div>
        <div className={styles.statItem}>
          <span className={styles.statNum}>2 Tracks</span>
          <span className={styles.statCaption}>Consulting & Product Mgmt</span>
        </div>
        <div className={styles.statItem}>
          <span className={styles.statNum}>12 Skills</span>
          <span className={styles.statCaption}>Tracked across interviews</span>
        </div>
        <div className={styles.statItem}>
          <span className={styles.statNum}>Voice + Text</span>
          <span className={styles.statCaption}>Adaptive AI interviewer</span>
        </div>
      </div>

      <section id="how" className={styles.section}>
        <div className={styles.sectionHead}>
          <span className={styles.eyebrow}>How it works</span>
          <h2>Structured practice that feels like a real round.</h2>
          <p>Move from opening prompt to grounded post-interview analytics in one seamless flow.</p>
        </div>
        <ol className={styles.stepsGrid}>
          <li className={styles.darkCard}>
            <span className={styles.stepNum}>01 · Pick a track</span>
            <h3>Choose Consulting or PM</h3>
            <p>Follow personalised recommendations based on your weakest skills, or filter the cases by type and industry.</p>
          </li>
          <li className={styles.darkCard}>
            <span className={styles.stepNum}>02 · Talk it through</span>
            <h3>Defend your structure</h3>
            <p>Ask clarifying questions, request exhibits, run calculations and deliver a crisp recommendation by voice or text.</p>
          </li>
          <li className={styles.darkCard}>
            <span className={styles.stepNum}>03 · Track every habit</span>
            <h3>Close the gap faster</h3>
            <p>Review quote-backed grades, case-type heatmaps, talk ratio, filler counts and time-to-structure trends.</p>
          </li>
        </ol>
      </section>

      <section id="tracks" className={styles.section}>
        <div className={styles.sectionHead}>
          <span className={styles.eyebrow}>Built for MBA prep</span>
          <h2>Everything you need to become interview-ready.</h2>
          <p>Separate tracks for Consulting and Product Management, backed by deterministic metrics and transparent recommendations.</p>
        </div>
        <div className={styles.featuresGrid}>
          <div className={styles.darkCard}>
            <h3>Prepare for Consulting</h3>
            <p>Profitability, market entry, pricing, M&A and guesstimates with interactive AI interviewers and 2-minute skill drills.</p>
          </div>
          <div className={styles.darkCard}>
            <h3>Prepare for Product Management</h3>
            <p>Practise product design, metrics, pricing and estimation cases with the same AI interviewer.</p>
          </div>
          <div className={styles.darkCard}>
            <h3>Deep Analytics Menu</h3>
            <p>Inspect your skills radar, case-type and industry heatmaps, delivery habits and complete filterable interview history.</p>
          </div>
          <div className={styles.darkCard}>
            <h3>Private workspace</h3>
            <p>Your transcripts, scores and recommendations stay private to your account.</p>
          </div>
        </div>
      </section>

      <section id="faq" className={styles.section}>
        <div className={styles.sectionHead}>
          <span className={styles.eyebrow}>FAQ</span>
          <h2>Frequently asked questions</h2>
        </div>
        <div className={styles.faqList}>
          {questions.map(([question, answer]) => (
            <details key={question} className={styles.faqItem}>
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section className={styles.closing}>
        <h2>Ready for your next case?</h2>
        <p>Open the demo as a guest, pick a case and start a mock interview.</p>
        <GuestButton className={styles.ctaLight}>Try the demo <span aria-hidden="true">↗</span></GuestButton>
      </section>
    </>
  );
}
