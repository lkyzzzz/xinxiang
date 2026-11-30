/**
 * 本地情绪识别引擎
 *
 * 完全在浏览器端运行，不依赖任何外部接口：
 *  1. 词库匹配（最长优先 + 区间遮罩，避免「烦躁」被「烦」重复计分）
 *  2. 否定词处理：「不开心」记到「悲伤」而不是「快乐」
 *  3. 程度副词缩放：「非常」「太」放大，「有点」「稍微」减弱
 *  4. emoji 加权
 *  5. 输出情绪、置信度、命中关键词，以及愉悦度 / 能量两个维度
 */

export const EMOTIONS = ["平静", "快乐", "悲伤", "焦虑", "愤怒"] as const;

export type Emotion = (typeof EMOTIONS)[number];

export interface EmotionMotion {
  /** 动画整体速度系数 */
  speed: number;
  /** 流动曲线振幅 */
  amplitude: number;
  /** 曲线层数 */
  layers: number;
  /** 粒子数量 */
  particles: number;
  /** 粒子运动方式 */
  mode: "drift" | "rise" | "fall" | "jitter" | "pulse";
  /** 中央光球强度 */
  glow: number;
}

export interface EmotionProfile {
  emoji: string;
  /** 情绪的一句话解读 */
  hint: string;
  /** 主色（用于光晕、曲线、粒子） */
  palette: [string, string, string];
  /** 画布背景渐变色 */
  background: [string, string];
  /** 愉悦度 -1 ~ 1 */
  valence: number;
  /** 能量 0 ~ 1 */
  energy: number;
  motion: EmotionMotion;
}

export const PROFILES: Record<Emotion, EmotionProfile> = {
  平静: {
    emoji: "🌿",
    hint: "像水面慢慢合拢，一切都回到自己的节奏。",
    palette: ["#5b86c4", "#79c8c0", "#c9dcef"],
    background: ["#0d1424", "#132030"],
    valence: 0.4,
    energy: 0.24,
    motion: { speed: 0.3, amplitude: 10, layers: 5, particles: 55, mode: "drift", glow: 0.9 },
  },
  快乐: {
    emoji: "☀️",
    hint: "光在上浮，连空气都是轻的。",
    palette: ["#ffb347", "#ff6f91", "#ffe28a"],
    background: ["#241428", "#3a1b2c"],
    valence: 0.88,
    energy: 0.82,
    motion: { speed: 0.8, amplitude: 20, layers: 6, particles: 88, mode: "rise", glow: 1.25 },
  },
  悲伤: {
    emoji: "🌧️",
    hint: "有些重量需要被放下，而不是被解决。",
    palette: ["#344b83", "#7189b8", "#a6b9d4"],
    background: ["#0a1020", "#141a30"],
    valence: -0.72,
    energy: 0.2,
    motion: { speed: 0.36, amplitude: 14, layers: 4, particles: 72, mode: "fall", glow: 0.62 },
  },
  焦虑: {
    emoji: "🌫️",
    hint: "思绪在打转，先让它转，再慢慢减速。",
    palette: ["#9b65bd", "#e27c9b", "#f3b46b"],
    background: ["#1a1226", "#221428"],
    valence: -0.44,
    energy: 0.7,
    motion: { speed: 1.45, amplitude: 26, layers: 7, particles: 95, mode: "jitter", glow: 0.95 },
  },
  愤怒: {
    emoji: "🔥",
    hint: "火是有形状的，看见它，就有了距离。",
    palette: ["#b83250", "#ed684f", "#ffb05c"],
    background: ["#1c0f18", "#2b1013"],
    valence: -0.76,
    energy: 0.95,
    motion: { speed: 1.05, amplitude: 22, layers: 5, particles: 78, mode: "pulse", glow: 1.15 },
  },
};

type Lexicon = Record<Emotion, Record<string, number>>;

