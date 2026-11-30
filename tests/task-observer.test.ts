import { EditorState, type Transaction, type TransactionSpec } from "@codemirror/state";
import type { EditorView, ViewUpdate } from "@codemirror/view";
import type { TFile } from "obsidian";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_DIRTY_LINES, TaskObserver, type ObserverHost } from "../src/editor/task-observer";
import { DEFAULT_SETTINGS, type TaskIdSettings } from "../src/types";

vi.mock("obsidian", () => ({ editorInfoField: "editorInfoField" }));

interface DispatchSpec {
  changes?: { insert: string }[];
}

interface EditorHarness {
  view: EditorView;
  dispatched: DispatchSpec[];
  /** Applies a user typing transaction at the end of the document. */
  type(text: string): ViewUpdate;
  /** Types at the given position and leaves the cursor behind the typed text. */
  typeAt(pos: number, text: string): ViewUpdate;
  /** Deletes a range as a user edit. */
  remove(from: number, to: number): ViewUpdate;
  /** The state that results from applying the observer's dispatched changes. */
  result(): EditorState;
  /** Applies a full-document replacement with no user event, like an external reload. */
  replaceAll(text: string): ViewUpdate;
}

function makeFile(path: string): TFile {
  return { path } as TFile;
}

function makeHost(overrides: Partial<TaskIdSettings> = {}): ObserverHost {
  return {
    settings: { ...DEFAULT_SETTINGS, includedFolders: ["Work"], ...overrides },
    isIndexReady: () => true,
    nextId: () => "id001",
    registerObserver: () => undefined,
    unregisterObserver: () => undefined,
  };
}

/**
 * Builds a view backed by a real EditorState so transactions exercise the observer's
 * line-marking and position-mapping code. The Obsidian `editorInfoField` is faked with
 * a live getter, mirroring how Obsidian keeps the same TFile instance across renames.
 */
