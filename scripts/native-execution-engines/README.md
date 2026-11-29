# Native Codex Candidate Acceptance

Use this for authorized testing in an isolated temporary workspace. The tool uses the built real probe and owned execution. It does not start the production dispatcher, modify user configuration, or publish production credentials. Build the relevant workspace packages first. The tool itself does not install dependencies or compile automatically.

```sh
node scripts/native-execution-engines/verify-codex.mjs --config /absolute/test-config.json --output /absolute/new-private-report
```

Only the following fields are allowed in the configuration. `executablePath` must point to the native binary itself for the current platform, not the npm `codex.js` launcher. The current fixed-command scenario uses POSIX `/usr/bin/touch`. Windows requires separate implementation and acceptance of the corresponding scenario and is not a verified platform for this tool.

```json
{
  "executablePath": "/absolute/path/to/native/codex",
  "model": "approved-test-model",
  "provider": "approved_test_provider",
  "providerConfiguration": {
    "name": "Approved test provider",
    "base_url": "https://approved-provider.example/v1",
    "wire_api": "responses"
  },
  "credentialEnvironment": "LING_NATIVE_CANDIDATE_API_KEY"
}
```

Provide the specified variable through this process environment. Do not put secrets in command arguments, configuration files, the repository, or the acceptance report. Variable names must start with `LING_NATIVE_CANDIDATE_`. The provider uses fixed `requires_openai_auth=true` and temporary file auth. It does not copy the user's hooks, MCP, or plugin configuration. URLs must not contain embedded credentials, query parameters, or fragments. HTTP is allowed only on loopback.

The output must be a new directory outside the repository, with an existing parent directory. Reports and records use private permissions and cannot overwrite existing files. The tool freezes the source and actual package dist bytes itself and rechecks them after the run. Stability of each separately does not prove that the build corresponds to the source. The report states this limitation and the limitation that dependency bytes are linked only through the lockfile.

Fixed candidate scenarios include connection, an exact no-tools response, SQLite reopen recovery with the same native binding, cancellation after turn start, approval and rejection of the sole temporary touch command, and native apply_patch of the sole file. Any other approval is rejected by default. A failure or unknown state blocks subsequent write scenarios. Records include persistent submission/approval links, event sequences, file-content digests, and subprocess/callback-drain facts. Raw secrets, authentication-file contents, and arbitrary exception bodies are not written to the report.

There is also `candidateObservations.productionRejection`. It starts an isolated daemon through the existing embedded interface, using the fallback credential resolver that does not access the keychain and with the browser broker disabled. After saving explicit v2 authorization, it verifies rejection when evidence is missing along the real HTTP/RunStore path and records the canonical input association. It does not inject a target, installation probe, or accepted evidence, and it does not make model requests. The complete default startup remains `not_run`. The production target is currently fixed to the `openai` provider. A successful owned candidate with another provider does not imply production-configuration equivalence. If startup, shutdown, or request draining cannot be confirmed, retain the temporary directory and isolated environment and do not continue cleanup.

`candidateObservations` represents only the results of these narrow scenarios. Complete release checks, production scheduling and resource admission, cross-workspace constraints, identity authentication, and signed target-package acceptance remain `not_run`. Do not import the candidate report into `RunnerAcceptanceStore`. `productionCertification` and `published` are always `false`. Complete trusted-check orchestration and post-publication production-request acceptance remain part of the [T7 plan](../../docs/design/integrations/plans/native-execution-engines-implementation-plan.md).

Exit codes are 1 for scenario, identity, or cleanup failure, and 2 when candidate scenarios succeed but complete acceptance has gaps. This version never returns production-acceptance success. After draining is confirmed, it removes only this run's temporary root directory. If draining cannot be confirmed, it reports failure and retains the directory for investigation. Do not treat this as completed safe cleanup.

```sh
node --test scripts/native-execution-engines/verify-codex.test.mjs
node --test packages/daemon/test/native-codex-candidate.test.mjs
```

The latter requires existing build artifacts and uses a controlled-protocol peer to verify tool behavior. It cannot authenticate a real engine. Its added HTTP-rejection case permits only version probing and verifies that no native task submission occurred.
