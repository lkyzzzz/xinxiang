import { EMOTIONS, type Emotion } from "./emotion";

export interface ArtEntry {
  id: string;
  createdAt: string;
  emotion: Emotion;
  text: string;
  seed: number;
  /** JPEG dataURL，用于画廊缩略图 */
  thumbnail: string;
  confidence: number;
  keywords: string[];
  /** auto = 自动识别，manual = 用户自己选的情绪 */
  source?: "auto" | "manual";
  /** llm = DeepSeek 识别，local = 本地词库 */
  engine?: "llm" | "local";
  /** 模型给出的判断依据 */
  reason?: string;
}

/** 最多保留的条目数，避免 localStorage 被撑爆 */
export const MAX_ENTRIES = 40;

const STORAGE_KEY = "xinxiang.entries.v1";

function isEmotion(value: unknown): value is Emotion {
  return typeof value === "string" && (EMOTIONS as readonly string[]).includes(value);
}

function isEntry(value: unknown): value is ArtEntry {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === "string" &&
    typeof entry.createdAt === "string" &&
    typeof entry.text === "string" &&
    typeof entry.seed === "number" &&
    typeof entry.thumbnail === "string" &&
    typeof entry.confidence === "number" &&
    Array.isArray(entry.keywords) &&
    isEmotion(entry.emotion)
  );
}

export function loadEntries(): ArtEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isEntry)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}

export interface PersistResult {
  entries: ArtEntry[];
  /** 因为容量不足被丢弃的条目数 */
  dropped: number;
  ok: boolean;
}

/**
 * 写入本地存储。容量不足时从最旧的条目开始丢弃，直到写得下为止。
 * 一条都写不下时不清空已有数据，返回 ok: false 交给 UI 提示。
 */
export function persistEntries(next: ArtEntry[]): PersistResult {
  if (next.length === 0) {
    try {
      localStorage.setItem(STORAGE_KEY, "[]");
      return { entries: [], dropped: 0, ok: true };
    } catch {
      return { entries: [], dropped: 0, ok: false };
    }
  }

  let list = next.slice(0, MAX_ENTRIES);
  let dropped = Math.max(0, next.length - MAX_ENTRIES);

  while (list.length > 0) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
      return { entries: list, dropped, ok: true };
    } catch {
      list = list.slice(0, list.length - 1);
      dropped += 1;
    }
  }

  return { entries: next.slice(0, 0), dropped, ok: false };
}

export function clearEntries() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // 忽略：隐私模式下可能不可写
  }
}

export function createEntry(input: Omit<ArtEntry, "id" | "createdAt">): ArtEntry {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  return {
    ...input,
    id: random,
    createdAt: new Date().toISOString(),
  };
}

export interface EntrySummary {
  total: number;
  counts: Record<Emotion, number>;
  top: Emotion | null;
  /** 最近 7 天记录数 */
  recent: number;
}

export function summarizeEntries(entries: ArtEntry[]): EntrySummary {
  const counts: Record<Emotion, number> = { 平静: 0, 快乐: 0, 悲伤: 0, 焦虑: 0, 愤怒: 0 };
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  let recent = 0;

  for (const entry of entries) {
    counts[entry.emotion] += 1;
    if (Date.parse(entry.createdAt) >= weekAgo) recent += 1;
  }

  let top: Emotion | null = null;
  for (const emotion of EMOTIONS) {
    if (counts[emotion] > 0 && (top === null || counts[emotion] > counts[top])) top = emotion;
  }

  return { total: entries.length, counts, top, recent };
}
