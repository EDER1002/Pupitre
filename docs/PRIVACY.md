# Privacy notice — candidate 1.3.5-rc.1

Draft for review; this describes the candidate, not a promise about older installed releases. Pupitre is a local-first desktop app. Optional integrations communicate with external services, which have their own privacy policies and retention practices.

## Local data

Tasks, notes, attachments, preferences, backups, and service sessions may be stored locally. Local notes and task data are not automatically encrypted merely because credentials are protected. API credentials are stored using Electron safeStorage with a secure system keyring; new writes are refused if the secure backend is unavailable. Use a trusted device and protect your backups.

## AI providers

When the user authorizes an assistant request, the message and conversation history are sent to the configured Anthropic or NVIDIA service. The candidate asks for approval before assistant tool invocations; authorized local task and note results can be sent to the provider. Never enter tokens, passwords or private Google Calendar data into a prompt. Direct calendar-reading tools are disabled for AI in this candidate. Approved creation or modification actions may still communicate with Google. The software cannot prevent users from manually entering sensitive information. Provider processing and retention depend on the configured service and account.

## Google Calendar

Optional OAuth uses the user's desktop OAuth client, a local loopback callback, and the configured Google API. Calendar access allows authorized event management. The current scopes include OpenID, email and calendar events; scope minimization and the applicable Google API user-data requirements remain under review. Disconnect in Settings and revoke access at https://myaccount.google.com/permissions. The normal calendar UI is retained. Review data flows before enabling public distribution of the integration.

## YouTube Music

The optional embedded music panel uses a separate persistent browser session. Google/YouTube may receive network requests, cookies and account data when that panel is used. Sign out in Pupitre Settings to clear the panel's stored session data. Embedded sign-in compatibility and applicable service terms remain under review.

## Contact and control

Manage integration credentials and disconnect services in Settings. Local data deletion and backup removal are separate from revoking service access. Contact: https://github.com/EDER1002. Do not submit credentials or personal data in public issues.
