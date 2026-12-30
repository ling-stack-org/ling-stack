import { ClipboardCheck, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DesktopMobileAccessCapabilities, DesktopMobileAccessStatus, DesktopReceiptSharingConfiguration, DesktopReceiptSharingStatus } from "../../../../../desktop/shared/desktop-capabilities.js";
import { useI18n } from "../../../i18n.js";
import { Badge, Button, Field, InlineFeedback, Skeleton } from "../../../shared/ui/index.js";
import { readReceiptSharingFiles, receiptSharingScope } from "./receipt-sharing.js";

interface Props {
  capability: DesktopMobileAccessCapabilities;
  pairing: DesktopMobileAccessStatus;
  scope: string;
}

const outcomeLabels = { accepted: "Accepted", succeeded: "Succeeded", failed: "Failed", unknown: "Unknown" } as const;

export function ReceiptSharingSection({ capability, pairing, scope }: Props): React.JSX.Element {
  const { t } = useI18n();
  const [status, setStatus] = useState<DesktopReceiptSharingStatus>();
  const [draft, setDraft] = useState<DesktopReceiptSharingConfiguration>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<"unavailable" | "configuration" | "action">();
  const sequence = useRef(0);
  const writing = useRef(false);
  const reading = useRef(false);
  const uploadOrder = useRef(0);

  const load = useCallback(async (mutation?: () => Promise<DesktopReceiptSharingStatus>): Promise<void> => {
    if (writing.current || (!mutation && reading.current)) return;
    if (!mutation) reading.current = true;
    const id = ++sequence.current;
    if (mutation) { writing.current = true; setBusy(true); }
    try {
      if (mutation && receiptSharingScope(await capability.status()) !== scope) throw new Error("Pairing changed");
      const result = await (mutation ? mutation() : capability.getReceiptSharing());
      if (receiptSharingScope(await capability.status()) !== scope) throw new Error("Pairing changed");
      if (id !== sequence.current) return;
      setStatus(result);
      setError(previous => previous === "configuration" && !mutation ? previous : undefined);
      if (mutation) setDraft(undefined);
    } catch {
      if (id !== sequence.current) return;
      ++uploadOrder.current;
      setStatus(undefined);
      setDraft(undefined);
      setError(mutation ? "action" : "unavailable");
    } finally {
      if (mutation) { writing.current = false; setBusy(false); }
      else reading.current = false;
    }
  }, [capability, scope]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 3_000);
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { ++sequence.current; ++uploadOrder.current; reading.current = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [load]);

  const decide = (trigger: HTMLButtonElement, collaborationId: string, decision: "approve" | "revoke"): void => {
    // A successful decision removes its button. Keep keyboard navigation on this task.
    trigger.closest("article")?.focus({ preventScroll: true });
    void load(() => decision === "approve"
      ? capability.approveReceiptSharing(collaborationId)
      : capability.revokeReceiptSharing(collaborationId));
  };

  const selectFiles = async (files: File[]): Promise<void> => {
    const id = ++uploadOrder.current;
    setDraft(undefined);
    if (!files.length) return;
    try {
      const configuration = await readReceiptSharingFiles(files);
      if (receiptSharingScope(await capability.status()) !== scope) throw new Error("Pairing changed");
      if (id !== uploadOrder.current) return;
      setDraft(configuration);
      setError(undefined);
    } catch {
      if (id === uploadOrder.current) setError("configuration");
    }
  };

  return (
    <section className="mobile-access-card" aria-labelledby="receipt-sharing-title">
      <div className="mobile-access-paired-heading">
        <header className="mobile-access-section-header"><span aria-hidden="true"><ClipboardCheck /></span><h2 id="receipt-sharing-title">{t("Receipt sharing")}</h2></header>
        <Button variant="secondary" disabled={busy} leadingIcon={<RefreshCw />} onClick={() => void load()}>{t("Refresh")}</Button>
      </div>
      {error ? <InlineFeedback tone="danger" role="alert">
        {error === "configuration" ? t("Select a public receipt configuration bundle or three public identity and enrollment files, up to 64 KB each.")
          : error === "action" ? t("The sharing decision could not be confirmed. Refresh to check its status.") : t("Receipt sharing is unavailable for this pairing.")}
      </InlineFeedback> : null}
      {!status && !error ? <Skeleton width="100%" height={50} /> : null}
      {status ? <>
        <p>{t("The paired phone can share a task outcome and verification reference with this PC. Each approval applies to one task, target and connection.")}</p>
        <dl className="mobile-access-details">
          <div><dt>{t("Paired device")}</dt><dd>{pairing.pairedDevice?.displayName}</dd></div>
          <div><dt>{t("Workspace binding")}</dt><dd>{pairing.workspaceBindingId}</dd></div>
          {status.server ? <>
            <div><dt>{t("Ling Server")}</dt><dd>{status.server.origin}</dd></div>
            <div><dt>{t("Server identity epoch")}</dt><dd>{status.server.identityEpoch}</dd></div>
            <div><dt>{t("Server key fingerprint")}</dt><dd>{status.server.publicKeyFingerprint}</dd></div>
          </> : null}
          {status.pc && status.mobile ? <div><dt>{t("Enrolled peers")}</dt><dd>{status.mobile.peerId} → {status.pc.peerId}</dd></div> : null}
        </dl>
        <Field label={t("Import public configuration")} description={t("Choose one JSON bundle or three JSON files containing the server identity and both peer enrollments (64 KB per file).")}>
          <input data-ling-control-native="true" type="file" accept=".json,application/json" multiple disabled={busy} onChange={event => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            void selectFiles(files);
          }} />
        </Field>
        {draft ? <div className="mobile-access-device-candidate">
          <strong>{draft.server.origin}</strong><span>{draft.mobileEnrollment.peerId} → {draft.pcEnrollment.peerId}</span>
          <dl className="mobile-access-details">
            <div><dt>{t("Server identity epoch")}</dt><dd>{draft.server.identityEpoch}</dd></div>
            <div><dt>{t("Server key fingerprint")}</dt><dd>{draft.server.publicKeyFingerprint}</dd></div>
          </dl>
          <div className="mobile-access-actions">
            <Button variant="primary" disabled={busy} onClick={() => void load(() => capability.configureReceiptSharing(draft))}>{t("Apply configuration")}</Button>
            <Button variant="secondary" disabled={busy} onClick={() => setDraft(undefined)}>{t("Cancel")}</Button>
          </div>
        </div> : null}
        {status.requests.length === 0 ? <p>{t("No receipt sharing requests for this pairing.")}</p> : status.requests.map(({ status: decision, collaboration }) => (
          <article className="mobile-access-receipt-request" key={collaboration.collaborationId} tabIndex={-1} aria-label={collaboration.task.taskId}>
            <div className="mobile-access-paired-heading">
              <strong>{t("Task ID")} · {collaboration.task.taskId}</strong>
              <Badge tone={decision === "approved" ? "success" : decision === "pending" ? "warning" : "neutral"}>
                {decision === "approved" ? t("Approved") : decision === "pending" ? t("Pending") : t("Not granted")}
              </Badge>
            </div>
            <dl className="mobile-access-details">
              <div><dt>{t("Target")}</dt><dd>{collaboration.task.targetDeviceId}</dd></div>
              <div><dt>{t("Connection revision")}</dt><dd>{collaboration.task.targetConnectionRevision}</dd></div>
              {collaboration.lastReceipt ? <>
                <div><dt>{t("Received outcome")}</dt><dd>{t(outcomeLabels[collaboration.lastReceipt.status])}</dd></div>
                <div><dt>{t("Mobile journal revision")}</dt><dd>{collaboration.lastReceipt.mobileJournalRevision}</dd></div>
                {collaboration.lastReceipt.verificationRef ? <div><dt>{t("Verification reference")}</dt><dd>{collaboration.lastReceipt.verificationRef}</dd></div> : null}
              </> : null}
            </dl>
            <div className="mobile-access-actions">
              {decision !== "approved" ? <Button variant="primary" disabled={busy || !status.server || status.mobile?.peerId !== collaboration.task.mobileOwnerId} onClick={event => decide(event.currentTarget, collaboration.collaborationId, "approve")}>{t("Approve")}</Button> : null}
              {decision !== "denied" ? <Button variant="secondary" disabled={busy} onClick={event => decide(event.currentTarget, collaboration.collaborationId, "revoke")}>{t("Revoke")}</Button> : null}
            </div>
          </article>
        ))}
      </> : null}
    </section>
  );
}
