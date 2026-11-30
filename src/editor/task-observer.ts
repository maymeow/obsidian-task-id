import { isolateHistory } from "@codemirror/commands";
import {
  Annotation,
  type ChangeSpec,
  type EditorSelection,
  type Extension,
  type Line,
  Transaction,
} from "@codemirror/state";
import { EditorView, type PluginValue, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { editorInfoField, type TFile } from "obsidian";
import { analyzeDocument, formatIdSuffix } from "../services/task-parser";
import { isPathIncluded, needsId } from "../services/vault-processor";
import type { TaskIdSettings } from "../types";

/** Marks transactions created by this plugin so the observer ignores them. */
export const taskIdAnnotation = Annotation.define<boolean>();

/** Upper bound on tracked lines, e.g. after pasting a very large block. */
export const MAX_DIRTY_LINES = 5000;

export interface ObserverHost {
  readonly settings: TaskIdSettings;
  isIndexReady(): boolean;
  nextId(): string;
  registerObserver(observer: TaskObserver): void;
  unregisterObserver(observer: TaskObserver): void;
}

/**
 * Tracks lines the user edited locally and appends IDs to tasks on those lines once
 * the configured trigger fires. Changes that do not come from user input (sync,
 * external file reloads, other plugins) never mark lines, so they are never processed.
 */
export class TaskObserver implements PluginValue {
  /** Positions (start of line) of locally edited lines in the current document. */
  private dirty = new Set<number>();
  private debounceTimer: number | null = null;
  private flushTimer: number | null = null;
  /** Identity of the file currently open in this view. Renaming keeps the same TFile instance. */
  private file: TFile | null;

  constructor(
    readonly view: EditorView,
    private readonly host: ObserverHost,
  ) {
    this.file = this.currentFile;
    host.registerObserver(this);
  }

  get filePath(): string | null {
    return this.currentFile?.path ?? null;
  }

  private get currentFile(): TFile | null {
    return this.view.state.field(editorInfoField, false)?.file ?? null;
  }

  /**
   * Keeps the tracked file identity in sync with the editor. A rename or move mutates the
   * same TFile instance, so processing continues with its new path. Switching to another
   * file (or no file) discards state that belonged to the previous one.
   */
  private syncFile(): void {
    const file = this.currentFile;
    if (file === this.file) return;
    this.clearTimers();
    this.dirty.clear();
    this.file = file;
  }

  update(update: ViewUpdate): void {
    this.syncFile();

    const settings = this.host.settings;
    if (!settings.autoGenerate) {
      this.dirty.clear();
      return;
    }

    let userEdited = false;
    if (update.docChanged) {
      for (const tr of update.transactions) {
        if (!tr.docChanged) continue;
        const doc = tr.state.doc;
        // Back to line starts: a deletion can move a position into the middle of a line, and
        // each line must be tracked once so repeats cannot use up MAX_DIRTY_LINES.
        this.dirty = new Set(Array.from(this.dirty, (pos) => doc.lineAt(tr.changes.mapPos(pos, -1)).from));
        if (tr.annotation(taskIdAnnotation) || !isLocalEdit(tr)) continue;
        userEdited = true;
        tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
          let line = doc.lineAt(fromB);
          while (this.dirty.size < MAX_DIRTY_LINES) {
            this.dirty.add(line.from);
            if (line.to >= toB || line.number >= doc.lines) break;
            line = doc.line(line.number + 1);
          }
        });
      }
    }

    if (this.dirty.size === 0) return;

    switch (settings.trigger) {
      case "leave-line":
        if (update.focusChanged && !this.view.hasFocus) this.scheduleFlush(true);
        else if (update.selectionSet || update.docChanged) this.scheduleFlush(false);
        break;
      case "debounce":
        if (userEdited) this.restartDebounce(settings.debounceMs);
        break;
      case "save":
        // Flushed by the plugin when the vault reports the file was written.
        break;
    }
  }

  /** Called by the plugin for the "on file save" trigger. */
  onFileSaved(): void {
    if (this.host.settings.trigger === "save") this.flush(true);
  }

  destroy(): void {
    this.clearTimers();
    this.host.unregisterObserver(this);
  }

  private scheduleFlush(includeCursorLines: boolean): void {
    if (this.flushTimer !== null) window.clearTimeout(this.flushTimer);
    // Views cannot be updated from inside an update cycle, so defer the dispatch.
    this.flushTimer = window.setTimeout(() => {
      this.flushTimer = null;
      this.flush(includeCursorLines);
    }, 0);
  }

  private restartDebounce(ms: number): void {
    if (this.debounceTimer !== null) window.clearTimeout(this.debounceTimer);
    this.debounceTimer = window.setTimeout(() => {
      this.debounceTimer = null;
      this.flush(true);
    }, ms);
  }

  private clearTimers(): void {
    if (this.flushTimer !== null) window.clearTimeout(this.flushTimer);
    if (this.debounceTimer !== null) window.clearTimeout(this.debounceTimer);
    this.flushTimer = this.debounceTimer = null;
  }

  /**
   * Adds IDs to eligible tasks on dirty lines. With `includeCursorLines` false, lines
   * that hold a cursor are skipped (the user may still be typing there).
   */
  flush(includeCursorLines: boolean): void {
    this.syncFile();

    const settings = this.host.settings;
    if (!settings.autoGenerate || this.dirty.size === 0) return;
    if (this.view.composing) {
      this.scheduleFlush(includeCursorLines);
      return;
    }

    const path = this.filePath;
    if (!path || !isPathIncluded(path, settings)) {
      this.dirty.clear();
      return;
    }

    const state = this.view.state;
    const doc = state.doc;
    const cursorLines = new Set(state.selection.ranges.map((r) => doc.lineAt(r.head).number));
    const candidates = [...new Set(Array.from(this.dirty, (pos) => doc.lineAt(Math.min(pos, doc.length)).number))];
    const ready = candidates.filter((n) => includeCursorLines || !cursorLines.has(n));
    if (ready.length === 0) return;

    // Keep lines dirty until the index is ready, so no ID is generated without a full collision check.
    if (!this.host.isIndexReady()) return;

    const keep = candidates.filter((n) => !ready.includes(n));
    this.dirty = new Set(keep.map((n) => doc.line(n).from));

    const tasksByLine = new Map(analyzeDocument(doc.toString()).tasks.map((t) => [t.line + 1, t]));
    const changes: ChangeSpec[] = [];
    for (const lineNo of ready) {
      const task = tasksByLine.get(lineNo);
      if (!task || !needsId(task, settings)) continue;
      changes.push(idInsertion(doc.line(lineNo), task.insertAt, state.selection, this.host.nextId()));
    }
    if (changes.length === 0) return;

    // The default selection mapping keeps a cursor at the insertion point before the new text,
    // so continued typing lands in the description, not after the ID.
    this.view.dispatch({
      changes,
      annotations: [taskIdAnnotation.of(true), Transaction.userEvent.of("taskid"), isolateHistory.of("full")],
    });
  }
}

/**
 * Places the ID at `insertAt`. If a cursor or selection ends in the whitespace that
 * follows that offset, the ID goes after it instead, so the cursor is not pushed
 * behind the ID and the typed space still separates the next word.
 */
function idInsertion(line: Line, insertAt: number, selection: EditorSelection, id: string): ChangeSpec {
  const start = line.from + insertAt;
  const end = start + /^\s*/.exec(line.text.slice(insertAt))![0].length;
  const from = Math.max(start, ...selection.ranges.map((r) => r.to).filter((pos) => pos <= end));
  // Keep a block reference separated if the cursor sits directly in front of it.
  const separator = from > start && from === end && end < line.to ? " " : "";
  return { from, insert: formatIdSuffix(id) + separator };
}

function isLocalEdit(tr: Transaction): boolean {
  // Deliberately excludes undo/redo (so undoing an inserted ID sticks) and
  // transactions without a user event (external reloads, sync, other plugins).
  return tr.isUserEvent("input") || tr.isUserEvent("delete") || tr.isUserEvent("move");
}

export function createTaskObserver(host: ObserverHost): Extension {
  return ViewPlugin.define((view) => new TaskObserver(view, host));
}
