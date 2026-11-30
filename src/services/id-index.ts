import { analyzeDocument } from "./task-parser";

export interface IdOccurrence {
  id: string;
  /** 0-based line index. */
  line: number;
}

export interface FileIds {
  /** IDs on task lines; used for duplicate reports. */
  tasks: IdOccurrence[];
  /** IDs found elsewhere (code blocks, prose); only reserved to avoid collisions. */
  other: string[];
}

export interface DuplicateLocation {
  path: string;
  line: number;
}

export function extractIds(text: string): FileIds {
  const { tasks, otherIds } = analyzeDocument(text);
  return {
    tasks: tasks.filter((t) => t.existingId !== null).map((t) => ({ id: t.existingId as string, line: t.line })),
    other: otherIds,
  };
}

/**
 * In-memory index of task IDs across the vault. Collision checks are case-insensitive
 * so a generated ID never differs from an existing one only by case.
 */
export class IdIndex {
  private readonly files = new Map<string, FileIds>();
  private readonly counts = new Map<string, number>();
  /** IDs handed out this session that may not be on disk/in the index yet. */
  private readonly reserved = new Set<string>();

  setFile(path: string, ids: FileIds): void {
    this.removeFile(path);
    this.files.set(path, ids);
    for (const id of this.allIds(ids)) this.bump(id, 1);
  }

  removeFile(path: string): void {
    const prev = this.files.get(path);
    if (!prev) return;
    for (const id of this.allIds(prev)) this.bump(id, -1);
    this.files.delete(path);
  }

  renameFile(oldPath: string, newPath: string): void {
    const ids = this.files.get(oldPath);
    if (!ids) return;
    this.files.delete(oldPath);
    this.removeFile(newPath);
    this.files.set(newPath, ids);
  }

  reserve(id: string): void {
    this.reserved.add(id.toLowerCase());
  }

  isTaken(id: string): boolean {
    const key = id.toLowerCase();
    return this.reserved.has(key) || (this.counts.get(key) ?? 0) > 0;
  }

  get fileCount(): number {
    return this.files.size;
  }

  clear(): void {
    this.files.clear();
    this.counts.clear();
  }

  private allIds(ids: FileIds): string[] {
    return [...ids.tasks.map((o) => o.id), ...ids.other];
  }

  private bump(id: string, delta: number): void {
    const key = id.toLowerCase();
    const next = (this.counts.get(key) ?? 0) + delta;
    if (next > 0) this.counts.set(key, next);
    else this.counts.delete(key);
  }
}

/** Groups task ID occurrences by exact ID and returns only those used more than once. */
export function findDuplicates(files: Iterable<[string, IdOccurrence[]]>): Map<string, DuplicateLocation[]> {
  const byId = new Map<string, DuplicateLocation[]>();
  for (const [path, occurrences] of files) {
    for (const { id, line } of occurrences) {
      const list = byId.get(id) ?? [];
      list.push({ path, line });
      byId.set(id, list);
    }
  }
  for (const [id, list] of byId) if (list.length < 2) byId.delete(id);
  return byId;
}
