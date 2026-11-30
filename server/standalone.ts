/**
 * 独立 Node 服务：当你不使用 Cloudflare Workers 时，把这一层部署到任何能跑 Node 的主机
 * （Render、Railway、Fly.io、自己的 VPS / 宝塔面板……）。
 *
 *   DEEPSEEK_API_KEY=sk-xxx PORT=8787 node server/standalone.ts
 *
 * Node 22.18+ 可直接运行 TypeScript，无需编译。
 */

import { createServer } from 'node:http'
import { createAnalyzeHandler } from './node.ts'

const port = Number(process.env.PORT ?? 8787)
const rateLimit = Number(process.env.RATE_LIMIT_PER_MINUTE ?? 30)

const handler = createAnalyzeHandler({
  apiKey: (process.env.DEEPSEEK_API_KEY ?? '').trim(),
  model: (process.env.DEEPSEEK_MODEL ?? 'deepseek-chat').trim(),
  baseUrl: (process.env.DEEPSEEK_BASE_URL ?? 'https://api.deepseek.com').trim(),
  timeoutMs: 20_000,
  allowedOrigins: (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean),
})

/** 单实例内的简易限流：防止别人拿你的地址刷额度 */
const buckets = new Map<string, { count: number; resetAt: number }>()

function allow(ip: string) {
  const now = Date.now()
  const bucket = buckets.get(ip)
  if (!bucket || now > bucket.resetAt) {
    buckets.set(ip, { count: 1, resetAt: now + 60_000 })
    return true
  }
  if (bucket.count >= rateLimit) return false
  bucket.count += 1
  return true
}

if (!process.env.DEEPSEEK_API_KEY) {
  console.warn('[xinxiang] 未设置 DEEPSEEK_API_KEY，接口会返回 503，前端将回退本地词库')
}

createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)

  if (url.pathname === '/health') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify({ ok: true, key: Boolean(process.env.DEEPSEEK_API_KEY) }))
    return
  }

  if (url.pathname !== '/api/analyze' && url.pathname !== '/') {
    res.statusCode = 404
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify({ error: 'not_found' }))
    return
  }

  // 只有明确声明在反向代理后面时才信任 X-Forwarded-For，
  // 否则客户端可以自己伪造这个头绕过限流。
  const ip =
    process.env.TRUST_PROXY === '1'
      ? ((req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ??
        req.socket.remoteAddress ??
        'unknown')
      : (req.socket.remoteAddress ?? 'unknown')

  if (req.method === 'POST' && !allow(ip)) {
    res.statusCode = 429
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify({ error: 'rate_limited' }))
    return
  }

  void handler(req, res)
}).listen(port, () => {
  console.log(`[xinxiang] analyze endpoint → http://localhost:${port}/api/analyze`)
})
