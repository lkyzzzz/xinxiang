# 心象 · Xinxiang

> 写下情绪日记，大模型读出字里行间的情绪，并把它变成一幅独一无二的生成艺术画面。

纯前端渲染 + 一层可移植的服务端代理：日记交给 DeepSeek 判定情绪，绘画、存档、统计全部在浏览器本地完成。静态托管（GitHub Pages）与自建服务端共用同一份分析内核。

## 功能

| 模块 | 说明 |
| --- | --- |
| 情绪日记 | 最多 600 字，实时字数统计，`Ctrl / ⌘ + Enter` 快速生成 |
| DeepSeek 情绪识别 | 输出「平静 / 快乐 / 悲伤 / 焦虑 / 愤怒」、置信度、原文关键词、判断依据、愉悦度与能量 |
| 本地词库兜底 | 未配置 Key、接口超时或返回异常时自动回退，功能不中断 |
| 生成艺术 | Canvas 实时绘制，五种情绪各有独立配色、速度、振幅与粒子运动 |
| 心象画廊 | 生成即自动存档，缩略图网格 + 情绪分布 + 详情弹窗 + 删除 / 清空 / 复用 |
| 导出 | 高清 PNG；画廊作品可导出 JPG |

## 技术栈

- React 19 + TypeScript
- Vite 8（开发 / 预览服务器，并通过中间件提供 `/api/analyze` 代理）
- 原生 Canvas 2D，无绘图库
- localStorage 持久化，无数据库
- 分析内核 `server/deepseek.ts` 与运行时无关，可跑在 Vite Node 进程、Cloudflare Workers 或任意 Node 主机

## 快速开始

```bash
npm install
cp .env.example .env.local   # Windows: copy .env.example .env.local
# 编辑 .env.local，填入 DEEPSEEK_API_KEY
npm run dev
```

其他命令：

```bash
npm run build    # 类型检查 + 生产构建
npm run preview  # 预览构建产物（同样带 /api/analyze 代理）
npm run api      # 用 .env.local 启动独立分析服务（默认 :8787）
npm run lint
```

> **连不上 DeepSeek 时，先检查网络出口**
>
> 如果页面一直显示「本地词库」、输入文字后标签变成「AI 暂时不可用」，
> 或控制台出现超时 / `fetch failed` / `Failed to fetch`，通常是所在网络到
> `api.deepseek.com`（本地开发）或 `*.workers.dev`（线上 Pages）不通。
> **打开网络代理软件（例如 Clash Verge）后重试** 即可。
>
> 注意区分两个「代理」：这里说的是**系统网络出口代理**；
> 下文讲的是把 API Key 藏在服务端的**分析转发层**（Vite 中间件 / Cloudflare Worker / Node 服务）。
> 后者与网络是否通畅无关。

## 接入 DeepSeek

`.env.local`（已被 `.gitignore` 忽略，不会进仓库）：

```dotenv
DEEPSEEK_API_KEY=sk-xxxxxxxx
DEEPSEEK_MODEL=deepseek-chat
DEEPSEEK_BASE_URL=https://api.deepseek.com
```

改完保存即可，Vite 会自动重启，刷新页面后引擎标记会从「本地词库」变成 `DeepSeek · deepseek-chat`。

### 为什么需要代理

浏览器直连 `api.deepseek.com` 有两个问题：Key 会被打进前端产物（任何人 F12 就能拿走），以及浏览器的 CORS 限制。

所以 `vite.config.ts` 里注册了一个中间件：

```
浏览器 ──POST /api/analyze──▶ Vite Node 进程 ──Bearer Key──▶ DeepSeek
              （只带文本）        （Key 只存在于此）
```

- `configureServer` 负责 `npm run dev`，`configurePreviewServer` 负责 `npm run preview`。
- 请求体上限 16KB，文本截断到 1200 字。
- 上游响应只记状态码与截断后的正文，**不会打印请求头**。
- 服务端对模型输出做严格校验：情绪标签必须命中五个枚举之一，数值 clamp 到合法区间，Markdown 代码块围栏会被剥离。

### 生产部署

