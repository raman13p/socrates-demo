import "server-only";
import postgres from "postgres";
import type { Document, Storage } from "./types";

/** The few database calls the storage needs, so tests can use an in-memory Postgres. */
interface Database {
  query<Row>(text: string, values: unknown[]): Promise<Row[]>;
  transaction<T>(run: (database: Database) => Promise<T>): Promise<T>;
}

function adapt(sql: postgres.Sql | postgres.TransactionSql): Database {
  return {
    async query<Row>(text: string, values: unknown[]) {
      return [...await sql.unsafe(text, values as postgres.ParameterOrJSON<never>[])] as Row[];
    },
    async transaction<T>(run: (database: Database) => Promise<T>) {
      // Wrapped, because begin() unpacks a returned array.
      const { value } = await (sql as postgres.Sql).begin(async inside => ({ value: await run(adapt(inside)) }));
      return value as T;
    },
  };
}

export function connect(url: string): Database {
  // Supabase's pooler can give each query a different connection, so statements can't stay prepared.
  // Supabase signs its certificate itself, so checking that this really is its server needs its certificate.
  const local = ["localhost", "127.0.0.1"].includes(new URL(url).hostname);
  const ssl = !local && { rejectUnauthorized: true, ca: process.env.DATABASE_CA || undefined };
  return adapt(postgres(url, { prepare: false, max: 5, idle_timeout: 20, connect_timeout: 10, ssl }));
}

/** For the hosted site. The tables are in db/001_documents.sql. */
export function databaseStorage(database: Database): Storage {
  return {
    async read(path) {
      const [row] = await database.query<{ body: string }>("select body from documents where path = $1", [path]);
      return row?.body ?? null;
    },

    async find(folder, names) {
      // "0" comes right after "/", so this range is everything inside the folder.
      return database.query<Document>(
        `select path, body from documents
         where path > $1 and path < $2 and ($3::text[] is null or name = any($3::text[])) order by path`,
        [`${folder}/`, `${folder}0`, names ?? null],
      );
    },

    async create(path, body) {
      const rows = await database.query(
        "insert into documents (path, body) values ($1, $2) on conflict (path) do nothing returning path", [path, body]);
      return rows.length === 1;
    },

    async write(path, body) {
      await database.query(
        `insert into documents (path, body) values ($1, $2)
         on conflict (path) do update set body = excluded.body, updated_at = now()`, [path, body]);
    },

    async take(path) {
      const [row] = await database.query<{ body: string }>("delete from documents where path = $1 returning body", [path]);
      return row?.body ?? null;
    },

    async log(path, line) {
      await database.query("insert into log_lines (path, line) values ($1, $2)", [path, line]);
    },

    exclusive(key, run) {
      return database.transaction(async inside => {
        await inside.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [key]);
        return run(databaseStorage(inside));
      });
    },
  };
}
