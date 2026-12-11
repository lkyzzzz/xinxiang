import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import EmotionCanvas from "./components/EmotionCanvas";
import Gallery from "./components/Gallery";
import { captureArtwork, downloadArtwork } from "./lib/artwork";
import { EMOTIONS, PROFILES, analyzeEmotion, describeConfidence, type Emotion } from "./lib/emotion";
import { todayStamp } from "./lib/format";
import { LlmError, analyzeWithLLM, LLM_CONFIGURED, type LlmAnalysis } from "./lib/llm";
import { createEntry, loadEntries, persistEntries, summarizeEntries, type ArtEntry } from "./lib/storage";
import "./App.css";

const MAX_LENGTH = 600;

/** 作品源码仓库，右上角入口用 */
const REPO_URL = "https://github.com/lkyzzzz/xinxiang";

const SAMPLES = [
  "明天要做年度汇报，PPT 改了七版还是不满意。晚上躺下就睡不着，脑子里一直在过流程，担心哪里出错。",
  "小组终于把项目上线了，晚上一起去吃了火锅，笑到肚子疼。原来坚持下来真的会有回报，很满足。",
  "养了六年的猫昨天走了。回家开门的时候还是会下意识地喊它的名字，然后才想起来，屋子已经空得让人难受。",
];

interface PendingJob {
  text: string;
  emotion: Emotion;
  confidence: number;
  keywords: string[];
  source: "auto" | "manual";
  engine: "llm" | "local";
  reason?: string;
}

type EngineState = "idle" | "loading" | "ok" | "unavailable" | "error";

interface MeterProps {
  label: string;
  value: number;
  color: string;
}

function Meter({ label, value, color }: MeterProps) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div className="meter">
      <div className="meter-head">
        <span>{label}</span>
        <span className="meter-value">{percent}</span>
      </div>
      <div className="meter-track">
        <span className="meter-fill" style={{ width: `${percent}%`, background: color }} />
      </div>
    </div>
  );
}