`npm run build` 产出的是纯静态文件，**不含** `/api/analyze`（那是 Vite 的 Node 中间件，构建后就没了）。
所以静态托管时，前端会被编译成调用 `VITE_ANALYZE_ENDPOINT` 指向的外部接口：

```
GitHub Pages（静态）          Cloudflare Worker / Node           DeepSeek
浏览器 ─POST 文本──▶ your-worker.workers.dev/api/analyze ─Bearer Key──▶ api.deepseek.com
```

两种端点都已实现，逻辑共用 `server/deepseek.ts`：

| 宿主 | 入口 | 说明 |
| --- | --- | --- |
| Cloudflare Workers | `worker/index.ts` + `wrangler.toml` | 推荐，免费额度足够个人使用，Key 存 secret，自带 https 域名 |
| 阿里云 ECS / 任意 Node 主机 | `server/standalone.ts` → `npm run build:api` | 单文件 9 KB，systemd + nginx 反代，配置见 `deploy/` |

怎么选：**手上只有服务器 IP、没有已备案域名时，用 Workers**（不需要域名、证书、备案，十分钟上线）；
已经有备案域名、或要求国内网络绝对稳定时，用 ECS。

完整部署步骤见下一节。

## 部署到 GitHub Pages

### 1. 先部署分析服务（Cloudflare Workers）

```bash
npx wrangler login
npx wrangler secret put DEEPSEEK_API_KEY   # 粘贴 Key，不进仓库、不进产物
npx wrangler deploy                        # 等价 npm run deploy:worker
```

部署完得到一个地址，用自带的冒烟测试验证（会在真实 Key 上跑 3 次请求）：

```bash
node deploy/smoke.mjs https://xinxiang-analyze.你的子域.workers.dev/api/analyze \
  https://你的用户名.github.io
# PASS CORS 预检 204 / PASS 分析「项目终于上线了…」200 快乐 92% 1535ms / 7/7 通过
```

也可以手动打一发：

```bash
curl -X POST https://xinxiang-analyze.你的子域.workers.dev/api/analyze \
  -H "Content-Type: application/json" \
  -d '{"text":"今天终于把项目上线了，很开心"}'
# → {"emotion":"快乐","confidence":0.95,...,"engine":"llm"}
```

建议顺手收紧来源（`wrangler.toml` 的 `[vars]`，或 `wrangler secret`）：

```toml
ALLOWED_ORIGINS = "https://你的用户名.github.io"
```

Worker 侧已内置：CORS 预检、16KB 请求体上限、文本截断 1200 字、20 秒超时、
每 IP 每分钟 30 次的内存限流（跨 isolate 不严格，只挡顺手刷额度）。

**国内访问的现实情况**

`*.workers.dev` 在国内部分网络会被污染或丢包，表现是请求偶发超时或直接失败。
不影响自用（失败会回退本地词库），但如果你在国内频繁使用，建议在 Cloudflare
控制台给 Worker 绑一个自定义域名（Workers → 你的 Worker → Settings → Domains & Routes），
用自己的域名解析过去，稳定性明显好于 `workers.dev`。

注意：Cloudflare 的节点在境外，绑自定义域名**不需要** ICP 备案（备案只针对大陆境内服务器），
但域名本身还是要买的。

如果只是自己偶尔用、又不想折腾域名，最简单的办法是**打开网络代理软件（例如 Clash Verge）
再访问页面**——代理会让 `*.workers.dev` 走境外出口，请求恢复正常，识别引擎随即可用。
这同样适用于本地开发时 `npm run dev` 连不上 `api.deepseek.com` 的情况。

免费额度（Workers Free）：每天 10 万次请求。本服务每次请求都在等上游 IO，
CPU 时间极短，远低于免费版的限制，个人使用基本碰不到天花板。

### 2. 配置仓库

- **Settings → Pages → Build and deployment → Source** 选 **GitHub Actions**
- **Settings → Secrets and variables → Actions → Variables** 新增
  `VITE_ANALYZE_ENDPOINT = https://xinxiang-analyze.你的子域.workers.dev/api/analyze`
  （只有地址，**不要**放 Key，`VITE_` 开头的变量会被打进前端产物）

