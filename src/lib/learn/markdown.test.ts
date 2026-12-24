import assert from "node:assert/strict";
import test from "node:test";
import { parseInline, parseMarkdown } from "./markdown";

test("parseMarkdown handles headings, paragraphs, lists and blockquotes", () => {
  const doc = `## What it is

First line of paragraph
continued on second line.

### Steps

1. Clarify the objective.
2. Build a **MECE** tree with *clear* drivers.

- Avoid \`overlapping\` buckets.
- Check units before concluding.

> Lead with the recommendation first.`;

  const blocks = parseMarkdown(doc);
  assert.equal(blocks.length, 6);
  assert.deepEqual(blocks[0], {
    type: "heading",
    level: 2,
    content: [{ type: "text", value: "What it is" }],
  });
  assert.deepEqual(blocks[1], {
    type: "paragraph",
    content: [{ type: "text", value: "First line of paragraph continued on second line." }],
  });
  assert.deepEqual(blocks[2], {
    type: "heading",
    level: 3,
    content: [{ type: "text", value: "Steps" }],
  });
  assert.equal(blocks[3].type, "ordered-list");
  if (blocks[3].type === "ordered-list") {
    assert.equal(blocks[3].items.length, 2);
    assert.deepEqual(blocks[3].items[1], [
      { type: "text", value: "Build a " },
      { type: "strong", value: "MECE" },
      { type: "text", value: " tree with " },
      { type: "em", value: "clear" },
      { type: "text", value: " drivers." },
    ]);
  }
  assert.equal(blocks[4].type, "unordered-list");
  if (blocks[4].type === "unordered-list") {
    assert.equal(blocks[4].items.length, 2);
    assert.deepEqual(blocks[4].items[0], [
      { type: "text", value: "Avoid " },
      { type: "code", value: "overlapping" },
      { type: "text", value: " buckets." },
    ]);
  }
  assert.deepEqual(blocks[5], {
    type: "blockquote",
    content: [{ type: "text", value: "Lead with the recommendation first." }],
  });
});

test("parseMarkdown keeps raw HTML tags as plain literal text", () => {
  const raw = `<script>alert("xss")</script>\n\n- <img src=x onerror=alert(1)>`;
  const blocks = parseMarkdown(raw);
  assert.deepEqual(blocks[0], {
    type: "paragraph",
    content: [{ type: "text", value: '<script>alert("xss")</script>' }],
  });
  assert.deepEqual(blocks[1], {
    type: "unordered-list",
    items: [[{ type: "text", value: "<img src=x onerror=alert(1)>" }]],
  });
  assert.deepEqual(parseInline("<b>bold</b>"), [{ type: "text", value: "<b>bold</b>" }]);
});
