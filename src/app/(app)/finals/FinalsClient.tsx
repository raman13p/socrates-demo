"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import {
  formatDate,
  groupEntries,
  practiceHref,
  stageLabels,
  stages,
  trackLabels,
  tracks,
  type FinalsEntry,
} from "@/finals/entries";
import { removeEntry, saveEntry } from "./actions";
import styles from "./finals.module.css";

function actionErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error) {
    if (err.message === "Unauthorized") {
      return "Your session expired. Sign in again to save changes.";
    }
    if (err.message === "Finals entry not found") {
      return "This entry was already removed. Refresh the page to sync.";
    }
  }
  return fallback;
}

function EntryForm({
  entry,
  onSaved,
  onCancel,
}: {
  entry?: FinalsEntry;
  onSaved: (entries: FinalsEntry[], message: string, savedId?: string) => void;
  onCancel?: () => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const prefix = entry ? `edit-${entry.id}` : "new";
  const errorId = `${prefix}-error`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const formElement = event.currentTarget;
    const formData = new FormData(formElement);
    setBusy(true);
    try {
      const result = await saveEntry(formData);
      if (result.error) {
        setError(result.error);
        return;
      }
      setError("");
      if (!entry) formElement.reset();
      onSaved(result.entries, entry ? "Entry updated." : "Entry added.", entry?.id);
    } catch (err) {
      setError(actionErrorMessage(err, "Could not save entry. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form method="post" className={styles.form} onSubmit={submit} aria-busy={busy} aria-describedby={error ? errorId : undefined}>
      {entry && <input type="hidden" name="id" value={entry.id} />}
      <label>
        Company
        <input name="company" required maxLength={80} defaultValue={entry?.company} autoFocus={Boolean(entry)} disabled={busy} />
      </label>
      <label>
        Role
        <input name="role" required maxLength={80} defaultValue={entry?.role} disabled={busy} />
      </label>
      <label>
        Track
        <select name="track" defaultValue={entry?.track ?? "consulting"} disabled={busy}>
          {tracks.map(track => <option key={track} value={track}>{trackLabels[track]}</option>)}
        </select>
      </label>
      <label>
        Stage
        <select name="stage" defaultValue={entry?.stage ?? "applied"} disabled={busy}>
          {stages.map(stage => <option key={stage} value={stage}>{stageLabels[stage]}</option>)}
        </select>
      </label>
      <label>
        Date <small>(optional)</small>
        <input type="date" name="date" defaultValue={entry?.date} disabled={busy} />
      </label>
      <label className={styles.wide}>
        Note <small>(optional)</small>
        <textarea name="note" rows={2} maxLength={500} defaultValue={entry?.note} disabled={busy} />
      </label>
      {error && <p id={errorId} role="alert" className={styles.error}>{error}</p>}
      <div className={styles.actions}>
        <button type="submit" className="primary" disabled={busy}>
          {busy ? "Saving…" : entry ? "Save changes" : "Add entry"}
        </button>
        {onCancel && <button type="button" className={styles.secondary} onClick={onCancel} disabled={busy}>Cancel</button>}
      </div>
    </form>
  );
}

export default function FinalsClient({ initialEntries, today }: { initialEntries: FinalsEntry[]; today: string }) {
  const [entries, setEntries] = useState(initialEntries);
  const [editing, setEditing] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  function saved(next: FinalsEntry[], message: string, savedId?: string) {
    setEntries(next);
    if (savedId) setEditing(current => (current === savedId ? null : current));
    setError("");
    setStatus(message);
  }

  async function remove(entry: FinalsEntry) {
    if (deletingId) return;
    if (!window.confirm(`Delete ${entry.company} (${entry.role})?`)) return;
    setDeletingId(entry.id);
    setError("");
    try {
      setEntries(await removeEntry(entry.id));
      setStatus(`Deleted ${entry.company}.`);
    } catch (err) {
      setStatus("");
      setError(actionErrorMessage(err, `Could not delete ${entry.company}. Please try again.`));
    } finally {
      setDeletingId(null);
    }
  }

  const groups = groupEntries(entries, today);

  return (
    <div className={styles.page}>
      <header>
        <h1>Finals</h1>
        <p>Keep track of your finals shortlists and offers in one place.</p>
        <p className={styles.privacy}>
          Private to you. Entries are stored in your own folder, never sent to an AI model and never
          compared with other students.
        </p>
      </header>

      <section className={styles.card} aria-labelledby="add-heading">
        <h2 id="add-heading">Add an entry</h2>
        <EntryForm onSaved={saved} />
      </section>

      <p role="status" className={styles.status}>{status}</p>
      {error && <p role="alert" className={styles.error}>{error}</p>}

      {groups.length === 0 ? (
        <p className={styles.empty}>No entries yet. Add your first application above.</p>
      ) : (
        groups.map(group => (
          <section key={group.stage} aria-labelledby={`stage-${group.stage}`} className={styles.group}>
            <h2 id={`stage-${group.stage}`}>
              {stageLabels[group.stage]} <span className={styles.count}>{group.entries.length}</span>
            </h2>
            <ul className={styles.list}>
              {group.entries.map(entry => (
                <li key={entry.id} className={styles.card}>
                  {editing === entry.id ? (
                    <EntryForm entry={entry} onSaved={saved} onCancel={() => setEditing(null)} />
                  ) : (
                    <article className={styles.entry}>
                      <h3>{entry.company}</h3>
                      <p className={styles.meta}>
                        {entry.role} · {trackLabels[entry.track]}
                        {entry.date && (
                          <>
                            {" · "}
                            <time dateTime={entry.date}>{formatDate(entry.date)}</time>
                            {entry.date >= today && <span className={styles.upcoming}>Upcoming</span>}
                          </>
                        )}
                      </p>
                      {entry.note && <p className={styles.note}>{entry.note}</p>}
                      <div className={styles.actions}>
                        <Link href={practiceHref(entry.track)} className={styles.secondary}>
                          Practise {entry.track === "other" ? "cases" : `${trackLabels[entry.track]} cases`}
                        </Link>
                        <button
                          type="button"
                          className={styles.secondary}
                          onClick={() => {
                            if (editing !== null || deletingId !== null) return;
                            setEditing(entry.id);
                          }}
                          disabled={editing !== null || deletingId !== null}
                          title={editing !== null ? "Save or cancel the current edit first" : undefined}
                          aria-label={`Edit ${entry.company}`}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className={styles.danger}
                          onClick={() => remove(entry)}
                          disabled={deletingId !== null}
                          aria-label={`Delete ${entry.company}`}
                        >
                          {deletingId === entry.id ? "Deleting…" : "Delete"}
                        </button>
                      </div>
                    </article>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
