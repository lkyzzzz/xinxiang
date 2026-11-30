/**
 * Cloudflare Workers 入口 —— GitHub Pages 场景下推荐的分析服务。
 *
 * 免费额度每天 10 万次请求，无需信用卡，Key 存成 Worker Secret，
 * 静态站点（Pages）只调用这个地址，永远接触不到 Key。
 *
 *   wrangler deploy
 *   wrangler secret put DEEPSEEK_API_KEY
 */

import { analyzeText, readTextPayload, type AnalyzeConfig } from '../server/deepseek.ts'

interface Env {
  DEEPSEEK_API_KEY?: string
  DEEPSEEK_MODEL?: string
  DEEPSEEK_BASE_URL?: string
  /** 逗号分隔的允许来源，例如 https://yourname.github.io */
  ALLOWED_ORIGINS?: string
}

const BODY_LIMIT = 16_384
const WINDOW_MS = 60_000
const MAX_PER_WINDOW = 30

/** 单 isolate 内的简易限流，冷启动会重置；只为挡住顺手刷额度的行为 */
const buckets = new Map<string, { count: number; resetAt: number }>()

function allow(ip: string) {
  const now = Date.now()
  if (buckets.size > 2000) buckets.clear()

  const bucket = buckets.get(ip)
  if (!bucket || now > bucket.resetAt) {
    buckets.set(ip, { count: 1, resetAt: now + WINDOW_MS })
    return true
  }
  if (bucket.count >= MAX_PER_WINDOW) return false
  bucket.count += 1
  return true
}

function corsHeaders(origin: string | null, allowed: string[]) {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }

  if (allowed.length === 0) {
    headers['Access-Control-Allow-Origin'] = '*'
  } else if (origin && allowed.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin
  }

  return headers
}

function json(payload: unknown, status: number, extra: Record<string, string>) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extra,
    },
  })
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const allowed = (env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)

    const cors = corsHeaders(request.headers.get('Origin'), allowed)
    const url = new URL(request.url)

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors })
    }

    // 部署后先敲这个，确认 Worker 活着、Key 是否已经注入
    if (url.pathname === '/health') {
      return json({ ok: true, key: Boolean((env.DEEPSEEK_API_KEY ?? '').trim()) }, 200, cors)
    }

    if (url.pathname !== '/api/analyze' && url.pathname !== '/') {
      return json({ error: 'not_found' }, 404, cors)
    }

    if (request.method !== 'POST') {
      return json({ error: 'method_not_allowed' }, 405, cors)
    }

    const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown'
    if (!allow(ip)) {
      return json({ error: 'rate_limited' }, 429, cors)
    }

    const declared = Number(request.headers.get('Content-Length') ?? '0')
    if (declared > BODY_LIMIT) {
      return json({ error: 'payload_too_large' }, 413, cors)
    }

    let raw: unknown
    try {
      raw = await request.json()
    } catch {
      return json({ error: 'bad_request' }, 400, cors)
    }

    const text = readTextPayload(raw)
    if (text === null) {
      return json({ error: 'bad_request' }, 400, cors)
    }

    const config: AnalyzeConfig = {
      apiKey: (env.DEEPSEEK_API_KEY ?? '').trim(),
      model: (env.DEEPSEEK_MODEL ?? 'deepseek-chat').trim(),
      baseUrl: (env.DEEPSEEK_BASE_URL ?? 'https://api.deepseek.com').trim(),
      timeoutMs: 20_000,
    }

    const startedAt = Date.now()
    const outcome = await analyzeText(text, config)

    if (!outcome.ok) {
      return json({ error: outcome.error, detail: outcome.detail }, outcome.status, cors)
    }

    console.log(`[deepseek] ${outcome.model} ${Date.now() - startedAt}ms → ${outcome.data.emotion}`)
    return json({ ...outcome.data, model: outcome.model, engine: 'llm' }, 200, cors)
  },
}
