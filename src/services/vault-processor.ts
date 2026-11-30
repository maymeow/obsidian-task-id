import type { TaskIdSettings } from "../types";
import { analyzeDocument, formatIdSuffix, joinLines, type ParsedTask } from "./task-parser";

export type FilterSettings = Pick<
  TaskIdSettings,
  "requiredTag" | "includedFolders" | "excludedFolders" | "processCompleted"
>;

function inFolder(path: string, folder: string): boolean {
  return folder === "" || path === folder || path.startsWith(folder + "/");
}

export function isPathIncluded(path: string, settings: FilterSettings): boolean {
  if (settings.excludedFolders.some((f) => inFolder(path, f))) return false;
  if (settings.includedFolders.length === 0) return true;
  return settings.includedFolders.some((f) => inFolder(path, f));
}

function hasTag(task: ParsedTask, tag: string): boolean {
  const wanted = tag.toLowerCase();
  return task.tags.some((t) => t === wanted || t.startsWith(wanted + "/"));
}

/** Whether a task needs an ID according to the content filters (path filters are separate). */
export function needsId(task: ParsedTask, settings: FilterSettings): boolean {
  if (task.hasIdMarker || task.empty) return false;
  if (task.completed && !settings.processCompleted) return false;
  if (settings.requiredTag && !hasTag(task, settings.requiredTag)) return false;
  return true;
}

export interface Insertion {
  /** 0-based line index. */
  line: number;
  /** Offset within the line. */
  ch: number;
  id: string;
  text: string;
}

/** Plans ID insertions for every eligible task. Calls `nextId` once per insertion. */
export function planInsertions(
  text: string,
  eligible: (task: ParsedTask) => boolean,
  nextId: () => string,
): Insertion[] {
  return analyzeDocument(text)
    .tasks.filter(eligible)
    .map((task) => {
      const id = nextId();
      return { line: task.line, ch: task.insertAt, id, text: formatIdSuffix(id) };
    });
}

export function applyInsertions(text: string, insertions: readonly Insertion[]): string {
  if (insertions.length === 0) return text;
  const { split } = analyzeDocument(text);
  const lines = [...split.lines];
  for (const ins of insertions) {
    const line = lines[ins.line];
    lines[ins.line] = line.slice(0, ins.ch) + ins.text + line.slice(ins.ch);
  }
  return joinLines({ lines, eols: split.eols });
}

export interface ProcessResult {
  text: string;
  insertions: Insertion[];
}

/** Adds IDs to every eligible task in `text`. Idempotent: a second run changes nothing. */
export function addMissingIds(
  text: string,
  eligible: (task: ParsedTask) => boolean,
  nextId: () => string,
): ProcessResult {
  const insertions = planInsertions(text, eligible, nextId);
  return { text: applyInsertions(text, insertions), insertions };
}

export interface FileScan {
  path: string;
  missing: number;
  ids: { id: string; line: number }[];
}

export function scanFile(path: string, text: string, settings: FilterSettings): FileScan {
  const { tasks } = analyzeDocument(text);
  const included = isPathIncluded(path, settings);
  return {
    path,
    missing: included ? tasks.filter((t) => needsId(t, settings)).length : 0,
    ids: tasks.filter((t) => t.existingId !== null).map((t) => ({ id: t.existingId as string, line: t.line })),
  };
}
