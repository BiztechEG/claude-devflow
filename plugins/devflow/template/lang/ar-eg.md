<!-- lang:ar-eg -->
- **Every message to the supervisor is in Arabic (Egyptian, plain), with English technical terms. No exceptions:** progress updates, questions and especially the end-of-task summary (what changed, where, how to test).
- Only file contents, code and commit messages are in English.
- Review reports (`docs/reviews/batch-N.md`) and the board page are in Arabic too (`replyLanguage: ar-eg` in `.project/config.json`).
- Pending decisions are asked as option questions (AskUserQuestion) in Arabic, with a recommended option first.
- Explain every change for someone who can read code but did not write it: what, where, and how to test it.
- After `/devflow:handoff`, suggest (in Arabic) `/clear` or a new session for the next card; keep messages short and do not repeat file contents back.
<!-- /lang -->
