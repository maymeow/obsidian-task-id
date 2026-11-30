import { describe, expect, it } from "vitest";
import { addMissingIds, isPathIncluded, needsId, scanFile, type FilterSettings } from "../src/services/vault-processor";
import { DEFAULT_SETTINGS, normalizeSettings } from "../src/types";

const defaults: FilterSettings = { ...DEFAULT_SETTINGS };

function counter() {
  let n = 0;
  return () => `id${String(++n).padStart(3, "0")}`;
}

function run(text: string, settings: FilterSettings = defaults) {
  return addMissingIds(text, (t) => needsId(t, settings), counter());
}

describe("addMissingIds", () => {
  it("appends an ID to a plain task", () => {
    expect(run("- [ ] Update homelab documentation").text).toBe("- [ ] Update homelab documentation 🆔 id001");
  });

  it("leaves existing IDs of every length untouched", () => {
    const text = ["- [ ] Task one 🆔 1", "- [ ] Task two 🆔 123", "- [ ] Task three 🆔 abc123", "- [ ] Task four 🆔 a8f2c19b"].join("\n");
    expect(run(text).text).toBe(text);
  });

  it("handles nested, alternative and ordered markers and preserves formatting", () => {
    const input = [
      "- [ ] Standard task",
      "  - [ ] Nested task",
      "* [ ] Alternative list marker",
      "+ [ ] Another task",
      "1. [ ] Ordered task",
      "\t- [ ] Tab **bold** [[Link]] [md](x.md) 📅 2026-12-01 #tag",
    ].join("\n");
    const expected = [
      "- [ ] Standard task 🆔 id001",
      "  - [ ] Nested task 🆔 id002",
      "* [ ] Alternative list marker 🆔 id003",
      "+ [ ] Another task 🆔 id004",
      "1. [ ] Ordered task 🆔 id005",
      "\t- [ ] Tab **bold** [[Link]] [md](x.md) 📅 2026-12-01 #tag 🆔 id006",
    ].join("\n");
    expect(run(input).text).toBe(expected);
  });

  it("skips empty tasks", () => {
    expect(run("- [ ]\n- [ ]   \n").text).toBe("- [ ]\n- [ ]   \n");
  });

  it("skips completed tasks unless enabled", () => {
    const text = "- [x] Done\n- [-] Cancelled";
    expect(run(text).text).toBe(text);
    expect(run(text, { ...defaults, processCompleted: true }).text).toBe("- [x] Done 🆔 id001\n- [-] Cancelled 🆔 id002");
  });

  it("ignores tasks in code blocks, inline code and frontmatter", () => {
    const text = ["---", "x: - [ ] fm", "---", "```", "- [ ] code", "```", "`- [ ] inline`", "- [ ] real"].join("\n");
    const out = run(text).text.split("\n");
    expect(out.slice(0, 7)).toEqual(text.split("\n").slice(0, 7));
    expect(out[7]).toBe("- [ ] real 🆔 id001");
  });

  it("preserves Windows CRLF line endings and a missing final newline", () => {
    expect(run("- [ ] a\r\n- [ ] b\r\n").text).toBe("- [ ] a 🆔 id001\r\n- [ ] b 🆔 id002\r\n");
    expect(run("- [ ] a\r\ntext").text).toBe("- [ ] a 🆔 id001\r\ntext");
  });

  it("handles Unicode descriptions", () => {
    expect(run("- [ ] Kúpiť mlieko 🥛 a chlieb").text).toBe("- [ ] Kúpiť mlieko 🥛 a chlieb 🆔 id001");
  });

  it("keeps trailing whitespace and block references after the ID", () => {
    expect(run("- [ ] Task  \n- [ ] Ref ^blk").text).toBe("- [ ] Task 🆔 id001  \n- [ ] Ref 🆔 id002 ^blk");
  });

  it("is idempotent", () => {
    const first = run("- [ ] a\n  - [ ] b\n- [x] c\ntext");
    const second = run(first.text);
    expect(second.text).toBe(first.text);
    expect(second.insertions).toHaveLength(0);
  });

  it("does not touch unrelated content", () => {
    const text = "# Title\n\nSome *text* - [ ] inline\n\n| a | b |\n|---|---|\n";
    expect(run(text).text).toBe(text);
  });
});

describe("filters", () => {
  it("requires the configured tag (case-insensitive, nested tags allowed)", () => {
    const settings = { ...defaults, requiredTag: "morgen" };
    const text = "- [ ] Personal task\n- [ ] Update server #morgen\n- [ ] Sub #Morgen/work\n- [ ] Other #morgenx";
    expect(run(text, settings).text).toBe(
      "- [ ] Personal task\n- [ ] Update server #morgen 🆔 id001\n- [ ] Sub #Morgen/work 🆔 id002\n- [ ] Other #morgenx",
    );
  });

  it("includes and excludes folders", () => {
    const s = { ...defaults, includedFolders: ["Work"], excludedFolders: ["Work/Archive"] };
    expect(isPathIncluded("Work/a.md", s)).toBe(true);
    expect(isPathIncluded("Work/Archive/a.md", s)).toBe(false);
    expect(isPathIncluded("Workshop/a.md", s)).toBe(false);
    expect(isPathIncluded("a.md", s)).toBe(false);
    expect(isPathIncluded("a.md", defaults)).toBe(true);
  });

  it("scanFile counts missing IDs only for included paths", () => {
    const text = "- [ ] a\n- [ ] b 🆔 x";
    expect(scanFile("a.md", text, defaults)).toMatchObject({ missing: 1, ids: [{ id: "x", line: 1 }] });
    expect(scanFile("Skip/a.md", text, { ...defaults, excludedFolders: ["Skip"] }).missing).toBe(0);
  });
});

describe("normalizeSettings", () => {
  it("falls back to defaults for invalid data", () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({ idLength: 1, trigger: "nope", debounceMs: "abc" })).toMatchObject({
      idLength: 4,
      trigger: "leave-line",
      debounceMs: 1000,
    });
  });

  it("normalizes tags and folders", () => {
    const s = normalizeSettings({ requiredTag: " #morgen ", includedFolders: ["/Work/", "", "Work", "a\\b"] });
    expect(s.requiredTag).toBe("morgen");
    expect(s.includedFolders).toEqual(["Work", "a/b"]);
  });
});
