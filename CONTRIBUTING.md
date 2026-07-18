# Contributing to ResearchFlow

## Development

Use Node.js 22 and install the locked dependency versions:

```bash
npm ci
npm test
npm run build
```

Start the local development interface with `npm run dev`. Local databases, attachments and diagnostic logs must never be committed.

## Pull requests

- Create a short feature or fix branch from `main`.
- Keep unrelated changes separate.
- Add or update an automated test for behaviour changes.
- Run `npm test` and `npm run build` before opening the pull request.
- Do not include real references, documents, connector tokens, diagnostic reports, credentials or signing files.

## Word integration

Changes to `word-template/ResearchFlow.bas` or `word-template/ribbon.xml` require regenerating and validating `word-template/ResearchFlow.dotm` with pyOpenVBA 3.0.1. Close Microsoft Word before testing or replacing the installed Startup template.

## Releases

Keep `package.json`, `package-lock.json`, the browser extension manifest, installer filename checks and documentation on the same version. Push a matching `vX.Y.Z` tag only after tests pass.
