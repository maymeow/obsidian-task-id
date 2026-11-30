import { describe, expect, it } from "vitest";
import { analyzeDocument, excludedLines, joinLines, maskInlineCode, parseTaskLine, splitLines } from "../src/services/task-parser";

describe("parseTaskLine", () => {
  it.each([
    ["- [ ] Standard task", " "],
    ["  - [ ] Nested task", " "],
    ["\t- [ ] Tab nested", " "],
    ["* [ ] Alternative marker", " "],
    ["+ [ ] Another task", " "],
    ["1. [ ] Ordered task", " "],
    ["12) [ ] Ordered paren", " "],
    ["> - [ ] In a callout", " "],
    ["- [x] Done", "x"],
    ["- [/] In progress", "/"],
  ])("recognises %j", (line, status) => {
    expect(parseTaskLine(line)?.status).toBe(status);
  });

  it.each(["- plain item", "Text - [ ] not a task", "-[ ] no space", "- [ ]no space", "- [] empty box", "## - [ ] heading"])(
    "rejects %j",
    (line) => {
      expect(parseTaskLine(line)).toBeNull();
    },
  );

  it.each(["- [ ] Task one 🆔 1", "- [ ] Task two 🆔 123", "- [ ] Task three 🆔 abc123", "- [ ] Task four 🆔 a8f2c19b"])(
    "keeps existing IDs of any length: %j",
    (line) => {
      const t = parseTaskLine(line)!;
      expect(t.hasIdMarker).toBe(true);
      expect(t.existingId).toBe(line.split("🆔 ")[1]);
    },
  );

  it("treats a malformed 🆔 marker as present", () => {
    const t = parseTaskLine("- [ ] Broken 🆔")!;
    expect(t.hasIdMarker).toBe(true);
    expect(t.existingId).toBeNull();
  });

  it("ignores 🆔 inside inline code", () => {
    const t = parseTaskLine("- [ ] Document `🆔 abc` syntax")!;
    expect(t.hasIdMarker).toBe(false);
  });

  it("detects empty tasks", () => {
    expect(parseTaskLine("- [ ]")!.empty).toBe(true);
    expect(parseTaskLine("- [ ]    ")!.empty).toBe(true);
    expect(parseTaskLine("- [ ] ^block")!.empty).toBe(true);
    expect(parseTaskLine("- [ ] x")!.empty).toBe(false);
  });

  it("marks completed and cancelled tasks", () => {
    expect(parseTaskLine("- [x] a")!.completed).toBe(true);
    expect(parseTaskLine("- [X] a")!.completed).toBe(true);
    expect(parseTaskLine("- [-] a")!.completed).toBe(true);
    expect(parseTaskLine("- [ ] a")!.completed).toBe(false);
    expect(parseTaskLine("- [/] a")!.completed).toBe(false);
  });

  it("extracts tags but not from inline code or headings-like text", () => {
    const t = parseTaskLine("- [ ] Update #Morgen and #work/sub, not `#code` or a#b")!;
    expect(t.tags).toEqual(["morgen", "work/sub"]);
  });

  it("inserts before trailing whitespace and block references", () => {
    const line = "- [ ] Task with ref ^abc-1  ";
    const t = parseTaskLine(line)!;
    expect(line.slice(0, t.insertAt)).toBe("- [ ] Task with ref");
    const plain = "- [ ] Task  ";
    expect(plain.slice(0, parseTaskLine(plain)!.insertAt)).toBe("- [ ] Task");
  });

  it("computes UTF-16 offsets for Unicode descriptions", () => {
    const line = "- [ ] Úloha 📅 2026-12-01 ✅ šťastie 👩‍💻";
    const t = parseTaskLine(line)!;
    expect(t.insertAt).toBe(line.length);
    expect(t.empty).toBe(false);
  });
});

describe("maskInlineCode", () => {
  it("keeps length and masks spans", () => {
    const s = "a `b` c ``d`e`` f";
    const m = maskInlineCode(s);
    expect(m.length).toBe(s.length);
    expect(m).not.toContain("b");
    expect(m).not.toContain("d");
    expect(m).toContain("f");
  });
});

describe("splitLines / joinLines", () => {
  it.each(["a\nb\n", "a\r\nb\r\n", "a\r\nb", "", "\n", "mixed\r\nends\nhere"])("round-trips %j", (text) => {
    expect(joinLines(splitLines(text))).toBe(text);
  });
});

describe("excludedLines", () => {
  it("excludes frontmatter", () => {
    const lines = ["---", "tasks: - [ ] no", "---", "- [ ] yes"];
    expect(excludedLines(lines)).toEqual([true, true, true, false]);
  });

  it("does not treat an unclosed --- as frontmatter", () => {
    expect(excludedLines(["---", "- [ ] yes"])).toEqual([false, false]);
  });

  it("excludes fenced code blocks with backticks and tildes", () => {
    const lines = ["```md", "- [ ] no", "```", "~~~~", "- [ ] no", "~~~", "- [ ] still no", "~~~~", "- [ ] yes"];
    expect(excludedLines(lines)).toEqual([true, true, true, true, true, true, true, true, false]);
  });

  it("handles fences inside list items and callouts", () => {
    const lines = ["- item", "  ```", "  - [ ] no", "  ```", "> ```", "> - [ ] no", "> ```", "- [ ] yes"];
    expect(excludedLines(lines).slice(-1)).toEqual([false]);
    expect(excludedLines(lines).slice(1, 7).every(Boolean)).toBe(true);
  });
});

describe("analyzeDocument", () => {
  it("collects IDs outside task lines for collision avoidance only", () => {
    const text = ["```", "- [ ] example 🆔 zzz999", "```", "- [ ] real 🆔 abc123"].join("\n");
    const a = analyzeDocument(text);
    expect(a.tasks).toHaveLength(1);
    expect(a.tasks[0].existingId).toBe("abc123");
    expect(a.otherIds).toEqual(["zzz999"]);
  });
});
