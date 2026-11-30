import { Notice, Plugin, TAbstractFile, TFile } from "obsidian";
import { registerCommands } from "./commands";
import { createTaskObserver, type ObserverHost, type TaskObserver } from "./editor/task-observer";
import { generateUniqueId } from "./services/id-generator";
import { extractIds, IdIndex } from "./services/id-index";
import { TaskIdSettingTab } from "./settings";
import { normalizeSettings, type TaskIdSettings } from "./types";

const REINDEX_DELAY_MS = 500;

function isMarkdown(file: TAbstractFile): file is TFile {
  return file instanceof TFile && file.extension === "md";
}

export default class TaskIdPlugin extends Plugin implements ObserverHost {
  override settings!: TaskIdSettings;
  private readonly index = new IdIndex();
  private indexReady = false;
  private bulkRunning = false;
  private unloaded = false;
  private readonly observers = new Set<TaskObserver>();
  /** Keyed by file instance, which stays the same when the file is renamed. */
  private readonly reindexTimers = new Map<TFile, number>();

  override async onload(): Promise<void> {
    await this.loadSettings();
    this.addSettingTab(new TaskIdSettingTab(this.app, this));
    this.registerEditorExtension(createTaskObserver(this));
    registerCommands(this);

    // Vault "create" events fire for every file during startup; wait for the layout first.
    this.app.workspace.onLayoutReady(() => {
      this.registerVaultEvents();
      void this.buildIndex();
    });
  }

  override onunload(): void {
    this.unloaded = true;
    for (const timer of this.reindexTimers.values()) window.clearTimeout(timer);
    this.reindexTimers.clear();
    this.observers.clear();
  }

  async loadSettings(): Promise<void> {
    this.settings = normalizeSettings(await this.loadData());
  }

  async saveSettings(): Promise<void> {
    // Normalize in place: the settings tab and the editor observer hold references to this object.
    Object.assign(this.settings, normalizeSettings(this.settings));
    await this.saveData(this.settings);
  }

  // ObserverHost

  isIndexReady(): boolean {
    return this.indexReady;
  }

  nextId(): string {
    const id = generateUniqueId(this.settings.idLength, (candidate) => this.index.isTaken(candidate));
    // Reserve immediately: the file containing it is re-indexed only after it is saved.
    this.index.reserve(id);
    return id;
  }

  registerObserver(observer: TaskObserver): void {
    this.observers.add(observer);
  }

  unregisterObserver(observer: TaskObserver): void {
    this.observers.delete(observer);
  }

  // Commands helpers

  ensureIndexReady(): boolean {
    if (!this.indexReady) new Notice("Task ID: still indexing existing IDs, please try again in a moment.");
    return this.indexReady;
  }

  beginBulk(): boolean {
    if (this.bulkRunning) return false;
    this.bulkRunning = true;
    return true;
  }

  endBulk(): void {
    this.bulkRunning = false;
  }

  // Index

  private async buildIndex(): Promise<void> {
    const files = this.app.vault.getMarkdownFiles();
    for (let i = 0; i < files.length; i++) {
      if (this.unloaded) return;
      await this.indexFile(files[i]);
      // Yield regularly so a large vault does not block the UI.
      if (i % 50 === 49) await new Promise((r) => window.setTimeout(r, 0));
    }
    this.indexReady = true;
  }

  private async indexFile(file: TFile): Promise<void> {
    try {
      const text = await this.app.vault.cachedRead(file);
      // The file may have been deleted or renamed (also to a non-Markdown file) meanwhile.
      if (isMarkdown(file) && this.app.vault.getAbstractFileByPath(file.path) === file) {
        this.index.setFile(file.path, extractIds(text));
      }
    } catch (err) {
      console.error(`Task ID: could not index ${file.path}`, err);
    }
  }

  private scheduleReindex(file: TFile): void {
    const existing = this.reindexTimers.get(file);
    if (existing !== undefined) window.clearTimeout(existing);
    this.reindexTimers.set(
      file,
      window.setTimeout(() => {
        this.reindexTimers.delete(file);
        void this.indexFile(file);
      }, REINDEX_DELAY_MS),
    );
  }

  private registerVaultEvents(): void {
    const { vault } = this.app;
    this.registerEvent(
      vault.on("create", (file) => {
        if (isMarkdown(file)) this.scheduleReindex(file);
      }),
    );
    this.registerEvent(
      vault.on("modify", (file) => {
        if (!isMarkdown(file)) return;
        this.scheduleReindex(file);
        if (this.settings.trigger === "save") {
          for (const observer of this.observers) if (observer.filePath === file.path) observer.onFileSaved();
        }
      }),
    );
    this.registerEvent(
      vault.on("delete", (file) => {
        this.index.removeFile(file.path);
      }),
    );
    this.registerEvent(
      vault.on("rename", (file, oldPath) => {
        this.index.renameFile(oldPath, file.path);
        if (isMarkdown(file)) this.scheduleReindex(file);
        else this.index.removeFile(file.path);
      }),
    );
  }
}
