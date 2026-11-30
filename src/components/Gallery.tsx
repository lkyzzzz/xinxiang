import { useEffect, useMemo, useState } from "react";
import { downloadImage } from "../lib/artwork";
import { EMOTIONS, PROFILES } from "../lib/emotion";
import { formatDate, formatFullDate, todayStamp } from "../lib/format";
import { summarizeEntries, type ArtEntry } from "../lib/storage";

interface GalleryProps {
  entries: ArtEntry[];
  onDelete: (id: string) => void;
  onReuse: (entry: ArtEntry) => void;
  onClear: () => void;
}

export default function Gallery({ entries, onDelete, onReuse, onClear }: GalleryProps) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const summary = useMemo(() => summarizeEntries(entries), [entries]);
  const active = entries.find((entry) => entry.id === activeId) ?? null;

  useEffect(() => {
    if (!active) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActiveId(null);
    };

    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [active]);

  const handleDelete = (id: string) => {
    onDelete(id);
    setActiveId(null);
  };

  return (
    <section id="gallery" className="gallery-section">
      <div className="gallery-header">
        <div>
          <span className="eyebrow">YOUR ARCHIVE</span>
          <h2>心象画廊</h2>
          <p className="gallery-subtitle">
            生成的心象会自动保存在这台设备上，共 {summary.total} 幅
            {summary.recent > 0 ? `，最近 7 天新增 ${summary.recent} 幅` : ""}。
          </p>
        </div>

        {entries.length > 0 && (
          <button
            type="button"
            className={`ghost-button${confirming ? " danger" : ""}`}
            onClick={() => {
              if (confirming) {
                onClear();
                setConfirming(false);
              } else {
                setConfirming(true);
              }
            }}
            onBlur={() => setConfirming(false)}
          >
            {confirming ? "再点一次确认清空" : "清空画廊"}
          </button>
        )}
      </div>

      {entries.length > 0 && (
        <div className="mood-distribution">
          {EMOTIONS.map((emotion) => {
            const count = summary.counts[emotion];
            const percent = summary.total > 0 ? Math.round((count / summary.total) * 100) : 0;
            return (
              <div className="mood-row" key={emotion}>
                <span className="mood-name">
                  {PROFILES[emotion].emoji} {emotion}
                </span>
                <span className="mood-track">
                  <span
                    className="mood-fill"
                    style={{
                      width: `${percent}%`,
                      background: `linear-gradient(90deg, ${PROFILES[emotion].palette[0]}, ${PROFILES[emotion].palette[1]})`,
                    }}
                  />
                </span>
                <span className="mood-count">{count}</span>
              </div>
            );
          })}
        </div>
      )}

      {entries.length === 0 ? (
        <div className="gallery-empty">
          <span className="empty-glyph">✦</span>
          <p>还没有收藏的心象。</p>
          <span>写下此刻的心情，点击「生成我的心象」，第一幅作品就会出现在这里。</span>
        </div>
      ) : (
        <div className="gallery-grid">
          {entries.map((entry) => (
            <button
              type="button"
              key={entry.id}
              className="entry-card"
              onClick={() => setActiveId(entry.id)}
            >
              <span className="entry-thumb">
                <img src={entry.thumbnail} alt={`${entry.emotion}情绪的心象`} loading="lazy" />
                <span className="entry-badge">{PROFILES[entry.emotion].emoji}</span>
              </span>
              <span className="entry-meta">
                <span className="entry-emotion">{entry.emotion}</span>
                <span className="entry-date">{formatDate(entry.createdAt)}</span>
              </span>
              <span className="entry-excerpt">{entry.text}</span>
            </button>
          ))}
        </div>
      )}

      {active && (
        <div className="modal-backdrop" role="presentation" onClick={() => setActiveId(null)}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="心象详情"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="modal-close"
              aria-label="关闭"
              onClick={() => setActiveId(null)}
            >
              ×
            </button>

            <img className="modal-image" src={active.thumbnail} alt={`${active.emotion}情绪的心象`} />

            <div className="modal-body">
              <span className="eyebrow">
                {formatFullDate(active.createdAt)} ·{" "}
                {active.source === "manual"
                  ? "手动选择情绪"
                  : `${active.engine === "llm" ? "DeepSeek" : "本地词库"}识别 ${Math.round(active.confidence * 100)}%`}
              </span>
              <h3>
                {PROFILES[active.emotion].emoji} {active.emotion}
              </h3>
              <p className="modal-hint">{PROFILES[active.emotion].hint}</p>

              {active.reason && <p className="modal-reason">{active.reason}</p>}

              {active.keywords.length > 0 && (
                <div className="chip-row">
                  {active.keywords.map((keyword) => (
                    <span className="chip" key={keyword}>
                      {keyword}
                    </span>
                  ))}
                </div>
              )}

              <p className="modal-text">{active.text}</p>

              <div className="modal-actions">
                <button
                  type="button"
                  className="solid-button"
                  onClick={() => downloadImage(active.thumbnail, `心象-${active.emotion}-${todayStamp()}.jpg`)}
                >
                  下载这幅心象
                </button>
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => {
                    onReuse(active);
                    setActiveId(null);
                  }}
                >
                  用作草稿
                </button>
                <button
                  type="button"
                  className="ghost-button danger"
                  onClick={() => handleDelete(active.id)}
                >
                  删除
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
