import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TaskIdPlugin from "../src/main";

const { FakeFile } = vi.hoisted(() => ({
  FakeFile: class {
    constructor(public path: string) {}
    get extension(): string {
      return this.path.slice(this.path.lastIndexOf(".") + 1);
    }
  },
}));

vi.mock("obsidian", () => ({ TFile: FakeFile, Plugin: class {}, Notice: class {} }));
vi.mock("../src/commands", () => ({ registerCommands: () => undefined }));
vi.mock("../src/settings", () => ({ TaskIdSettingTab: class {} }));
vi.mock("../src/editor/task-observer", () => ({ createTaskObserver: () => [] }));

/** Private members exercised directly, without starting the whole plugin. */
interface Internals {
  app: unknown;
  index: { isTaken(id: string): boolean; fileCount: number };
  reindexTimers: Map<unknown, number>;
  scheduleReindex(file: InstanceType<typeof FakeFile>): void;
}

function makePlugin(files: InstanceType<typeof FakeFile>[]) {
  const plugin = new (TaskIdPlugin as unknown as new () => object)() as Internals;
  const cachedRead = vi.fn(async () => "- [ ] task 🆔 abc123");
  plugin.app = {
    vault: {
      cachedRead,
      getMarkdownFiles: () => files,
      getAbstractFileByPath: (path: string) => files.find((f) => f.path === path) ?? null,
    },
  };
  return { plugin };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("TaskIdPlugin indexing", () => {
  it("leaves no pending timer behind when a file is renamed before reindexing", async () => {
    const file = new FakeFile("a.md");
    const { plugin } = makePlugin([file]);

    plugin.scheduleReindex(file);
    file.path = "b.md";
    plugin.scheduleReindex(file);
    expect(plugin.reindexTimers.size).toBe(1);

    await vi.runAllTimersAsync();
    expect(plugin.reindexTimers.size).toBe(0);
    expect(plugin.index.isTaken("abc123")).toBe(true);
  });

  it("does not index a file renamed to a non-Markdown extension", async () => {
    const file = new FakeFile("a.md");
    const { plugin } = makePlugin([file]);

    plugin.scheduleReindex(file);
    file.path = "a.txt";
    await vi.runAllTimersAsync();

    expect(plugin.index.fileCount).toBe(0);
  });

});
