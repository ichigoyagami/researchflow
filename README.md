# ResearchFlow

A friendly, evidence-first research and reference manager with a React interface, Node API and persistent SQLite database. This is an original interface and does not copy Zotero branding or source code.

Created by Rifat.Echo.

## GitHub repository setup

This source is ready for a private GitHub repository. See [`GITHUB_SETUP.md`](GITHUB_SETUP.md), or create an empty private repository and run `Setup-GitHub.bat` with its HTTPS address. The repository rules exclude local databases, attachments, diagnostic logs, build output, environment files and signing keys. GitHub Actions tests every push to `main`, can build the Windows installer manually, and publishes the installer automatically when a matching `vX.Y.Z` tag is pushed.

## Install as a Windows application

The source includes an Electron desktop shell and NSIS installer configuration.

On Windows 10 or 11:

1. Install the current Node.js LTS release.
2. Extract the source ZIP.
3. Double-click `Build-ResearchFlow.bat`.
4. Wait for the tests, web build and installer build to finish.
5. Close Word, then open `release/ResearchFlow-Setup-3.5.3.exe`.

After installation, ResearchFlow opens from the Desktop or Start menu. Visual Studio Code is not required to run the installed application.

## Microsoft Word integration

ResearchFlow 3.5.3 uses a precompiled Word Startup template, following the dependable desktop pattern used by traditional reference managers. The installer never starts or automates Word. It does not require the Office Store, connected experiences, COM registration, RegAsm, a certificate, administrator access or the .NET SDK.

1. Close every Microsoft Word window.
2. Install `ResearchFlow-Setup-3.5.3.exe` normally; it copies the prebuilt `ResearchFlow.dotm` into the current user's Word Startup folder and records the installed desktop executable for Word.
3. Open the ResearchFlow desktop app, or let the Word ribbon start it automatically.
4. Restart Word and use the **ResearchFlow** ribbon tab.

The ribbon provides:

- **Add/Edit Citation**, which opens a full desktop library picker with search, project/favourite/unfiled filters, multi-source selection, page locators, prefixes and suffixes;
- **Add/Edit Bibliography**, generated from the live ResearchFlow citations in the document;
- **Add Annotation** for a Word comment on selected text and **Add Note** for a footnote;
- **Document Preferences** for the document-wide Harvard, APA 7th, IEEE or MLA 9th style;
- **Refresh**, **Unlink Citations**, and **Open ResearchFlow** commands.

Click inside an existing ResearchFlow citation and choose **Add/Edit Citation** to reopen its saved references and locators. ResearchFlow 3.5.3 also reads citations created by 3.2, 3.3 and earlier builds and upgrades them when they are edited.

Word communicates with the running desktop app through an authenticated local connector. If ResearchFlow is closed, the ribbon locates and starts the installed `ResearchFlow.exe`, waits for the connector, and then asks the app to show the library picker. The Word commands no longer depend on Windows resolving a `researchflow://` link.

The Word template contains its own original ribbon icons instead of depending on optional Microsoft Office icon identifiers. When a citation command starts, ResearchFlow is restored, raised above Word briefly, and activated by its process ID. Only one citation-picker request can remain active, so an abandoned request cannot hide or block the next one. Word polls twice per second and shows a clear status-bar message while the picker is open. If Word detects an already-running command, it offers to cancel the stuck request so the next click can start cleanly.

The desktop header now has an independent **Citation window** button as well as the **Word** connector button. Citation window opens the full library picker directly from ResearchFlow and copies a formatted citation when no Word insertion is active. When Word has started Add/Edit Citation, the same picker completes the live insertion instead.

Connector status follows the active request rather than stale Word activity. **Connector ready** means the service is idle and waiting; **Word request active** means Word is currently waiting for a picker result. The picker X and **Cancel** both end that live request immediately. After Word receives the selected citation, the picker closes and the connector returns to ready; the short acknowledgement grace period is retained only for diagnostics and never holds the visible picker open. Abandoned, failed-focus and cancelled requests are explicitly ended. ResearchFlow also enforces a single desktop process and reloads the interface after an unexpected renderer failure.

