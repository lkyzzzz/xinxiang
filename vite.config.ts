import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { createAnalyzeHandler, type AnalyzeHandlerOptions } from './server/node.ts'

/**
 * 本地开发用的 DeepSeek 代理。
 *
 * 浏览器直连 DeepSeek 会把 API Key 打进前端产物，任何人都能扒出来，
 * 所以这里在 Node 进程里做一层转发，Key 只从 .env.local / 环境变量读取。
 *
 * 部署到 GitHub Pages（纯静态）后这段代码不存在，前端改调 VITE_ANALYZE_ENDPOINT
 * 指向的外部服务 —— 逻辑与这里完全一致，见 worker/index.ts 与 server/standalone.ts。
 */

function deepSeekProxy(options: AnalyzeHandlerOptions): Plugin {
  const handler = createAnalyzeHandler(options)

  return {
    name: 'xinxiang-deepseek-proxy',
    configureServer(server) {
      server.middlewares.use('/api/analyze', handler)
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/analyze', handler)
    },
  }
}

/** 统一成前后都带斜杠的形式，GitHub Pages 的子路径部署必须要它 */
function normalizeBase(input: string) {
  const value = input.trim()
  if (!value || value === '/') return '/'
  return `/${value.replace(/^\/+|\/+$/g, '')}/`
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // 第三个参数传空字符串，读取全部变量（不限于 VITE_ 前缀），只在 Node 侧使用。
  // process.env 优先，方便 CI / 容器里不落文件地注入 Key。
  const env = loadEnv(mode, process.cwd(), '')
  const pick = (key: string) => (process.env[key] ?? env[key] ?? '').trim()

  const options: AnalyzeHandlerOptions = {
    apiKey: pick('DEEPSEEK_API_KEY'),
    model: pick('DEEPSEEK_MODEL') || 'deepseek-chat',
    baseUrl: pick('DEEPSEEK_BASE_URL') || 'https://api.deepseek.com',
    timeoutMs: 20_000,
    allowedOrigins: (pick('ALLOWED_ORIGINS') || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  }

  return {
    // GitHub Pages 项目站点是 /<repo>/ 子路径，构建时用 VITE_BASE 覆盖
    base: normalizeBase(process.env.VITE_BASE ?? env.VITE_BASE ?? '/'),
    devtools: {
      // Remove this `apply` property to enable devtools for build as well
      apply: 'serve',
    },
    plugins: [react(), deepSeekProxy(options)],
  }
})
