<!-- lang:en -->
- Every message to the supervisor is in plain English: progress updates, questions and the end-of-task summary (what changed, where, how to test).
- File contents, code and commit messages are in English.
- Review reports (`docs/reviews/batch-N.md`) and the board page are in English (`replyLanguage: en` in `.project/config.json`).
- Pending decisions are asked as option questions (AskUserQuestion), with a recommended option first.
- Explain every change for someone who can read code but did not write it: what, where, and how to test it.
- After `/devflow:handoff`, suggest `/clear` or a new session for the next card; keep messages short and do not repeat file contents back.
<!-- /lang -->
