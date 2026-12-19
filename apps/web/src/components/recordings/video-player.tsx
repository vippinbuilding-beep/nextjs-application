"use client";

import {
  Loader2,
  Maximize,
  MessageSquare,
  Minimize,
  Pause,
  Play,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { useMediaQuery } from "@/hooks/use-media-query";
import { recordingMediaPath } from "@/lib/recordings/api-contract";
import { cn } from "@vippin/ui/lib/utils";

export interface VideoPlayerProps {
  /** Recording ID; builds `/api/recordings/[id]/media` automatically when `src` is omitted. */
  recordingId?: string;
  /** Gated media route URL (never the raw storage URL). */
  src?: string;
  poster?: string | null;
  /** Faint overlay text (e.g. the viewer handle) as a light anti-share deterrent. */
  watermark?: string;
  className?: string;
  /** Rendered inside a slide-in sidebar in fullscreen. */
  commentsSlot?: React.ReactNode;
  /** Edge-to-edge layout on small screens. */
  immersive?: boolean;
  /** Full-bleed theatre layout, no card chrome. */
  theatre?: boolean;
  /** Known aspect ratio to avoid layout shift. */
  initialAspectRatio?: number;
  /** Optional resume position in seconds, applied once before the viewer plays or seeks. */
  initialTime?: number | null;
  /** Fires on video `timeupdate` with current position, duration, and playing state. */
  onPlaybackTimeUpdate?: (currentTime: number, duration: number, playing: boolean) => void;
  /** Fires when playback pauses with current position and duration. */
  onPlaybackPause?: (currentTime: number, duration: number) => void;
  /** Fires when playback reaches the end of the video. */
  onPlaybackEnded?: (duration: number) => void;
}

const PLAYBACK_RATES = [1, 1.25, 1.5, 2, 0.5] as const;
const PLAYER_MAX_HEIGHT = "min(80svh, 820px)";
const THEATRE_ASPECT_RATIO = 16 / 9;

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  }
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function isKeyboardInputTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;

  const tagName = target.tagName.toLowerCase();
  return (
    target.isContentEditable ||
    tagName === "input" ||
    tagName === "textarea" ||
    tagName === "select" ||
    tagName === "button"
  );
}

const CONTROLS_VISIBILITY = cn(
  "opacity-0 transition-opacity",
  "group-hover/player:opacity-100 focus-within:opacity-100",
  "[@media(hover:none)]:opacity-100"
);

const CONTROLS_INTERACTIVE = cn(
  "pointer-events-none",
  "group-hover/player:pointer-events-auto group-focus-within/player:pointer-events-auto",
  "[@media(hover:none)]:pointer-events-auto"
);

const POINTER_IDLE_MS = 2500;

function isKeyboardFocusInside(container: HTMLElement | null): boolean {
  const active = document.activeElement;
  if (!container || !active || !container.contains(active)) return false;
  return active.matches(":focus-visible");
}

/**
 * Hardened custom video player for member-area recordings.
 *
 * Security posture (deterrence, not DRM): the source is our gated `media`
 * route, native download UI is disabled (`controlsList`, no context menu, no
 * PiP/remote playback), and there is never a link to the underlying file.
 */