function App() {
  const [diary, setDiary] = useState("");
  const [mode, setMode] = useState<"auto" | "manual">("auto");
  const [manualEmotion, setManualEmotion] = useState<Emotion>("平静");
  const [seed, setSeed] = useState(1);
  const [generated, setGenerated] = useState(false);
  const [pending, setPending] = useState(false);
  const [entries, setEntries] = useState<ArtEntry[]>(() => loadEntries());
  const [toast, setToast] = useState<{ id: number; message: string; tone: "ok" | "warn" } | null>(null);
  const [sampleIndex, setSampleIndex] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const diarySectionRef = useRef<HTMLDivElement | null>(null);
  const jobRef = useRef<PendingJob | null>(null);
  const entriesRef = useRef<ArtEntry[]>(entries);
  const toastTimer = useRef<number | null>(null);

  const [llmResult, setLlmResult] = useState<{ text: string; analysis: LlmAnalysis } | null>(null);
  const [llmState, setLlmState] = useState<EngineState>(LLM_CONFIGURED ? "idle" : "unavailable");

  const localAnalysis = useMemo(() => analyzeEmotion(diary), [diary]);
  /** 仅当模型结果对应当前文本、且处于自动模式时才采用 */
  const llmActive = mode === "auto" && llmResult !== null && llmResult.text === diary;
  const analysis = llmActive ? llmResult.analysis : localAnalysis;
  const engine: "llm" | "local" = llmActive ? "llm" : "local";
  const engineState: EngineState = mode !== "auto" ? "idle" : diary.trim().length < 8 ? "idle" : llmState;

  /**
   * 首页「当前识别引擎」展示的是这个站点的实际能力，而不是「当前这段文字的结果由谁产出」。
   * 之前直接用 `engine`，导致空输入或还没请求时恒显示「本地词库」，看起来像没接入 DeepSeek。
   */
  const engineName = !LLM_CONFIGURED
    ? "本地词库"
    : engine === "llm"
      ? "DeepSeek"
      : engineState === "error" || engineState === "unavailable"
        ? "本地词库（回退）"
        : "DeepSeek";

  const emotion = mode === "auto" ? analysis.emotion : manualEmotion;
  const summary = useMemo(() => summarizeEntries(entries), [entries]);

  const valence = mode === "auto" ? analysis.valence : PROFILES[emotion].valence;
  const energy = mode === "auto" ? analysis.energy : PROFILES[emotion].energy;
  const accent = PROFILES[emotion].palette[0];

  useEffect(() => {
    entriesRef.current = entries;
  }, [entries]);

  // 停顿 650ms 后再请求 DeepSeek，避免每个字符都打一次接口
  useEffect(() => {
    if (mode !== "auto") return;

    // 纯静态托管且没配外部服务时，不去打必然 404 的地址（状态已在初始化时标记为 unavailable）
    if (!LLM_CONFIGURED) return;

    const text = diary.trim();
    if (text.length < 8) return;

    const controller = new AbortController();
    let alive = true;

    const timer = window.setTimeout(() => {
      if (!alive) return;
      setLlmState("loading");

      analyzeWithLLM(text, controller.signal)
        .then((result) => {
          if (!alive) return;
          setLlmResult({ text: diary, analysis: result });
          setLlmState("ok");
        })
        .catch((error: unknown) => {
          if (!alive || controller.signal.aborted) return;
          setLlmResult(null);
          setLlmState(error instanceof LlmError && error.code === "unavailable" ? "unavailable" : "error");
        });
    }, 650);

    return () => {
      alive = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [diary, mode]);

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  const showToast = useCallback((message: string, tone: "ok" | "warn" = "ok") => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), message, tone });
    toastTimer.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  // 生成后等两帧，让画布按新种子重绘，再截图存档
  useEffect(() => {
    if (!pending) return;

    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        const job = jobRef.current;
        const canvas = canvasRef.current;
        setPending(false);

        if (!job || !canvas) return;

        const thumbnail = captureArtwork(canvas);
        if (!thumbnail) {
          showToast("没能截取画面，请再试一次", "warn");
          return;
        }

        const entry = createEntry({
          emotion: job.emotion,
          text: job.text,
          seed,
          thumbnail,
          confidence: job.confidence,
          keywords: job.keywords,
          source: job.source,
          engine: job.engine,
          reason: job.reason,
        });

        const result = persistEntries([entry, ...entriesRef.current]);
        if (!result.ok) {
          showToast("本地存储空间不足，这一幅没能保存", "warn");
          return;
        }

        entriesRef.current = result.entries;
        setEntries(result.entries);

        if (result.dropped > 0) {
          showToast(`画廊已满，最早的 ${result.dropped} 条记录被移出`, "warn");
        } else {
          showToast(`已收藏「${job.emotion}」心象 · 编号 #${String(seed).padStart(3, "0")}`);
        }
      });
    });

    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [pending, seed, showToast]);

  const handleGenerate = useCallback(() => {
    const text = diary.trim();

    if (text.length < 2) {
      showToast("先写下此刻的心情，再生成心象", "warn");
      textareaRef.current?.focus();
      return;
    }

    jobRef.current = {
      text,
      emotion,
      confidence: mode === "auto" ? analysis.confidence : 1,
      keywords: mode === "auto" ? analysis.keywords : [],
      source: mode === "auto" ? "auto" : "manual",
      engine: mode === "auto" ? engine : "local",
      reason: mode === "auto" && llmActive && llmResult ? llmResult.analysis.reason : undefined,
    };

    setSeed((prev) => prev + 1);
    setGenerated(true);
    setPending(true);
  }, [analysis.confidence, analysis.keywords, diary, emotion, engine, llmActive, llmResult, mode, showToast]);

  const toggleMode = () => {
    if (mode === "auto") {
      setManualEmotion(analysis.emotion);
      setMode("manual");
    } else {
      setMode("auto");
    }
  };

  const handleEmotionChange = (next: Emotion) => {
    setManualEmotion(next);
    setMode("manual");
  };

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas || !generated) {
      showToast("先生成一张心象，再下载吧", "warn");
      return;
    }
    downloadArtwork(canvas, `心象-${emotion}-${todayStamp()}.png`);
    showToast("已导出高清 PNG");
  };

  const handleDelete = (id: string) => {
    const next = entriesRef.current.filter((entry) => entry.id !== id);
    const result = persistEntries(next);
    entriesRef.current = result.entries;
    setEntries(result.entries);
    showToast("已删除这条记录");
  };

  const handleClear = () => {
    persistEntries([]);
    entriesRef.current = [];
    setEntries([]);
    showToast("画廊已清空");
  };

  const handleReuse = (entry: ArtEntry) => {
    setDiary(entry.text);
    setManualEmotion(entry.emotion);
    setMode("manual");
    diarySectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => textareaRef.current?.focus(), 320);
    showToast("已载入这条记录，可以重新生成");
  };

  const engineLabel =
    mode !== "auto"
      ? "手动选择情绪"
      : engineState === "loading"
        ? "DeepSeek 正在理解…"
        : engineState === "unavailable"
          ? LLM_CONFIGURED
            ? "未配置 API Key · 已回退本地词库"
            : "未接入分析服务 · 已回退本地词库"
          : engineState === "error"
            ? "AI 暂时不可用 · 已回退本地词库"
            : engine === "llm"
              ? `DeepSeek · ${llmResult?.analysis.model ?? "deepseek-chat"}`
              : "本地词库";

  return (
    <div className="app">
      <header className="navbar">
        <a className="logo" href="#home">
          <span className="logo-icon">✦</span>
          <span>心象</span>
        </a>

        <nav>
          <a href="#home">首页</a>
          <a href="#diary">情绪日记</a>
          <a href="#gallery">心象画廊</a>
        </nav>

        <div className="nav-actions">
          <div className="nav-tag">DEEPSEEK POWERED</div>

          <a
            className="repo-link"
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            title="在新窗口打开源码仓库"
          >
            GitHub <span className="repo-word">仓库</span>
            <span className="repo-arrow" aria-hidden="true">↗</span>
          </a>
        </div>
      </header>

      <main className="main-container">
        <section id="home" className="hero">
          <div className="hero-tag">✦ 记录情绪 · 生成艺术 · 探索内心</div>

          <h1>
            让情绪拥有
            <span> 色彩与形状</span>
          </h1>

          <p className="hero-description">
            每一种情绪都值得被看见。
            写下你的心情，大模型会读出字里行间的情绪，
            并把它变成一幅只属于你的画面。
          </p>

          <div className="hero-stats">
            <div>
              <strong>{summary.total}</strong>
              <span>已收藏心象</span>
            </div>
            <div>
              <strong>{summary.top ? `${PROFILES[summary.top].emoji} ${summary.top}` : "—"}</strong>
              <span>最常出现的情绪</span>
            </div>
            <div>
              <strong>{engineName}</strong>
              <span>当前识别引擎</span>
            </div>
          </div>
        </section>

        <section className="workspace">
          <div id="diary" className="diary-panel" ref={diarySectionRef}>
            <div className="section-heading">
              <div>
                <span className="eyebrow">YOUR DIARY</span>
                <h2>记录此刻的心情</h2>
              </div>
              <span className="heading-icon">✎</span>
            </div>

            <div className="panel-hint-row">
              <p className="panel-description">
                不必刻意修饰语言，写下此刻真实的感受。文字只留在这台设备上。
              </p>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setDiary(SAMPLES[sampleIndex]);
                  setSampleIndex((index) => (index + 1) % SAMPLES.length);
                  setMode("auto");
                  textareaRef.current?.focus();
                }}
              >
                试试示例
              </button>
            </div>

            <textarea
              ref={textareaRef}
              className="diary-input"
              maxLength={MAX_LENGTH}
              placeholder={"今天发生了什么？你有什么感受？\n\n试着写下你的心情、想法，或者一个难忘的瞬间……"}
              value={diary}
              onChange={(event) => setDiary(event.target.value)}
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                  event.preventDefault();
                  handleGenerate();
                }
              }}
            />

            <div className="input-footer">
              <span>✦ Ctrl / ⌘ + Enter 快速生成</span>
              <span>
                {diary.length} / {MAX_LENGTH} 字
              </span>
            </div>

            <div className="emotion-block">
              <div className="emotion-head">
                <label htmlFor="emotion">此刻的情绪</label>
                <button
                  type="button"
                  className={`mode-toggle${mode === "auto" ? " on" : ""}`}
                  aria-pressed={mode === "auto"}
                  onClick={toggleMode}
                >
                  <span className="switch" aria-hidden="true" />
                  自动识别
                </button>
              </div>

              <div className="emotion-control">
                <select
                  id="emotion"
                  value={emotion}
                  onChange={(event) => handleEmotionChange(event.target.value as Emotion)}
                >
                  {EMOTIONS.map((item) => (
                    <option value={item} key={item}>
                      {PROFILES[item].emoji} {item}
                    </option>
                  ))}
                </select>

                <span className={`confidence-pill${mode === "auto" ? "" : " manual"}`}>
                  {mode === "auto"
                    ? `${describeConfidence(analysis.confidence)} · ${Math.round(analysis.confidence * 100)}%`
                    : "手动选择"}
                </span>
              </div>

              <div className="engine-row">
                <span className={`engine-pill ${engineState}`}>{engineLabel}</span>
                {mode === "auto" && llmActive && llmResult && llmResult.analysis.reason && (
                  <span className="engine-reason">{llmResult.analysis.reason}</span>
                )}
              </div>

              {mode === "auto" ? (
                analysis.keywords.length > 0 ? (
                  <div className="chip-row">
                    <span className="chip chip-label">命中</span>
                    {analysis.keywords.map((keyword) => (
                      <span className="chip" key={keyword}>
                        {keyword}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="analysis-hint">
                    还没读到明确的情绪词。多写几句，或者直接在上方手动选择。
                  </p>
                )
              ) : (
                <button type="button" className="text-button" onClick={() => setMode("auto")}>
                  ← 回到自动识别
                </button>
              )}

              <div className="meters">
                <Meter label="愉悦度" value={(valence + 1) / 2} color="linear-gradient(90deg, #5b7fd4, #e5a5d8)" />
                <Meter label="能量" value={energy} color={`linear-gradient(90deg, ${accent}, #ffd7a8)`} />
              </div>
            </div>

            <button
              type="button"
              className={`generate-button${pending ? " busy" : ""}`}
              onClick={handleGenerate}
              disabled={pending}
            >
              <span>✦</span>
              {pending ? "正在描绘…" : "生成我的心象"}
              <span>→</span>
            </button>

            <p className="privacy-note">
              日记会发往你自己部署的分析服务，再由它转给 DeepSeek 做情绪识别；
              绘画、存档与统计全部在本机完成，不上传到任何公共服务器。
            </p>
          </div>

          <div id="art" className="art-panel">
            <div className="section-heading">
              <div>
                <span className="eyebrow">YOUR EMOTION ART</span>
                <h2>此刻的心象</h2>
              </div>
              <span className="heading-icon">✧</span>
            </div>

            <div className="art-preview">
              <EmotionCanvas
                emotion={emotion}
                seed={seed}
                canvasRef={canvasRef}
                className={pending ? "pulse" : undefined}
              />

              <div className="art-overlay">
                <span className="art-label">CURRENT EMOTION</span>
                <h3>
                  {PROFILES[emotion].emoji} {emotion}
                </h3>
                <p>{PROFILES[emotion].hint}</p>
              </div>
            </div>

            <div className="art-info">
              <div>
                <span className="info-label">情绪类型</span>
                <strong>{emotion}</strong>
              </div>

              <div>
                <span className="info-label">艺术编号</span>
                <strong>#{String(seed).padStart(3, "0")}</strong>
              </div>

              <div>
                <span className="info-label">生成状态</span>
                <strong className="status">{pending ? "描绘中" : generated ? "已生成" : "等待生成"}</strong>
              </div>
            </div>

            <div className="art-actions">
              <button type="button" className="ghost-button" onClick={handleDownload}>
                下载高清 PNG
              </button>
              <span className="art-actions-note">
                每次生成都会得到独一无二的构图，并自动存入画廊。
              </span>
            </div>

            <p className="art-hint">✦ 换一种情绪，画面的节奏、色彩与呼吸都会跟着改变。</p>
          </div>
        </section>

        <Gallery entries={entries} onDelete={handleDelete} onReuse={handleReuse} onClear={handleClear} />
      </main>

      <footer className="site-footer">
        <div className="bottom-line" />
        <p>心象 · 用本地情绪识别理解情绪，用生成艺术表达内心</p>
        <span>EXPLORE YOUR INNER WORLD</span>
        <p className="disclaimer">
          本应用用于情绪记录与自我觉察，不构成医疗或心理诊断建议。如果情绪长期难以承受，请及时寻求专业帮助。
        </p>
      </footer>

      {toast && (
        <div className={`toast${toast.tone === "warn" ? " warn" : ""}`} role="status" aria-live="polite" key={toast.id}>
          {toast.message}
        </div>
      )}
    </div>
  );
}

export default App;
