import { Download, ExternalLink } from "lucide-react";
import { ConversationAudio, ConversationVideo } from "./ConversationMediaPlayer.js";
import { artifactContentUrl } from "../../../api/media.js";
import { useI18n } from "../../../i18n.js";
import { artifactDownloadName } from "../../../lib/artifacts.js";
import type { RunArtifact } from "../../../types.js";

export function ConversationMediaArtifact({ artifact, cwd, generated = false }: {
  readonly artifact: RunArtifact;
  readonly cwd: string;
  readonly generated?: boolean;
}): React.JSX.Element {
  const { t } = useI18n();
  const url = artifactContentUrl(artifact.id, cwd);
  const title = artifact.title || artifactDownloadName(artifact);
  const source = { url, name: generated ? artifactDownloadName(artifact) : title, stored: { cwd, path: artifact.path } };
  if (artifact.type === "audio") return <ConversationAudio {...source} />;
  return (
    <figure className={`conversation-generated-media-artifact artifact-${artifact.type}`}>
      {artifact.type === "video" ? (
        <ConversationVideo source={source} title={title} type={artifact.contentType ?? "video/mp4"} generated={generated} />
      ) : (
        <img src={url} alt={title} loading="lazy" />
      )}
      {generated ? (
        <figcaption aria-label={t("Generated result actions")}>
          <span className="conversation-generated-media-actions">
            <a href={url} target="_blank" rel="noreferrer" aria-label={t("Open generated result")} title={t("Open generated result")}>
              <ExternalLink size={15} />
            </a>
            <a href={url} download={artifactDownloadName(artifact)} aria-label={t("Download generated result")} title={t("Download generated result")}>
              <Download size={15} />
            </a>
          </span>
        </figcaption>
      ) : null}
    </figure>
  );
}
