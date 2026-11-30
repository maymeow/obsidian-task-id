export type GenerationTrigger = "leave-line" | "debounce" | "save";

export interface TaskIdSettings {
  autoGenerate: boolean;
  trigger: GenerationTrigger;
  idLength: number;
  debounceMs: number;
  /** Tag without the leading `#`. Empty means "no tag required". */
  requiredTag: string;
  /** Vault-relative folder paths. Empty means the whole vault. */
  includedFolders: string[];
  excludedFolders: string[];
  processCompleted: boolean;
  confirmBulk: boolean;
}

export const ID_LENGTH_MIN = 4;
export const ID_LENGTH_MAX = 32;
export const DEBOUNCE_MIN = 200;
export const DEBOUNCE_MAX = 60_000;

export const DEFAULT_SETTINGS: TaskIdSettings = {
  autoGenerate: true,
  trigger: "leave-line",
  idLength: 6,
  debounceMs: 1000,
  requiredTag: "",
  includedFolders: [],
  excludedFolders: [],
  processCompleted: false,
  confirmBulk: true,
};

const TRIGGERS: readonly GenerationTrigger[] = ["leave-line", "debounce", "save"];

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function normalizeTag(tag: string): string {
  return tag.trim().replace(/^#+/, "").trim();
}

export function normalizeFolder(folder: string): string {
  return folder.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

function normalizeFolderList(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : typeof value === "string" ? value.split(/\r?\n/) : [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const folder = normalizeFolder(item);
    if (folder && !out.includes(folder)) out.push(folder);
  }
  return out;
}

/** Validates persisted data; unknown or invalid values fall back to defaults. */
export function normalizeSettings(raw: unknown): TaskIdSettings {
  const data = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const bool = (key: keyof TaskIdSettings): boolean =>
    typeof data[key] === "boolean" ? (data[key] as boolean) : (DEFAULT_SETTINGS[key] as boolean);

  return {
    autoGenerate: bool("autoGenerate"),
    trigger: TRIGGERS.includes(data.trigger as GenerationTrigger)
      ? (data.trigger as GenerationTrigger)
      : DEFAULT_SETTINGS.trigger,
    idLength: clampInt(data.idLength, ID_LENGTH_MIN, ID_LENGTH_MAX, DEFAULT_SETTINGS.idLength),
    debounceMs: clampInt(data.debounceMs, DEBOUNCE_MIN, DEBOUNCE_MAX, DEFAULT_SETTINGS.debounceMs),
    requiredTag: typeof data.requiredTag === "string" ? normalizeTag(data.requiredTag) : "",
    includedFolders: normalizeFolderList(data.includedFolders),
    excludedFolders: normalizeFolderList(data.excludedFolders),
    processCompleted: bool("processCompleted"),
    confirmBulk: bool("confirmBulk"),
  };
}
