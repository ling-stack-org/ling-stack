import { createPortal } from "react-dom";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { readStartupAnimationVideo } from "../../api/startup-animation.js";
import {
  createLaunchAnimation,
  LAUNCH_ANIMATION_FADE_DURATION,
  type LaunchAnimationController,
} from "./launch-animation.js";
import { useTheme } from "../../theme.js";

export interface LaunchTransitionProps {
  readonly referenceImageUrl?: string;
  readonly onFinished?: () => void;
}

export function LaunchTransition({
  referenceImageUrl,
  onFinished,
}: LaunchTransitionProps): React.JSX.Element | null {
  const { readThemePackage, resolved } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const controllerRef = useRef<LaunchAnimationController | undefined>(undefined);
  const objectUrlRef = useRef<string | undefined>(undefined);
  const onFinishedRef = useRef(onFinished);
  const finishedRef = useRef(false);
  const fadeTimerRef = useRef<number | undefined>(undefined);
  const [exiting, setExiting] = useState(false);
  const [visible, setVisible] = useState(true);
  const [media, setMedia] = useState<Blob | null | undefined>(undefined);
  const [videoUrl, setVideoUrl] = useState<string | undefined>(undefined);
  const [introComplete, setIntroComplete] = useState(false);
  const [handoff, setHandoff] = useState(false);

  const complete = (): void => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setExiting(true);
    fadeTimerRef.current = window.setTimeout(() => {
      setVisible(false);
      onFinishedRef.current?.();
    }, LAUNCH_ANIMATION_FADE_DURATION);
  };

  useEffect(() => {
    onFinishedRef.current = onFinished;
  }, [onFinished]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      if (finishedRef.current) return undefined;
      finishedRef.current = true;
      setVisible(false);
      onFinishedRef.current?.();
      return undefined;
    }
    const timeout = window.setTimeout(complete, 5000);
    const introTimer = window.setTimeout(() => setIntroComplete(true), 720);
    let cancelled = false;
    void readStartupAnimationVideo()
      .then((video) => { if (!cancelled) setMedia(video ?? null); })
      .catch(() => { if (!cancelled) setMedia(null); });
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      window.clearTimeout(introTimer);
    };
  }, []);

  useEffect(() => {
    if (!media) return undefined;
    const url = URL.createObjectURL(media);
    setVideoUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [media]);

  useEffect(() => () => {
    if (fadeTimerRef.current !== undefined) window.clearTimeout(fadeTimerRef.current);
  }, []);

  useLayoutEffect(() => {
    if (!visible) return undefined;
    const roots = ["root", "ling-ui-overlay-root"]
      .map((id) => document.getElementById(id))
      .filter((root): root is HTMLElement => root !== null)
      .map((root) => ({ root, previousInert: root.inert }));
    for (const { root } of roots) root.inert = true;
    const blockKeyboard = (event: KeyboardEvent): void => {
      if (event.key === "Escape") complete();
      event.stopImmediatePropagation();
      if (!event.metaKey && !event.ctrlKey) event.preventDefault();
    };
    window.addEventListener("keydown", blockKeyboard, true);
    return () => {
      window.removeEventListener("keydown", blockKeyboard, true);
      for (const { root, previousInert } of roots) root.inert = previousInert;
    };
  }, [visible, media]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || media !== null) return undefined;

    let controller: LaunchAnimationController;
    try {
      controller = createLaunchAnimation(canvas, {
        ...((objectUrlRef.current ?? referenceImageUrl) !== undefined ? { referenceImageUrl: objectUrlRef.current ?? referenceImageUrl } : {}),
        onComplete: complete,
      });
    } catch (error) {
      console.warn("Launch animation could not start.", error);
      finishedRef.current = true;
      setVisible(false);
      onFinishedRef.current?.();
      return undefined;
    }
    controllerRef.current = controller;

    return () => {
      controller?.destroy();
      controllerRef.current = undefined;
    };
  }, [referenceImageUrl, media]);

  useEffect(() => {
    const referenceImage = resolved.manifest.launchAnimation?.referenceImage;
    if (!referenceImage) return undefined;
    let cancelled = false;
    void readThemePackage(resolved.themeId)
      .then((storedPackage) => {
        const asset = storedPackage?.launchAnimation;
        if (cancelled || !asset || asset.path !== referenceImage) return;
        const url = URL.createObjectURL(asset.blob);
        const previousUrl = objectUrlRef.current;
        objectUrlRef.current = url;
        if (previousUrl) URL.revokeObjectURL(previousUrl);
        controllerRef.current?.setReferenceImageUrl(url);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      const previousUrl = objectUrlRef.current;
      objectUrlRef.current = undefined;
      if (previousUrl) URL.revokeObjectURL(previousUrl);
    };
  }, [readThemePackage, resolved.manifest.launchAnimation?.referenceImage, resolved.themeId]);

  if (!visible) return null;

  const showVideo = Boolean(media && videoUrl && introComplete);

  const transition = (
    <div
      className="ling-launch-transition"
      data-mode={showVideo ? "video" : media === null ? "canvas" : "loading"}
      data-state={exiting ? "exiting" : handoff ? "handoff" : "playing"}
      data-handoff={handoff}
      data-testid="ling-launch-transition"
      onClick={complete}
    >
      {showVideo ? (
        <div className="ling-launch-video-stage">
          <video
            aria-hidden="true"
            src={videoUrl}
            autoPlay
            muted
            playsInline
            onLoadedMetadata={(event) => {
              const video = event.currentTarget;
              if (!Number.isFinite(video.duration) || video.duration > 5) setMedia(null);
            }}
            onTimeUpdate={(event) => {
              const video = event.currentTarget;
              if (Number.isFinite(video.duration) && video.currentTime >= video.duration - 0.55) {
                setHandoff(true);
              }
            }}
            onEnded={complete}
            onError={() => { setHandoff(false); setMedia(null); }}
          />
        </div>
      ) : media === null ? <canvas ref={canvasRef} aria-hidden="true" /> : null}
      {media !== null ? (
        <div className="ling-launch-brand" aria-hidden="true">
          <span className="ling-launch-brand-emblem">
            <img src={`${import.meta.env.BASE_URL}icons/ling-mark.svg`} alt="" />
          </span>
          <img className="ling-launch-hand" src={`${import.meta.env.BASE_URL}illustrations/launch-hand.svg`} alt="" />
          <span className="ling-launch-brand-ripple" />
        </div>
      ) : null}
      {media !== null ? (
        <button className="ling-launch-skip" type="button" onClick={complete}>
          跳过 <kbd>Esc</kbd>
        </button>
      ) : null}
    </div>
  );

  return typeof document === "undefined" ? transition : createPortal(transition, document.body);
}
