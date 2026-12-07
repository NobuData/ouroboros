# Skill workflows — acceptance on the hosted deployment — {{date}}

Written by `scripts/skill-chain-acceptance.sh` (FQ.6, [#2119](https://github.com/NobuData/ouroboros/issues/2119)).
One issue of `{{repo}}` was queued on {{url}}. `implement` opened its pull request, `code-review`
and `fix-code` followed from each run's terminal, and a person merged.

**Outcome:** {{outcome}}

**Not shown:**

{{missing}}

## 1. The deployment

| | |
| --- | --- |
| Stack release | `{{release}}` |
| REST service | `{{rest_version}}` |
| Commit | {{release_commit}} |

| Module | Image | Module version | Digest |
| --- | --- | --- | --- |
{{images}}

## 2. The self-build pool

The workspace's default pool when the issue was queued. Its jobs build and unit-test this
repository with `scripts/self-build.sh`, which holds every test run to half the machine's CPU
threads and half its RAM.

| | |
| --- | --- |
| Pool | {{pool}} |
| Executor | {{pool_executor}} |
| Job image | {{pool_image}} |
| Concurrency | {{pool_concurrency}} |
| Default command | {{pool_command}} |

| Runner | Host | Arch | Agent version | Status | Machine |
| --- | --- | --- | --- | --- | --- |
{{runners}}

## 3. The chain

Issue {{issue}}.

| # | Workflow | Run | Started by | Status | Wall clock | Cost | Builds | Result |
| --: | --- | --- | --- | --- | --: | --: | --- | --- |
{{runs}}

The chain ended at {{chain_end}}.

| | |
| --- | --- |
| Queued → settled → finished | {{started}} → {{settled}} → {{finished}} |
| Duration, queue to finish | {{duration}} |
| Run time, all runs | {{run_seconds}} |
| Cost, all runs | {{cost}} |

## 4. The pull request

| | |
| --- | --- |
| Pull request | {{pr_url}} |
| In Ouroboros | {{pr_page}} |
| Branch | `{{pr_branch}}` |
| State | {{pr_state}} |
| Merged | {{pr_merged}} |

## 5. Every point where a person had to act

{{action_count}} actions: {{policy_count}} required by policy, {{friction_count}} friction,
{{unclassed_count}} not classed. An action is *required by policy* when the product means a person
to take it (queueing the issue, confirming a live run, answering a decision the policy routes to a
person, merging). Anything else a person had to do to get the chain through is *friction*, and
names the issue filed for it.

| # | When (UTC) | Who | What | Class | Issue |
| --: | --- | --- | --- | --- | --- |
{{actions}}

## Notes

<!-- Who ran it, the commit and image tags if the stack does not run a stack release, the issue
     chosen and why, and anything the numbers do not say. -->
