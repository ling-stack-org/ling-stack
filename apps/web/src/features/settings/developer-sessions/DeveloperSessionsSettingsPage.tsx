import { DEVELOPER_JOB_KINDS_V1, type DeviceKindV1, type DeviceTransportV1, type DeveloperDeviceSessionV1, type DeveloperJobKindV1 } from "@ling-stack/contracts";
import { CircuitBoard, RefreshCw, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  DesktopDeveloperSessionCapabilities,
  DesktopDeveloperSessionCreateInput,
  DesktopDeveloperSessionNativeRequest,
  DesktopDeveloperSessionScope,
} from "../../../../../desktop/shared/developer-session-capabilities.js";
import { useI18n, type Translate } from "../../../i18n.js";
import { Badge, Button, Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, Field, InlineFeedback, Input, Select, Skeleton } from "../../../shared/ui/index.js";

const TARGET_KINDS: readonly DeviceKindV1[] = ["pc", "linux", "android", "vehicle", "head_unit", "hardware", "home_assistant", "router", "printer", "other"];
const TRANSPORTS: readonly DeviceTransportV1[] = ["https", "ssh", "winrm", "adb", "ble", "usb", "serial", "rs485", "can", "obd", "mqtt", "matter", "zigbee", "local_process", "vendor"];
const PACKAGE_IDENTITY_PATTERN = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]+){2,}$/iu;
const ANDROID_ACTIVITY_PATTERN = /^(?:[a-z][a-z0-9_]*(?:\.[A-Za-z0-9_$][A-Za-z0-9_$]*)*|\.[A-Za-z0-9_$][A-Za-z0-9_$.]*)$/u;
const IOS_SIMULATOR_ID_PATTERN = /^[0-9A-F]{8}-(?:[0-9A-F]{4}-){3}[0-9A-F]{12}$/u;
const ANDROID_TARGET_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u;

function isAbsolutePath(value: string): boolean {
  return value.length <= 512 && value.startsWith("/");
}

function isNativePackageIdentity(value: string): boolean {
  return value.length <= 200 && PACKAGE_IDENTITY_PATTERN.test(value) && !/^com\.apple\./iu.test(value);
}