const LEXICON: Lexicon = {
  平静: {
    平静: 3,
    安静: 2.5,
    宁静: 2.8,
    平和: 2.6,
    放松: 2.6,
    舒适: 2.2,
    舒服: 2.2,
    淡定: 2.2,
    坦然: 2.2,
    安宁: 2.6,
    安定: 2,
    舒缓: 2,
    放空: 2,
    沉稳: 2,
    安稳: 2,
    悠闲: 2,
    惬意: 2.2,
    温柔: 1.6,
    安心: 2.2,
    踏实: 2,
    静下来: 2.2,
    慢下来: 2,
    自在: 2,
    岁月静好: 2.8,
    心如止水: 3,
  },
  快乐: {
    开心: 3,
    高兴: 3,
    快乐: 3,
    兴奋: 2.5,
    喜悦: 3,
    愉快: 3,
    幸福: 3,
    满足: 2.5,
    惊喜: 2.5,
    期待: 2,
    感动: 2.2,
    美滋滋: 2.4,
    开森: 2.5,
    乐观: 1.6,
    爽: 1.6,
    棒: 1.3,
    赞: 1.3,
    大笑: 2.5,
    哈哈: 2.2,
    好棒: 2.5,
    太棒: 2.5,
    顺利: 2,
    喜欢: 1.8,
    热爱: 2.2,
    温暖: 1.8,
    甜蜜: 2.2,
    骄傲: 2,
    成就: 2,
    感激: 2.2,
    感谢: 1.8,
    幸运: 2,
    治愈: 2,
    笑: 1.2,
  },
  悲伤: {
    难过: 3,
    悲伤: 3,
    伤心: 3,
    低落: 2.5,
    沮丧: 2.8,
    失落: 2.6,
    想哭: 3,
    眼泪: 2.4,
    委屈: 2.6,
    孤独: 2.6,
    寂寞: 2.4,
    遗憾: 2.2,
    后悔: 2.2,
    失望: 2.6,
    心碎: 3,
    无力: 2.4,
    空虚: 2.4,
    疲惫: 2.2,
    难受: 2.8,
    郁闷: 2.8,
    压抑: 2.6,
    痛苦: 2.8,
    绝望: 3,
    无助: 2.6,
    心塞: 2.4,
    想念: 1.8,
    告别: 2,
    失去: 2.4,
    哭: 2.2,
    累: 1.4,
    叹: 1,
  },
  焦虑: {
    焦虑: 3,
    紧张: 2.8,
    担心: 2.6,
    不安: 2.6,
    害怕: 2.6,
    恐惧: 2.8,
    压力: 2.4,
    慌张: 2.4,
    心慌: 2.6,
    烦躁: 2.4,
    着急: 2.2,
    迷茫: 2,
    犹豫: 1.8,
    失眠: 2.6,
    睡不着: 2.6,
    忐忑: 2.4,
    内耗: 2.6,
    纠结: 1.8,
    来不及: 2,
    喘不过气: 2.8,
    失控: 2.4,
    崩溃: 2.4,
    焦躁: 2.6,
    心烦: 2.2,
    恐慌: 2.8,
    发愁: 2.4,
    不知所措: 2.6,
    提心吊胆: 2.6,
    可怕: 2.2,
    慌: 1.8,
  },
  愤怒: {
    生气: 3,
    愤怒: 3,
    恼火: 2.8,
    火大: 2.8,
    讨厌: 2.2,
    厌烦: 2.2,
    气死: 3,
    暴躁: 2.8,
    不耐烦: 2.4,
    反感: 2.2,
    怒吼: 2.8,
    抓狂: 2.6,
    不公平: 2.2,
    凭什么: 2.2,
    无语: 1.6,
    忍不了: 2.4,
    气人: 2.4,
    不爽: 2,
    憋屈: 2.2,
    烦: 1.4,
  },
};

/** 常见搭配造成的误判：「麻烦」「积累」并不表达情绪 */
const IGNORE_PREFIX: Record<string, string[]> = {
  烦: ["麻"],
  累: ["积"],
  爽: ["凉", "秋"],
};

