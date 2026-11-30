import { type Editor, MarkdownView, Notice, type TFile } from "obsidian";
import type TaskIdPlugin from "./main";
import { ConfirmModal, DuplicatesModal, StatsModal } from "./modals";
import { findDuplicates } from "./services/id-index";
import { analyzeDocument, formatIdSuffix } from "./services/task-parser";
import { addMissingIds, isPathIncluded, needsId, planInsertions, scanFile, type FileScan } from "./services/vault-processor";

export function registerCommands(plugin: TaskIdPlugin): void {
  plugin.addCommand({
    id: "generate-task-id",
    name: "Generate ID for current task",
    editorCallback: (editor) => {
      if (!plugin.ensureIndexReady()) return;
      generateForCurrentLine(plugin, editor);
    },
  });

  plugin.addCommand({
    id: "generate-missing-ids-current-file",
    name: "Generate missing task IDs in current file",
    editorCallback: (editor, ctx) => {
      if (!plugin.ensureIndexReady() || !ctx.file) return;
      generateForEditor(plugin, editor, ctx.file);
    },
  });

  plugin.addCommand({
    id: "generate-missing-ids-vault",
    name: "Generate missing task IDs in vault",
    callback: () => {
      if (plugin.ensureIndexReady()) void generateForVault(plugin);
    },
  });

  plugin.addCommand({
    id: "preview-missing-ids-vault",
    name: "Preview missing task IDs in vault",
    callback: () => void previewVault(plugin),
  });

  plugin.addCommand({
    id: "check-duplicate-ids",
    name: "Check for duplicate task IDs",
    callback: () => void checkDuplicates(plugin),
  });
}

function editorInsert(editor: Editor, insertions: { line: number; ch: number; text: string }[]): void {
  editor.transaction({ changes: insertions.map((i) => ({ from: { line: i.line, ch: i.ch }, text: i.text })) });
}

function generateForCurrentLine(plugin: TaskIdPlugin, editor: Editor): void {
  const lineNo = editor.getCursor().line;
  const task = analyzeDocument(editor.getValue()).tasks.find((t) => t.line === lineNo);
  if (!task) {
    new Notice("Task ID: the current line is not a task (or it is inside a code block or frontmatter).");
    return;
  }
  if (task.hasIdMarker) {
    new Notice(task.existingId ? `Task ID: this task already has ID ${task.existingId}.` : "Task ID: this task already has a 🆔 marker.");
    return;
  }
  if (task.empty) {
    new Notice("Task ID: the task is empty.");
    return;
  }
  // An explicit request for one line ignores the tag/folder/completed filters.
  editorInsert(editor, [{ line: lineNo, ch: task.insertAt, text: formatIdSuffix(plugin.nextId()) }]);
}

function generateForEditor(plugin: TaskIdPlugin, editor: Editor, file: TFile): void {
  const settings = plugin.settings;
  if (!isPathIncluded(file.path, settings)) {
    new Notice("Task ID: this file is excluded by the folder settings.");
    return;
  }
  const count = analyzeDocument(editor.getValue()).tasks.filter((t) => needsId(t, settings)).length;
  if (count === 0) {
    new Notice("Task ID: no tasks without an ID in this file.");
    return;
  }

  const apply = () => {
    // Re-plan against the current content, which may have changed while the dialog was open.
    const insertions = planInsertions(editor.getValue(), (t) => needsId(t, plugin.settings), () => plugin.nextId());
    if (insertions.length > 0) editorInsert(editor, insertions);
    new Notice(`Task ID: added ${insertions.length} ID(s).`);
  };

  if (!settings.confirmBulk || count === 1) {
    apply();
    return;
  }
  new ConfirmModal(plugin.app, {
    title: "Generate missing task IDs",
    message: `Add IDs to ${count} task(s) in “${file.basename}”? The change can be undone with Undo.`,
    confirmText: `Add ${count} ID(s)`,
    onConfirm: apply,
  }).open();
}

async function scanVault(plugin: TaskIdPlugin): Promise<{ scans: FileScan[]; files: Map<string, TFile> }> {
  const files = new Map<string, TFile>();
  const scans: FileScan[] = [];
  const markdownFiles = plugin.app.vault.getMarkdownFiles();
  let failed = 0;
  for (let i = 0; i < markdownFiles.length; i++) {
    const file = markdownFiles[i];
    try {
      // Looked up per file: a leaf can switch to another file while this loop is waiting.
      // An open editor may hold changes that are not saved to disk yet.
      const editor = openSourceEditors(plugin).get(file.path);
      const text = editor ? editor.getValue() : await plugin.app.vault.cachedRead(file);
      files.set(file.path, file);
      scans.push(scanFile(file.path, text, plugin.settings));
    } catch (err) {
      failed++;
      console.error(`Task ID: could not read ${file.path}`, err);
    }
    // Yield regularly so a large vault does not block the UI.
    if (i % 50 === 49) await new Promise((r) => window.setTimeout(r, 0));
  }
  if (failed) new Notice(`Task ID: could not read ${failed} file(s), they are not included (see console).`);
  return { scans, files };
}

