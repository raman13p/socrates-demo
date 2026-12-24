import Link from "next/link";
import { CASES_NOTE } from "@/lib/demo";
import { Suspense } from "react";
import { loadCatalog } from "@/lib/cases/catalog";
import { facets, filterCases, startAction } from "@/lib/cases/filter";
import { publicCaseId } from "@/lib/cases/public-id";

export const metadata = { title: "Case library · Socrates" };

export default function Library({ searchParams }: PageProps<"/library">) {
  return <>
    <h1>Case library</h1>
    <p className="status">{CASES_NOTE}</p>
    <Suspense fallback={<p>Loading cases…</p>}>
      <Results searchParams={searchParams} />
    </Suspense>
  </>;
}

async function Results({ searchParams }: Pick<PageProps<"/library">, "searchParams">) {
  const { filters, q, items, total, page, pages, pageUrl } = filterCases(loadCatalog(), await searchParams);
  const active = filters.flatMap(filter => filter.selected);
  return <>
    <style>{`
      .library-grid { display:grid; gap:var(--md); grid-template-columns:repeat(auto-fit,minmax(min(100%, 17rem),1fr)); margin-block:var(--lg) }
      .library-grid article { display:flex; flex-direction:column; align-items:flex-start; gap:var(--sm); overflow-wrap:anywhere }
      .library-grid article footer { margin-top:auto }
      .library-grid small { color:var(--muted) }
      .library-grid .status { display:inline-block; background:var(--panel); margin:0 .25rem .25rem 0 }
      .library-search { display:flex; flex-wrap:wrap; gap:var(--sm); align-items:center; margin-block:var(--lg) }
      .library-search input[type=search] { flex:1; min-width:0; padding:var(--xs); border:1px solid var(--line); border-radius:var(--xs); background:var(--surface); color:inherit; font:inherit }
      .library-search details { width:100% }
      .library-search summary { cursor:pointer; color:var(--accent); font-weight:600 }
      .library-search fieldset { border:1px solid var(--line); border-radius:var(--xs); min-width:0; max-height:13rem; overflow:auto }
      .library-search label { display:block; padding:.3rem; cursor:pointer }
    `}</style>
    <form action="/library" className="library-search" key={pageUrl(page)}>
      <input type="search" name="q" defaultValue={q} aria-label="Search by title, industry or skill" placeholder="Search by title, industry or skill" />
      <button className="primary">Search</button>
      <details>
        <summary>Filters {active.length > 0 && `(${active.length})`}</summary>
        <div className="library-grid">
          {filters.map(({ key, options, selected }) =>
            <fieldset key={key}>
              <legend>{facets[key]}</legend>
              {options.map(value => <label key={value}>
                <input type="checkbox" name={key} value={value} defaultChecked={selected.includes(value)} />
                {" "}{value.replaceAll("-", " ")}
              </label>)}
            </fieldset>)}
        </div>
        <button>Apply filters</button>
      </details>
    </form>
    <div className="meta">
      <strong>{total} {total === 1 ? "case" : "cases"}</strong>
      {active.map(value => value.replaceAll("-", " ")).join(" · ")}
      {(q || active.length > 0) && <Link href="/library">Clear all</Link>}
    </div>
    {!total && <p>Try different words or remove a filter.</p>}
    <div className="library-grid">
      {items.map(item => {
        const action = startAction(item.id);
        return <article key={publicCaseId(item.id)} className="progress">
          <small>{item.case_type.replaceAll("-", " ")} · {item.industry_group.replaceAll("-", " ")}</small>
          <h2><Link href={`/library/${publicCaseId(item.id)}`}>{item.title}</Link></h2>
          <small>{[item.difficulty_est ?? item.difficulty, item.est_minutes && `${item.est_minutes} min`].filter(Boolean).join(" · ")}</small>
          <div>{item.skills?.slice(0, 3).map(skill =>
            <span className="status" key={skill}>{skill.replaceAll("-", " ")}</span>) ?? "Not tagged yet"}</div>
          <footer>{action ? <Link className="primary" href={action.href}>{action.label}</Link> : <small>Coming soon</small>}</footer>
        </article>;
      })}
    </div>
    {pages > 1 && <div className="meta">
      <span>Page {page} of {pages}</span>
      {page > 1 && <Link href={pageUrl(page - 1)}>← Previous</Link>}
      {page < pages && <Link href={pageUrl(page + 1)}>Next →</Link>}
    </div>}
  </>;
}
