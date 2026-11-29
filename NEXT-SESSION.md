# Next session notes

- This working copy now uses Wispr Flow REST API transcription, not Gemini. Keep real Wispr keys only in ignored local `backend/.dev.vars` or root `.env`, and in production Worker Secrets. Never commit or print credentials.
- Local `.dev.vars` currently has `AI_ENABLED=false` and a placeholder because the user does not have a Wispr API key yet. Manual ordering and host-device Wispr Flow dictation continue to work.
- The waiter mic button starts capture on click and stops/sends on the next click. It transcribes into the order text field; item matching and explicit waiter confirmation remain separate steps.
- User asked to defer testing to the next session. Do not describe the Wispr audio API or browser recording as verified until tests/runtime check are done with an authorized API key.
- Do not overwrite or reset the existing `main` branch. The user previously requested GitHub repo updates. Use connected GitHub authorization only; never use the exposed/revoked PAT or include credentials in repository files.
- Preserve manual waiter ordering, explicit waiter confirmation, kitchen workflow, billing, receipt printing, idempotency and tenant authorization.