### 3. 推送即部署

`.github/workflows/deploy.yml` 会在 `main` 分支上自动：`npm ci` → `lint` → `build` → 上传 → 发布。

- 项目站点（`<user>.github.io/<repo>`）自动使用 `/<repo>/` 作为 base；
- 用户站点（仓库名形如 `<user>.github.io`）自动使用根路径；
- 也可以手动跑 `workflow_dispatch`。

本地想验证子路径构建：`VITE_BASE=xinxiang npm run build`（Git Bash 下不要带前导斜杠，会被 MSYS 当路径转换）。

### 4. 部署后还能用真实大模型吗

**能，但前提是第 1 步做了。** GitHub Pages 只提供静态文件，不能运行任何服务端代码，
Key 也绝不可能安全地放进静态产物里（打包后的 JS 谁都能看）。
分析服务放在 Worker 上、前端只存地址，这是静态托管的唯一可行结构。

没部署 Worker 也能用：页面会显示「未接入分析服务 · 已回退本地词库」，
情绪识别走本地词库，绘画 / 画廊 / 导出全部正常，只是少了模型的理解力。

### 备选：部署到自己的服务器（阿里云 ECS）

可以，而且比 Worker 更可控。但先明确两个硬约束：

1. **接口必须是 https。** Pages 页面是 https，调 `http://` 接口会被浏览器按 mixed content 直接拦掉，报错还很不明显。
2. **大陆地域的 ECS 用域名对外提供 80/443，需要域名先做 ICP 备案。** 没备案时域名解析过来会被阻断，只能 `http://公网IP:端口` 直连——而那种地址 Pages 前端连通不了（见第 1 条）。

按你的实际情况选：

| 情况 | 做法 |
| --- | --- |
| 有已备案域名 | ECS 跑本服务 + 证书，Pages 指向 `https://api.你的域名/api/analyze`（推荐） |
| 没有备案域名 | 整站都放 ECS：nginx 同时发静态文件和反代 `/api/analyze`，同源、零 CORS，放弃 Pages |
| 临时自测 | 只开 IP + http 自己 curl，前端不接 |

**步骤（有备案域名）**

```bash
# 本地：打成单文件，不依赖服务器的 TypeScript 支持
npm run build:api                      # → server/dist/analyze.mjs（约 9 KB）
scp server/dist/analyze.mjs root@你的IP:/opt/xinxiang/
```

```bash
# 服务器（Node 22）
sudo useradd --system --no-create-home --shell /usr/sbin/nologin xinxiang
sudo mkdir -p /opt/xinxiang && sudo chown xinxiang:xinxiang /opt/xinxiang
sudo tee /opt/xinxiang/.env >/dev/null <<'EOF'
DEEPSEEK_API_KEY=sk-你的key
ALLOWED_ORIGINS=https://你的用户名.github.io
EOF
sudo chmod 600 /opt/xinxiang/.env

# 进程守护
sudo cp deploy/xinxiang-analyze.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now xinxiang-analyze
curl -s http://127.0.0.1:8787/health        # {"ok":true,"key":true}

# 反代 + 证书
sudo cp deploy/nginx.conf.example /etc/nginx/conf.d/xinxiang-analyze.conf
# 改 server_name 与证书路径后：
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d api.你的域名        # 或改用阿里云免费证书
curl -s https://api.你的域名/health
```

最后把 Pages 的构建变量 `VITE_ANALYZE_ENDPOINT` 改成 `https://api.你的域名/api/analyze`。

**阿里云侧两个易忘项**

- 安全组只放行 **22 / 80 / 443**，不要放行 8787——接口只应由 nginx 从本机回环访问。
- 服务端不要配置全局 `HTTP_PROXY`，否则到 `api.deepseek.com` 的请求会被带偏。

**要整站都放 ECS**（不做 Pages）：`npm run build` 后把 `dist/` 传到 `/var/www/xinxiang`，nginx 里按 `deploy/nginx.conf.example` 末尾的注释改 `location /`，`VITE_ANALYZE_ENDPOINT` 留空即可——前端会自动走同源 `/api/analyze`。

