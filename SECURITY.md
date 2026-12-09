# Security policy

## Reporting a vulnerability

Do not post credentials, private logs, personal data, or exploit details in public issues. Use GitHub private vulnerability reporting if enabled. Otherwise contact the maintainer through the GitHub profile to arrange a private channel.

## Release candidate

Version 1.3.5-rc.1 is under review. Unit tests and npm audits are limited checks, not guarantees. Eight moderate development dependency findings remain in the last full audit; see the release checklist. Do not assume authenticated integrations are fully tested.

Use a functioning OS keyring, never disable Electron's sandbox, and avoid entering secrets into AI prompts. Rotate any secret that has been disclosed; removing it from a file alone is not sufficient.
