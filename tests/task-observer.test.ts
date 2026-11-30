import { EditorSelection, Text } from "@codemirror/state";
import type { EditorView, ViewUpdate } from "@codemirror/view";
import type { TFile } from "obsidian";
import { describe, expect, it, vi } from "vitest";
import { TaskObserver, type ObserverHost } from "../src/editor/task-observer";
import { DEFAULT_SETTINGS } from "../src/types";

vi.mock("obsidian", () => ({ editorInfoField: "editorInfoField" }));

interface ObserverInternals {
  dirty: number[];
  debounceTimer: number | null;
  flushTimer: number | null;
}

function internals(observer: TaskObserver): ObserverInternals {
  return observer as unknown as ObserverInternals;
}

function makeFile(path: string): TFile {
  return { path } as TFile;
}

function makeView(docText: string, getFile: () => TFile | null) {
  const doc = Text.of(docText.split("\n"));
  const dispatched: { changes?: { insert: string }[] }[] = [];
  const view = {
    state: {
      doc,
      selection: EditorSelection.single(0),
      field: () => ({ file: getFile() }),
    },
    composing: false,
    hasFocus: true,
    dispatch: (spec: { changes?: { insert: string }[] }) => dispatched.push(spec),
  };
  return { view: view as unknown as EditorView, dispatched };
}

function makeHost(): ObserverHost & { settings: typeof DEFAULT_SETTINGS } {
  return {
    settings: { ...DEFAULT_SETTINGS, includedFolders: ["Work"] },
    isIndexReady: () => true,
    nextId: () => "id001",
    registerObserver: () => undefined,
    unregisterObserver: () => undefined,
  };
}

function noOpUpdate(): ViewUpdate {
  return { docChanged: false, transactions: [] } as unknown as ViewUpdate;
}

describe("TaskObserver", () => {
  it("keeps processing after the open file is renamed", () => {
    const file = makeFile("Work/note.md");
    const { view, dispatched } = makeView("- [ ] task", () => file);
    const observer = new TaskObserver(view, makeHost());
    internals(observer).dirty = [0];

    // Obsidian renames in place: the TFile instance stays the same, only its path changes.
    file.path = "Work/renamed.md";
    observer.flush(true);

    expect(dispatched).toHaveLength(1);
    expect(dispatched[0].changes?.[0].insert).toBe(" 🆔 id001");
  });

  it("discards pending edits and timers when the editor switches to another file", () => {
    const fileA = makeFile("Work/a.md");
    const fileB = makeFile("Work/b.md");
    let current: TFile | null = fileA;
    const { view, dispatched } = makeView("- [ ] task", () => current);
    const observer = new TaskObserver(view, makeHost());
    internals(observer).dirty = [0];

    const clearTimeout = vi.fn();
    vi.stubGlobal("window", { setTimeout: vi.fn(), clearTimeout });
    internals(observer).debounceTimer = 11;
    internals(observer).flushTimer = 22;

    current = fileB;
    observer.update(noOpUpdate());

    expect(internals(observer).dirty).toEqual([]);
    expect(clearTimeout).toHaveBeenCalledWith(11);
    expect(clearTimeout).toHaveBeenCalledWith(22);
    expect(observer.filePath).toBe("Work/b.md");
    expect(dispatched).toHaveLength(0);
    vi.unstubAllGlobals();
  });

  it("handles a missing file without throwing or processing", () => {
    let current: TFile | null = null;
    const { view, dispatched } = makeView("- [ ] task", () => current);
    const observer = new TaskObserver(view, makeHost());
    internals(observer).dirty = [0];

    observer.flush(true);
    expect(internals(observer).dirty).toEqual([]);
    expect(observer.filePath).toBeNull();

    current = makeFile("Work/note.md");
    observer.update(noOpUpdate());
    expect(internals(observer).dirty).toEqual([]);
    expect(dispatched).toHaveLength(0);
  });
});
