# Changelog

## 1.3.5-rc.1 — recovery candidate

- Reconstructed repository and candidate Linux packaging configuration from 1.3.4 resources.
- Require real keyring encryption; migrate legacy secrets safely and preserve locked files.
- Reject vault symlinks in common path resolver.
- Add source checks, secret storage tests, documentation, and CI.
- Linux x86-64 AppImage rebuild and initial desktop smoke tests completed; remaining functional and release gates are open.
- Update bundled DOMPurify and lockfile; record tar override and release validation.
- Extend private-file exclusions and document privacy review.
