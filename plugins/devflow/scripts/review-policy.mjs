/**
 * The review policy of a project (.project/config.json → reviewer) and the CLAUDE.md rule that states it.
 * Shared by scaffold.mjs and review-settings.mjs. Node 18+, no packages.
 *
 *   reviewer.policy  required | optional | off   (missing: required, or off when tool is "none")
 *   reviewer.tool    codex | opencode | agents   ("none" from older projects means off)
 *   reviewer.model   optional; passed to the tool (codex -m, opencode -m, the agent's model)
 */
export const POLICIES = ['required', 'optional', 'off'];
export const TOOLS = ['codex', 'opencode', 'agents'];

export const policyOf = (reviewer = {}) => (reviewer.tool === 'none' ? 'off' : POLICIES.includes(reviewer.policy) ? reviewer.policy : 'required');

const TOOL_NAME = { codex: 'Codex', opencode: 'opencode', agents: 'the read-only reviewer agent', none: 'none' };

/** The bullet that goes between <!-- review --> and <!-- /review --> in CLAUDE.md. */
export function ruleText(reviewer = {}) {
  const policy = policyOf(reviewer);
  const tool = TOOL_NAME[reviewer.tool] ?? reviewer.tool ?? 'Codex';
  const model = reviewer.model ? `, model ${reviewer.model}` : '';
  const triage = 'The reviewer only reads; Claude triages the findings in `docs/reviews/triage.md` and applies the accepted fixes.';
  const change = 'Change it with `/devflow:review-settings`.';
  if (policy === 'off') return `- **Independent review: off** (\`.project/config.json\` → \`reviewer.policy\`). Cards merge after the checks and the supervisor's approval. ${change}`;
  if (policy === 'optional') return `- **Independent review (optional):** \`/devflow:review\` (${tool}${model}) is offered for every finished card; the supervisor may skip it, and the card log then says \`[note] review skipped\`. ${triage} ${change}`;
  return `- **Independent review (required):** finished work goes to the reviewer (${tool}${model}, \`/devflow:review\`) before it is merged; \`/devflow:pr merge\` refuses a card without a finished triage. ${triage} ${change}`;
}

export const RULE_RE = /<!-- review -->[\s\S]*?<!-- \/review -->/;
export const ruleBlock = (reviewer) => `<!-- review -->\n${ruleText(reviewer)}\n<!-- /review -->`;
// CLAUDE.md files made before the markers: the old one-line rule.
export const OLD_RULE_RE = /^- \*\*Independent review[^\n]*$/m;
