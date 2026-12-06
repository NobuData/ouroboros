# RC1 gate — operator acceptance — {{date}}

Written by `scripts/live-slice-acceptance.sh --rc1` (FI.1, [#1850](https://github.com/NobuData/ouroboros/issues/1850)).
One issue of `{{repo}}` was queued on a deployment started from published images, built by two
runners on other machines, failed its first build by design, lost a runner mid-job, and opened a
draft pull request.

**Outcome:** {{gate_outcome}} — the run: {{outcome}}

**Not shown:**

{{missing}}

## 1. The stack, from published images

The deployment reported stack release `{{release}}`, the release this manifest names. This image
set is the checkpoint the upgrade drill (FJ.2, #1854) starts from.

| | |
| --- | --- |
| Stack release | `{{release}}` |
| Release commit | `{{release_commit}}` |
| Database schema | `{{schema_version}}` |
| Runner release | {{runner_release}} |
| e2e run that tested this set | {{e2e_url}} |

| Module | Image | Module version | Digest |
| --- | --- | --- | --- |
{{images}}

## 2. The runners

The Build Farm when the run was queued.

| Runner | Host | Arch | Pool | Agent version | Status | Installed as |
| --- | --- | --- | --- | --- | --- | --- |
{{runners}}

## 3. The run

| | |
| --- | --- |
| Issue | {{issue}} |
| Run | `{{run_id}}` ({{run_status}}) |
| Queued → finished | {{started}} → {{finished}} ({{duration}}) |
| Run wall clock | {{wall_clock}} |
| Model alias (run) | `{{model_alias}}` |
| Route | `{{route}}` |
| Models that answered | {{models}} |
| Model turns | {{turns}} ({{turns_by_stage}}) |
| Tokens | {{tokens}} ({{tokens_in}} in, {{tokens_out}} out) |
| Cost | {{cost}} ({{unpriced}} unpriced events) |
| Last build | {{build}} |

## 4. The planned build failure

| | |
| --- | --- |
| Failed build | {{failed_build}} |
| Gate return | {{gate_return}} |
| Passing build | {{passed_build}} |

## 5. A runner stopped mid-job

| | |
| --- | --- |
| Runner stopped | {{killed}}, while it ran build {{killed_job}} |
| Stopped at | {{killed_at}} |
| Shown offline at | {{offline_at}} |
| The build's retry | {{retried}} |

## 6. The draft pull request

{{pr_url}} (draft: {{pr_draft}}, branch `{{pr_branch}}`)

## Evidence bundle

The run's export is `{{export}}/`. Add `usage.csv` from the host, then publish the bundle under
`docs/reference-run/` — see [`README.md`](README.md#rc1-gate-on-a-real-deployment).

## Notes

<!-- Who ran it, the deployment's address, the onboarding template used (unedited), the two
     machines, and anything the numbers do not say. -->