function summarize(scans: FileScan[]) {
  const duplicates = findDuplicates(scans.map((s) => [s.path, s.ids] as [string, FileScan["ids"]]));
  return {
    affectedFiles: scans.filter((s) => s.missing > 0).length,
    missing: scans.reduce((n, s) => n + s.missing, 0),
    existing: scans.reduce((n, s) => n + s.ids.length, 0),
    duplicates,
  };
}

async function previewVault(plugin: TaskIdPlugin): Promise<void> {
  const notice = new Notice("Task ID: scanning vault…", 0);
  try {
    const summary = summarize((await scanVault(plugin)).scans);
    new StatsModal(plugin.app, "Task ID preview", "Read-only scan. No files were modified. Filters from the settings apply.", [
      { label: "Affected files", value: summary.affectedFiles },
      { label: "Tasks without ID", value: summary.missing },
      { label: "Existing IDs", value: summary.existing },
      { label: "Duplicate IDs", value: summary.duplicates.size },
    ]).open();
  } finally {
    notice.hide();
  }
}

async function checkDuplicates(plugin: TaskIdPlugin): Promise<void> {
  const notice = new Notice("Task ID: scanning vault…", 0);
  try {
    new DuplicatesModal(plugin.app, summarize((await scanVault(plugin)).scans).duplicates).open();
  } finally {
    notice.hide();
  }
}

function openSourceEditors(plugin: TaskIdPlugin): Map<string, Editor> {
  const editors = new Map<string, Editor>();
  for (const leaf of plugin.app.workspace.getLeavesOfType("markdown")) {
    const view = leaf.view;
    if (view instanceof MarkdownView && view.file && view.getMode() === "source") editors.set(view.file.path, view.editor);
  }
  return editors;
}

async function generateForVault(plugin: TaskIdPlugin): Promise<void> {
  if (!plugin.beginBulk()) {
    new Notice("Task ID: another bulk operation is already running.");
    return;
  }
  let handedOff = false;
  try {
    const { scans, files } = await scanVault(plugin);
    const summary = summarize(scans);
    if (summary.missing === 0) {
      new Notice("Task ID: no tasks without an ID found.");
      return;
    }
    const targets = scans.filter((s) => s.missing > 0).map((s) => files.get(s.path) as TFile);
    const run = () => void applyToFiles(plugin, targets).finally(() => plugin.endBulk());

    handedOff = true;
    if (!plugin.settings.confirmBulk) {
      run();
      return;
    }
    new ConfirmModal(plugin.app, {
      title: "Generate missing task IDs in vault",
      message: `This appends a 🆔 ID to ${summary.missing} task(s) in ${summary.affectedFiles} file(s). Existing IDs are never changed. Consider committing or backing up your vault first.`,
      stats: [
        { label: "Affected files", value: summary.affectedFiles },
        { label: "Tasks without ID", value: summary.missing },
        { label: "Existing IDs", value: summary.existing },
        { label: "Duplicate IDs", value: summary.duplicates.size },
      ],
      confirmText: `Add ${summary.missing} ID(s)`,
      onConfirm: run,
      onCancel: () => plugin.endBulk(),
    }).open();
  } finally {
    if (!handedOff) plugin.endBulk();
  }
}

async function applyToFiles(plugin: TaskIdPlugin, files: TFile[]): Promise<void> {
  const eligible = (t: Parameters<typeof needsId>[0]) => needsId(t, plugin.settings);
  const nextId = () => plugin.nextId();
  let added = 0;
  let failed = 0;

  for (const file of files) {
    if (!isPathIncluded(file.path, plugin.settings)) continue;
    try {
      // Looked up per file: a leaf can switch to another file while earlier files are processed.
      const editor = openSourceEditors(plugin).get(file.path);
      if (editor) {
        // Open files are edited through the editor so undo and cursor position are preserved.
        const insertions = planInsertions(editor.getValue(), eligible, nextId);
        if (insertions.length > 0) editorInsert(editor, insertions);
        added += insertions.length;
      } else {
        // vault.process is an atomic read-modify-write on the latest file content.
        await plugin.app.vault.process(file, (data) => {
          const result = addMissingIds(data, eligible, nextId);
          added += result.insertions.length;
          return result.text;
        });
      }
    } catch (err) {
      failed++;
      console.error(`Task ID: failed to process ${file.path}`, err);
    }
  }
  new Notice(`Task ID: added ${added} ID(s)` + (failed ? `, ${failed} file(s) failed (see console).` : "."));
}
