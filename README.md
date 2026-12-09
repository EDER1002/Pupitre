<p align="center"><img src="docs/media/pupitre-banner.svg" width="100%" alt="Pupitre — One workspace. A clearer mind."></p>

<h1 align="center">Pupitre</h1>
<p align="center"><strong>A local-first desktop workspace for tasks, notes, calendar and focus.</strong></p>
<p align="center">
  <a href="https://github.com/EDER1002/Pupitre/actions/workflows/ci.yml?query=branch%3Amain"><img src="https://github.com/EDER1002/Pupitre/actions/workflows/ci.yml/badge.svg?branch=main" alt="Source checks on main"></a>
  <img src="https://img.shields.io/badge/Linux-x86--64-243D32?style=flat-square" alt="Linux x86-64">
  <img src="https://img.shields.io/badge/Electron-45.7.0-355349?style=flat-square" alt="Electron 45.7.0">
  <img src="https://img.shields.io/badge/Release_candidate-1.3.5--rc.1-426859?style=flat-square" alt="Release candidate 1.3.5-rc.1">
</p>
<p align="center"><a href="#workspace">Workspace</a> · <a href="#gallery">Gallery</a> · <a href="#architecture">Architecture</a> · <a href="#build-locally">Build</a> · <a href="#privacy--security">Privacy &amp; security</a> · <a href="#release-status">Download</a></p>

> **Public prerelease · Linux x86-64.** Reconstructed from the 1.3.4 AppImage, with security and privacy improvements. This is a test candidate, not a stable or security-certified release. See the release notes and limitations before use.

<p align="center"><strong><a href="https://github.com/EDER1002/Pupitre/releases/tag/v1.3.5-rc.1">Download for Linux ↗</a></strong> · <a href="https://github.com/EDER1002/Pupitre/releases/download/v1.3.5-rc.1/SHA256SUMS.txt">SHA-256 checksum</a> · <a href="https://eder1002.github.io/pupitre-web/">Official website</a></p>

## Workspace

Pupitre brings planning, writing and optional connected services into a single Linux desktop workspace. Core tasks and notes are stored locally; connected services are optional and have external data flows.

| Module | What it offers |
|---|---|
| **01 / Tasks** | Kanban, priorities, checklists, dates and attachments |
| **02 / Notes** | Markdown and local Obsidian vault integration |
| **03 / Calendar** | Google Calendar through user-configured OAuth |
| **04 / AI assistant** | Anthropic and NVIDIA, using your own API key and explicit consent |
| **05 / Music** | Embedded YouTube Music panel; sign-in compatibility remains under review |
| **06 / Appearance** | Customizable themes and optional 3D effects |

*The banner is an original conceptual illustration, not a screenshot. See the real interface below.*

## Gallery

Real screenshots of the Linux release candidate, captured with a clean demo profile. Images are cropped to focus on the workspace; no interface elements have been generated or retouched.

### Board

![Pupitre task board with sample cards](docs/media/gallery/board.webp)

*Kanban task management with sample tasks, priorities, due dates and optional animated 3D effects.*

<table>
<tr><td width="50%"><strong>Agenda</strong><br><img src="docs/media/gallery/agenda.webp" alt="Monthly agenda with local sample tasks" width="100%"></td><td width="50%"><strong>Notes</strong><br><img src="docs/media/gallery/notes.webp" alt="Obsidian vault connection screen" width="100%"></td></tr>
<tr><td>Monthly calendar and upcoming local tasks. Google Calendar is not connected in this demo.</td><td>Local Obsidian vault setup; no personal vault is connected.</td></tr>
<tr><td><strong>AI assistant</strong><br><img src="docs/media/gallery/assistant.webp" alt="AI assistant setup screen without credentials" width="100%"></td><td><strong>Appearance and settings</strong><br><img src="docs/media/gallery/settings.webp" alt="Theme selection and AI configuration" width="100%"></td></tr>
<tr><td>Bring-your-own-key setup and privacy notice. No authenticated AI session is demonstrated.</td><td>Four theme choices, animation controls and provider configuration.</td></tr>
</table>

*These screenshots demonstrate the interface, not authenticated service functionality or completed runtime privacy testing.*

## Architecture

