# Recovery and release checklist

Input: Pupitre-1.3.4-x86_64.AppImage. Application resources were extracted statically; the executable was not launched. The recovered JS, styles, fonts, vendor files and icons are retained. The original source-control history, lockfile and packaging configuration were not present in the recovered application. New packaging metadata is a candidate, not a reproduction claim.

## Security changes

- Secret writes require actual OS-keyring encryption. Legacy Base64 files are migrated only when encryption is available. Otherwise they remain on disk unchanged and integrations are blocked. Old backups and storage blocks may still contain plaintext; review and rotate affected keys as appropriate.
- Atomic encrypted writes; locked/corrupt data cannot be overwritten silently.
- Reject symlinks below the vault root in the common path resolver. This is not a complete filesystem sandbox or a defense against concurrent path replacement.

## Before public release

- Confirm you own or have redistribution rights for all source, assets and fonts. Check original upstream notices; the extracted metadata alone is not proof.
- Review dependencies and bundled JS versions; run npm audit and investigate findings. Commit the reviewed lockfile.
- Validate all IPC routes, custom protocol handlers, external navigation, OAuth and AI tool authorization; review music integration against provider terms. No comprehensive penetration test has been done.
- Review privacy policy: optional integrations transmit relevant data to configured providers. Do not claim all data stays offline.
- Back up the original user-data folder. Test the candidate with a separate Linux account or disposable environment and temporary vault, not personal data. Test board, persistence, keyring migration, calendar OAuth, music, assistant, and UI skins.
- Build AppImage and test Linux x86_64 launch with the sandbox enabled. Verify SHA256, actual license obligations and install instructions before creating a GitHub Release.
- Add real screenshots and a demo only after testing. No fake screenshots or metrics.

No automatic public deployment or release workflow is enabled in this candidate.