function makeEditor(initialText: string, getFile: () => TFile | null): EditorHarness {
  let state = EditorState.create({ doc: initialText });
  const dispatched: DispatchSpec[] = [];

  const view = {
    get state() {
      return {
        doc: state.doc,
        selection: state.selection,
        field: () => ({ file: getFile() }),
      };
    },
    composing: false,
    hasFocus: true,
    dispatch: (spec: DispatchSpec) => {
      dispatched.push(spec);
    },
  };

  function apply(tr: Transaction): ViewUpdate {
    const prevState = state;
    state = tr.state;
    return {
      view,
      state,
      prevState,
      transactions: [tr],
      docChanged: tr.docChanged,
      selectionSet: true,
      focusChanged: false,
    } as unknown as ViewUpdate;
  }

  return {
    view: view as unknown as EditorView,
    dispatched,
    type: (text) =>
      apply(state.update({ changes: { from: state.doc.length, insert: text }, userEvent: "input.type" })),
    typeAt: (pos, text) =>
      apply(
        state.update({
          changes: { from: pos, insert: text },
          selection: { anchor: pos + text.length },
          userEvent: "input.type",
        }),
      ),
    remove: (from, to) => apply(state.update({ changes: { from, to }, userEvent: "delete.backward" })),
    result: () => dispatched.reduce((s, spec) => s.update(spec as TransactionSpec).state, state),
    replaceAll: (text) => apply(state.update({ changes: { from: 0, to: state.doc.length, insert: text } })),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("TaskObserver", () => {
  it("keeps processing after the open file is renamed", () => {
    const file = makeFile("Work/note.md");
    const editor = makeEditor("- [ ] task", () => file);
    const observer = new TaskObserver(editor.view, makeHost({ trigger: "save" }));

    observer.update(editor.type("!"));

    // Obsidian renames in place: the TFile instance stays the same, only its path changes.
    file.path = "Work/renamed.md";
    observer.flush(true);

    expect(editor.dispatched).toHaveLength(1);
    expect(editor.dispatched[0].changes?.[0].insert).toBe(" 🆔 id001");
  });

  it("discards pending edits and timers when the editor switches to another file", () => {
    const fileA = makeFile("Work/a.md");
    const fileB = makeFile("Work/b.md");
    let current: TFile | null = fileA;
    const editor = makeEditor("- [ ] task a", () => current);
    const observer = new TaskObserver(editor.view, makeHost({ trigger: "debounce", debounceMs: 1000 }));

    const clearTimeout = vi.fn();
    const setTimeout = vi.fn(() => 1);
    vi.stubGlobal("window", { setTimeout, clearTimeout });

    observer.update(editor.type("!"));
    expect(setTimeout).toHaveBeenCalledTimes(1);

    // Switching files reloads the document in a transaction without a user event.
    current = fileB;
    observer.update(editor.replaceAll("- [ ] task b"));
    expect(clearTimeout).toHaveBeenCalledWith(1);
    expect(observer.filePath).toBe("Work/b.md");

    observer.flush(true);
    expect(editor.dispatched).toHaveLength(0);

    // Edits made in the new file still get an ID.
    observer.update(editor.type("!"));
    observer.flush(true);
    expect(editor.dispatched).toHaveLength(1);
  });

  it("handles a missing file without throwing or processing", () => {
    let current: TFile | null = null;
    const editor = makeEditor("- [ ] task", () => current);
    const observer = new TaskObserver(editor.view, makeHost({ trigger: "save" }));

    // Editing a view without a file marks lines but must not generate an ID.
    observer.update(editor.type("!"));
    observer.flush(true);
    expect(editor.dispatched).toHaveLength(0);
    expect(observer.filePath).toBeNull();

    // A file becomes available: pending lines from the file-less view must be discarded.
    observer.update(editor.type("?"));
    current = makeFile("Work/note.md");
    observer.update(editor.replaceAll("- [ ] task"));
    observer.flush(true);

    expect(editor.dispatched).toHaveLength(0);
  });

  it.each([
    { name: "behind a trailing space", before: "- [ ] milk", typed: " ", after: "", expected: "- [ ] milk | 🆔 id001" },
    { name: "at the end of the text", before: "- [ ] mil", typed: "k", after: "", expected: "- [ ] milk| 🆔 id001" },
    {
      name: "between the text and a block reference",
      before: "- [ ] milk",
      typed: " ",
      after: " ^ref",
      expected: "- [ ] milk | 🆔 id001 ^ref",
    },
    {
      name: "directly before a block reference",
      before: "- [ ] milk",
      typed: " ",
      after: "^ref",
      expected: "- [ ] milk | 🆔 id001 ^ref",
    },
  ])("keeps the cursor before the ID when it is $name", ({ before, typed, after, expected }) => {
    const file = makeFile("Work/note.md");
    const editor = makeEditor(before + after, () => file);
    const observer = new TaskObserver(editor.view, makeHost({ trigger: "save" }));

    observer.update(editor.typeAt(before.length, typed));
    observer.flush(true);

    const state = editor.result();
    const head = state.selection.main.head;
    expect(`${state.sliceDoc(0, head)}|${state.sliceDoc(head)}`).toBe(expected);
  });

  it("still tracks new lines after thousands of edits to one line", () => {
    const file = makeFile("Work/note.md");
    const editor = makeEditor("prose", () => file);
    const observer = new TaskObserver(editor.view, makeHost({ trigger: "save" }));

    // More keystrokes than the limit on tracked lines.
    for (let i = 0; i <= MAX_DIRTY_LINES; i++) observer.update(editor.type("a"));
    observer.update(editor.type("\n- [ ] task"));
    observer.flush(true);

    expect(editor.dispatched).toHaveLength(1);
  });

  it("still tracks new lines after thousands of joined lines", () => {
    const file = makeFile("Work/note.md");
    const editor = makeEditor("", () => file);
    const observer = new TaskObserver(editor.view, makeHost({ trigger: "save" }));

    observer.update(editor.type("first"));
    // Each join moves the start of the removed line into the middle of the first one.
    for (let i = 0; i <= MAX_DIRTY_LINES; i++) {
      observer.update(editor.type("\nx"));
      const end = editor.view.state.doc.length;
      observer.update(editor.remove(end - 2, end - 1));
    }
    observer.update(editor.type("\n- [ ] task"));
    observer.flush(true);

    expect(editor.dispatched).toHaveLength(1);
  });
});
