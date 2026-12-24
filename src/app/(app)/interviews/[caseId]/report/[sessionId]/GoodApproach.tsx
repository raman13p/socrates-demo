import type {
  ApproachTreeNode,
  ReportApproach,
} from "@/interview/report";
import styles from "./GoodApproach.module.css";

function TreeList({
  nodes,
  ariaLabel,
  depth = 0,
}: {
  nodes: ApproachTreeNode[];
  ariaLabel?: string;
  depth?: number;
}) {
  return (
    <ul
      className={depth === 0 ? styles.treeRoot : styles.treeBranch}
      aria-label={depth === 0 ? ariaLabel : undefined}
    >
      {nodes.map(node => {
        const covered = node.status === "covered";
        const missed = node.status === "missed";
        const itemClass = covered
          ? `${styles.nodeRow} ${styles.nodeCovered}`
          : missed
            ? `${styles.nodeRow} ${styles.nodeMissed}`
            : styles.nodeRow;

        return (
          <li key={node.id} className={styles.treeItem}>
            <div className={itemClass}>
              {node.edgeLabel && <span className={styles.edgeLabel}>{node.edgeLabel}</span>}
              <span className={styles.nodeLabel}>{node.label}</span>
              {node.note === "cycle" && <span className={styles.nodeNote}>(loops back)</span>}
              {node.note === "repeat" && <span className={styles.nodeNote}>(shown above)</span>}
              {covered && (
                <span className={`${styles.badge} ${styles.badgeCovered}`}>
                  Covered
                  {node.evidenceTurn !== undefined && (
                    <a className={styles.badgeLink} href={`#answer-${node.evidenceTurn}`}>
                      Answer {node.evidenceTurn}
                    </a>
                  )}
                </span>
              )}
              {missed && (
                <span className={`${styles.badge} ${styles.badgeMissed}`}>Missed</span>
              )}
            </div>
            {node.children.length > 0 && (
              <TreeList
                nodes={node.children}
                depth={depth + 1}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

export default function GoodApproach({ approach }: { approach: ReportApproach }) {
  const { student, reference, comparison, comparisonUnavailableReason } = approach;

  return (
    <section
      id="good-approach"
      className={`progress ${styles.section}`}
      aria-labelledby="good-approach-heading"
    >
      <div className={styles.header}>
        <h2 id="good-approach-heading">How you could have approached it</h2>
        <p className={styles.subtitle}>
          Compare your framing with one structured way to break down this case.
        </p>
      </div>

      {comparison && reference && (
        <ul className={styles.summary} aria-label="Branch comparison summary">
          <li className={`${styles.summaryPill} ${styles.badgeCovered}`}>
            Covered: {comparison.covered.length}
          </li>
          <li className={`${styles.summaryPill} ${styles.badgeMissed}`}>
            Missed: {comparison.missed.length}
          </li>
          {comparison.validExtras.length > 0 && (
            <li className={`${styles.summaryPill} ${styles.badgeExtra}`}>
              Valid extra branches: {comparison.validExtras.length}
            </li>
          )}
        </ul>
      )}

      {!comparison && reference && comparisonUnavailableReason === "offline" && (
        <p className={styles.notice} role="note">
          Branch comparison is unavailable in offline practice mode, so both trees are shown without covered or missed marks.
        </p>
      )}

      {!comparison && reference && comparisonUnavailableReason === "insufficient-evidence" && (
        <p className={styles.notice} role="note">
          There wasn&apos;t enough structuring evidence to mark individual branches as covered or missed, so both trees are shown without marks.
        </p>
      )}

      <div className={styles.columns}>
        <div className={styles.panel}>
          <h3 className={styles.panelTitle}>Your approach</h3>
          {student.kind === "whiteboard" && (
            <>
              <p className={styles.panelNote}>From your interview whiteboard.</p>
              {student.roots.length > 0 && (
                <TreeList
                  nodes={student.roots}
                  ariaLabel="Your whiteboard decision tree"
                />
              )}
              {student.loose.length > 0 && (
                <div className={styles.looseBlock}>
                  <h4 className={styles.looseHeading}>
                    {student.roots.length > 0 ? "Unconnected boxes" : "Whiteboard boxes"}
                  </h4>
                  <ul className={styles.looseList} aria-label="Unconnected whiteboard boxes">
                    {student.loose.map((label, index) => (
                      <li key={`${index}-${label}`} className={styles.looseItem}>
                        {label}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}

          {student.kind === "answer" && (
            <>
              <p className={styles.panelNote}>
                No whiteboard was drawn, so here is your structuring answer.
              </p>
              <blockquote className={styles.quote}>{student.text}</blockquote>
              <p className={styles.quoteLink}>
                <a href={`#answer-${student.turn}`}>
                  View Answer {student.turn} in transcript →
                </a>
              </p>
            </>
          )}

          {student.kind === "none" && (
            <p className={styles.empty}>
              No whiteboard or structuring answer was recorded for this interview.
            </p>
          )}
        </div>

        <div className={styles.panel}>
          <h3 className={styles.panelTitle}>A good approach</h3>
          <p className={styles.panelNote}>
            One good way to structure this case, not the only valid approach.
          </p>
          {reference ? (
            <TreeList
              nodes={reference}
              ariaLabel="Reference decision tree"
            />
          ) : (
            <p className={styles.empty}>
              There isn&apos;t a readable decision tree for this case.
            </p>
          )}
        </div>
      </div>

      {comparison && comparison.validExtras.length > 0 && (
        <div className={styles.extras}>
          <h3 className={styles.panelTitle}>Strengths from your extra branches</h3>
          <p className={styles.panelNote}>
            Valid drivers you raised beyond the reference tree.
          </p>
          <ul className={styles.extrasList}>
            {comparison.validExtras.map(item => (
              <li key={item.label} className={styles.extraItem}>
                <div className={styles.extraHeader}>
                  <strong className={styles.extraLabel}>{item.label}</strong>
                  <a className={styles.extraLink} href={`#answer-${item.turn}`}>
                    Answer {item.turn}
                  </a>
                </div>
                <p className={styles.extraQuote}>“{item.quote}”</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
