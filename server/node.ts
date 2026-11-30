/**
 * Node HTTP 适配层：把 server/deepseek.ts 接到 IncomingMessage / ServerResponse。
 *
 * 被两处复用：
 *   - vite.config.ts —— dev / preview 时挂在 /api/analyze
 *   - server/standalone.ts —— 部署到任意 Node 主机（Render / Railway / VPS / 宝塔）
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import { analyzeText, readTextPayload, type AnalyzeConfig } from './deepseek.ts'

export interface AnalyzeHandlerOptions extends AnalyzeConfig {
  /** 允许跨域的来源；留空表示允许所有（仅建议本地开发这样） */
  allowedOrigins?: string[]
}

const BODY_LIMIT = 16_384

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(payload))
}

function applyCors(req: IncomingMessage, res: ServerResponse, allowed: string[]) {
  const origin = req.headers.origin

  if (allowed.length === 0) {
    res.setHeader('Access-Control-Allow-Origin', '*')
  } else if (origin && allowed.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
  }

  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  res.setHeader('Access-Control-Max-Age', '86400')
}

function readBody(req: IncomingMessage, limit = BODY_LIMIT) {
  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0

    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('payload too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

export function createAnalyzeHandler(options: AnalyzeHandlerOptions) {
  const allowed = (options.allowedOrigins ?? []).map((item) => item.trim()).filter(Boolean)

  return async function handle(req: IncomingMessage, res: ServerResponse) {
    applyCors(req, res, allowed)

    if (req.method === 'OPTIONS') {
      res.statusCode = 204
      res.end()
      return
    }

    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'method_not_allowed' })
      return
    }

    let raw: unknown
    try {
      raw = JSON.parse(await readBody(req))
    } catch {
      sendJson(res, 400, { error: 'bad_request' })
      return
    }

    const text = readTextPayload(raw)
    if (text === null) {
      sendJson(res, 400, { error: 'bad_request' })
      return
    }

    const startedAt = Date.now()
    const outcome = await analyzeText(text, options)

    if (!outcome.ok) {
      sendJson(res, outcome.status, { error: outcome.error, detail: outcome.detail })
      return
    }

    console.log(`[deepseek] ${outcome.model} ${Date.now() - startedAt}ms → ${outcome.data.emotion}`)
    sendJson(res, 200, { ...outcome.data, model: outcome.model, engine: 'llm' })
  }
}
