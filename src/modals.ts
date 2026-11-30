import { type App, Modal, Setting } from "obsidian";
import type { DuplicateLocation } from "./services/id-index";

export interface Stat {
  label: string;
  value: number | string;
}

function renderStats(container: HTMLElement, stats: readonly Stat[]): void {
  const grid = container.createDiv({ cls: "task-id-stats" });
  for (const stat of stats) {
    const cell = grid.createDiv({ cls: "task-id-stat" });
    cell.createDiv({ cls: "task-id-stat__value", text: String(stat.value) });
    cell.createDiv({ cls: "task-id-stat__label", text: stat.label });
  }
}

export class ConfirmModal extends Modal {
  private confirmed = false;

  constructor(
    app: App,
    private readonly opts: {
      title: string;
      message: string;
      stats?: Stat[];
      confirmText: string;
      onConfirm: () => void;
      onCancel?: () => void;
    },
  ) {
    super(app);
  }

  override onOpen(): void {
    this.titleEl.setText(this.opts.title);
    this.contentEl.createEl("p", { text: this.opts.message });
    if (this.opts.stats) renderStats(this.contentEl, this.opts.stats);
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText(this.opts.confirmText)
          .setCta()
          .onClick(() => {
            this.confirmed = true;
            this.close();
          }),
      );
  }

  override onClose(): void {
    this.contentEl.empty();
    if (this.confirmed) this.opts.onConfirm();
    else this.opts.onCancel?.();
  }
}

export class StatsModal extends Modal {
  constructor(
    app: App,
    private readonly title: string,
    private readonly note: string,
    private readonly stats: Stat[],
  ) {
    super(app);
  }

  override onOpen(): void {
    this.titleEl.setText(this.title);
    renderStats(this.contentEl, this.stats);
    this.contentEl.createEl("p", { cls: "task-id-muted", text: this.note });
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}

export class DuplicatesModal extends Modal {
  constructor(
    app: App,
    private readonly duplicates: Map<string, DuplicateLocation[]>,
  ) {
    super(app);
  }

  override onOpen(): void {
    const { contentEl } = this;
    this.titleEl.setText("Duplicate task IDs");
    if (this.duplicates.size === 0) {
      contentEl.createEl("p", { text: "No duplicate task IDs found." });
      return;
    }
    contentEl.createEl("p", {
      cls: "task-id-muted",
      text: `${this.duplicates.size} duplicate ID(s). Nothing was changed. Click a location to open it and fix it manually.`,
    });
    const list = contentEl.createDiv({ cls: "task-id-duplicates" });
    const sorted = [...this.duplicates.entries()].sort(([a], [b]) => a.localeCompare(b));
    for (const [id, locations] of sorted) {
      const group = list.createDiv({ cls: "task-id-duplicate" });
      group.createEl("code", { text: `🆔 ${id}` });
      const ul = group.createEl("ul");
      for (const loc of locations) {
        const link = ul.createEl("li").createEl("a", { text: `${loc.path}:${loc.line + 1}`, href: "#" });
        link.addEventListener("click", (evt) => {
          evt.preventDefault();
          this.close();
          void this.app.workspace.openLinkText(loc.path, "", false, { eState: { line: loc.line } });
        });
      }
    }
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}
