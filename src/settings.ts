import { type App, PluginSettingTab, Setting, setIcon } from "obsidian";
import type TaskIdPlugin from "./main";
import {
  DEBOUNCE_MAX,
  DEBOUNCE_MIN,
  type GenerationTrigger,
  ID_LENGTH_MAX,
  ID_LENGTH_MIN,
  normalizeSettings,
} from "./types";

const REPO_URL = "https://github.com/maymeow/obsidian-task-id";

const TRIGGER_LABELS: Record<GenerationTrigger, string> = {
  "leave-line": "On leaving task line",
  debounce: "After typing stops",
  save: "On file save",
};

/** Reads `fundingUrl` from the manifest (a string or a `{ name: url }` map) and prefers a Ko-fi link. */
export function fundingLink(manifest: object): { name: string; url: string } | null {
  const funding = (manifest as { fundingUrl?: unknown }).fundingUrl;
  const entries: [string, string][] =
    typeof funding === "string"
      ? [["", funding]]
      : funding && typeof funding === "object"
        ? Object.entries(funding).filter((e): e is [string, string] => typeof e[1] === "string")
        : [];
  const valid = entries.filter(([, url]) => /^https:\/\//.test(url));
  if (valid.length === 0) return null;
  const [name, url] = valid.find(([, u]) => u.includes("ko-fi.com")) ?? valid[0];
  return { name: url.includes("ko-fi.com") ? "Ko-fi" : name || "Support", url };
}

export class TaskIdSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: TaskIdPlugin,
  ) {
    super(app, plugin);
  }

  override display(): void {
    const { containerEl } = this;
    containerEl.empty();
    this.renderGeneration(containerEl);
    this.renderFiltering(containerEl);
    this.renderSafety(containerEl);
    this.renderAbout(containerEl);
  }

  private async save(): Promise<void> {
    await this.plugin.saveSettings();
  }

  private renderGeneration(el: HTMLElement): void {
    const s = this.plugin.settings;
    new Setting(el).setName("Generation").setHeading();

    new Setting(el)
      .setName("Automatic ID generation")
      .setDesc("Append an ID to tasks you create or edit. Commands work even when this is off.")
      .addToggle((t) =>
        t.setValue(s.autoGenerate).onChange(async (v) => {
          s.autoGenerate = v;
          await this.save();
        }),
      );

    new Setting(el)
      .setName("Generation trigger")
      .setDesc("When an edited task receives its ID. IDs are never inserted into a line while you are typing in it, except in the “after typing stops” and “on file save” modes.")
      .addDropdown((d) => {
        for (const [value, label] of Object.entries(TRIGGER_LABELS)) d.addOption(value, label);
        d.setValue(s.trigger).onChange(async (v) => {
          s.trigger = v as GenerationTrigger;
          await this.save();
          this.display();
        });
      });

    if (s.trigger === "debounce") {
      new Setting(el)
        .setName("Debounce interval")
        .setDesc(`Milliseconds without typing before IDs are added (${DEBOUNCE_MIN}–${DEBOUNCE_MAX}).`)
        .addText((t) => {
          t.inputEl.type = "number";
          t.setValue(String(s.debounceMs)).onChange(async (v) => {
            s.debounceMs = normalizeSettings({ ...s, debounceMs: v }).debounceMs;
            await this.save();
          });
        });
    }

    new Setting(el)
      .setName("ID length")
      .setDesc(`Length of new IDs (${ID_LENGTH_MIN}–${ID_LENGTH_MAX}). Existing IDs of any length are kept as they are.`)
      .addSlider((sl) =>
        sl
          .setLimits(ID_LENGTH_MIN, ID_LENGTH_MAX, 1)
          .setValue(s.idLength)
          .setDynamicTooltip()
          .onChange(async (v) => {
            s.idLength = v;
            await this.save();
          }),
      );
  }

  private renderFiltering(el: HTMLElement): void {
    const s = this.plugin.settings;
    new Setting(el).setName("Filtering").setHeading();

    new Setting(el)
      .setName("Required tag")
      .setDesc("Only tasks with this tag (or a nested tag below it) receive IDs, e.g. #morgen. Leave empty for all tasks.")
      .addText((t) =>
        t
          .setPlaceholder("#morgen")
          .setValue(s.requiredTag ? `#${s.requiredTag}` : "")
          .onChange(async (v) => {
            s.requiredTag = v;
            await this.save();
          }),
      );

    this.folderList(el, "Included folders", "One folder per line. Leave empty to include the whole vault.", "includedFolders");
    this.folderList(el, "Excluded folders", "One folder per line. Takes precedence over included folders.", "excludedFolders");

    new Setting(el)
      .setName("Process completed tasks")
      .setDesc("Also add IDs to completed ([x]) and cancelled ([-]) tasks.")
      .addToggle((t) =>
        t.setValue(s.processCompleted).onChange(async (v) => {
          s.processCompleted = v;
          await this.save();
        }),
      );
  }

  private folderList(el: HTMLElement, name: string, desc: string, key: "includedFolders" | "excludedFolders"): void {
    const s = this.plugin.settings;
    new Setting(el)
      .setName(name)
      .setDesc(desc)
      .addTextArea((t) => {
        t.inputEl.rows = 3;
        t.setPlaceholder("Folder/Subfolder")
          .setValue(s[key].join("\n"))
          .onChange(async (v) => {
            s[key] = v.split(/\r?\n/);
            await this.save();
          });
      });
  }

  private renderSafety(el: HTMLElement): void {
    const s = this.plugin.settings;
    new Setting(el).setName("Safety").setHeading();
    new Setting(el)
      .setName("Confirm bulk operations")
      .setDesc("Ask before adding IDs to more than one task at once.")
      .addToggle((t) =>
        t.setValue(s.confirmBulk).onChange(async (v) => {
          s.confirmBulk = v;
          await this.save();
        }),
      );
  }

  private renderAbout(el: HTMLElement): void {
    const manifest = this.plugin.manifest;
    new Setting(el).setName("About").setHeading();

    const card = el.createDiv({ cls: "task-id-about" });
    const header = card.createDiv({ cls: "task-id-about__header" });
    setIcon(header.createDiv({ cls: "task-id-about__logo" }), "fingerprint");

    const titles = header.createDiv();
    const titleRow = titles.createDiv({ cls: "task-id-about__title-row" });
    titleRow.createSpan({ cls: "task-id-about__title", text: manifest.name });
    titleRow.createSpan({ cls: "task-id-about__version", text: `v${manifest.version}` });
    const byline = titles.createDiv({ cls: "task-id-about__byline" });
    byline.appendText("by ");
    if (manifest.authorUrl) byline.createEl("a", { text: manifest.author, href: manifest.authorUrl });
    else byline.appendText(manifest.author);

    card.createEl("p", {
      cls: "task-id-about__desc",
      text: "Gives every Markdown task a unique, Tasks-compatible ID so tools like Morgen can keep track of it. One job, done safely: existing IDs are never changed or removed.",
    });

    const example = card.createDiv({ cls: "task-id-about__example" });
    example.createSpan({ text: "- [ ] Update server #morgen " });
    example.createSpan({ cls: "task-id-about__example-id", text: "🆔 a7x9k2" });

    const chips = card.createDiv({ cls: "task-id-about__chips" });
    for (const [icon, text] of [
      ["shield-check", "Never overwrites IDs"],
      ["wifi-off", "No network, no telemetry"],
      ["puzzle", "Works without Tasks"],
    ]) {
      const chip = chips.createDiv({ cls: "task-id-about__chip" });
      setIcon(chip.createSpan(), icon);
      chip.createSpan({ text });
    }

    const actions = card.createDiv({ cls: "task-id-about__actions" });
    this.linkButton(actions, "github", "GitHub", REPO_URL);
    this.linkButton(actions, "bug", "Report an issue", `${REPO_URL}/issues`);
    this.linkButton(actions, "file-text", "Changelog", `${REPO_URL}/blob/main/CHANGELOG.md`);

    const funding = fundingLink(manifest);
    if (funding) {
      const support = card.createDiv({ cls: "task-id-about__support" });
      const text = support.createDiv({ cls: "task-id-about__support-text" });
      text.createDiv({ cls: "task-id-about__support-title", text: "Enjoying Task ID?" });
      text.createDiv({ text: "It is free and open source. If it saves you time, you can buy me a coffee." });
      const button = this.linkButton(support, "coffee", `Support on ${funding.name}`, funding.url);
      button.addClass("task-id-about__kofi");
    }
  }

  private linkButton(parent: HTMLElement, icon: string, text: string, url: string): HTMLAnchorElement {
    const a = parent.createEl("a", { cls: "task-id-about__button", href: url });
    a.setAttr("target", "_blank");
    a.setAttr("rel", "noopener");
    setIcon(a.createSpan({ cls: "task-id-about__button-icon" }), icon);
    a.createSpan({ text });
    return a;
  }
}
