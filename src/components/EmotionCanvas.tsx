import { useEffect, useRef, type RefObject } from "react";
import { renderArtwork } from "../lib/artwork";
import type { Emotion } from "../lib/emotion";

interface EmotionCanvasProps {
  emotion: Emotion;
  seed: number;
  /** 外部需要截图 / 导出时传入同一个 ref */
  canvasRef?: RefObject<HTMLCanvasElement | null>;
  className?: string;
}

export default function EmotionCanvas({ emotion, seed, canvasRef, className }: EmotionCanvasProps) {
  const localRef = useRef<HTMLCanvasElement>(null);
  const targetRef = canvasRef ?? localRef;

  useEffect(() => {
    const canvas = targetRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = 0;
    let height = 0;
    let frame = 0;
    const startedAt = performance.now();

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));

      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const paint = (now: number) => {
      renderArtwork(ctx, width, height, now - startedAt, emotion, seed);
    };

    const loop = (now: number) => {
      paint(now);
      frame = requestAnimationFrame(loop);
    };

    const start = () => {
      if (reduceMotion || frame) return;
      frame = requestAnimationFrame(loop);
    };

    const stop = () => {
      if (!frame) return;
      cancelAnimationFrame(frame);
      frame = 0;
    };

    resize();
    paint(performance.now());

    if (!reduceMotion) start();

    const observer = new ResizeObserver(() => {
      resize();
      if (reduceMotion || !frame) paint(performance.now());
    });
    observer.observe(canvas);

    // 页面不可见时停掉动画，省电
    const onVisibility = () => {
      if (document.visibilityState === "hidden") stop();
      else start();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      stop();
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [emotion, seed, targetRef]);

  return (
    <canvas
      ref={targetRef}
      className={className}
      role="img"
      aria-label={`${emotion}情绪的心象画面`}
      style={{ display: "block", width: "100%", height: "100%", borderRadius: "18px" }}
    />
  );
}
