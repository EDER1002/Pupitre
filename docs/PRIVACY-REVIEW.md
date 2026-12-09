# Privacy review — internal release gate

The desktop application stores tasks and preferences locally and supports optional external integrations. The current website privacy statement requires correction before public distribution.

- Google Calendar: OAuth and calendar information; review scopes, limited-use requirements and third-party transfers. Do not send Google-derived data to AI providers unless the applicable policy permits the specific transfer and safeguards are implemented.
- Anthropic and NVIDIA: configured assistants may transmit messages, task metadata, note excerpts/content and tool results. Review consent, data minimization and authorization. Provider terms and retention policies apply.
- Music: external service sessions can contain cookies and local browser state. Never distribute these.
- Credentials: verify encryption with a real OS keyring and handle legacy backups securely.
- Screenshots and examples: check for names, calendar entries, notes, account identifiers and metadata before publication.

This is a review checklist, not a public privacy policy or a compliance assertion. No feature behavior or website has been changed by the preparation script.