export function VideoPlayer({
  recordingId,
  src,
  poster,
  watermark,
  className,
  commentsSlot,
  immersive = false,
  theatre = false,
  initialAspectRatio,
  initialTime,
  onPlaybackTimeUpdate,
  onPlaybackPause,
  onPlaybackEnded,
}: VideoPlayerProps) {
  const mediaSrc = src ?? (recordingId ? recordingMediaPath(recordingId) : "");

  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const aspectRatioLockedRef = useRef(false);
  const posterFailedRef = useRef(false);
  const pointerIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerDownRef = useRef(false);
  const appliedInitialTimeRef = useRef(false);
  const hasUserInteractedRef = useRef(false);

  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [rate, setRate] = useState<number>(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentsMounted, setCommentsMounted] = useState(false);
  const defaultAspectRatio = initialAspectRatio ?? 16 / 9;
  const [aspectRatio, setAspectRatio] = useState(defaultAspectRatio);
  const [showPoster, setShowPoster] = useState(Boolean(poster));
  const [pointerIdle, setPointerIdle] = useState(false);
  const isLargeScreen = useMediaQuery("(min-width: 1024px)");
  const showPlayerComments = Boolean(commentsSlot) && fullscreen;

  const progressPercent =
    duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const progressTrackStyle: React.CSSProperties = {
    background: `linear-gradient(to right, var(--primary) 0%, var(--primary) ${progressPercent}%, rgb(255 255 255 / 0.3) ${progressPercent}%, rgb(255 255 255 / 0.3) 100%)`,
  };

  const containerStyle: React.CSSProperties | undefined = fullscreen
    ? undefined
    : theatre
      ? {
          aspectRatio: THEATRE_ASPECT_RATIO,
          maxHeight: PLAYER_MAX_HEIGHT,
          maxWidth: `calc(${PLAYER_MAX_HEIGHT} * ${THEATRE_ASPECT_RATIO})`,
        }
      : { aspectRatio };

  const syncAspectRatioFromVideo = useCallback(
    (video: HTMLVideoElement) => {
      if (aspectRatioLockedRef.current) return;
      if (poster && !posterFailedRef.current) return;

      const { videoWidth, videoHeight } = video;
      if (videoWidth > 0 && videoHeight > 0) {
        setAspectRatio(videoWidth / videoHeight);
        aspectRatioLockedRef.current = true;
      }
    },
    [poster]
  );

  const lockAspectRatio = useCallback((width: number, height: number) => {
    if (width <= 0 || height <= 0 || aspectRatioLockedRef.current) return;
    setAspectRatio(width / height);
    aspectRatioLockedRef.current = true;
  }, []);

  useEffect(() => {
    aspectRatioLockedRef.current = false;
    posterFailedRef.current = false;
    appliedInitialTimeRef.current = false;
    hasUserInteractedRef.current = false;
    setAspectRatio(defaultAspectRatio);
    setShowPoster(Boolean(poster));
    setReady(false);
    setLoading(true);
    setPlaying(false);
    if (!poster) return;

    const img = new Image();
    img.onload = () => {
      lockAspectRatio(img.naturalWidth, img.naturalHeight);
    };
    img.onerror = () => {
      posterFailedRef.current = true;
      const video = videoRef.current;
      if (video && video.videoWidth > 0 && video.videoHeight > 0) {
        lockAspectRatio(video.videoWidth, video.videoHeight);
      }
    };
    img.src = poster;

    return () => {
      img.onload = null;
      img.onerror = null;
    };
  }, [defaultAspectRatio, lockAspectRatio, poster, mediaSrc]);

  const canStartPlayback = useCallback((video: HTMLVideoElement) => {
    return video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA;
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      if (!canStartPlayback(video)) return;
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, [canStartPlayback]);

  const applyInitialTime = useCallback(
    (video: HTMLVideoElement) => {
      if (appliedInitialTimeRef.current || hasUserInteractedRef.current) return;
      if (initialTime == null || !Number.isFinite(initialTime) || initialTime <= 0) return;
      if (video.readyState < HTMLMediaElement.HAVE_METADATA) return;

      const mediaDuration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      const target = mediaDuration > 0 ? Math.min(initialTime, mediaDuration) : initialTime;
      video.currentTime = target;
      setCurrentTime(target);
      appliedInitialTimeRef.current = true;
    },
    [initialTime]
  );

  useEffect(() => {
    const video = videoRef.current;
    if (video) applyInitialTime(video);
  }, [applyInitialTime, duration]);

  const handleSeek = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const video = videoRef.current;
    if (!video) return;
    hasUserInteractedRef.current = true;
    const next = Number(event.target.value);
    video.currentTime = next;
    setCurrentTime(next);
  }, []);

  const handleTimeUpdate = useCallback(
    (event: React.SyntheticEvent<HTMLVideoElement>) => {
      const video = event.currentTarget;
      setCurrentTime(video.currentTime);
      const mediaDuration = Number.isFinite(video.duration) ? video.duration : 0;
      onPlaybackTimeUpdate?.(video.currentTime, mediaDuration, !video.paused);
    },
    [onPlaybackTimeUpdate]
  );

  const handleVolume = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const video = videoRef.current;
    if (!video) return;
    const next = Number(event.target.value);
    video.volume = next;
    video.muted = next === 0;
    setVolume(next);
    setMuted(next === 0);
  }, []);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
  }, []);

  const cycleRate = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const index = PLAYBACK_RATES.indexOf(rate as (typeof PLAYBACK_RATES)[number]);
    const next = PLAYBACK_RATES[(index + 1) % PLAYBACK_RATES.length];
    video.playbackRate = next;
    setRate(next);
  }, [rate]);

  const toggleFullscreen = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void container.requestFullscreen();
    }
  }, []);

  useEffect(() => {
    const onFullscreenChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!showPlayerComments) {
      setCommentsOpen(false);
      setCommentsMounted(false);
    }
  }, [showPlayerComments]);

  const toggleComments = useCallback(() => {
    if (commentsOpen) {
      setCommentsOpen(false);
      return;
    }
    if (commentsMounted) {
      setCommentsOpen(true);
      return;
    }
    setCommentsMounted(true);
    requestAnimationFrame(() => requestAnimationFrame(() => setCommentsOpen(true)));
  }, [commentsOpen, commentsMounted]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.repeat ||
        (event.key !== " " && event.code !== "Space") ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        isKeyboardInputTarget(event.target)
      ) {
        return;
      }

      const video = videoRef.current;
      if (!video) return;
      if (video.paused && !ready) return;

      event.preventDefault();
      togglePlay();
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [ready, togglePlay]);

  const clearPointerIdleTimer = useCallback(() => {
    if (pointerIdleTimerRef.current) {
      clearTimeout(pointerIdleTimerRef.current);
      pointerIdleTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearPointerIdleTimer, [clearPointerIdleTimer]);

  useEffect(() => {
    if (!commentsOpen) return;
    clearPointerIdleTimer();
    setPointerIdle(false);
  }, [commentsOpen, clearPointerIdleTimer]);

  const handlePointerActivity = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.pointerType !== "mouse") return;
      if (commentsOpen) return;

      setPointerIdle((idle) => (idle ? false : idle));

      clearPointerIdleTimer();
      pointerIdleTimerRef.current = setTimeout(() => {
        if (pointerDownRef.current) return;
        if (isKeyboardFocusInside(containerRef.current)) return;
        setPointerIdle(true);
      }, POINTER_IDLE_MS);
    },
    [clearPointerIdleTimer, commentsOpen]
  );

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.pointerType === "mouse") pointerDownRef.current = true;
      handlePointerActivity(event);
    },
    [handlePointerActivity]
  );

  useEffect(() => {
    const onPointerUp = () => {
      pointerDownRef.current = false;
    };
    document.addEventListener("pointerup", onPointerUp);
    document.addEventListener("pointercancel", onPointerUp);
    return () => {
      document.removeEventListener("pointerup", onPointerUp);
      document.removeEventListener("pointercancel", onPointerUp);
    };
  }, []);

  const handlePointerLeave = useCallback(() => {
    clearPointerIdleTimer();
    setPointerIdle(false);
  }, [clearPointerIdleTimer]);

  return (
    <div
      ref={containerRef}
      onContextMenu={(e) => e.preventDefault()}
      onPointerEnter={handlePointerActivity}
      onPointerMove={handlePointerActivity}
      onPointerDown={handlePointerDown}
      onPointerLeave={handlePointerLeave}
      className={cn(
        "group/player relative w-full overflow-hidden bg-black",
        pointerIdle && "cursor-none",
        theatre && "rounded-none border-0 shadow-none",
        !theatre &&
          immersive &&
          "rounded-none border-0 shadow-none lg:rounded-2xl lg:border lg:border-border",
        !theatre && !immersive && "rounded-2xl border border-border",
        fullscreen && "aspect-auto h-screen w-screen rounded-none border-0 shadow-none",
        className
      )}
    >
      <div
        style={fullscreen ? undefined : containerStyle}
        className={cn("relative mx-auto w-full", fullscreen && "absolute inset-0")}
      >
        <video
          ref={videoRef}
          src={mediaSrc}
          playsInline
          preload="auto"
          controlsList="nodownload noremoteplayback noplaybackrate"
          disablePictureInPicture
          disableRemotePlayback
          onContextMenu={(e) => e.preventDefault()}
          onClick={() => {
            if (ready || playing) togglePlay();
          }}
          onPlay={() => {
            hasUserInteractedRef.current = true;
            setPlaying(true);
          }}
          onPause={(e) => {
            setPlaying(false);
            const mediaDuration = Number.isFinite(e.currentTarget.duration)
              ? e.currentTarget.duration
              : 0;
            onPlaybackPause?.(e.currentTarget.currentTime, mediaDuration);
          }}
          onEnded={(e) => {
            setPlaying(false);
            const mediaDuration = Number.isFinite(e.currentTarget.duration)
              ? e.currentTarget.duration
              : 0;
            onPlaybackEnded?.(mediaDuration);
          }}
          onWaiting={() => setLoading(true)}
          onStalled={() => setLoading(true)}
          onCanPlay={() => {
            setReady(true);
            setLoading(false);
          }}
          onPlaying={() => setLoading(false)}
          onLoadedData={() => setShowPoster(false)}
          onTimeUpdate={handleTimeUpdate}
          onLoadedMetadata={(e) => {
            syncAspectRatioFromVideo(e.currentTarget);
            setDuration(e.currentTarget.duration);
            applyInitialTime(e.currentTarget);
          }}
          onError={() => {
            setReady(false);
            setLoading(false);
          }}
          onVolumeChange={(e) => {
            setMuted(e.currentTarget.muted);
            setVolume(e.currentTarget.volume);
          }}
          className="absolute inset-0 size-full object-contain"
        >
          Seu navegador não suporta a reprodução de vídeo.
        </video>

        {poster && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={poster}
            alt=""
            aria-hidden
            className={cn(
              "pointer-events-none absolute inset-0 size-full object-contain transition-opacity duration-200",
              showPoster ? "opacity-100" : "opacity-0"
            )}
          />
        )}

        {watermark && (
          <span className="pointer-events-none absolute right-3 top-3 select-none rounded-md bg-black/40 px-2 py-0.5 text-xs font-semibold text-white/60">
            {watermark}
          </span>
        )}

        {!ready && loading && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30">
            <span className="flex size-16 items-center justify-center rounded-full border border-border bg-primary text-primary-foreground">
              <Loader2 className="size-7 animate-spin" />
            </span>
          </div>
        )}

        {playing && loading && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30">
            <span className="flex size-16 items-center justify-center rounded-full border border-border bg-primary text-primary-foreground">
              <Loader2 className="size-7 animate-spin" />
            </span>
          </div>
        )}
      </div>

      <div
        className={cn(
          "pointer-events-none absolute inset-0 flex flex-col justify-end gap-1 bg-linear-to-t from-black/80 via-black/40 via-30% to-transparent p-3",
          pointerIdle ? "opacity-0 transition-opacity" : CONTROLS_VISIBILITY
        )}
      >
        <input
          type="range"
          min={0}
          max={duration || 0}
          step={0.1}
          value={currentTime}
          onChange={handleSeek}
          aria-label="Progresso do vídeo"
          style={progressTrackStyle}
          className={cn(
            "h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/30 accent-primary",
            pointerIdle ? "pointer-events-none" : CONTROLS_INTERACTIVE
          )}
        />

        <div
          className={cn(
            "flex items-center gap-2 text-white",
            pointerIdle ? "pointer-events-none" : CONTROLS_INTERACTIVE
          )}
        >
          <button
            type="button"
            onClick={togglePlay}
            disabled={!playing && !ready}
            aria-label={playing ? "Pausar" : "Reproduzir"}
            aria-disabled={!playing && !ready}
            className={cn(
              "flex size-8 items-center justify-center rounded-lg transition-colors hover:bg-white/20",
              !playing && !ready ? "cursor-not-allowed opacity-40" : "cursor-pointer"
            )}
          >
            {playing ? <Pause className="size-5" /> : <Play className="size-5" />}
          </button>

          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? "Ativar som" : "Silenciar"}
            className="flex size-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-white/20"
          >
            {muted || volume === 0 ? (
              <VolumeX className="size-5" />
            ) : (
              <Volume2 className="size-5" />
            )}
          </button>

          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : volume}
            onChange={handleVolume}
            aria-label="Volume"
            className="hidden h-1.5 w-20 cursor-pointer appearance-none rounded-full bg-white/30 accent-primary sm:block"
          />

          <span className="text-xs font-semibold tabular-nums">
            {formatTime(currentTime)} / {formatTime(duration)}
          </span>

          <div className="ml-auto flex items-center gap-2">
            {showPlayerComments && (
              <button
                type="button"
                onClick={toggleComments}
                aria-label={commentsOpen ? "Fechar comentários" : "Abrir comentários"}
                aria-expanded={commentsOpen}
                className={cn(
                  "flex size-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-white/20",
                  commentsOpen && "bg-white/20"
                )}
              >
                <MessageSquare className="size-5" />
              </button>
            )}

            <button
              type="button"
              onClick={cycleRate}
              aria-label="Velocidade de reprodução"
              className="flex h-8 cursor-pointer items-center justify-center rounded-lg px-2 text-xs font-semibold tabular-nums transition-colors hover:bg-white/20"
            >
              {rate}x
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={fullscreen ? "Sair da tela cheia" : "Tela cheia"}
              className="flex size-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-white/20"
            >
              {fullscreen ? <Minimize className="size-5" /> : <Maximize className="size-5" />}
            </button>
          </div>
        </div>
      </div>

      {showPlayerComments && commentsMounted && (
        <>
          <button
            type="button"
            aria-label="Fechar comentários"
            tabIndex={commentsOpen ? 0 : -1}
            onClick={() => setCommentsOpen(false)}
            className={cn(
              "absolute inset-0 z-30 bg-black/45 transition-opacity duration-300",
              commentsOpen ? "opacity-100" : "pointer-events-none opacity-0"
            )}
          />
          <aside
            aria-hidden={!commentsOpen}
            className={cn(
              "absolute z-40 flex flex-col overflow-hidden",
              "rounded-2xl border border-border bg-background text-foreground",
              "transition-[transform,opacity] duration-300 ease-out",
              commentsOpen
                ? "translate-x-0 opacity-100"
                : "pointer-events-none translate-x-[110%] opacity-0",
              !isLargeScreen && fullscreen
                ? "inset-0 rounded-none border-0 shadow-none"
                : fullscreen
                  ? "top-6 right-5 bottom-10 w-[min(calc(100%-2.5rem),380px)]"
                  : immersive
                    ? "inset-2 rounded-xl"
                    : "top-4 right-3 bottom-6 w-[min(calc(100%-1.25rem),340px)]"
            )}
          >
            <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
              <span className="flex items-center gap-2 text-sm font-semibold">
                <MessageSquare className="size-4" />
                Comentários
              </span>
              <button
                type="button"
                onClick={() => setCommentsOpen(false)}
                aria-label="Fechar comentários"
                className="flex size-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-muted"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-1 py-1">{commentsSlot}</div>
          </aside>
        </>
      )}
    </div>
  );
}
