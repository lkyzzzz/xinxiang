import { EMOTIONS, type Emotion, type EmotionAnalysis } from "./emotion";

/**
 * 调用服务端代理 `/api/analyze`，由它去请求 DeepSeek。Key 只存在于服务端，浏览器拿不到。
 *
 * 地址来源：
 *   - 本地开发（vite dev / preview）：默认 `/api/analyze`，由 vite.config.ts 的中间件接管
 *   - 静态托管（GitHub Pages）：构建时用 `VITE_ANALYZE_ENDPOINT` 指向外部服务
 *     （Cloudflare Worker / 自建 Node）。静态产物本身不含任何服务端逻辑，
 *     没配置时直接判定为「未接入」，不会浪费请求去打一个必然 404 的地址。
 */

const configured =
  typeof import.meta.env.VITE_ANALYZE_ENDPOINT === "string"
    ? import.meta.env.VITE_ANALYZE_ENDPOINT.trim().replace(/\/+$/, "")
    : "";

export const ANALYZE_ENDPOINT = configured || (import.meta.env.DEV ? "/api/analyze" : "");

/** 当前构建产物是否有可用的分析服务 */
export const LLM_CONFIGURED = ANALYZE_ENDPOINT.length > 0;

export interface LlmAnalysis extends EmotionAnalysis {
  /** 模型给出的判断依据，一句话 */
  reason: string;
  model: string;
  engine: "llm";
}

export type LlmFailureCode = "unavailable" | "invalid" | "failed";

export class LlmError extends Error {
  code: LlmFailureCode;

  constructor(code: LlmFailureCode, message: string) {
    super(message);
    this.name = "LlmError";
    this.code = code;
  }
}

/** 服务端没配 Key（或压根没配地址）时，本次会话内不再重试，直接走本地词库 */
let disabled = !LLM_CONFIGURED;

export function isLlmDisabled() {
  return disabled;
}

function toNumber(value: unknown, fallback: number, min: number, max: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export async function analyzeWithLLM(text: string, signal?: AbortSignal): Promise<LlmAnalysis> {
  if (!LLM_CONFIGURED) throw new LlmError("unavailable", "未接入分析服务");
  if (disabled) throw new LlmError("unavailable", "服务端未配置 API Key");

  let response: Response;
  try {
    response = await fetch(ANALYZE_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new LlmError("failed", "无法连接分析服务");
  }

  if (response.status === 503) {
    disabled = true;
    throw new LlmError("unavailable", "服务端未配置 DEEPSEEK_API_KEY");
  }

  if (!response.ok) {
    throw new LlmError("failed", `分析服务返回 ${response.status}`);
  }

  let payload: Record<string, unknown>;
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    throw new LlmError("invalid", "返回内容不是合法 JSON");
  }

  const label = typeof payload.emotion === "string" ? payload.emotion : "";
  const emotion = EMOTIONS.find((item) => item === label);
  if (!emotion) throw new LlmError("invalid", "模型返回了未知的情绪标签");

  const keywords = Array.isArray(payload.keywords)
    ? payload.keywords.filter((item): item is string => typeof item === "string").slice(0, 6)
    : [];

  const scores = { 平静: 0, 快乐: 0, 悲伤: 0, 焦虑: 0, 愤怒: 0 } satisfies Record<Emotion, number>;
  scores[emotion] = 1;

  return {
    emotion,
    confidence: Math.round(toNumber(payload.confidence, 0.6, 0, 1) * 100) / 100,
    scores,
    keywords,
    valence: Math.round(toNumber(payload.valence, 0, -1, 1) * 100) / 100,
    energy: Math.round(toNumber(payload.energy, 0.5, 0, 1) * 100) / 100,
    matched: keywords.length,
    reason: typeof payload.reason === "string" ? payload.reason : "",
    model: typeof payload.model === "string" ? payload.model : "deepseek-chat",
    engine: "llm",
  };
}
