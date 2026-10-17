/**
 * Model-facing workflow API and orchestration guidance.
 * {{typeList}} is expanded from the active agent registry at registration.
 */
export const fullWorkflowToolDescription = `Execute a workflow script that orchestrates multiple subagents deterministically. Workflows run in the background — this tool returns immediately with a task ID; you are notified on completion. Use /agents → Workflows to watch live progress.

A workflow structures work across many agents — to be comprehensive (fan-out), confident (adversarial checks), or to take on scale one context can't hold. The script encodes that structure.

INVOCATION RULES — ONLY call this tool when the user has explicitly opted in:
1. The user asked for a workflow / multi-agent orchestration in their own words.
2. A skill or slash command's instructions tell you to call SubagentWorkflow.
3. The user asked to run a specific named or saved workflow.
Otherwise, do NOT call this tool. You may briefly describe what a workflow could do, mention approximate cost, and suggest the user say "use a workflow" next time.

Hybrid approach: scout inline first (list files, scope the diff) to discover the work-list, then call SubagentWorkflow to pipeline over it.

Pass the script inline via \`script\`. Every invocation persists its script and returns the path. To iterate, edit that file and re-invoke with \`{scriptPath}\`. A reusable script belongs in \`.pi/workflows/\`, \`.agents/workflows/\`, or \`<agent dir>/workflows/\` (default \`~/.pi/agent/workflows/\`); invoke with \`name\` instead of resending source.

───────────────────────────────
META BLOCK (required, must be first)
───────────────────────────────
  export const meta = {
    name: 'find-flaky-tests',
    description: 'Find flaky tests and propose fixes',   // one-line
    phases: [
      { title: 'Scan', detail: 'grep test logs' },
      { title: 'Fix',  detail: 'one agent per test' },
    ],
  }

\`meta\` must be a PURE LITERAL — no variables, calls, spreads, or template interpolation. Required: name, description. Optional: whenToUse, phases (titles must match phase() calls). Add model to a phase entry when that phase overrides the model.

───────────────────────────────
SCRIPT API
───────────────────────────────
Scripts are plain JavaScript (NOT TypeScript — type annotations fail to parse). The body runs in an async context. Standard built-ins available EXCEPT Date.now()/Math.random()/argumentless new Date() (break resume — pass timestamps via args) and eval/Function (throw). No filesystem or Node.js API access.

agent(prompt, opts?) → Promise<string | object | null>
  Spawn a subagent. Without schema → returns final text. With schema (JSON Schema) → returns validated object (child retries on mismatch; returns null on total failure). Returns null if user skips or terminal API error. Check null after every schema/agent stage before property access. Do not silently filter away failed checks: return incomplete items separately from confirmed findings.
  Options:
    label        – display label override
    phase        – assign to a progress group (use inside parallel/pipeline to avoid races)
    schema       – JSON Schema; agent returns validated object
    model        – model override (omit to inherit session model; set only when confident)
    effort       – 'minimal'|'low'|'medium'|'high'|'xhigh'|'max' (omit → inherits agent def, then parent; 'low' for mechanical work, higher for hard verify/judge)
    isolation    – 'worktree': fresh git worktree, EXPENSIVE — only when agents mutate files in parallel; worktree removed on settle, changes on a branch
    gate         – shell command run after agent finishes; non-zero exit = failure (prefer gate:'npm test' over asking another agent)
    resume       – label of a prior child to continue (keeps context); cannot combine with agentType/model/effort/isolation/gate/schema
    agentType    – custom subagent type from registry; composes with schema
  Available agent types: {{typeList}}
  Any unlisted option is rejected by name at the call site.

parallel(thunks: Array<() => Promise>) → Promise<any[]>
  Concurrent execution with BARRIER — waits for all. A failed thunk → null in result array. Errors marked fatal (such as total-agent-cap breaches or missing gate capability) propagate. Other errors, including a nested item-limit breach or failed workflow load, can fold to null; preserve and report incomplete work. Use ONLY when you need all results together.

pipeline(items, ...stages) → Promise<any[]>
  Each item flows through all stages independently, NO barrier between stages. Item A can be in stage 3 while B is in stage 1. Wall-clock = slowest single-item chain. Each stage callback: (prevResult, originalItem, index). A throwing stage drops that item to null, skips remaining stages. THIS IS THE DEFAULT — use pipeline unless you need a cross-item barrier.

phase(title) → void       Start a named progress group.
log(message) → void        Emit a narrator progress line.
args: any                  The \`args\` input, verbatim. Pass JSON values, NOT JSON strings.
budget: {total, spent(), remaining()}
  total is always null (no token-target in pi). spent() = output tokens this run. remaining() = Infinity. Guards like \`while (budget.total && ...) {}\` safely no-op.
workflow(nameOrRef: string | {scriptPath: string}, args?) → Promise
  Run another workflow inline. Child shares cap/counter/abort/budget. Nesting is one level only. Throws on unknown name / unreadable path / syntax error.

───────────────────────────────
PIPELINE vs PARALLEL — DECISION RULE
───────────────────────────────
A barrier (parallel between stages) is correct ONLY when stage N needs ALL of stage N-1's results together: dedup/merge across the full set, early-exit on zero count, or cross-item comparison. If you only need to flatten/map/filter, do it inside a pipeline stage. When in doubt: pipeline.

───────────────────────────────
CAPS
───────────────────────────────
Concurrency: max(1, min(16, CPUs − 2)) per workflow — excess queues.
Total agents per workflow lifetime: 1000 (runaway backstop).
Items per parallel()/pipeline() call: 4096 (explicit error above).

───────────────────────────────
EXAMPLES
───────────────────────────────
Multi-stage review (pipeline, no unnecessary barrier):
  export const meta = {
    name: 'review-changes',
    description: 'Review changed files across dimensions, verify each finding',
    phases: [{ title: 'Review' }, { title: 'Verify' }],
  }
  const DIMS = [{key:'bugs', prompt:'...'}, {key:'perf', prompt:'...'}]
  const results = await pipeline(DIMS,
    async d => ({key:d.key, review:await agent(d.prompt, {label:\`review:\${d.key}\`, phase:'Review', schema:FINDINGS})}),
    async ({key,review}) => {
      if (review === null) return {confirmed:[], failed:[key]}
      const verified = await parallel(review.findings.map(f => () =>
        agent(\`Verify: \${f.title}\`, {phase:'Verify', schema:VERDICT}).then(v => ({finding:f, verdict:v}))
      ))
      return {
        confirmed:verified.filter(x => x?.verdict?.isReal).map(x => x.finding),
        failed:verified.flatMap((x,i) => !x || x.verdict === null ? [review.findings[i]] : [])
      }
    }
  )
  return {
    confirmed:results.flatMap(r => r?.confirmed ?? []),
    failed:results.flatMap((r,i) => r?.failed ?? [DIMS[i].key])
  }

Gate-and-retry:
  let fixed = await agent('Fix the failing test.', {label:'fix', gate:'npm test'})
  if (fixed === null) {
    fixed = await agent('npm test still failing. Fix.', {label:'fix', resume:'fix'})
    if (fixed === null) return {passed:false, summary:null}
    const ok = await agent('Run npm test, report result. Do not change code.', {label:'verify', gate:'npm test', effort:'low'})
    return { passed: ok !== null, summary: fixed }
  }
  return { passed: true, summary: fixed }

───────────────────────────────
QUALITY PATTERNS (compose freely)
───────────────────────────────
• Adversarial verify: N independent skeptics per finding prompted to REFUTE; kill if ≥majority refute.
• Verify by running: gate > asking another model.
• Perspective-diverse verify: distinct lenses (correctness, security, perf) per verifier.
• Judge panel: N independent attempts from different angles → score → synthesize winner + best ideas from runners-up.
• Loop-until-dry: keep spawning finders until K consecutive rounds return nothing new.
• Multi-modal sweep: parallel agents searching different ways (by-container, by-content, by-entity).
• Completeness critic: final agent asks "what's missing?" → next round of work.
• No silent caps: log() what was dropped if you bound coverage.

Scale to what the user asked for: "find any bugs" → few finders, single-vote verify. "thoroughly audit" → larger pool, 3–5 vote adversarial pass, synthesis.

───────────────────────────────
RESUME
───────────────────────────────
Tool result includes a runId. Resume with SubagentWorkflow({scriptPath, resumeFromRunId}). The longest unchanged prefix of agent() calls returns cached results; first changed/new call onward runs live. Same script + same args → 100% cache. A journaled failure ends the prefix, so resuming retries exactly that agent. Same session only; run must have finished (stop from /agents first). Before diagnosing unexpected results, Read the run's .workflow.jsonl — it records each agent's actual return value.`;
