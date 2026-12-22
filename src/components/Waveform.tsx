import { useEffect, useState } from "react";

export function Waveform({
  data,
  verdict,
  playing,
  progress: controlledProgress,
  onSeek,
}: {
  data: number[];
  verdict: "authentic" | "deepfake" | "suspicious";
  playing?: boolean | undefined;
  /** Controlled 0..1 playback position (driven by real <audio> element). */
  progress?: number | undefined;
  /** Called with 0..1 ratio when the user clicks the waveform to seek. */
  onSeek?: ((ratio: number) => void) | undefined;
}) {
  const [animProgress, setAnimProgress] = useState(1);

  useEffect(() => {
    if (controlledProgress !== undefined || !playing) return;
    setAnimProgress(0);
    const id = setInterval(() => {
      setAnimProgress((p) => {
        if (p >= 1) {
          clearInterval(id);
          return 1;
        }
        return p + 0.02;
      });
    }, 40);
    return () => clearInterval(id);
  }, [playing, data, controlledProgress]);

  const progress =
    controlledProgress !== undefined ? Math.min(1, Math.max(0, controlledProgress)) : animProgress;

  const color =
    verdict === "deepfake"
      ? "var(--destructive)"
      : verdict === "suspicious"
        ? "var(--warning)"
        : "var(--success)";

  return (
    <div
      role={onSeek ? "slider" : undefined}
      aria-label={onSeek ? "Seek audio waveform" : undefined}
      aria-valuemin={onSeek ? 0 : undefined}
      aria-valuemax={onSeek ? 100 : undefined}
      aria-valuenow={onSeek ? Math.round(progress * 100) : undefined}
      onClick={(e) => {
        if (!onSeek) return;
        const rect = e.currentTarget.getBoundingClientRect();
        if (rect.width <= 0) return;
        const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
        onSeek(ratio);
      }}
      className={`grid-bg relative h-40 w-full overflow-hidden rounded-md border border-border bg-background/50 p-3 ${
        onSeek ? "cursor-pointer select-none" : ""
      }`}
    >
      <div className="flex h-full items-center gap-[2px]">
        {data.map((v, i) => {
          const reached = i / data.length <= progress;
          return (
            <div
              key={i}
              className="flex-1 rounded-full transition-[height,background-color] duration-150"
              style={{
                height: `${Math.max(4, v * 100)}%`,
                backgroundColor: reached ? color : "var(--surface-2)",
                opacity: reached ? 0.55 + v * 0.45 : 0.6,
              }}
            />
          );
        })}
      </div>
      <div
        className="pointer-events-none absolute inset-y-0 w-px bg-primary"
        style={{ left: `${progress * 100}%`, opacity: progress > 0 && progress < 1 ? 1 : 0 }}
      />
    </div>
  );
}
