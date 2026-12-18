import { useRef, useState, type RefObject } from "react";
import { AudioLines, Check, Copy, Download, Ellipsis, PictureInPicture2 } from "lucide-react";
import { getEffectiveConfig } from "../../../api/config.js";
import { useI18n } from "../../../i18n.js";
import { Menu, MenuContent, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger, useLingToast } from "../../ui/index.js";

interface MediaSource {
  readonly url: string;
  readonly name: string;
  readonly stored?: { readonly cwd: string; readonly path: string };
}

const rates = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

async function copyMediaLocation({ stored, url }: MediaSource): Promise<void> {
  if (!stored) return navigator.clipboard.writeText(url);
  const { paths } = await getEffectiveConfig(stored.cwd);
  const root = paths.workspace.artifactsDir;
  const separator = root.includes("\\") ? "\\" : "/";
  const path = /^(?:[a-z]:[\\/]|\/)/iu.test(stored.path)
    ? stored.path : root + separator + stored.path.replaceAll("/", separator);
  await navigator.clipboard.writeText(path);
}

async function saveCopy({ url, name }: MediaSource): Promise<void> {
  const browser = window as Window & {
    showSaveFilePicker?: (options: { suggestedName: string }) => Promise<FileSystemFileHandle>;
  };
  const file = await browser.showSaveFilePicker?.({ suggestedName: name });
  const response = await fetch(url, { credentials: "same-origin" });
  if (!response.ok || !response.body) throw new Error("media_download_failed");
  if (file) return response.body.pipeTo(await file.createWritable());

  const link = document.createElement("a");
  link.href = URL.createObjectURL(await response.blob());
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function MediaMenu({ source, video }: {
  readonly source: MediaSource;
  readonly video?: RefObject<HTMLVideoElement | null>;
}): React.JSX.Element {
  const { t } = useI18n();
  const { showToast } = useLingToast();
  const [rate, setRate] = useState(1);
  const [inPicture, setInPicture] = useState(false);
  const [canFloat, setCanFloat] = useState(false);
  const [saving, setSaving] = useState(false);
  const label = t("More actions for {name}", { name: source.name });

  function onOpenChange(open: boolean) {
    const player = video?.current;
    if (!open || !player) return;
    setRate(player.playbackRate);
    setInPicture(document.pictureInPictureElement === player);
    setCanFloat(Boolean(document.pictureInPictureEnabled && typeof player.requestPictureInPicture === "function" && !player.disablePictureInPicture));
  }

  async function togglePicture() {
    const player = video?.current;
    if (!player) return;
    if (document.pictureInPictureElement === player) await document.exitPictureInPicture();
    else await player.requestPictureInPicture();
  }

  function save() {
    setSaving(true);
    void saveCopy(source).catch(error => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      showToast({ message: t("Could not save the file."), tone: "error" });
    }).finally(() => setSaving(false));
  }

  return (
    <Menu onOpenChange={onOpenChange}>
      <MenuTrigger asChild>
        <button type="button" className="message-rich-icon-button" aria-label={label} title={label}>
          <Ellipsis size={18} aria-hidden="true" />
        </button>
      </MenuTrigger>
      <MenuContent align="end" className="conversation-media-menu">
        <MenuItem onSelect={() => void copyMediaLocation(source).then(
          () => showToast({ message: t("Copied"), tone: "success" }),
          () => showToast({ message: t("Copy failed"), tone: "error" }),
        )}>
          <Copy size={14} aria-hidden="true" />{source.stored ? t("Copy path") : t("Copy link")}
        </MenuItem>
        <MenuItem disabled={saving} onSelect={save}>
          <Download size={14} aria-hidden="true" />{video ? t("Save video as…") : t("Save a copy…")}
        </MenuItem>
        {video ? <>
          <MenuSeparator />
          <div className="conversation-media-menu-label">{t("Playback speed")}</div>
          <MenuRadioGroup aria-label={t("Playback speed")} value={String(rate)} onValueChange={value => {
            if (video.current) video.current.playbackRate = Number(value);
          }}>
            {rates.map(speed => (
              <MenuRadioItem key={speed} value={String(speed)}>
                {speed}×{rate === speed ? <Check size={14} aria-hidden="true" /> : null}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
          {canFloat ? <>
            <MenuSeparator />
            <MenuItem onSelect={() => void togglePicture().catch(() =>
              showToast({ message: t("Picture in picture is unavailable."), tone: "error" }))}>
              <PictureInPicture2 size={14} aria-hidden="true" />
              {inPicture ? t("Exit picture in picture") : t("Picture in picture")}
            </MenuItem>
          </> : null}
        </> : null}
      </MenuContent>
    </Menu>
  );
}

function PlaybackError({ retry, audio }: { readonly retry: () => void; readonly audio?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="conversation-generated-media-message" role="status">
      {audio ? t("This audio could not be played.") : t("This browser cannot play this video.")}
      <button type="button" className="conversation-media-retry" onClick={retry}>{t("Retry")}</button>
    </div>
  );
}

export function ConversationAudio(source: MediaSource): React.JSX.Element {
  const { t } = useI18n();
  const audio = useRef<HTMLAudioElement>(null);
  const [failed, setFailed] = useState(false);
  const format = source.name.split(".").at(-1)?.toUpperCase() ?? "";
  return (
    <div className="conversation-audio">
      <div className="conversation-generated-media-header">
        <AudioLines size={20} aria-hidden="true" />
        <span className="conversation-generated-media-heading">
          <strong title={source.name}>{source.name}</strong>
          <small>{t("{format} audio", { format })}</small>
        </span>
        <MediaMenu source={source} />
      </div>
      <audio ref={audio} src={source.url} aria-label={source.name} controls preload="metadata" crossOrigin="anonymous"
        onError={() => setFailed(true)} onLoadedMetadata={() => setFailed(false)} />
      {failed ? <PlaybackError audio retry={() => audio.current?.load()} /> : null}
    </div>
  );
}

export function ConversationVideo({ source, title, type, generated }: {
  readonly source: MediaSource;
  readonly title: string;
  readonly type: string;
  readonly generated: boolean;
}): React.JSX.Element {
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  return (
    <>
      <video ref={video} crossOrigin="anonymous" controls preload="metadata" playsInline aria-label={title}
        onError={() => setFailed(true)} onLoadedMetadata={() => setFailed(false)}>
        <source src={source.url} type={type} onError={() => setFailed(true)} />
      </video>
      {failed ? <PlaybackError retry={() => video.current?.load()} /> : null}
      <div className="conversation-video-artifact-title">
        {!generated ? <span>{title}</span> : null}
        <MediaMenu source={source} video={video} />
      </div>
    </>
  );
}
