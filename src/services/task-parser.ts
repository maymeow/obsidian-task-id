/**
 * Line-level Markdown task parsing. Pure functions, no Obsidian dependencies.
 *
 * All offsets are UTF-16 code unit offsets, which is what both JavaScript strings
 * and the CodeMirror / Obsidian editor APIs use.
 */

export const ID_SIGNIFIER = "🆔";

export interface ParsedTask {
  /** 0-based line index within the document. */
  line: number;
  /** Checkbox status character (" ", "x", "/", ...). */
  status: string;
  /** Raw text after the checkbox. */
  description: string;
  /** Existing ID value, if the task has a well-formed `🆔 value`. */
  existingId: string | null;
  /** True if the 🆔 signifier appears at all (even malformed). Such tasks are never touched. */
  hasIdMarker: boolean;
  completed: boolean;
  empty: boolean;
  /** Lower-cased tags found in the description (without `#`). */
  tags: string[];
  /** Offset within the line where a new ID must be inserted. */
  insertAt: number;
}

// prefix (indent and blockquote/callout markers), list marker, checkbox, rest
const TASK_RE = /^((?:[ \t]*>)*[ \t]*)([-*+]|\d{1,9}[.)])[ \t]+\[([^\]])\](?:[ \t]+(.*))?$/u;
const ID_RE = /🆔️?[ \t]*([A-Za-z0-9_-]+)/u;
const ID_RE_GLOBAL = /🆔️?[ \t]*([A-Za-z0-9_-]+)/gu;
const BLOCK_REF_RE = /(?:^|[ \t]+)\^[A-Za-z0-9-]+$/;
const TAG_RE = /(?:^|\s)#([^\s#!"$%&'()*+,.:;<=>?@[\]^`{|}~\\]+)/gu;
const QUOTE_PREFIX_RE = /^(?:[ \t]*>)*[ \t]*/;
const FENCE_OPEN_RE = /^(`{3,}|~{3,})(.*)$/;

/** Statuses treated as "done" (completed or cancelled). */
const COMPLETED_STATUSES = new Set(["x", "X", "-"]);

/** Replaces inline code spans with spaces of equal length so offsets stay valid. */
export function maskInlineCode(text: string): string {
  return text.replace(/(`+)(?:(?!\1)[\s\S])+?\1/g, (m) => " ".repeat(m.length));
}

export function formatIdSuffix(id: string): string {
  return ` ${ID_SIGNIFIER} ${id}`;
}

/** Parses a single line (without line terminator). Returns null if it is not a task. */
export function parseTaskLine(text: string, line = 0): ParsedTask | null {
  const m = TASK_RE.exec(text);
  if (!m) return null;

  const status = m[3];
  const description = m[4] ?? "";
  const descStart = text.length - description.length;
  const masked = maskInlineCode(description);

  const hasIdMarker = masked.includes(ID_SIGNIFIER);
  const idMatch = hasIdMarker ? ID_RE.exec(masked) : null;
  const existingId = idMatch ? idMatch[1] : null;

  const tags: string[] = [];
  for (const t of masked.matchAll(TAG_RE)) tags.push(t[1].toLowerCase());

  // Insert before trailing whitespace and before a trailing block reference (^block-id).
  const trimmed = description.replace(/\s+$/, "");
  const blockRef = BLOCK_REF_RE.exec(trimmed);
  const contentEnd = blockRef ? blockRef.index : trimmed.length;

  return {
    line,
    status,
    description,
    existingId,
    hasIdMarker,
    completed: COMPLETED_STATUSES.has(status),
    empty: trimmed.slice(0, contentEnd).trim().length === 0,
    tags,
    insertAt: descStart + contentEnd,
  };
}

export interface SplitText {
  lines: string[];
  /** Line terminators; eols[i] follows lines[i]. The last entry is "" when the text has no trailing newline. */
  eols: string[];
}

export function splitLines(text: string): SplitText {
  const lines: string[] = [];
  const eols: string[] = [];
  const re = /\r\n|\n|\r/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    lines.push(text.slice(last, m.index));
    eols.push(m[0]);
    last = m.index + m[0].length;
  }
  lines.push(text.slice(last));
  eols.push("");
  return { lines, eols };
}

export function joinLines({ lines, eols }: SplitText): string {
  let out = "";
  for (let i = 0; i < lines.length; i++) out += lines[i] + eols[i];
  return out;
}

/**
 * Returns a boolean per line: true if the line is inside YAML frontmatter or a fenced
 * code block (including the fence lines themselves).
 */
export function excludedLines(lines: readonly string[]): boolean[] {
  const excluded = new Array<boolean>(lines.length).fill(false);
  let i = 0;

  if (lines.length > 0 && lines[0].trimEnd() === "---") {
    for (let j = 1; j < lines.length; j++) {
      const t = lines[j].trimEnd();
      if (t === "---" || t === "...") {
        for (let k = 0; k <= j; k++) excluded[k] = true;
        i = j + 1;
        break;
      }
    }
  }

  let fenceChar = "";
  let fenceLen = 0;
  for (; i < lines.length; i++) {
    const stripped = lines[i].replace(QUOTE_PREFIX_RE, "");
    if (fenceChar) {
      excluded[i] = true;
      const close = /^(`{3,}|~{3,})[ \t]*$/.exec(stripped);
      if (close && close[1][0] === fenceChar && close[1].length >= fenceLen) {
        fenceChar = "";
        fenceLen = 0;
      }
      continue;
    }
    const open = FENCE_OPEN_RE.exec(stripped);
    if (open && !(open[1][0] === "`" && open[2].includes("`"))) {
      fenceChar = open[1][0];
      fenceLen = open[1].length;
      excluded[i] = true;
    }
  }
  return excluded;
}

export interface DocumentAnalysis {
  split: SplitText;
  tasks: ParsedTask[];
  /** IDs that appear outside recognised task lines (code blocks, prose). Used only for collision avoidance. */
  otherIds: string[];
}

export function analyzeDocument(text: string): DocumentAnalysis {
  const split = splitLines(text);
  const excluded = excludedLines(split.lines);
  const tasks: ParsedTask[] = [];
  const otherIds: string[] = [];

  split.lines.forEach((lineText, i) => {
    const task = excluded[i] ? null : parseTaskLine(lineText, i);
    if (task) {
      tasks.push(task);
      return;
    }
    if (lineText.includes(ID_SIGNIFIER)) {
      for (const m of lineText.matchAll(ID_RE_GLOBAL)) otherIds.push(m[1]);
    }
  });

  return { split, tasks, otherIds };
}
