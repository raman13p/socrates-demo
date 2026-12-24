export type Document = { path: string; body: string };

/**
 * Where student data is kept. Paths look like "users/<id>/settings.json".
 * Everything is text; callers check it with their own schemas.
 */
export interface Storage {
  read(path: string): Promise<string | null>;
  /** Documents anywhere inside a folder, in path order; with names, only those with one of these file names. */
  find(folder: string, names?: string[]): Promise<Document[]>;
  /** Saves only if nothing is there yet. Of two callers at once, exactly one gets true. */
  create(path: string, body: string): Promise<boolean>;
  /** Saves, replacing what was there. Readers see the old or the new text, never a mix. */
  write(path: string, body: string): Promise<void>;
  /** Reads and deletes. Of two callers at once, only one gets the text. */
  take(path: string): Promise<string | null>;
  /** Adds one line to a log that the site never reads back. */
  log(path: string, line: string): Promise<void>;
  /**
   * Runs one at a time for each key, across server processes, so a read and the write that depends on it
   * stay together. Use only the storage passed in, and don't wait for anything else inside.
   */
  exclusive<T>(key: string, run: (storage: Storage) => Promise<T>): Promise<T>;
}
