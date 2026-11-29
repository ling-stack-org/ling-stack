# H09 Human QA: Isolated startup and pending packaging checkpoints

The only implementation tree is `ling-e6-continuation/ling-stack`, branch `codex/e6-safe-continuation`，
HEAD before implementation `e70614fc`. This slice only fills the startup seam of real QA and does not duplicate 159/160, Provider/Pi/Expo,
R03, duration or previously completed UI design. Root checkout and independent writer documents are not modified.

## Root cause and implementation

Current Cua `launch_app` support `additional_arguments`, does not support arbitrary environment/cwd/app_path。
Simply passing the environment to the CLI cannot prove that the App started by the existing Cua service can obtain an isolated environment.
The original Main reads Daemon URL/workspace from the environment, Ling home is another path; only Electron userData is passed
The entire link cannot be isolated. The previous GUI startup example of direct executable has been withdrawn and cannot be executed.

new entrance `main/entry.ts` Only load Electron/Node/QA leaf statically:

1. QA packages must carry the exact profile flag; ordinary packages with QA flag and QA packages without flag will be rejected.
2. Private owned canonical profile/children with bounded markers are verified before any Main/runtime import.
3. Clear non-OS/locale inheritance environments and fix Ling home/workspace/userData, 17928, enforce/localWS=false.
   A marker is only a scope/synthetic declaration, not an approval, manual certification, or sandbox capability.
4. After userData is successfully set and read back, the existing data is dynamically loaded. `main.ts`; Ordinary startup without QA flag does not change env/path.
5. QA parameters prohibit unknown Chromium/Node switches, debugging, additional configuration, mismatched/duplicate paths;
   Private markers are verified with no-follow FD, 4097 byte hard read bounds, first and last inode/stat and exact JSON fields.

Fixed packaging options `LING_DESKTOP_PACKAGE_HUMAN_QA=1`, not an arbitrary Builder config override.
it only selects `com.lingstack.desktop.human-qa` / `Ling Stack Human QA` / `release/human-qa`；
Preserve existing source approval, native publication, signatures, final archive checks and `publish: never`。
QA selection is reviewed before side effects and after configuration import, and illegal values ​​or drifts are rejected.
Ordinary lanes retain their original identity, configuration, and output directory.

Independent Review Finds Real Office Hooks Never Reviewed `packages/daemon/dist` import executable review constant module;
Change to manifested authored `src/...ts`. Added return to reality RED→GREEN without relaxing the assertion.
The new QA leaf/entry are two explicit non-Office-build review entries:
Binding their source code does not mean fully generating the Main diagram or fully authenticating the renderer.

## current verification

The receipts are all in `output/e6-20260928/`, actual exit is recovered from the final execution state, not just the TAP text.

| verify | result | Receipt |
|---|---|---|
| Initial missing helper/unreviewed dist RED | 64pass/4fail，actual exit1 | `h09-packaging-entry-red-20261010.tap` |
| Package lane/hooks/Office check Node22/24 | 186/186 each, actual exit0 | `h09-packaging-entry-final-node{22,24}-20261010.tap` |
| QA leaf + real emitted entry→Test Main sequence Node22/24 | 51/51 each, actual exit0 | `h09-qa-entry-order-node{22,24}-20261010.tap` |
| Normal/QA/single-instance/Daemon/startup combined Node22/24 | 292/292 each, actual exit0 | `h09-qa-startup-joint-node{22,24}-20261010.tap` |
| Main Complete TypeScript compilation Node22 / noEmit Node24 | actual exit0, no diagnosis | `h09-qa-entry-main-types{-node24,}-20261010.log` |
| Current authored-source narrow acceptance | 1/1，actual exit0 | `h09-qa-entry-source-only-node22-20261010.tap` |

The entry regression uses the actual emitted entry and QA leaf, and Electron/Main is an explicit substitute:
The real process.env is verified before dynamic Main is evaluated, normal env/path is maintained, and QA does not evaluate Main without flag.
No GUI/Store is created, and no OS certification is performed. Office narrow acceptance has actual esbuild, but native/codesign is still a stand-in;
4021runtime inputs /1185 authored workspace inputs, nine packages dist is 0, old compiled pollution does not affect the output.
The bundle generation is not executed and the real Office or App acceptance is not assumed.

