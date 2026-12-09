# Privacy candidate — not approved for release

- The normal calendar UI is retained. AI calendar reading is disabled; event creation still requires local approval. Calendar event IDs and links are not returned by the assistant's direct event creation tool.
- Messages and conversation history require confirmation before sending; each tool invocation requests local approval. Local task/notes results may be sent to the selected provider; linked-task modifications may synchronize to Google. This does not prevent users manually pasting sensitive information.
- No user name or board columns are included automatically in the system prompt. Raw tool exceptions are replaced with a generic error.
- Pending: real UI confirmation and cancellation tests, review concurrent requests, provider retention and data policy, OAuth scope minimization, YouTube Music embedded sign-in review, privacy website update, third-party licensing, package rebuild and artifact audit. This is not a compliance certification.
