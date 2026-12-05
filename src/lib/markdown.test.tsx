import changelog from "../../CHANGELOG.md?raw";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { Markdown } from "./markdown";

vi.mock("@tauri-apps/api/core", () => ({ invoke: () => Promise.resolve() }));

const html = (source: string) => renderToStaticMarkup(createElement(Markdown, { source }));
const body = (source: string) => html(source).replace(/^<div class="notes">|<\/div>$/g, "");

describe("release notes as markdown", () => {
  it("reads an entry wrapped over several lines as one, its emphasis and code whole", () => {
    expect(body("- **Settings → Discord\n  application** and from the About page, and lives at\n  `dawcord.carletti.work/guide`.\r\n- Next one")).toBe(
      "<ul><li><strong>Settings → Discord application</strong> and from the About page, and lives at <code>dawcord.carletti.work/guide</code>.</li><li>Next one</li></ul>",
    );
  });

  it("reads the changelog itself: every release whole, with no marker left showing", () => {
    const sections = changelog.split(/^## \[/m).slice(1);
    expect(sections.length).toBeGreaterThan(1);
    for (const section of sections) {
      const out = html(section.slice(section.indexOf("\n") + 1).split(/^\[[^\]]+\]:\s/m)[0]);
      expect(out).not.toContain("**");
      expect(out).not.toContain("`");
    }
    // 2.1.0 has three, two and four entries under Added, Changed and Fixed.
    const recent = changelog.slice(changelog.indexOf("## [2.1.0]"), changelog.indexOf("## [2.0.3]"));
    expect(html(recent).match(/<li>/g)).toHaveLength(9);
    expect(body(recent)).toContain("<li><strong>Your own Discord application.</strong> A new section in Settings");
  });

  it("renders both kinds of list, and a task list keeps its ticks", () => {
    expect(body("- one\n- [x] done\n- [ ] todo\n\n1. first\n2. second")).toBe(
      "<ul><li>one</li><li>☑ done</li><li>☐ todo</li></ul><ol><li>first</li><li>second</li></ol>",
    );
  });

  it("shows code as code, without a blank line under the block", () => {
    expect(body("Uses `ctrl+k`.\n\n```js\nif (a < b) {\n  run();\n}\n```")).toBe(
      '<p>Uses <code>ctrl+k</code>.</p><pre><code>if (a &lt; b) {\n  run();\n}</code></pre>',
    );
  });

  it("opens web links through the app and leaves a sentence's full stop out", () => {
    expect(body("See [the guide](https://example.com/guide) or https://example.com/a. Next")).toBe(
      '<p>See <button type="button" class="link">the guide</button> or <button type="button" class="link">https://example.com/a</button>. Next</p>',
    );
  });

  it("turns a picture into a link to it", () => {
    expect(body("![screenshot](https://example.com/shot.png \"Title\")")).toBe(
      '<p><button type="button" class="link">screenshot</button></p>',
    );
  });

  it("shows emphasis and leaves arithmetic alone", () => {
    expect(body("**bold** and *soft* and ~~gone~~ and 2 * 3 * 4")).toBe(
      "<p><strong>bold</strong> and <em>soft</em> and <del>gone</del> and 2 * 3 * 4</p>",
    );
  });

  it("renders quotes and rules", () => {
    expect(body("> quoted\n> more\n\n---\nafter")).toBe("<blockquote><p>quoted more</p></blockquote><hr/><p>after</p>");
  });

  it("never renders markup, a non-web link, or loads a picture from the notes", () => {
    const out = html(
      [
        "<script>alert(1)</script>",
        "",
        "[x](javascript:alert(1))",
        "",
        '<img src=x onerror="alert(1)">',
        "",
        "![i](data:text/html;base64,PHNjcmlwdD4=)",
      ].join("\n"),
    );
    expect(out).not.toContain("<script");
    expect(out).not.toContain("<img");
    expect(out).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(out).toContain(">x)</p>");
    expect(out).toContain("&lt;img src=x onerror=");
    expect(out).toContain(">i</p>");
  });
});
