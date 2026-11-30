/**
 * DeepSeek 情绪分析内核 —— 与运行时无关。
 *
 * 这一层只依赖标准 fetch / AbortController，因此在三种宿主里都能直接跑：
 *   - vite.config.ts 的 dev / preview 中间件（本地开发）
 *   - worker/index.ts（Cloudflare Workers）
 *   - server/node.ts（任意 Node 主机）
 *
 * Key 只在这一层之后的出站请求头里出现，永远不会进客户端产物。
 */

/** 必须与 src/lib/emotion.ts 的 EMOTIONS 保持一致 */
export const EMOTIONS = ['平静', '快乐', '悲伤', '焦虑', '愤怒'] as const
export type EmotionLabel = (typeof EMOTIONS)[number]

/** 单次分析接受的文本上限（字），超出部分截断 */
export const MAX_TEXT_LENGTH = 1200

export const SYSTEM_PROMPT = `你是中文情绪分析器。阅读用户写下的一段日记，判断其中主导的情绪。
只能从这五个标签中选择一个：平静、快乐、悲伤、焦虑、愤怒。
只输出一个 JSON 对象，不要输出任何解释、Markdown 或代码块标记。格式：
{"emotion":"平静","confidence":0.0,"valence":0.0,"energy":0.0,"keywords":["词"],"reason":"依据"}
字段要求：
- confidence：0~1，情绪信号越明确越高；文本几乎没有情绪信息时低于 0.3。
- valence：愉悦度，-1（非常负面）~1（非常正面）。
- energy：能量，0（低唤醒）~1（高唤醒）。
- keywords：从原文中摘取 2~5 个真正决定你判断的词，必须是原文里出现过的字符串。
- reason：不超过 30 个汉字，说明你为什么这样判断，语气克制、不要说教。
如果文本以混合情绪为主，选择占据主导的那一个。`

export interface AnalyzeConfig {
  apiKey: string
  model: string
  baseUrl: string
  /** 上游超时，默认 20 秒 */
  timeoutMs?: number
}

export interface AnalysisPayload {
  emotion: EmotionLabel
  confidence: number
  valence: number
  energy: number
  keywords: string[]
  reason: string
}

export type AnalyzeErrorCode =
  | 'missing_key'
  | 'empty_text'
  | 'upstream_error'
  | 'request_failed'

export type AnalyzeOutcome =
  | { ok: true; data: AnalysisPayload; model: string }
  | { ok: false; status: number; error: AnalyzeErrorCode; detail?: string }

function clampNumber(value: unknown, min: number, max: number, fallback: number) {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}

function extractJson(content: string) {
  const cleaned = content
    .replace(/^\s*```(?:json)?/i, '')
    .replace(/```\s*$/i, '')
    .trim()

  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) throw new Error('no json object in response')
  return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>
}

function normalize(raw: Record<string, unknown>): AnalysisPayload {
  const emotion = EMOTIONS.find((item) => item === raw.emotion) ?? '平静'

  const keywords = Array.isArray(raw.keywords)
    ? raw.keywords
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, 6)
    : []

  const reason = typeof raw.reason === 'string' ? raw.reason.trim().slice(0, 60) : ''

  return {
    emotion,
    confidence: Math.round(clampNumber(raw.confidence, 0, 1, 0.5) * 100) / 100,
    valence: Math.round(clampNumber(raw.valence, -1, 1, 0) * 100) / 100,
    energy: Math.round(clampNumber(raw.energy, 0, 1, 0.5) * 100) / 100,
    keywords,
    reason,
  }
}

/** 把任意请求体里的 text 字段取出并规整；类型不对返回 null */
export function readTextPayload(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null
  const raw = (body as { text?: unknown }).text
  if (typeof raw !== 'string') return null
  return raw.trim().slice(0, MAX_TEXT_LENGTH)
}

export async function analyzeText(text: string, config: AnalyzeConfig): Promise<AnalyzeOutcome> {
  if (!config.apiKey) return { ok: false, status: 503, error: 'missing_key' }
  if (text.trim().length < 2) return { ok: false, status: 400, error: 'empty_text' }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? 20_000)

  try {
    const upstream = await fetch(`${config.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: text },
        ],
        response_format: { type: 'json_object' },
        temperature: 0.2,
        max_tokens: 400,
        stream: false,
      }),
      signal: controller.signal,
    })

    if (!upstream.ok) {
      // 只记录状态码与截断后的响应体，绝不打印请求头里的 Key
      const detail = (await upstream.text().catch(() => '')).slice(0, 200)
      console.warn(`[deepseek] ${upstream.status} ${detail}`)
      return {
        ok: false,
        status: 502,
        error: 'upstream_error',
        detail: String(upstream.status),
      }
    }

    const payload = (await upstream.json()) as {
      choices?: Array<{ message?: { content?: string } }>
    }
    const content = payload.choices?.[0]?.message?.content ?? ''
    return { ok: true, data: normalize(extractJson(content)), model: config.model }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown error'
    console.warn(`[deepseek] failed: ${message}`)
    return { ok: false, status: 502, error: 'request_failed', detail: message.slice(0, 120) }
  } finally {
    clearTimeout(timer)
  }
}