## Structured creators and Harvard references

ResearchFlow stores authors as separate creator records with given name, family name and organisation support. Existing text-only author values are interpreted on read and become structured when the record is saved. Crossref verification, spreadsheet imports and browser captures preserve every creator instead of flattening them into one ambiguous string.

The **Harvard** option follows Leeds Harvard author handling: two authors appear as `Bisaillon and Rankin` in text; three or more use the first author plus `et al.` in text; and the bibliography includes all recorded authors as family name plus initials. Journal references also use the saved full journal title, volume, issue, page range, DOI/URL and access date. Missing metadata is not fabricated and can be corrected in the source inspector's creator and metadata fields.

## Browser connector

The included original Manifest V3 extension captures scholarly references from Chrome or Edge. It reads standard Highwire `citation_*` fields, Dublin Core, Schema.org JSON-LD and page DOI metadata, then submits the result through a separate authenticated local route. DOI captures are enriched and checked with Crossref before saving. Browser capture does not create or alter a Word citation request.

1. Open `chrome://extensions` or `edge://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select the included `browser-extension` folder.
3. Keep the ResearchFlow desktop app open and click its **Browser** header button.
4. Generate a six-digit pairing code and enter it in the extension popup.
5. Choose a project in the extension popup (or leave it as **Unfiled library**).
6. On a journal article, book or other scholarly page, click the extension and choose **Save to ResearchFlow**.

The one-time pairing code expires after five minutes. The resulting authentication token and last project choice remain in the local browser profile and work after ResearchFlow restarts. The desktop Browser panel can set a default capture project, while the extension can override it for each page.

The extension is included with every source build and installer, but Chrome and Edge do not automatically update an extension loaded with **Load unpacked**. After updating ResearchFlow, open the browser Extensions page and either load the new `browser-extension` folder or press **Reload** when the existing unpacked path has been replaced in place. The popup compares its version with the running app and displays an update warning when they differ.

## Diagnostic log and crash reports

Open **Settings** and enable **Developer diagnostics**, then use **Open diagnostic log**. The live window records Word request transitions, browser captures, project operations, HTTP failures, Electron renderer crashes and client errors without logging connector tokens or passwords. Use **Copy report** or **Download report** after reproducing the problem. Logs rotate locally under `%APPDATA%\ResearchFlow\data\logs` and can be cleared from the window. Critical startup and crash events are retained even when verbose logging is disabled.

Projects are created from the **Create project** button on the Projects page or the plus button beside **Your projects**. The project form saves a real name, description, due date, colour and icon; no placeholder project is created.

The bibliography scans the active document in reading order, includes only sources used by live ResearchFlow citations, and removes duplicate sources. Deleting a citation and pressing **Refresh** removes its source from the bibliography if it is no longer cited elsewhere.

The equivalent terminal command is:

```bash
npm install
npm run dist:win
```

For a portable executable instead of an installer:

```bash
npm run dist:portable
```

## Run from source

Requirements: Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open the local address shown in the terminal (normally `http://localhost:5173`).

## Included functional journeys

- Responsive dashboard and dark theme
- Dense three-pane library with smart views, projects, tags and sortable metadata columns
- Persistent source inspector for full bibliographic metadata, notes, tags and related references
- Real local PDF, Word, image, spreadsheet and text attachments (up to 100 MB each)
- Automatic title/DOI/ISBN duplicate detection with canonical-source links
- Verified DOI/reference lookup and manual source entry
- Persistent project creation, selection and deletion
- Project-aware browser capture with per-page and default project choices
- Developer-mode diagnostic window with copy/downloadable crash reports
- Project-specific libraries and reading queues
- Persistent standalone and project research notes
- Literature review matrix generated only from saved records
- Harvard/APA/MLA/Chicago/IEEE bibliography workspace
- Source deletion and restoration
- Word/Excel/CSV bibliography extraction
- DOI/ISBN/PMID/URL detection and Crossref verification
- Confidence scoring, duplicate warnings and manual metadata approval
- Plain-language verification reasons with a show/hide toggle, missing-field tags and preserved verification evidence
- CSV, BibTeX, RIS and formatted bibliography exports
- Real empty first-run state: no fabricated projects, sources, counts or notes
- Persistent favourites, reading statuses, trash and restoration
- Title/year sorting and status filtering

