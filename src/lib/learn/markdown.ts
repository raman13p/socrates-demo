export type InlineToken =
  | { type: "text"; value: string }
  | { type: "strong"; value: string }
  | { type: "em"; value: string }
  | { type: "code"; value: string };

export type MarkdownBlock =
  | { type: "heading"; level: 2 | 3 | 4; content: InlineToken[] }
  | { type: "paragraph"; content: InlineToken[] }
  | { type: "unordered-list"; items: InlineToken[][] }
  | { type: "ordered-list"; items: InlineToken[][] }
  | { type: "blockquote"; content: InlineToken[] };

const INLINE_PATTERN = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g;

export function parseInline(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(INLINE_PATTERN)) {
    const index = match.index ?? 0;
    if (index > lastIndex) {
      tokens.push({ type: "text", value: text.slice(lastIndex, index) });
    }
    const raw = match[0];
    if (raw.startsWith("`")) {
      tokens.push({ type: "code", value: raw.slice(1, -1) });
    } else if (raw.startsWith("**")) {
      tokens.push({ type: "strong", value: raw.slice(2, -2) });
    } else {
      tokens.push({ type: "em", value: raw.slice(1, -1) });
    }
    lastIndex = index + raw.length;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: "text", value: text.slice(lastIndex) });
  }

  return tokens.length ? tokens : [{ type: "text", value: text }];
}

const HEADING_RE = /^(#{1,4})\s+(.+)$/;
const UNORDERED_RE = /^[-*]\s+(.+)$/;
const ORDERED_RE = /^\d+\.\s+(.+)$/;
const QUOTE_RE = /^>\s?(.*)$/;

function isBlockStart(line: string): boolean {
  return (
    HEADING_RE.test(line) ||
    UNORDERED_RE.test(line) ||
    ORDERED_RE.test(line) ||
    QUOTE_RE.test(line)
  );
}

// Parses Markdown into plain AST blocks so rendering uses React text nodes and never raw HTML.
export function parseMarkdown(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) {
      i++;
      continue;
    }

    const heading = HEADING_RE.exec(line);
    if (heading) {
      const rawLevel = heading[1].length;
      const level: 2 | 3 | 4 = rawLevel <= 2 ? 2 : rawLevel === 3 ? 3 : 4;
      blocks.push({ type: "heading", level, content: parseInline(heading[2].trim()) });
      i++;
      continue;
    }

    if (UNORDERED_RE.test(line)) {
      const items: InlineToken[][] = [];
      while (i < lines.length) {
        const item = UNORDERED_RE.exec(lines[i].trim());
        if (!item) break;
        items.push(parseInline(item[1].trim()));
        i++;
      }
      blocks.push({ type: "unordered-list", items });
      continue;
    }

    if (ORDERED_RE.test(line)) {
      const items: InlineToken[][] = [];
      while (i < lines.length) {
        const item = ORDERED_RE.exec(lines[i].trim());
        if (!item) break;
        items.push(parseInline(item[1].trim()));
        i++;
      }
      blocks.push({ type: "ordered-list", items });
      continue;
    }

    if (QUOTE_RE.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const quote = QUOTE_RE.exec(lines[i].trim());
        if (!quote) break;
        if (quote[1].trim()) quoteLines.push(quote[1].trim());
        i++;
      }
      if (quoteLines.length) {
        blocks.push({ type: "blockquote", content: parseInline(quoteLines.join(" ")) });
      }
      continue;
    }

    const paragraphLines: string[] = [];
    while (i < lines.length) {
      const current = lines[i].trim();
      if (!current || isBlockStart(current)) break;
      paragraphLines.push(current);
      i++;
    }
    if (paragraphLines.length) {
      blocks.push({ type: "paragraph", content: parseInline(paragraphLines.join(" ")) });
    }
  }

  return blocks;
}
