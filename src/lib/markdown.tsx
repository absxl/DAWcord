/* Release notes arrive from GitHub as markdown. This renders the shapes release notes actually
 * use into elements, so notes can never carry markup of their own. */

import { Fragment, type ReactNode } from "react";

import { api } from "./api";

/** Prose is one string: the changelog wraps its entries over several lines, which read as
 *  one sentence in a panel narrower than the page. */
type Block =
  | { kind: "heading"; level: 1 | 2; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "code"; text: string }
  | { kind: "quote"; text: string }
  | { kind: "rule" };

const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
const QUOTE = /^\s*>\s?(.*)$/;

const itemOf = (line: string) => BULLET.exec(line) ?? NUMBERED.exec(line);

function startsBlock(line: string) {
  return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || !!itemOf(line);
}

/** The prose from `from` on, as one string, and where it ends: at a blank line or the start of
 *  another block. A line that is only the wrapped rest of the one before belongs to it. */
function prose(lines: string[], from: number): [string, number] {
  let end = from;
  while (end < lines.length && lines[end].trim() && !startsBlock(lines[end])) end += 1;
  return [lines.slice(from, end).map((line) => line.trim()).join(" "), end];
}

function parse(source: string): Block[] {
  const blocks: Block[] = [];
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; ) {
    const line = lines[i];

    const fence = FENCE.exec(line);
    if (fence) {
      const mark = fence[1].slice(0, 3);
      const body: string[] = [];
      for (i += 1; i < lines.length && !lines[i].trim().startsWith(mark); i += 1) {
        body.push(lines[i]);
      }
      blocks.push({ kind: "code", text: body.join("\n") });
      i += 1;
      continue;
    }
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({
        kind: "heading",
        level: heading[1].length === 1 ? 1 : 2,
        text: heading[2],
      });
      i += 1;
      continue;
    }
    if (RULE.test(line)) {
      blocks.push({ kind: "rule" });
      i += 1;
      continue;
    }
    if (QUOTE.test(line)) {
      const quoted: string[] = [];
      for (; i < lines.length; i += 1) {
        const match = QUOTE.exec(lines[i]);
        if (!match) break;
        quoted.push(match[1]);
      }
      blocks.push({ kind: "quote", text: quoted.join(" ") });
      continue;
    }
    if (itemOf(line)) {
      const ordered = NUMBERED.test(line) && !BULLET.test(line);
      const items: string[] = [];
      // An entry ends at the next one, a blank line or the start of another block.
      for (; i < lines.length; ) {
        const match = (ordered ? NUMBERED : BULLET).exec(lines[i]);
        if (!match) break;
        // A task list item keeps its tick as text.
        const first = match[1].replace(/^\[( |x|X)\]\s+/, (_match, done: string) => (done === " " ? "☐ " : "☑ "));
        const [rest, next] = prose(lines, i + 1);
        items.push([first, rest].filter(Boolean).join(" "));
        i = next;
      }
      blocks.push({ kind: "list", ordered, items });
      continue;
    }
    const [text, next] = prose(lines, i);
    blocks.push({ kind: "paragraph", text });
    i = next;
  }
  return blocks;
}

/** Pictures, bold, inline code, links and bare addresses, in the order they appear. A picture
 *  is a link to the image: the interface only loads its own artwork. */
const INLINE =
  /!\[([^\]]*)\]\(([^)\s]+)(?:\s+[^)]*)?\)|\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>()]+)/g;
/** Italics and strikes. An opening `*` must hug its word, so `2 * 3 * 4` stays as it is. */
const SOFT = /\*(\S(?:[^*\n]*?\S)?)\*|~~([^~\n]+?)~~/g;

const text = (value: string, key: string): ReactNode => <Fragment key={key}>{value}</Fragment>;

function soften(value: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const match of value.matchAll(SOFT)) {
    const index = match.index ?? 0;
    const at = `${key}-${index}`;
    if (index > last) out.push(text(value.slice(last, index), `${at}-before`));
    out.push(
      match[1] !== undefined ? (
        <em key={at}>{match[1]}</em>
      ) : (
        <del key={at}>{match[2]}</del>
      ),
    );
    last = index + match[0].length;
  }
  if (last < value.length) out.push(text(value.slice(last), `${key}-end`));
  return out;
}

function link(label: string, target: string, key: string): ReactNode {
  if (!/^https?:\/\/\S+$/i.test(target)) return text(label, key);
  return (
    <button type="button" className="link" key={key} onClick={() => api.openLink(target).catch(() => undefined)}>
      {label}
    </button>
  );
}

/** One run of text without line breaks. */
function inline(value: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const match of value.matchAll(INLINE)) {
    const index = match.index ?? 0;
    const [token, picture, source, bold, code, label, href, address] = match;
    const at = `${key}-${index}`;
    if (index > last) out.push(...soften(value.slice(last, index), `${at}-before`));
    if (picture !== undefined && source !== undefined) out.push(link(picture || source, source, at));
    else if (bold !== undefined) out.push(<strong key={at}>{inline(bold, at)}</strong>);
    else if (code !== undefined) out.push(<code key={at}>{code}</code>);
    else if (label !== undefined && href !== undefined) out.push(link(label, href, at));
    else if (address !== undefined) {
      // A sentence's full stop is not part of the address.
      const bare = address.replace(/[.,;:!?]+$/, "");
      out.push(link(bare, bare, at));
      if (bare.length < address.length) out.push(text(address.slice(bare.length), `${at}-after`));
    }
    last = index + token.length;
  }
  if (last < value.length) out.push(...soften(value.slice(last), `${key}-end`));
  return out;
}

/** Release notes as markdown. Not a general markdown parser: only what GitHub release bodies use. */
export function Markdown({ source }: { source: string }) {
  return (
    <div className="notes">
      {parse(source).map((block, index) => {
        const key = `block-${index}`;
        switch (block.kind) {
          case "heading": {
            const Heading = block.level === 1 ? "h3" : "h4";
            return <Heading key={key}>{inline(block.text, key)}</Heading>;
          }
          case "paragraph":
            return <p key={key}>{inline(block.text, key)}</p>;
          case "quote":
            return (
              <blockquote key={key}>
                <p>{inline(block.text, key)}</p>
              </blockquote>
            );
          case "list": {
            const List = block.ordered ? "ol" : "ul";
            return (
              <List key={key}>
                {block.items.map((item, at) => (
                  <li key={at}>{inline(item, `${key}-${at}`)}</li>
                ))}
              </List>
            );
          }
          case "code":
            return (
              <pre key={key}>
                <code>{block.text}</code>
              </pre>
            );
          case "rule":
            return <hr key={key} />;
        }
      })}
    </div>
  );
}