const NEGATIONS = ["不太", "并不", "毫不", "毫无", "没有", "从不", "不够", "不", "没", "别", "无", "未"];

const INTENSIFIERS: Array<[string, number]> = [
  ["超级", 1.8],
  ["非常", 1.7],
  ["特别", 1.7],
  ["极其", 1.8],
  ["十分", 1.6],
  ["真的", 1.5],
  ["太", 1.6],
  ["超", 1.5],
  ["很", 1.5],
  ["巨", 1.6],
  ["贼", 1.6],
  ["最", 1.5],
  ["好", 1.3],
];

const SOFTENERS: Array<[string, number]> = [
  ["一点点", 0.5],
  ["有点", 0.55],
  ["有些", 0.6],
  ["稍微", 0.6],
  ["稍稍", 0.6],
  ["略", 0.6],
  ["稍", 0.65],
];

const OPPOSITE: Record<Emotion, Emotion> = {
  平静: "焦虑",
  快乐: "悲伤",
  悲伤: "快乐",
  焦虑: "平静",
  愤怒: "平静",
};

const EMOJI_SIGNALS: Array<[string, Emotion, number]> = [
  ["😊", "快乐", 3],
  ["😄", "快乐", 3],
  ["😁", "快乐", 3],
  ["🥰", "快乐", 3],
  ["😍", "快乐", 3],
  ["😆", "快乐", 3],
  ["🎉", "快乐", 3],
  ["✨", "快乐", 1.2],
  ["😢", "悲伤", 3],
  ["😭", "悲伤", 3],
  ["🥲", "悲伤", 2.5],
  ["😔", "悲伤", 2.5],
  ["💔", "悲伤", 3],
  ["😡", "愤怒", 3],
  ["😠", "愤怒", 3],
  ["🤬", "愤怒", 3],
  ["😤", "愤怒", 2.5],
  ["😰", "焦虑", 3],
  ["😨", "焦虑", 3],
  ["😟", "焦虑", 2.5],
  ["😖", "焦虑", 2.5],
  ["😱", "焦虑", 3],
  ["😌", "平静", 3],
  ["🌿", "平静", 2],
  ["🍃", "平静", 2],
  ["😐", "平静", 1.5],
];

interface KeywordEntry {
  word: string;
  emotion: Emotion;
  weight: number;
}

/** 关键词按长度倒序，保证「烦躁」先于「烦」被匹配 */
const KEYWORDS: KeywordEntry[] = EMOTIONS.flatMap((emotion) =>
  Object.entries(LEXICON[emotion]).map(([word, weight]) => ({ word, emotion, weight })),
).sort((a, b) => b.word.length - a.word.length);

export interface EmotionAnalysis {
  emotion: Emotion;
  /** 0 ~ 1，文本证据越充分越高 */
  confidence: number;
  /** 各情绪归一化占比，和为 1 */
  scores: Record<Emotion, number>;
  /** 命中的关键词（含 emoji），按贡献排序 */
  keywords: string[];
  /** 愉悦度 -1 ~ 1 */
  valence: number;
  /** 能量 0 ~ 1 */
  energy: number;
  /** 命中的信号数量 */
  matched: number;
}

