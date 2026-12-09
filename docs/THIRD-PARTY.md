# Third-party notices — release review

Package inventory verified against the installed dependencies and the extracted AppImage. License labels are metadata, not legal clearance. Original notices are preserved in `licenses/runtime-npm/`.

| Package | Version | Declared license | Notice files |
|---|---|---|---|
| @anthropic-ai/sdk | 0.131.0 | MIT | LICENSE |
| @babel/runtime | 7.29.17 | MIT | LICENSE |
| @fontsource-variable/bricolage-grotesque | 5.3.0 | OFL-1.1 | LICENSE |
| @fontsource-variable/figtree | 5.3.0 | OFL-1.1 | LICENSE |
| @fontsource-variable/jetbrains-mono | 5.3.0 | OFL-1.1 | LICENSE |
| @types/trusted-types | 2.0.7 | MIT | LICENSE |
| dompurify | 3.5.1 | (MPL-2.0 OR Apache-2.0) | LICENSE, LICENSE-MPL |
| json-schema-to-ts | 3.1.1 | MIT | LICENSE |
| marked | 18.0.14 | MIT | LICENSE |
| standardwebhooks | 1.4.2 | MIT | LICENSE |
| ts-algebra | 2.0.0 | MIT | LICENSE |

## Bundled fonts

The 21 recovered WOFF2 files match the reviewed hashes. Their nine copyright records are retained in `licenses/bundled-fonts/NOTICE-OFL.txt`. Confirm upstream notices and any reserved font names before distribution.

## Runtime and vendor code

- The inspected prior AppImage contains the Electron and Chromium license files. Recheck the next build.
- Three.js: retain the recovered `src/renderer/vendor/LICENSE-three.txt` and verify its corresponding source version.
- DOMPurify: dual MPL-2.0 / Apache-2.0; review the MPL secondary-license conditions for GPL-2.0-only distribution and provide corresponding source and notices.
- The application license remains GPL-2.0-only as declared in the recovered metadata. Confirm redistribution rights for code and assets and provide the complete corresponding source with a release.

## Known limitations

- Eight moderate npm development findings remain in the previous audit; production audit and high/critical counts were zero. This is not a complete security audit.
- New consent dialogs and integrations still require desktop testing. No credentials are included or requested.
- This inventory is not a certification of legal compliance. No public release has been authorized.
