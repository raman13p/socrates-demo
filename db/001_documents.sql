-- Student data. Each row is what one file under .data/ holds when the site runs on a laptop.
-- Safe to run more than once.

create table if not exists documents (
  path text collate "C" primary key,
  -- The last part of the path, so one kind of document can be found across students.
  name text collate "C" generated always as (regexp_replace(path, '^.*/', '')) stored,
  body text not null,
  updated_at timestamptz not null default now()
);
create index if not exists documents_name on documents (name, path);

create table if not exists log_lines (
  id bigint generated always as identity primary key,
  path text collate "C" not null,
  line text not null,
  created_at timestamptz not null default now()
);
create index if not exists log_lines_path on log_lines (path, id);

-- Supabase also serves tables over a public web address. Row level security with no policies
-- closes that route; the site itself signs in as the tables' owner, which it doesn't affect.
alter table documents enable row level security;
alter table log_lines enable row level security;
