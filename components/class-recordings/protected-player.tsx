"use client";

import * as React from "react";
import { Loader2, Maximize, Minimize, Pause, Play, RotateCcw, RotateCw, Volume2, VolumeX } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * A video player for public share links. It has no native controls, so the browser's own
 * download menu, picture-in-picture and casting never appear, and right-click is blocked.
 * A faint watermark with the viewer's address drifts over the picture, fullscreen included.
 * Playback URLs are short-lived: when one runs out mid-class, the player asks for a new one
 * and carries on from the same second.
 *
 * None of this makes saving impossible (screen recording still works); it stops casual saving
 * and makes a leaked copy traceable.
 */
export function ProtectedPlayer({
  sourceKey,
  title,
  watermark,
  loadUrl,
  className,
}: {
  /** Changes whenever a different recording is chosen. */
  sourceKey: string | null;
  title: string;
  watermark: string;
  /** Returns a fresh playback URL. `resume` is true for a refresh during the same viewing. */
  loadUrl: (resume: boolean) => Promise<string | null>;
  className?: string;
}) {
  const frameRef = React.useRef<HTMLDivElement>(null);
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const resumeRef = React.useRef<{ time: number; play: boolean } | null>(null);
  const refreshesRef = React.useRef(0);
  const hideTimer = React.useRef<number | null>(null);

  const [src, setSrc] = React.useState<string | null>(null);
  const [state, setState] = React.useState<"idle" | "loading" | "ready" | "failed">("idle");
  const [playing, setPlaying] = React.useState(false);
  const [waiting, setWaiting] = React.useState(false);
  const [time, setTime] = React.useState(0);
  const [duration, setDuration] = React.useState(0);
  const [buffered, setBuffered] = React.useState(0);
  const [muted, setMuted] = React.useState(false);
  const [rate, setRate] = React.useState(1);
  const [fullscreen, setFullscreen] = React.useState<"off" | "native" | "fallback">("off");
  const [chrome, setChrome] = React.useState(true);

  // A new recording starts from a clean slate.
  React.useEffect(() => {
    setSrc(null);
    setState("idle");
    setPlaying(false);
    setTime(0);
    setDuration(0);
    setBuffered(0);
    resumeRef.current = null;
    refreshesRef.current = 0;
  }, [sourceKey]);

  const start = React.useCallback(async () => {
    if (!sourceKey) return;
    setState("loading");
    const url = await loadUrl(false);
    if (!url) {
      setState("failed");
      return;
    }
    resumeRef.current = { time: 0, play: true };
    setSrc(url);
  }, [loadUrl, sourceKey]);

  const refresh = React.useCallback(async () => {
    const video = videoRef.current;
    if (refreshesRef.current >= 3) {
      setState("failed");
      return;
    }
    refreshesRef.current += 1;
    resumeRef.current = { time: video?.currentTime ?? time, play: !(video?.paused ?? true) || playing };
    setWaiting(true);
    const url = await loadUrl(true);
    if (!url) {
      setState("failed");
      return;
    }
    setSrc(url);
  }, [loadUrl, playing, time]);

  function onLoadedMetadata() {
    const video = videoRef.current;
    if (!video) return;
    setDuration(video.duration || 0);
    setState("ready");
    const resume = resumeRef.current;
    resumeRef.current = null;
    if (resume) {
      if (resume.time > 0) video.currentTime = resume.time;
      video.playbackRate = rate;
      if (resume.play) void video.play().catch(() => setPlaying(false));
    }
  }

  function toggle() {
    const video = videoRef.current;
    if (state === "idle" || state === "failed") {
      refreshesRef.current = 0;
      void start();
      return;
    }
    if (!video) return;
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
  }

  function skip(seconds: number) {
    const video = videoRef.current;
    if (!video || !duration) return;
    video.currentTime = Math.min(Math.max(0, video.currentTime + seconds), duration);
    poke();
  }

  function cycleRate() {
    const steps = [1, 1.25, 1.5, 1.75, 2, 0.75];
    const next = steps[(steps.indexOf(rate) + 1) % steps.length];
    setRate(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
  }

  async function toggleFullscreen() {
    const frame = frameRef.current as (HTMLDivElement & { webkitRequestFullscreen?: () => void }) | null;
    const doc = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void };
    if (fullscreen === "native") {
      if (document.exitFullscreen) await document.exitFullscreen().catch(() => undefined);
      else doc.webkitExitFullscreen?.();
      return;
    }
    if (fullscreen === "fallback") {
      setFullscreen("off");
      return;
    }
    if (!frame) return;
    // The frame goes fullscreen, never the <video>, so the watermark stays on top.
    if (frame.requestFullscreen) {
      try {
        await frame.requestFullscreen();
        const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
        await orientation.lock?.("landscape").catch(() => undefined);
        return;
      } catch {
        // fall through to the in-page version
      }
    } else if (frame.webkitRequestFullscreen) {
      frame.webkitRequestFullscreen();
      return;
    }
    // iPhone Safari cannot put an element fullscreen: fill the page instead.
    setFullscreen("fallback");
  }

  React.useEffect(() => {
    const doc = document as Document & { webkitFullscreenElement?: Element };
    function sync() {
      const active = document.fullscreenElement ?? doc.webkitFullscreenElement;
      setFullscreen((current) => (active === frameRef.current ? "native" : current === "native" ? "off" : current));
    }
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("webkitfullscreenchange", sync);
    };
  }, []);

  React.useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted;
  }, [muted, src]);

  React.useEffect(() => {
    if (fullscreen !== "fallback") return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [fullscreen]);

  // Controls fade away while the class plays and come back on any touch or movement.
  const poke = React.useCallback(() => {
    setChrome(true);
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setChrome(false), 2800);
  }, []);

  React.useEffect(() => {
    if (!playing) {
      setChrome(true);
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
    } else {
      poke();
    }
  }, [playing, poke]);

  React.useEffect(
    () => () => {
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
    },
    [],
  );

  function onKeyDown(event: React.KeyboardEvent) {
    const target = event.target as HTMLElement;
    const onButton = target.tagName === "BUTTON";
    const onRange = target.tagName === "INPUT";
    switch (event.key) {
      case " ":
      case "k":
        if (onButton) return;
        event.preventDefault();
        toggle();
        break;
      case "ArrowLeft":
      case "j":
        if (onRange) return;
        event.preventDefault();
        skip(-10);
        break;
      case "ArrowRight":
      case "l":
        if (onRange) return;
        event.preventDefault();
        skip(10);
        break;
      case "f":
        event.preventDefault();
        void toggleFullscreen();
        break;
      case "m":
        event.preventDefault();
        setMuted((value) => !value);
        break;
      case "Escape":
        if (fullscreen === "fallback") setFullscreen("off");
        break;
    }
    poke();
  }

  const started = state !== "idle";
  const showChrome = chrome || !playing;

  return (
    <div
      ref={frameRef}
      tabIndex={0}
      role="region"
      aria-label={`Video player: ${title}`}
      onKeyDown={onKeyDown}
      onPointerMove={poke}
      onContextMenu={(event) => event.preventDefault()}
      onDragStart={(event) => event.preventDefault()}
      className={cn(
        "group/player relative isolate select-none overflow-hidden bg-black text-white outline-none",
        "focus-visible:ring-2 focus-visible:ring-[--player-accent] focus-visible:ring-offset-2 focus-visible:ring-offset-black",
        fullscreen === "fallback" ? "fixed inset-0 z-[100] h-[100dvh] w-screen" : "aspect-video w-full",
        fullscreen === "native" && "h-full w-full",
        !showChrome && "cursor-none",
        className,
      )}
      style={{ WebkitTouchCallout: "none", WebkitUserSelect: "none" } as React.CSSProperties}
    >
      {src ? (
        <video
          ref={videoRef}
          key={sourceKey ?? "none"}
          src={src}
          playsInline
          preload="metadata"
          muted={muted}
          disablePictureInPicture
          disableRemotePlayback
          controlsList="nodownload nofullscreen noremoteplayback noplaybackrate"
          x-webkit-airplay="deny"
          draggable={false}
          className="pointer-events-none absolute inset-0 h-full w-full object-contain"
          onLoadedMetadata={onLoadedMetadata}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onWaiting={() => setWaiting(true)}
          onPlaying={() => {
            setWaiting(false);
            refreshesRef.current = 0;
          }}
          onCanPlay={() => setWaiting(false)}
          onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
          onDurationChange={(event) => setDuration(event.currentTarget.duration || 0)}
          onProgress={(event) => {
            const ranges = event.currentTarget.buffered;
            if (ranges.length) setBuffered(ranges.end(ranges.length - 1));
          }}
          onError={() => void refresh()}
        />
      ) : null}

      {/* The surface catches taps so the video element itself is never the click target. */}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden
        className="absolute inset-0 z-10 cursor-[inherit]"
        onClick={(event) => {
          if (event.detail > 1) return;
          if (!started) {
            toggle();
            return;
          }
          if (!chrome && playing) {
            poke();
            return;
          }
          toggle();
        }}
        onDoubleClick={() => void toggleFullscreen()}
      />

      {src && state !== "failed" ? <Watermark text={watermark} /> : null}

      {/* Before the first play: a single large control. */}
      {!started || state === "failed" ? (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-[radial-gradient(ellipse_at_center,rgba(255,255,255,0.06),transparent_70%)] px-6 text-center">
          <button
            type="button"
            onClick={toggle}
            aria-label={state === "failed" ? `Try playing ${title} again` : `Play ${title}`}
            className="pointer-events-auto grid h-16 w-16 place-items-center rounded-full bg-[--player-accent] text-[--player-on-accent] shadow-[0_8px_30px_rgba(0,0,0,0.45)] transition-transform duration-150 hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:h-20 sm:w-20"
          >
            {state === "failed" ? <RotateCcw className="h-7 w-7" /> : <Play className="ml-1 h-7 w-7 fill-current sm:h-8 sm:w-8" />}
          </button>
          {state === "failed" ? (
            <p className="max-w-xs text-sm text-white/80">
              The recording stopped loading. Check your connection, then try again.
            </p>
          ) : null}
        </div>
      ) : null}

      {state === "loading" || (waiting && playing) ? (
        <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center">
          <Loader2 className="h-10 w-10 animate-spin text-white/80" aria-label="Loading" />
        </div>
      ) : null}

      {started && state !== "failed" ? (
        <div
          className={cn(
            "absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-3 pb-2 pt-10 transition-opacity duration-200 sm:px-4 sm:pb-3",
            showChrome ? "opacity-100" : "pointer-events-none opacity-0",
          )}
        >
          <Scrubber
            time={time}
            duration={duration}
            buffered={buffered}
            onSeek={(value) => {
              if (videoRef.current) videoRef.current.currentTime = value;
              setTime(value);
            }}
          />
          <div className="mt-1 flex items-center gap-0.5 sm:gap-1">
            <ControlButton label={playing ? "Pause" : "Play"} onClick={toggle}>
              {playing ? <Pause className="h-5 w-5 fill-current" /> : <Play className="h-5 w-5 fill-current" />}
            </ControlButton>
            <ControlButton label="Back 10 seconds" onClick={() => skip(-10)}>
              <RotateCcw className="h-[18px] w-[18px]" />
            </ControlButton>
            <ControlButton label="Forward 10 seconds" onClick={() => skip(10)}>
              <RotateCw className="h-[18px] w-[18px]" />
            </ControlButton>
            <ControlButton label={muted ? "Unmute" : "Mute"} onClick={() => setMuted((value) => !value)} className="hidden sm:grid">
              {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
            </ControlButton>
            <span className="ml-1 text-xs tabular-nums text-white/85 sm:text-sm">
              {clock(time)}
              <span className="text-white/50"> / {clock(duration)}</span>
            </span>
            <span className="flex-1" />
            <button
              type="button"
              onClick={cycleRate}
              aria-label={`Playback speed ${rate}x. Change speed`}
              className="h-10 min-w-12 rounded-md px-2 text-xs font-semibold tabular-nums text-white/90 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:text-sm"
            >
              {rate}×
            </button>
            <ControlButton
              label={fullscreen === "off" ? "Full screen" : "Exit full screen"}
              onClick={() => void toggleFullscreen()}
            >
              {fullscreen === "off" ? <Maximize className="h-5 w-5" /> : <Minimize className="h-5 w-5" />}
            </ControlButton>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ControlButton({
  label,
  onClick,
  className,
  children,
}: {
  label: string;
  onClick: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        "grid h-10 w-10 place-items-center rounded-md text-white/90 transition-colors hover:bg-white/10 hover:text-white active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white",
        className,
      )}
    >
      {children}
    </button>
  );
}

function Scrubber({
  time,
  duration,
  buffered,
  onSeek,
}: {
  time: number;
  duration: number;
  buffered: number;
  onSeek: (value: number) => void;
}) {
  const played = duration ? (time / duration) * 100 : 0;
  const loaded = duration ? Math.min(100, (buffered / duration) * 100) : 0;
  return (
    <div className="group/scrub relative flex h-5 items-center">
      <div className="relative h-1 w-full overflow-hidden rounded-full bg-white/20 transition-[height] group-hover/scrub:h-1.5">
        <div className="absolute inset-y-0 left-0 bg-white/30" style={{ width: `${loaded}%` }} />
        <div className="absolute inset-y-0 left-0 bg-[--player-accent]" style={{ width: `${played}%` }} />
      </div>
      <div
        className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[--player-accent] opacity-0 shadow transition-opacity group-hover/scrub:opacity-100 group-focus-within/scrub:opacity-100"
        style={{ left: `${played}%` }}
      />
      <input
        type="range"
        min={0}
        max={duration || 0}
        step={1}
        value={Math.min(time, duration || 0)}
        onChange={(event) => onSeek(Number(event.target.value))}
        aria-label="Seek"
        aria-valuetext={`${clock(time)} of ${clock(duration)}`}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      />
    </div>
  );
}

/** The viewer's address and the date, moving to a new spot every few seconds. */
function Watermark({ text }: { text: string }) {
  const [spot, setSpot] = React.useState({ top: 12, left: 8 });
  React.useEffect(() => {
    const id = window.setInterval(() => {
      setSpot({ top: 8 + Math.random() * 70, left: 4 + Math.random() * 60 });
    }, 7000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute z-[15] whitespace-nowrap text-[11px] font-medium tabular-nums tracking-wide text-white/35 transition-[top,left] duration-[2000ms] ease-in-out [text-shadow:0_1px_2px_rgba(0,0,0,0.6)] motion-reduce:transition-none sm:text-[13px]"
      style={{ top: `${spot.top}%`, left: `${spot.left}%` }}
    >
      {text}
    </div>
  );
}

function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const s = Math.floor(seconds % 60);
  const m = Math.floor((seconds / 60) % 60);
  const h = Math.floor(seconds / 3600);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
