import Link from "next/link";

export const metadata = { title: "About" };

export default function About() {
  return (
    <article>
      <h1>About Socrates</h1>
      <p>Socrates helps MBA students prepare for consulting and product management interviews. It is a private project for students at IIM Bangalore, and this is its demo version, with 20 cases.</p>
      <p>Our name comes from the philosopher who taught by asking questions. Explain how you would solve a business problem and the AI interviewer will ask you to defend your assumptions.</p>
      <p><Link href="/interviews">Choose a mock interview →</Link></p>
    </article>
  );
}