export function DeveloperSessionsSettingsPage(): React.JSX.Element {
  const { t } = useI18n();
  const capability = typeof window === "undefined" ? undefined : window.lingDesktop?.developerSessions;
  const [scope, setScope] = useState<DesktopDeveloperSessionScope>();
  const [sessions, setSessions] = useState<readonly DeveloperDeviceSessionV1[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [revokeSessionId, setRevokeSessionId] = useState<string>();
  const revokeTrigger = useRef<HTMLButtonElement | null>(null);
  const refreshSessions = useRef<HTMLButtonElement>(null);
  const [form, setForm] = useState(() => defaultForm());
  const updateForm = (field: keyof DeveloperSessionForm, value: DeveloperSessionForm[keyof DeveloperSessionForm]): void => {
    setForm(current => ({ ...current, [field]: value }));
  };

  const refresh = useCallback(async (): Promise<void> => {
    if (!capability) {
      setError(t("Developer sessions are available in Ling Desktop only."));
      return;
    }
    setLoading(true);
    setError(undefined);
    try {
      const [nextScope, nextSessions] = await Promise.all([capability.scope(), capability.list()]);
      setScope(nextScope);
      setSessions(nextSessions);
    } catch (refreshError) {
      setScope(undefined);
      setSessions([]);
      setError(refreshError instanceof Error ? refreshError.message : t("Developer sessions could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, [capability, t]);

  useEffect(() => { void refresh(); }, [refresh]);

  const create = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!capability) return;
    const input = toCreateInput(form);
    if (!input) {
      setError(t("Enter a session ID, target, revisions, transport, and capability."));
      return;
    }
    setBusy("create");
    setError(undefined);
    try {
      await capability.create(input);
      setForm(defaultForm());
      await refresh();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : t("The developer session could not be created."));
    } finally {
      setBusy(undefined);
    }
  };

  const act = async (action: Parameters<DesktopDeveloperSessionCapabilities["act"]>[0], key: string): Promise<boolean> => {
    if (!capability) return false;
    setBusy(key);
    setError(undefined);
    try {
      await capability.act(action);
      await refresh();
      return true;
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : t("The developer session action failed."));
      return false;
    } finally {
      setBusy(undefined);
    }
  };

  const runNative = async (request: DesktopDeveloperSessionNativeRequest, key: string): Promise<boolean> => {
    if (!capability) return false;
    setBusy(key);
    setError(undefined);
    try {
      await capability.runNative(request);
      await refresh();
      return true;
    } catch (nativeError) {
      setError(nativeError instanceof Error ? nativeError.message : t("The native developer workflow failed."));
      return false;
    } finally {
      setBusy(undefined);
    }
  };

  const hasSessions = useMemo(() => sessions.length > 0, [sessions.length]);
  return (
    <div className="mobile-access-settings developer-sessions-settings" data-developer-sessions-state={loading ? "loading" : error ? "error" : "ready"}>
      <header className="mobile-access-page-header">
        <span className="mobile-access-page-icon"><CircuitBoard aria-hidden="true" /></span>
        <div><h1>{t("Developer sessions")}</h1><p>{t("Review target-pinned build, install, launch, test, and native-tool sessions.")}</p></div>
      </header>
      {error ? <InlineFeedback tone="danger" role="alert" title={t("Developer sessions need attention")}>{error}</InlineFeedback> : null}
      {scope ? <section className="mobile-access-card" aria-labelledby="developer-session-scope-title">
        <div className="mobile-access-section-header"><span aria-hidden="true"><ShieldCheck /></span><h2 id="developer-session-scope-title">{t("Trusted desktop scope")}</h2></div>
        <p>{t("The desktop supplies this owner and workspace. The page cannot replace them in a request.")}</p>
        <dl className="mobile-access-details">
          <Detail label={t("Owner") } value={scope.ownerId} />
          <Detail label={t("Workspace") } value={scope.workspaceId} />
          <Detail label={t("Desktop identity") } value={scope.desktopInstanceId} />
        </dl>
      </section> : null}
      {capability ? <section className="mobile-access-card" aria-labelledby="developer-session-create-title">
        <div className="mobile-access-section-header">
          <span aria-hidden="true"><CircuitBoard /></span>
          <h2 id="developer-session-create-title">{t("Create a session")}</h2>
        </div>
        <form onSubmit={create}>
          <Field label={t("Session ID")} required>
            <Input value={form.sessionId} onChange={event => updateForm("sessionId", event.currentTarget.value)} />
          </Field>
          <Field label={t("Mode")} required>
            <Select value={form.mode} onChange={event => updateForm("mode", event.currentTarget.value as "standard" | "developer")}>
              <option value="standard">{t("Standard")}</option>
              <option value="developer">{t("Developer")}</option>
            </Select>
          </Field>
          <Field label={t("Native workflow")} description={t("Native workflows add the required compiler, test runner, or ADB bindings automatically.")} required>
            <Select value={form.nativeWorkflow} onChange={event => {
              const workflow = event.currentTarget.value as NativeWorkflow;
              setForm(current => nativeWorkflowForm(current, workflow));
            }}>
              <option value="none">{t("Generic session")}</option>
              <option value="android-adb">{t("Android ADB")}</option>
              <option value="ios-simulator">{t("iOS Simulator")}</option>
            </Select>
          </Field>
          <Field label={t("Target device ID")} required>
            <Input value={form.deviceId} onChange={event => updateForm("deviceId", event.currentTarget.value)} />
          </Field>
          <Field label={t("Target kind")} required>
            <Select value={form.kind} onChange={event => updateForm("kind", event.currentTarget.value)}>
              {TARGET_KINDS.map(kind => <option key={kind} value={kind}>{kind}</option>)}
            </Select>
          </Field>
          <Field label={t("Connection revision")} required>
            <Input value={form.connectionRevision} onChange={event => updateForm("connectionRevision", event.currentTarget.value)} />
          </Field>
          <Field label={t("Profile revision")} required>
            <Input value={form.profileRevision} onChange={event => updateForm("profileRevision", event.currentTarget.value)} />
          </Field>
          <Field label={t("Authorization revision")} required>
            <Input value={form.authorizationRevision} onChange={event => updateForm("authorizationRevision", event.currentTarget.value)} />
          </Field>
          <Field label={t("Transports")} description={t("Comma-separated values such as local_process, adb, or ssh.")} required>
            <Input value={form.transports} onChange={event => updateForm("transports", event.currentTarget.value)} />
          </Field>
          <Field label={t("Effective capabilities")} description={t("Comma-separated capabilities granted to this session.")} required>
            <Input value={form.effectiveCapabilities} onChange={event => updateForm("effectiveCapabilities", event.currentTarget.value)} />
          </Field>
          <div className="mobile-access-actions">
            <Button type="submit" variant="primary" loading={busy === "create"} disabled={Boolean(busy)}>{t("Create session")}</Button>
            <Button type="button" variant="secondary" loading={loading} disabled={Boolean(busy)} leadingIcon={<RefreshCw />} onClick={() => void refresh()}>{t("Refresh")}</Button>
          </div>
        </form>
      </section> : null}
      <section className="mobile-access-card" aria-labelledby="developer-session-list-title">
        <div className="mobile-access-paired-heading">
          <div className="mobile-access-section-header">
            <span aria-hidden="true"><CircuitBoard /></span>
            <h2 id="developer-session-list-title">{t("Sessions")}</h2>
          </div>
          <Button ref={refreshSessions} variant="secondary" disabled={Boolean(busy)} loading={loading} leadingIcon={<RefreshCw />} onClick={() => void refresh()}>
            {t("Refresh")}
          </Button>
        </div>
        {loading && !hasSessions ? <Skeleton width="100%" height={80} /> : !hasSessions ? (
          <p>{t("No developer sessions in this desktop scope.")}</p>
        ) : sessions.map(session => (
          <SessionCard key={session.sessionId} session={session} busy={busy} onAction={act} onNative={runNative} t={t}
            onRequestRevoke={trigger => {
              revokeTrigger.current = trigger;
              setRevokeSessionId(session.sessionId);
            }} />
        ))}
      </section>
      <Dialog open={revokeSessionId !== undefined} busy={busy === `revoke:${revokeSessionId}`} onOpenChange={open => { if (!open && !busy) setRevokeSessionId(undefined); }}>
        <DialogContent size="sm" onCloseAutoFocus={event => {
          event.preventDefault();
          const trigger = revokeTrigger.current;
          (trigger?.isConnected && !trigger.disabled ? trigger : refreshSessions.current)?.focus();
          revokeTrigger.current = null;
        }}>
          <DialogHeader title={t("Revoke developer session?")} closeLabel={t("Close")} />
          <DialogBody>{t("Revoking this session stops future actions and cannot be undone.")}</DialogBody>
          <DialogFooter>
            <Button variant="ghost" disabled={Boolean(busy)} onClick={() => setRevokeSessionId(undefined)}>{t("Cancel")}</Button>
            <Button variant="danger" loading={busy === `revoke:${revokeSessionId}`} disabled={Boolean(busy)} onClick={() => {
              if (!revokeSessionId) return;
              const sessionId = revokeSessionId;
              void act({ action: "revoke", sessionId }, `revoke:${sessionId}`).then(ok => { if (ok) setRevokeSessionId(undefined); });
            }}>{t("Revoke")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

type NativeWorkflow = "none" | "android-adb" | "ios-simulator";
type DeveloperSessionForm = {
  sessionId: string;
  mode: "standard" | "developer";
  deviceId: string;
  kind: string;
  connectionRevision: string;
  profileRevision: string;
  authorizationRevision: string;
  transports: string;
  effectiveCapabilities: string;
  nativeWorkflow: NativeWorkflow;
};
function defaultForm(): DeveloperSessionForm {
  return {
    sessionId: "",
    mode: "developer",
    deviceId: "",
    kind: "other",
    connectionRevision: "",
    profileRevision: "",
    authorizationRevision: "",
    transports: "local_process",
    effectiveCapabilities: "",
    nativeWorkflow: "none",
  };
}
function nativeWorkflowForm(form: DeveloperSessionForm, nativeWorkflow: NativeWorkflow): DeveloperSessionForm {
  if (nativeWorkflow === "android-adb") {
    return {
      ...form,
      nativeWorkflow,
      kind: "android",
      transports: "adb",
      effectiveCapabilities: "android-adb:install,android-adb:launch,android-adb:test,android-adb:logs",
    };
  }
  if (nativeWorkflow === "ios-simulator") {
    return {
      ...form,
      nativeWorkflow,
      kind: "other",
      transports: "local_process",
      effectiveCapabilities: "ios-simulator:build,ios-simulator:install,ios-simulator:launch,ios-simulator:test,ios-simulator:logs",
    };
  }
  return { ...form, nativeWorkflow, kind: "other", transports: "local_process", effectiveCapabilities: "" };
}
function toCreateInput(form: DeveloperSessionForm): DesktopDeveloperSessionCreateInput | undefined {
  const split = (value: string) => value.split(",").map(item => item.trim()).filter(Boolean);
  if (!form.sessionId.trim() || !form.deviceId.trim() || !TARGET_KINDS.includes(form.kind as DeviceKindV1)
    || !form.connectionRevision.trim() || !form.profileRevision.trim() || !form.authorizationRevision.trim()) return undefined;
  const transports = split(form.transports).filter(item => TRANSPORTS.includes(item as DeviceTransportV1)) as DeviceTransportV1[];
  const effectiveCapabilities = split(form.effectiveCapabilities);
  if (!transports.length || !effectiveCapabilities.length) return undefined;
  if (form.nativeWorkflow === "android-adb"
    && (form.kind !== "android" || transports.length !== 1 || transports[0] !== "adb")) return undefined;
  if (form.nativeWorkflow === "ios-simulator"
    && (form.kind !== "other" || transports.length !== 1 || transports[0] !== "local_process")) return undefined;
  const tools = form.nativeWorkflow === "android-adb"
    ? [{
      toolId: "adb",
      toolVersion: "platform-tools",
      kind: "adb" as const,
      executableRef: "/opt/homebrew/bin/adb",
      targetDeviceId: form.deviceId.trim(),
      status: "available" as const,
    }]
    : form.nativeWorkflow === "ios-simulator"
      ? (["compiler", "test_runner"] as const).map(kind => ({
        toolId: `xcrun-${kind}`,
        toolVersion: "Xcode",
        kind,
        executableRef: "/usr/bin/xcrun",
        targetDeviceId: form.deviceId.trim(),
        status: "available" as const,
      }))
      : undefined;
  return {
    sessionId: form.sessionId.trim(),
    mode: form.mode,
    target: {
      deviceId: form.deviceId.trim(),
      kind: form.kind as DeviceKindV1,
      connectionRevision: form.connectionRevision.trim(),
      profileRevision: form.profileRevision.trim(),
      authorizationRevision: form.authorizationRevision.trim(),
      transports,
    },
    effectiveCapabilities,
    ...(tools ? { tools } : {}),
  };
}
type SessionCardProps = {
  readonly session: DeveloperDeviceSessionV1;
  readonly busy?: string;
  readonly onAction: (action: Parameters<DesktopDeveloperSessionCapabilities["act"]>[0], key: string) => Promise<boolean>;
  readonly onNative: (request: DesktopDeveloperSessionNativeRequest, key: string) => Promise<boolean>;
  readonly onRequestRevoke: (trigger: HTMLButtonElement) => void;
  readonly t: Translate;
};

function SessionCard({ session, busy, onAction, onNative, onRequestRevoke, t }: SessionCardProps): React.JSX.Element {
  const [jobId, setJobId] = useState("");
  const [jobKind, setJobKind] = useState<DeveloperJobKindV1>("build");
  const [nativePath, setNativePath] = useState("");
  const [packageIdentity, setPackageIdentity] = useState("");
  const [launchActivity, setLaunchActivity] = useState("");
  const [sourceSha256, setSourceSha256] = useState("");
  const action = (name: "authorize" | "suspend"): void => {
    void onAction({ action: name, sessionId: session.sessionId }, `${name}:${session.sessionId}`);
  };
  const startJob = (): void => {
    const value = jobId.trim();
    if (!value) return;
    void onAction({ action: "start-job", sessionId: session.sessionId, jobId: value, kind: jobKind }, `start-job:${value}`)
      .then(ok => { if (ok) setJobId(""); });
  };
  const completeJob = (jobId: string, state: "succeeded" | "unknown"): void => {
    void onAction({
      action: "complete-job",
      jobId,
      state,
      ...(state === "unknown" ? { errorCode: "unknown_outcome" as const } : {}),
    }, `complete-job:${jobId}`);
  };
  const canRunNative = session.state === "authorized" || session.state === "running";
  const isAndroidNative = session.target.kind === "android"
    && session.target.transports.length === 1
    && session.target.transports[0] === "adb"
    && session.tools.some(tool => tool.kind === "adb"
      && tool.status === "available"
      && tool.executableRef === "/opt/homebrew/bin/adb"
      && tool.targetDeviceId === session.target.deviceId);
  const isIosNative = session.target.kind === "other"
    && session.target.transports.length === 1
    && session.target.transports[0] === "local_process"
    && session.tools.some(tool => tool.kind === "compiler"
      && tool.status === "available"
      && tool.executableRef === "/usr/bin/xcrun"
      && tool.targetDeviceId === session.target.deviceId)
    && session.tools.some(tool => tool.kind === "test_runner"
      && tool.status === "available"
      && tool.executableRef === "/usr/bin/xcrun"
      && tool.targetDeviceId === session.target.deviceId);
  const nativeWorkflow: "android-adb" | "ios-simulator" | undefined = canRunNative && isAndroidNative
    ? "android-adb"
    : canRunNative && isIosNative
      ? "ios-simulator"
      : undefined;
  const runNativeWorkflow = (kind: "android-adb" | "ios-simulator"): void => {
    const path = nativePath.trim();
    const identity = packageIdentity.trim();
    const activity = launchActivity.trim();
    const digest = sourceSha256.trim();
    const targetValid = kind === "android-adb"
      ? ANDROID_TARGET_ID_PATTERN.test(session.target.deviceId)
      : IOS_SIMULATOR_ID_PATTERN.test(session.target.deviceId);
    if (!isAbsolutePath(path) || !isNativePackageIdentity(identity) || !targetValid) return;
    if ((kind === "android-adb" && !ANDROID_ACTIVITY_PATTERN.test(activity))
      || (kind === "ios-simulator" && !/^[a-f0-9]{64}$/iu.test(digest))) return;
    const common = {
      kind,
      sessionId: session.sessionId,
      ownerId: session.ownerId,
      workspaceId: session.workspaceId,
      target: session.target,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      expectedTestValue: "ok",
      packageIdentity: identity,
    } as const;
    const request: DesktopDeveloperSessionNativeRequest = kind === "android-adb"
      ? { ...common, artifactPath: path, launchActivity: activity }
      : { ...common, projectDirectory: path, sourceSha256: digest };
    void onNative(request, `native:${session.sessionId}`);
  };
  const nativeSourceValid = /^[a-f0-9]{64}$/iu.test(sourceSha256.trim());
  const nativeTargetValid = nativeWorkflow === "android-adb"
    ? ANDROID_TARGET_ID_PATTERN.test(session.target.deviceId)
    : nativeWorkflow === "ios-simulator"
      ? IOS_SIMULATOR_ID_PATTERN.test(session.target.deviceId)
      : false;
  const nativeInputMissing = !isAbsolutePath(nativePath.trim()) || !isNativePackageIdentity(packageIdentity.trim()) || !nativeTargetValid
    || (nativeWorkflow === "android-adb" && !ANDROID_ACTIVITY_PATTERN.test(launchActivity.trim()))
    || (nativeWorkflow === "ios-simulator" && !nativeSourceValid);
  const statusTone = session.state === "authorized" || session.state === "running"
    ? "success"
    : session.state === "failed" || session.state === "revoked"
      ? "danger"
      : "neutral";

  return (
    <article className="mobile-access-receipt-request" data-developer-session-id={session.sessionId}>
      <div className="mobile-access-paired-heading">
        <strong>{session.sessionId}</strong>
        <Badge tone={statusTone}>{session.state}</Badge>
      </div>
      <dl className="mobile-access-details">
        <Detail label={t("Mode")} value={session.mode} />
        <Detail label={t("Target")} value={`${session.target.kind} · ${session.target.deviceId}`} />
        <Detail label={t("Updated")} value={formatDate(session.updatedAt)} />
        <Detail label={t("Jobs")} value={String(session.jobs.length)} />
      </dl>
      <div className="mobile-access-actions">
        {session.state === "created" ? (
          <Button size="sm" variant="primary" disabled={Boolean(busy)} loading={busy === `authorize:${session.sessionId}`} onClick={() => action("authorize")}>
            {t("Authorize")}
          </Button>
        ) : null}
        {session.state !== "revoked" && session.state !== "suspended" ? (
          <Button size="sm" variant="secondary" disabled={Boolean(busy)} loading={busy === `suspend:${session.sessionId}`} onClick={() => action("suspend")}>
            {t("Suspend")}
          </Button>
        ) : null}
        {session.state !== "revoked" ? (
          <Button size="sm" variant="danger" disabled={Boolean(busy)} loading={busy === `revoke:${session.sessionId}`} onClick={event => onRequestRevoke(event.currentTarget)}>
            {t("Revoke")}
          </Button>
        ) : null}
      </div>
      {nativeWorkflow ? (
        <div className="mobile-access-card" data-native-workflow={nativeWorkflow}>
          <strong>{nativeWorkflow === "android-adb" ? t("Android native workflow") : t("iOS Simulator native workflow")}</strong>
          <p>{t("The request is bound to this authorized session and expires after fifteen minutes.")}</p>
          <Field label={t(nativeWorkflow === "android-adb" ? "APK path" : "Project directory")} required>
            <Input value={nativePath} onChange={event => setNativePath(event.currentTarget.value)} placeholder={nativeWorkflow === "android-adb" ? "/path/to/app.apk" : "/path/to/project"} />
          </Field>
          <Field label={t("Package identity")} required>
            <Input value={packageIdentity} onChange={event => setPackageIdentity(event.currentTarget.value)} placeholder="com.example.app" />
          </Field>
          {nativeWorkflow === "android-adb" ? (
            <Field label={t("Launch activity")} required>
              <Input value={launchActivity} onChange={event => setLaunchActivity(event.currentTarget.value)} placeholder="com.example.app.MainActivity" />
            </Field>
          ) : (
            <Field label={t("Source SHA-256")} required>
              <Input value={sourceSha256} onChange={event => setSourceSha256(event.currentTarget.value)} placeholder={"a".repeat(64)} />
            </Field>
          )}
          <Button size="sm" variant="secondary" disabled={Boolean(busy) || nativeInputMissing} loading={busy === `native:${session.sessionId}`} onClick={() => runNativeWorkflow(nativeWorkflow)}>
            {t("Run native workflow")}
          </Button>
        </div>
      ) : null}
      {session.state === "authorized" || session.state === "running" || session.state === "reconnecting" ? (
        <div className="mobile-access-actions">
          <Input aria-label={t("Job ID")} placeholder={t("Job ID")} value={jobId} onChange={event => setJobId(event.currentTarget.value)} />
          <Select aria-label={t("Job kind")} value={jobKind} onChange={event => setJobKind(event.currentTarget.value as DeveloperJobKindV1)}>
            {DEVELOPER_JOB_KINDS_V1.map(kind => <option key={kind} value={kind}>{kind}</option>)}
          </Select>
          <Button size="sm" variant="secondary" disabled={Boolean(busy) || !jobId.trim()} loading={busy === `start-job:${jobId.trim()}`} onClick={startJob}>
            {t("Start job")}
          </Button>
        </div>
      ) : null}
      {session.jobs.map(job => (
        <div className="mobile-access-actions" key={job.jobId}>
          <Detail label={t("Job")} value={`${job.jobId} · ${job.kind} · ${job.state}`} />
          {job.state === "running" || job.state === "queued" ? (
            <>
              <Button size="sm" variant="secondary" disabled={Boolean(busy)} loading={busy === `complete-job:${job.jobId}`} onClick={() => completeJob(job.jobId, "succeeded")}>
                {t("Complete")}
              </Button>
              <Button size="sm" variant="ghost" disabled={Boolean(busy)} loading={busy === `complete-job:${job.jobId}`} onClick={() => completeJob(job.jobId, "unknown")}>
                {t("Mark unknown")}
              </Button>
            </>
          ) : null}
          {job.state === "unknown" ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={Boolean(busy)}
              loading={busy === `reconnect-job:${job.jobId}`}
              onClick={() => void onAction(
                { action: "reconnect-job", jobId: job.jobId, target: session.target },
                `reconnect-job:${job.jobId}`,
              )}
            >
              {t("Reconnect")}
            </Button>
          ) : null}
        </div>
      ))}
    </article>
  );
}
function Detail({ label, value }: { readonly label: string; readonly value: string }): React.JSX.Element { return <div><dt>{label}</dt><dd>{value}</dd></div>; }
function formatDate(value: string): string { const epoch = Date.parse(value); return Number.isFinite(epoch) ? new Date(epoch).toLocaleString() : value; }
