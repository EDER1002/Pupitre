# Release gates — 1.3.5-rc.1

## Verified locally on 2026-12-09

- [x] Lockfile-based installation; 32 JavaScript syntax checks and 15 unit tests.
- [x] Build AppImage for Linux x86-64; check SHA-256 and compare extracted source, assets and licenses.
- [x] Local pattern-based scan: 114 project files / 97 packaged files; no findings in scanned files.
- [x] npm production scan: zero findings; full scan: zero high/critical, eight moderate development findings. GHSA-c6wh-w8c3-cv3g remains in a packaging dependency chain. No forced downgrade.
- [x] Collect notices and verify Electron/Chromium license files.

## Before binary distribution and continued public redistribution

- [ ] Verify actual desktop consent and cancellation behavior with an isolated profile; verify local task and notes operations and persistence.
- [ ] Review provider data handling, OAuth scopes and Google API policy, linked-task data flows, and embedded YouTube Music sign-in. Align live privacy website with the version actually distributed.
- [ ] Confirm rights to distribute source/assets and third-party license compliance, including DOMPurify MPL secondary-license conditions, matching source, icon/artwork provenance, and font notices. Preserve attribution. If rights are uncertain, return the repository to private pending review.
- [ ] Review or mitigate remaining build findings; record acceptance and scope. Confirm no vulnerable build-only dependencies are included in the app.
- [x] Independent Gitleaks scan of the original 119-file Git index on 2026-12-09: no findings. Repeat on the final publication tree; review any findings locally and redact values.
- [x] GitHub Actions passed on main and on the rebased Dependabot checkout PR on 2026-12-09.
- [ ] Review action pins and dependency updates before merging; Dependabot npm remains pending (minimatch cooldown).
- [x] Publish actual cropped screenshots from a clean demo profile without connected accounts.
- [x] Public prerelease created on 2026-12-09; AppImage and checksum uploaded and local/remote digests compared successfully.
- [ ] Record final authorization and corresponding-source/license review, and complete pending functional/privacy checks. Public release status alone does not close these gates. If unresolved, suspend binary distribution; if source rights are uncertain, restrict source access as well.