const EMPTY_SCORES: Record<Emotion, number> = {
  平静: 0,
  快乐: 0,
  悲伤: 0,
  焦虑: 0,
  愤怒: 0,
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/** 读取关键词前面的否定 / 程度修饰 */
function modifierFor(text: string, index: number) {
  const before = text.slice(Math.max(0, index - 5), index);

  let negated = false;
  let negation = "";
  for (const word of NEGATIONS) {
    if (before.endsWith(word)) {
      negated = true;
      negation = word;
      break;
    }
  }

  const window = negated ? before.slice(0, before.length - negation.length) : before;

  let factor = 1;
  for (const [word, value] of INTENSIFIERS) {
    if (window.endsWith(word)) {
      factor *= value;
      break;
    }
  }
  for (const [word, value] of SOFTENERS) {
    if (window.endsWith(word)) {
      factor *= value;
      break;
    }
  }

  return { negated, negation, factor };
}

export function analyzeEmotion(text: string): EmotionAnalysis {
  const source = text.trim();
  const scores: Record<Emotion, number> = { ...EMPTY_SCORES };
  const hits: Array<{ label: string; weight: number }> = [];
  const used = new Uint8Array(source.length);
  let matched = 0;

  for (const entry of KEYWORDS) {
    let index = source.indexOf(entry.word);

    while (index !== -1) {
      const end = index + entry.word.length;
      let free = true;
      for (let i = index; i < end; i += 1) {
        if (used[i]) {
          free = false;
          break;
        }
      }

      if (free) {
        const prefixes = IGNORE_PREFIX[entry.word];
        const ignored =
          prefixes?.some((prefix) => source.slice(Math.max(0, index - prefix.length), index) === prefix) ?? false;

        if (!ignored) {
          for (let i = index; i < end; i += 1) used[i] = 1;

          const { negated, negation, factor } = modifierFor(source, index);
          const weight = entry.weight * factor;

          if (negated) {
            // 「不开心」→ 悲伤；「不生气」→ 平静
            scores[OPPOSITE[entry.emotion]] += weight * 0.6;
            hits.push({ label: `${negation}${entry.word}`, weight: weight * 0.6 });
          } else {
            scores[entry.emotion] += weight;
            hits.push({ label: entry.word, weight });
          }
          matched += 1;
        }
      }

      index = source.indexOf(entry.word, end);
    }
  }

  for (const [emoji, emotion, weight] of EMOJI_SIGNALS) {
    const count = source.split(emoji).length - 1;
    if (count > 0) {
      const value = weight * Math.min(count, 3);
      scores[emotion] += value;
      hits.push({ label: emoji, weight: value });
      matched += count;
    }
  }

  const total = EMOTIONS.reduce((sum, emotion) => sum + scores[emotion], 0);

  if (total < 0.5) {
    return {
      emotion: "平静",
      confidence: 0.2,
      scores: { 平静: 1, 快乐: 0, 悲伤: 0, 焦虑: 0, 愤怒: 0 },
      keywords: [],
      valence: PROFILES.平静.valence,
      energy: PROFILES.平静.energy,
      matched: 0,
    };
  }

  let dominant: Emotion = "平静";
  for (const emotion of EMOTIONS) {
    if (scores[emotion] > scores[dominant]) dominant = emotion;
  }

  const normalized = { ...EMPTY_SCORES };
  for (const emotion of EMOTIONS) normalized[emotion] = scores[emotion] / total;

  const share = normalized[dominant];
  const evidence = Math.min(1, total / 10);
  const confidence = clamp(0.4 * share + 0.6 * share * (0.5 + 0.5 * evidence), 0, 0.95);

  const keywords = Array.from(new Set(hits.sort((a, b) => b.weight - a.weight).map((hit) => hit.label))).slice(0, 6);

  let valence = 0;
  let energy = 0;
  for (const emotion of EMOTIONS) {
    valence += normalized[emotion] * PROFILES[emotion].valence;
    energy += normalized[emotion] * PROFILES[emotion].energy;
  }

  const exclaims = (source.match(/[!！]/g) ?? []).length;
  const ellipses = (source.match(/…|\.{3}/g) ?? []).length;
  energy = clamp(energy + Math.min(0.14, exclaims * 0.04) - Math.min(0.1, ellipses * 0.03), 0, 1);

  return {
    emotion: dominant,
    confidence: Math.round(confidence * 100) / 100,
    scores: normalized,
    keywords,
    valence: Math.round(valence * 100) / 100,
    energy: Math.round(energy * 100) / 100,
    matched,
  };
}

/** 把 0~1 的置信度翻译成便于阅读的描述 */
export function describeConfidence(confidence: number) {
  if (confidence >= 0.75) return "识别明确";
  if (confidence >= 0.55) return "较为明显";
  if (confidence >= 0.4) return "略显倾向";
  return "信号较弱";
}
