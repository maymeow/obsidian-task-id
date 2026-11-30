import { describe, expect, it } from "vitest";
import { extractIds, findDuplicates, IdIndex } from "../src/services/id-index";

describe("IdIndex", () => {
  it("tracks IDs per file and updates on change, rename and delete", () => {
    const index = new IdIndex();
    index.setFile("a.md", extractIds("- [ ] one 🆔 1\n- [ ] two 🆔 abc123"));
    expect(index.isTaken("1")).toBe(true);
    expect(index.isTaken("ABC123")).toBe(true);

    index.setFile("a.md", extractIds("- [ ] two 🆔 abc123"));
    expect(index.isTaken("1")).toBe(false);

    index.renameFile("a.md", "b.md");
    expect(index.isTaken("abc123")).toBe(true);
    index.removeFile("b.md");
    expect(index.isTaken("abc123")).toBe(false);
  });

  it("keeps an ID taken while another file still has it", () => {
    const index = new IdIndex();
    index.setFile("a.md", extractIds("- [ ] x 🆔 dup"));
    index.setFile("b.md", extractIds("- [ ] y 🆔 dup"));
    index.removeFile("a.md");
    expect(index.isTaken("dup")).toBe(true);
  });

  it("treats reserved IDs as taken", () => {
    const index = new IdIndex();
    index.reserve("new123");
    expect(index.isTaken("new123")).toBe(true);
  });

  it("reserves IDs found in code blocks", () => {
    const index = new IdIndex();
    index.setFile("a.md", extractIds("```\n- [ ] 🆔 incode\n```"));
    expect(index.isTaken("incode")).toBe(true);
  });
});

describe("findDuplicates", () => {
  it("reports duplicate IDs with paths and lines", () => {
    const dups = findDuplicates([
      ["a.md", extractIds("- [ ] x 🆔 dup\n- [ ] y 🆔 ok").tasks],
      ["b.md", extractIds("text\n- [ ] z 🆔 dup").tasks],
    ]);
    expect([...dups.keys()]).toEqual(["dup"]);
    expect(dups.get("dup")).toEqual([
      { path: "a.md", line: 0 },
      { path: "b.md", line: 1 },
    ]);
  });

  it("returns nothing when all IDs are unique", () => {
    expect(findDuplicates([["a.md", extractIds("- [ ] a 🆔 1\n- [ ] b 🆔 2").tasks]]).size).toBe(0);
  });
});
