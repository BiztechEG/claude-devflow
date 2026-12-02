---
name: decision
description: Record a decision as an ADR in docs/adr of a devflow project (next number, index, superseding, linked cards). Use whenever the supervisor decides something.
argument-hint: "<the decision, or the question to decide>"
---

# Record a decision

Input: `$ARGUMENTS`. Format: `docs/conventions.md` §4.

1. **Not decided yet?** Ask the supervisor with AskUserQuestion in the reply language: 2 to 4 options, the recommended one first with "(Recommended)", each with its trade-off. With the `client` module, add an option "ask the client (docs/questions.md)". Record the ADR only after the answer.
2. **Number:** the highest `docs/adr/NNN-*.md` + 1, three digits. File name: `NNN-short-slug.md`.
3. **Content:** copy `docs/adr/000-template.md`: title `# ADR-NNN: …`, `Status: accepted` (or `proposed` while it waits), today's date, `Cards:` the cards it touches (existing IDs only: a card the decision needs that does not exist yet is created first with `/devflow:card`); Context, Decision, Consequences. Say who decided ("the supervisor, <date>") in Context.
4. **Supersedes an older ADR?** Edit only the old file's status line to `superseded by ADR-NNN`; never rewrite its text. Mention the old ADR in the new one's Context.
5. **Index:** add the row to `docs/adr/README.md` and update the old row's status.
6. **Cards:** add `- <today> [decision] ADR-NNN: <one line>` to each card it changes, and update their acceptance criteria or `docs/requirements.md` if the decision changes them.
7. **`CLAUDE.md`:** a decision on the stack, a constraint, a code convention or a command also updates that section of `CLAUDE.md` in one line, naming the ADR (the reasons stay in the ADR). Nothing else goes there: no decision log, no state. A change to the review policy is made with `/devflow:review-settings`, which updates the config and the CLAUDE.md rule.
8. Confirm to the user in one or two lines (reply language).
