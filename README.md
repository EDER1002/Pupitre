<p align="center"><img src="assets/icon-128.png" width="96" alt="Pupitre icon"></p>

<h1 align="center">Pupitre</h1>
<p align="center"><strong>One workspace. Your tasks, notes, calendar and focus.</strong></p>
<p align="center">Linux desktop · Local-first · Electron · GPL-2.0-only</p>

> **Release candidate 1.3.5-rc.1 — not yet published.** Reconstructed from the 1.3.4 AppImage, with security and privacy improvements. Public distribution remains subject to the release checklist.

## Workspace

| Module | What it offers |
|---|---|
| Tasks | Kanban, priorities, checklists, dates and attachments |
| Notes | Markdown and local Obsidian vault integration |
| Calendar | Google Calendar through user-configured OAuth |
| AI | Anthropic and NVIDIA, using your own API key and explicit consent |
| Music | Embedded YouTube Music panel |
| Appearance | Customizable themes and optional 3D effects |

## Architecture

```mermaid
flowchart LR
    UI[Renderer] --> Bridge[Preload bridge]
    Bridge --> Main[Electron main process]
    Main --> Local[Local data and vault]
    Main --> Keyring[OS keyring / safeStorage]
    Main --> Calendar[Google Calendar API]
    Main --> Consent[Consent and tool approval]
    Consent --> AI[Configured AI provider]
    UI --> Music[Separate music session]
```

## Build locally

Tested on Arch Linux x86-64 with Node.js 26.13.1 and npm 12.2.2. Use a supported Node.js runtime and a working OS keyring. Do not run Electron as root or disable its sandbox.

```bash
npm ci
npm run check
npm test
npm run dist
```

The AppImage is generated in `dist/`. This command does not publish a release. A lockfile supports repeatable dependency installation; byte-for-byte reproducibility has not been established.

## Verified candidate results

On 2026-12-09, the local build passed 32 JavaScript syntax checks and 15 unit tests. The license-inclusive AppImage was built and its SHA-256 checked. The local pattern-based scanner reported no findings in 114 source files and 97 packaged files (excluding dependencies and build directories). npm reported zero production findings and eight moderate development findings associated with the packaging dependency chain. These results are not a comprehensive security audit. The earlier candidate passed five initial desktop checks; the new consent dialogs and authenticated integrations are not yet verified. CI configuration is provided but has not run on GitHub yet.

## Privacy and security

No credentials are required to build. Use your own service credentials at runtime. The candidate requires a secure OS keyring for credential writes, requests consent before assistant requests and tool calls, and blocks direct AI calendar reading. External integrations transmit data to their respective providers. See [privacy](docs/PRIVACY.md), [security policy](SECURITY.md), and [release checklist](docs/RELEASE-CHECKLIST.md).

## Project documentation

- [Third-party notices](docs/THIRD-PARTY.md)
- [Recovery notes](docs/RECOVERY.md)
- [Change log](CHANGELOG.md)
- [Contributing](CONTRIBUTING.md)

## License

The recovered application metadata declares GPL-2.0-only. See [LICENSE](LICENSE) and [third-party notices](docs/THIRD-PARTY.md). Rights to redistribute the recovered code and assets and the compatibility of bundled components must be confirmed before a public release. The old AppImage is not part of this repository.