未备案、又必须用 Pages 的话，回到 Cloudflare Workers 方案（自带 https 域名）；国内直连 Workers 有时不稳，绑定自定义域名会好一些。

配置文件都在 `deploy/` 下：`nginx.conf.example`、`xinxiang-analyze.service`。



## 目录结构

```
src/
├── App.tsx                 页面结构、状态与生成流程
├── App.css                 全部样式（含响应式与减少动效支持）
├── vite-env.d.ts           环境变量类型
├── components/
│   ├── EmotionCanvas.tsx   画布生命周期：尺寸、DPR、动画循环、暂停
│   └── Gallery.tsx         画廊网格、情绪分布、详情弹窗
└── lib/
    ├── llm.ts              调用分析接口，校验并转换模型输出
    ├── emotion.ts          情绪枚举、视觉参数、本地词库与降级分析
    ├── artwork.ts          绘制算法、截图与导出
    ├── storage.ts          条目类型、localStorage 读写与容量降级
    └── format.ts           日期格式化
server/
├── deepseek.ts             分析内核：prompt、上游请求、输出归一化（与运行时无关）
├── node.ts                 Node HTTP 适配（CORS、请求体上限）
└── standalone.ts           独立服务入口，可部署到任意 Node 主机
worker/index.ts             Cloudflare Workers 入口（含限流与 CORS）
wrangler.toml               Workers 部署配置
deploy/
├── nginx.conf.example      ECS 反代配置（含 https、限流、整站同源写法）
└── xinxiang-analyze.service  systemd 进程守护
vite.config.ts              dev / preview 的 /api/analyze 中间件 + base 路径
.github/workflows/deploy.yml  GitHub Pages 自动构建发布
```

## 识别引擎

### 主引擎：DeepSeek

请求 `deepseek-chat`，`response_format: json_object`，`temperature 0.2`，20 秒超时。Prompt 要求返回：

```json
{ "emotion": "焦虑", "confidence": 0.86, "valence": -0.44,
  "energy": 0.7, "keywords": ["睡不着", "担心"], "reason": "反复出现失眠与担忧" }
```

前端对返回值二次校验，任何字段缺失都有默认值；情绪标签非法则视为失败。

### 兜底：本地词库

`src/lib/emotion.ts` 里约 120 个中文情绪词，带否定词反投（「不开心」→悲伤）、程度副词缩放（「非常 / 有点」）、emoji 加权，并对「麻烦 / 积累」这类搭配做了误判防护。它的作用是**保证接口挂掉时页面仍然可用**，而不是替代模型。

界面上始终标注当前用的是哪个引擎，生成的作品也会带上引擎标记，画廊详情里能看到。

## 数据与隐私

- 日记文本会发送到**你自己部署的**分析服务，再由它转给 DeepSeek，除此之外不经过任何第三方；请求里只有文本，没有身份信息。
- 日记原文、缩略图、情绪统计只存在浏览器 `localStorage`（键名 `xinxiang.entries.v1`），最多保留 40 条。
- 容量不足时从最旧的记录开始丢弃并提示；一条都写不下时不会清空已有数据。
- 清除浏览器站点数据会一并删除全部记录。

## 设计说明

- 五种情绪对应五套视觉参数：`平静` 缓慢漂移、`快乐` 上浮扩散、`悲伤` 下坠雨丝、`焦虑` 高频抖动与故障横纹、`愤怒` 脉冲尖刺。
- 尊重系统「减少动态效果」偏好：开启时只绘制一帧静态画面；页面切到后台会暂停动画。
- 输入停止 650ms 后才发起请求，切换文本会 abort 掉上一次，避免请求风暴。

## 可以继续做的

- 把作品存进 IndexedDB 保留原始分辨率，替代 560px 缩略图。
- 按周 / 月生成情绪趋势图，而不只是总量分布。
- 加一个「情绪建议」二级请求，让模型基于历史记录给温和的观察（注意避免医疗化表述）。

---

本项目仅用于情绪记录与自我觉察，不构成医疗或心理诊断建议。
