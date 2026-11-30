#!/usr/bin/env node
/**
 * 心象 · 分析服务冒烟测试
 *
 * 用法：
 *   node deploy/smoke.mjs https://xinxiang-analyze.xxx.workers.dev/api/analyze
 *   node deploy/smoke.mjs https://api.example.com/api/analyze https://yourname.github.io
 *
 * 第二个参数可选，给了会额外检查 CORS 是否对指定来源放行。
 * 退出码 0 表示全部通过，1 表示有失败项。
 */

const AC = ['平静', '快乐', '悲伤', '焦虑', '愤怒']

const target = process.argv[2]
const expectedOrigin = process.argv[3]

if (!target) {
  console.error('用法: node deploy/smoke.mjs <接口地址> [期望放行的来源]')
  process.exit(1)
}

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
}

async function post(text) {
  const started = Date.now()
  const res = await fetch(target, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  })
  const ms = Date.now() - started
  let body = null
  try {
    body = await res.json()
  } catch {
    body = null
  }
  return { res, body, ms }
}

console.log(`目标: ${target}\n`)

// 1. CORS 预检
if (expectedOrigin) {
  try {
    const res = await fetch(target, {
      method: 'OPTIONS',
      headers: {
        Origin: expectedOrigin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
      },
    })
    const allow = res.headers.get('access-control-allow-origin')
    check('CORS 预检 204', res.status === 204, `状态 ${res.status}`)
    check('CORS 放行预期来源', allow === expectedOrigin || allow === '*', `ACAO ${allow ?? 'null'}`)
  } catch (error) {
    check('CORS 预检', false, error.message)
  }
}

// 2. 正常请求
const samples = [
  ['快乐', '项目终于上线了，晚上和同事吃了顿火锅，笑到肚子疼。'],
  ['悲伤', '养了六年的猫昨天走了，回家开门还是下意识喊它的名字。'],
  ['焦虑', '明天汇报，PPT 改了七版还是不满意，躺下睡不着。'],
]

for (const [expected, text] of samples) {
  try {
    const { res, body, ms } = await post(text)
    const shapeOk =
      body !== null &&
      AC.includes(body.emotion) &&
      typeof body.confidence === 'number' &&
      body.confidence >= 0 &&
      body.confidence <= 1 &&
      Array.isArray(body.keywords) &&
      body.engine === 'llm'

    check(
      `分析「${text.slice(0, 10)}…」`,
      res.status === 200 && shapeOk,
      `${res.status} ${body?.emotion ?? '-'} ${Math.round((body?.confidence ?? 0) * 100)}% ${ms}ms` +
        (body?.emotion && body.emotion !== expected ? `（预期 ${expected}，模型给了 ${body.emotion}）` : ''),
    )
  } catch (error) {
    check(`分析「${text.slice(0, 10)}…」`, false, error.message)
  }
}

// 3. 错误分支
try {
  const { res } = await post('')
  check('空文本应拒绝', res.status === 400, `状态 ${res.status}`)
} catch (error) {
  check('空文本应拒绝', false, error.message)
}

try {
  const res = await fetch(target, { method: 'GET' })
  check('GET 应拒绝', res.status === 405, `状态 ${res.status}`)
} catch (error) {
  check('GET 应拒绝', false, error.message)
}

const failed = results.filter((item) => !item.ok)
console.log(`\n${results.length - failed.length}/${results.length} 通过`)
if (failed.length > 0) {
  console.log('失败项: ' + failed.map((item) => item.name).join(', '))
  process.exit(1)
}