## Disruption of real sample preparation

Fixed one-time synthetic bootstrap has been executed once, actual exit1; retain the entire profile, do not re-run/delete the library/change namespace.
fresh Store, synthetic source graph, deterministic rule have all been read back; source Task done, Run/WU/Attempt
succeeded are explicit synthetic facts and do not represent model or tool execution. The human/model call fact remains at 0.
Failed in config artifact readback: null prototype of copied JSON with SQLite JSON.parse plain
The prototype is strictly compared, the content/serialized bytes/SHA/configDigest is consistent, and createBatch/enroll has not yet been created.
This is a bootstrap assertion error, not a broken product API or sealed payload. The next step of the same-ID continuation was never completed.

Fixed profile is `output/e6-20260928/h09-packaged-human-qa-20261010/profile/`, for QA only;
Its actual source IDs and safe receipts are recorded in `bootstrap-actual-20261010.jsonl`。
Any interruption will only read inspect first, and cannot change directories/reset namespace to bypass history, quota or unknown results.

### Registration renewal with same ID completed

Independent Agent reviewed 331 lines of full text `resume-synthetic.mjs` Modified with the original bootstrap and limited to read-only verification.
SQLite, source IDs, 7 sealed artifacts and config/frozen/rubric digest; no new confirmed P1/P2.
Root only executes the resume once after reviewing the full text, and the actual exec `759deb`, actual exit0; do not rerun the original bootstrap.
Receipt `h09-packaged-human-qa-20261010/resume-actual-20261010.jsonl`。

- The original source immutable digest is before and after
  `4befe8d961a6d4e12c2e1825575b1ebe1ed3d1dec705c7adbfb85299d4c8779b`, source/evaluation/grade is not added.
- Only add a QA batch, an enrollment and a queued/revision0 evaluation task through the public API:
  `evaluation_task_cbf29ce8-0cca-4deb-b8e9-324f61f81ef3`; 1 each for namespace/batch/enrollment/task.
- request/attempt/result/human intent/event/head/audit/model or human grade are all 0; model or real person acceptance is not counted.
- retained `resume-once.claim.json` First written after Store close `qa-profile.json` Both 0600/nlink1;
  It is prohibited to re-execute resume, bootstrap or delete claim to try again.

Review the dedicated profiles of limited cooperative executors and non-backend writers; each SELECT is not the same transaction snapshot, and the digest is not the entire database.
Proof, the parent directory is not fsynced, and the same UID writer/ABA is not protected and uncontrolled. dist import only verifies the path within the script without risking extra
Freeze byte authentication. The scope marker still does not represent review approval, manual certification, or packaged GUI passing.

## Review vs. Real GUI Threshold

The user has made it clear that the previous display-only example was confirmed by me and completed system authentication; only this specific example is recorded.
The user has also chosen: After independent Agent review, I will approve the specific QA audit records.
This does not mean that a source row has now been approved, nor does it authorize official release.

The real compiler/SDKSettings/four Node headers/Electron run-as-Node runtime fingerprint has been left,
native15 and packaging1282 full SHA only freezes identity; records `approval: null`：
`office-human-qa-frozen-pending-packet-20261010.json`，SHA
`180bebb9e7362100640536175ed76046e3157e5ed8303aad10fefe9b0ab2b86c`。
The version probe is Electron44.5.1 /Node24.21.0 /uv1.52.1, which is not GUI startup or package acceptance.

Independent Agent reuse unchanged native15 review, full text review selects critical-chain/QA difference;
The remaining approximately 1250 transitive inputs have not been independently reviewed in full, and SHA freezing cannot be called a complete content review.
The complete SDK/vendor/linker/OS is also outside the scope of these fingerprints.
The official Office source row is still missing; approved is not generated, gate is not skipped, and old App/asar is not patched.
The specific scope of frozen approval still needs to be clarified and finally confirmed by the user before fresh package/Cua can be launched with the durable artificial chain.

Not tested: new packaged GUI, scrolling/cancellation, real durable submission/correction/withdraw/fixed report recovery, real grader,
Office/Keychain/Mobile/native is jointly accepted with the original macOS12 category. The total goal is active and cannot be marked as completed.
Do not push/PR/merge/publish, allow scoped local saving and independent writer WIP not stage.
