import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerCommands } from "../src/commands";
import type TaskIdPlugin from "../src/main";
import { DEFAULT_SETTINGS } from "../src/types";

const { FakeMarkdownView, notices, stats } = vi.hoisted(() => ({
  FakeMarkdownView: class {
    constructor(
      readonly file: { path: string },
      readonly editor: { getValue(): string },
    ) {}
    getMode(): string {
      return "source";
    }
  },
  notices: [] as string[],
  stats: [] as { label: string; value: number }[][],
}));

vi.mock("obsidian", () => ({
  MarkdownView: FakeMarkdownView,
  Notice: class {
    constructor(message: string) {
      notices.push(message);
    }
    hide(): void {}
  },
}));

vi.mock("../src/modals", () => ({
  StatsModal: class {
    constructor(_app: unknown, _title: string, _text: string, values: { label: string; value: number }[]) {
      stats.push(values);
    }
    open(): void {}
  },
}));

beforeEach(() => {
  vi.stubGlobal("window", globalThis);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("vault scan", () => {
  it("reads open editors and skips files that cannot be read", async () => {
    const files = [{ path: "open.md" }, { path: "broken.md" }, { path: "closed.md" }];
    const commands = new Map<string, () => void>();
    const view = new FakeMarkdownView(files[0], { getValue: () => "- [ ] unsaved one\n- [ ] unsaved two" });
    const plugin = {
      settings: DEFAULT_SETTINGS,
      addCommand: (c: { id: string; callback?: () => void }) => c.callback && commands.set(c.id, c.callback),
      app: {
        workspace: { getLeavesOfType: () => [{ view }] },
        vault: {
          getMarkdownFiles: () => files,
          cachedRead: async (file: { path: string }) => {
            if (file.path === "broken.md") throw new Error("unreadable");
            return file.path === "open.md" ? "" : "- [ ] saved";
          },
        },
      },
    };
    registerCommands(plugin as unknown as TaskIdPlugin);

    commands.get("preview-missing-ids-vault")?.();

    await vi.waitFor(() => expect(stats).toHaveLength(1));
    expect(stats[0]).toContainEqual({ label: "Tasks without ID", value: 3 });
    expect(notices).toContainEqual(expect.stringContaining("could not read 1 file(s)"));
  });
});

describe("vault generation", () => {
  it("does not write into an editor that switched to another file meanwhile", async () => {
    const files = [{ path: "closed.md" }, { path: "open.md" }];
    const commands = new Map<string, () => void>();
    const transaction = vi.fn();
    const editor = { getValue: () => "- [ ] task", transaction };
    let shown = files[1];
    const processed: string[] = [];
    let finished = false;
    const plugin = {
      settings: { ...DEFAULT_SETTINGS, confirmBulk: false },
      ensureIndexReady: () => true,
      beginBulk: () => true,
      endBulk: () => {
        finished = true;
      },
      nextId: () => "id001",
      addCommand: (c: { id: string; callback?: () => void }) => c.callback && commands.set(c.id, c.callback),
      app: {
        workspace: { getLeavesOfType: () => [{ view: new FakeMarkdownView(shown, editor) }] },
        vault: {
          getMarkdownFiles: () => files,
          cachedRead: async () => "- [ ] task",
          process: async (file: { path: string }, change: (data: string) => string) => {
            processed.push(file.path);
            change("- [ ] task");
            // The user opens another file in the same leaf while this one is written.
            shown = { path: "other.md" };
          },
        },
      },
    };
    registerCommands(plugin as unknown as TaskIdPlugin);

    commands.get("generate-missing-ids-vault")?.();

    await vi.waitFor(() => expect(finished).toBe(true));
    expect(transaction).not.toHaveBeenCalled();
    expect(processed).toEqual(["closed.md", "open.md"]);
  });
});