```mermaid
flowchart LR
    UI[Renderer: HTML / CSS / JS] --> Bridge[Preload bridge]
    Bridge --> Main[Electron main process]
    Main --> Local[Local data and vault]
    Main --> Keyring[OS keyring / safeStorage]
    Main --> Calendar[Google Calendar API]
    Main --> Consent[Consent and tool approval]
    Consent --> AI[Configured AI provider]
    UI --> Music[Separate music session]
```

The application uses Electron with a preload bridge, local persistence and optional network integrations. The assistant has consent gates for requests and tool invocations; direct AI calendar-reading tools are disabled in this candidate. Local task and note storage is not automatically encrypted by credential protection.

## Build locally

Tested on Arch Linux x86-64 with Node.js 26.13.1 and npm 12.2.2. Use a supported Node.js runtime and a working OS keyring. Do not run Electron as root or disable its sandbox.

```bash
npm ci
npm run check
npm test
npm run dist
```

The AppImage is generated in `dist/`. This command does not publish a release. A lockfile supports repeatable dependency installation; byte-for-byte reproducibility has not been established. No service credentials are required to build.

## Validation

| Evidence (2026-12-09) | Result |
|---|---|
| JavaScript syntax checks | 32 files passed |
| Automated unit tests | 15 passed |
| AppImage | Linux x86-64, built and SHA-256 verified |
| Packaged content | Source, assets and licenses compared against the build inputs |
| Local source and package scan | 114 project files / 97 packaged files; no findings in scanned scope |
| Independent Gitleaks scan | 120 tracked files after the documentation redesign; no findings |
| npm production audit | 0 findings at time of scan |
| npm full audit | 8 moderate build-chain findings; 0 high/critical at time of scan |
| GitHub Actions | Main and updated Dependabot PR checks passed |

These are dated checks, not a comprehensive security certification. The earlier candidate passed five initial desktop checks. Authenticated integrations and new consent dialogs still need real desktop testing. The build-chain findings and Dependency Bot npm update failure remain tracked in the [release checklist](docs/RELEASE-CHECKLIST.md).

## Privacy & security

- Credential writes require a secure OS keyring.
- AI requests and tool invocations require explicit consent; approved tool results may be sent to the configured provider.
- Direct AI calendar reading is disabled; normal Google Calendar integration is retained.
- External services have their own privacy practices; the embedded music session and Google OAuth require further review.

See the [candidate privacy notice](docs/PRIVACY.md), [security policy](SECURITY.md) and [third-party notices](docs/THIRD-PARTY.md). Do not include private notes, API keys, OAuth tokens or account information in public issues.

## Release status

**1.3.5-rc.1 — public prerelease for testing.** [Release notes and matching source](https://github.com/EDER1002/Pupitre/releases/tag/v1.3.5-rc.1).

| Asset | Purpose |
|---|---|
| [Linux x86-64 AppImage](https://github.com/EDER1002/Pupitre/releases/download/v1.3.5-rc.1/Pupitre-1.3.5-rc.1-x86_64.AppImage) | Desktop application |
| [SHA256SUMS.txt](https://github.com/EDER1002/Pupitre/releases/download/v1.3.5-rc.1/SHA256SUMS.txt) | Integrity verification |

Download both files into the same folder and verify before running:

```bash
sha256sum -c SHA256SUMS.txt
chmod +x Pupitre-1.3.5-rc.1-x86_64.AppImage
./Pupitre-1.3.5-rc.1-x86_64.AppImage
```

Test with a fresh profile and sample data. Authenticated integrations, actual consent dialogs and other release gates must not be assumed verified from the unit tests. See the [release checklist](docs/RELEASE-CHECKLIST.md) for the recorded status. No promise of stable operation or comprehensive security is made.

## Documentation

| Document | Purpose |
|---|---|
| [Recovery notes](docs/RECOVERY.md) | Source provenance and recovery limitations |
| [Third-party notices](docs/THIRD-PARTY.md) | Attribution and licensing inventory |
| [Change log](CHANGELOG.md) | Version history |
| [Contributing](CONTRIBUTING.md) | Contribution guidance |
| [Security](SECURITY.md) | Private vulnerability reporting |

## License

The recovered application metadata declares GPL-2.0-only. See [LICENSE](LICENSE) and [third-party notices](docs/THIRD-PARTY.md). Rights to redistribute the recovered code and assets and the compatibility of bundled components must still be confirmed; the declared license alone does not establish those rights.

---

<p align="center"><strong>PUPITRE / FOCUS WORKSPACE</strong><br>Maintained by <a href="https://github.com/EDER1002">EDER1002</a></p>