## Persistence

When running from source, ResearchFlow stores user-created data in:

```text
data/researchflow.db
```

The installed Windows application stores it outside the installation directory:

```text
%APPDATA%\ResearchFlow\data\researchflow.db
```

Projects, sources, imports, notes, favourites and deleted records remain after browser refresh and server restart. Attachments are stored beside the database under `%APPDATA%\ResearchFlow\data\attachments`. Back up the entire `data` folder to preserve the complete library. The application does not insert demonstration records.

ResearchFlow automatically creates one backup per day and retains the seven most recent daily backups under the database `backups` folder. By default, reinstalling, repairing, upgrading or uninstalling the application does not delete this AppData library.

## Upgrade and profile choices

When the Windows installer detects an existing ResearchFlow installation, it cleanly runs the previous uninstaller before installing the new program files. Before that upgrade begins, setup asks whether to:

- keep the existing profile and all saved sources, journals, projects, notes, settings and backups (the safe default); or
- permanently remove the profile and install with an empty library.

The delete option displays a second destructive-action confirmation and is never selected by default. Silent upgrades always preserve the profile. A normal uninstall also preserves the profile so a later reinstall can reopen it.

## Rebuild and reinstall after source changes

After editing the source, double-click `Build-ResearchFlow.bat` again. It will:

1. Install updated packages.
2. Rebuild the native SQLite dependency for Electron.
3. Run the test suite.
4. Rebuild the React interface.
5. generate a replacement Windows installer.

The builder uses the tested package-lock versions and the same direct electron-builder command proven by the working 3.2.0 source. Installer errors are printed directly in the build window.

The source already contains a verified, prebuilt `word-template\ResearchFlow.dotm`. Building the Windows installer packages that file unchanged, and installation only copies it into Word's Startup folder. Word is never launched during setup.

If Word was open during installation, close it and run `Install-ResearchFlow-Word.bat` from the source folder to repair only the Word integration. The copy operation writes a diagnostic log to `%LOCALAPPDATA%\ResearchFlow\logs\word-template-install.log`.

Developers who change `ResearchFlow.bas` or `ribbon.xml` can regenerate the template with `word-template\Build-WordTemplate.py` and pyOpenVBA 3.0.1. This build-only step does not run on end-user computers.

Run the new installer over the existing installation. The previous program files are cleanly removed and replaced; the AppData database remains intact when the recommended **Keep my profile** option is selected.

## Desktop security

- The interface has no Node.js access.
- Electron context isolation and sandboxing are enabled.
- Only one ResearchFlow instance runs at a time.
- External links open in the normal browser.
- The local API listens only on `127.0.0.1:8787` and the Word connector uses a new random authentication token for every app session.
- Cross-origin writes are rejected.
- Security headers and API rate limiting are enabled.
- SQLite uses foreign keys and write-ahead logging.

## Production note

This deliverable is a complete persistent local single-user build. A public multi-user deployment would still require account authentication, organisation-level permissions, malware-scanned attachment storage, collaboration services and an evidence-retrieval AI provider.

## Reference API

- `POST /api/references/parse` — accepts multipart `file` or text and extracts entries
- `POST /api/references/verify` — verifies parsed references against Crossref
- `POST /api/references/export` — produces CSV, BibTeX, RIS or styled text
- `GET /api/state` — loads persisted application state
- `/api/projects` — persistent project CRUD
- `/api/sources` — persistent source, favourite, trash and restore operations
- `/api/sources/:id/details` — metadata, notes, files and related sources for the inspector
- `/api/sources/:id/attachments` — persistent local attachment upload
- `/api/sources/:id/related` — persistent source relationships
- `/api/notes` — persistent note CRUD
- `GET /api/health` — service health check

Uploaded bibliography files are held in memory only, limited to 15 MB, type-restricted and not written to disk.

## Build

```bash
npm run build
```

The production bundle is written to `dist/`.
