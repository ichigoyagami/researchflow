# ResearchFlow

## 3.8.9

- Makes **Cite Them Right Harvard (12th edition)** the default in the app, exports and Microsoft Word, while keeping selectable **Institution Harvard** and **Generic Harvard** profiles alongside APA 7th, MLA 9th and IEEE.
- Cite Them Right output now follows author-date rules for one, two, three and four-or-more authors, source-specific book/article/web/report/thesis layouts, `p.`/`pp.` locators, alphabetical bibliographies and canonical DOI resolver links.
- Works by the same author in the same year receive matching `a`, `b`, `c` suffixes in citations and the bibliography. Word Refresh recalculates every live citation against all cited works in the document.
- Repeated citations and duplicate Library records continue to produce one bibliography entry per scholarly work.
- Existing documents saved with the former `Harvard` label open as **Generic Harvard** so their formatting remains stable; new documents start with Cite Them Right Harvard.

## 3.8.8

- Adds **Refresh library**, a background metadata check that validates saved DOI records against title, creator and year, repairs a wrong DOI only when a unique high-confidence Crossref match exists, and reports ambiguous records for review.
- Canonical DOI parsing now handles `doi:` labels, legacy resolver URLs, URL encoding, tracking parameters, case and trailing punctuation. Every displayed DOI uses the secure `https://doi.org/...` form.
- Bibliographies now contain one reference per scholarly work even when it is cited repeatedly or represented by different local record IDs. DOI, stable identity and strict title/creator/year fingerprints are used in that order.
- IEEE numbering in Word also follows the work identity, so repeated citations keep the same number.
- Adds portable `.rfprofile` import and export for one project or the complete active Library.
- Profiles preserve project details, stable source and citation identities, structured metadata, tags, evidence, notes, source relations and attachment files.
- Re-importing the same profile merges by persistent project/source identity, reports reused sources and avoids duplicate projects, notes and attachments.
- Profiles pass attachment hash and archive-path checks before any database changes. A failed import rolls back its database work and removes partially written files.
- Trash, OpenAI keys, browser pairing tokens and other secure connector settings are excluded from exported profiles.
- Fixes the Windows startup error where `better_sqlite3.node` was reported as “not a valid Win32 application”. The corrected installer contains Windows x64 builds of both SQLite and Canvas rather than Linux native binaries.
- The Windows builder now inspects the packaged native modules after every build and refuses to report success unless both files have valid Windows x64 PE headers.

## 3.8.5

- Old live citations from another ResearchFlow user can now be repaired in place without converting them to plain text. Citation Usage maps each author-year item in a grouped citation to one Library source and writes fresh portable IDs and embedded metadata back into the same Word field.
- The Word repair transaction now locates the target field before changing it, avoids mutating Word's content-control collection during enumeration, uses server-rendered text, confirms success, and reports a retryable failure if Word does not acknowledge the change within 20 seconds.
- Repaired fields receive a new unique citation key and obsolete document variables are removed when no other field uses them.
- Citation repair source selection is per citation item, preserves item order and locators, prevents accidental reuse of one source for two different items, and clearly shows which parts remain unresolved.
- Polling, toast and Electron renderer-reload timers are cleaned up. The diagnostic sample shows a stable Node heap rather than a confirmed leak.
- The renderer now imports only the icons ResearchFlow uses. The production JavaScript bundle is about 394 KB instead of 993 KB, reducing startup work and renderer memory pressure.

## 3.8.4

- The installed application and its Desktop/Start-menu shortcuts now retain the purple ResearchFlow icon instead of falling back to Electron branding.
- Citation Usage is now an opaque, readable window in both light and dark modes; Library content no longer shows through its cards and controls.
- Trash includes a confirmed **Delete permanently** action. A permanently deleted source and its attachments cannot be restored.
- Re-importing the same RDF library no longer creates another copy. ResearchFlow checks its stable ID, DOI, ISBN, citation key, and normalized title/author/year identity.
- Duplicate detection includes Trash. A matching trashed record blocks the import and is identified explicitly so it can be restored or permanently deleted first.
- Shared Word documents now carry a stable ResearchFlow source ID, DOI/ISBN/citation-key aliases and an embedded bibliographic snapshot. After another user imports the same ResearchFlow library, Citation Usage reconnects matching records even when their local database numbers differ.
- Citation Usage marks every changed local ID as a migration. **Relink all safe matches** rewrites matched fields with fresh local records; **Replace with Library source** lets the recipient repair an uncertain or missing citation and replaces that exact Word field.
- CSV and Zotero RDF library exports preserve ResearchFlow IDs for reliable round trips. Older exports still match deterministically by DOI, ISBN, citation key or normalized metadata.
- The citation picker now keeps its footer and **Copy citation** button on screen after selecting many sources, including at narrower window widths.
- Word requests no longer wait for Electron window focus, and completed or cancelled sessions are released immediately.
- Runtime diagnostics now report memory and event-loop delay to make freezes and leaks visible.
- The ready-made Windows installer lets you choose the install folder, preserves the existing profile, and copies the Word add-in automatically.

A friendly, evidence-first research and reference manager with a React interface, Node API and persistent SQLite database. This is an original interface and does not copy Zotero branding or source code.

Created by Rifat.Echo.

## GitHub repository setup

This source is ready for a private GitHub repository. See [`GITHUB_SETUP.md`](GITHUB_SETUP.md), or create an empty private repository and run `Setup-GitHub.bat` with its HTTPS address. The repository rules exclude local databases, attachments, diagnostic logs, build output, environment files and signing keys. GitHub Actions tests every push to `main`, can build the Windows installer manually, and publishes the installer automatically when a matching `vX.Y.Z` tag is pushed.

## Install as a Windows application

The source includes an Electron desktop shell and NSIS installer configuration.

On Windows 10 or 11:

1. Extract the complete source ZIP.
2. Double-click `Build-ResearchFlow.bat`.
3. Accept the Node.js LTS installation prompt if Node.js is missing.
4. Wait for the dependency installation, tests, web build and installer build to finish.
5. Close Word, then open `release/ResearchFlow-Setup-3.8.9.exe`.

After installation, ResearchFlow opens from the Desktop or Start menu. Visual Studio Code is not required to run the installed application.

`Check-ResearchFlow-Build.bat` is also included for a read-only requirements check. The main builder runs the same check automatically. It verifies Node.js 22.3+, npm, the locked dependencies' source files, installer assets, the precompiled Word template and the corrected Windows-only code-signing toolset. `npm ci` then installs every application and build dependency at the exact versions recorded in `package-lock.json`.

ResearchFlow pins electron-builder 26.15.7 and opts into its platform-specific `winCodeSign` 1.1.0 toolset. This replaces the legacy cross-platform `winCodeSign-2.6.0.7z` archive, whose unnecessary macOS `.dylib` symbolic links caused the Windows `7-Zip` error **A required privilege is not held by the client**. The builder removes only the failed legacy `%LOCALAPPDATA%\electron-builder\Cache\winCodeSign` cache before retrying. It does not clear the full npm cache, application data, projects, references or attachments, and the corrected build does not require Windows Developer Mode or administrator permission.

## Importing references safely

Word, Excel, CSV and pasted bibliography imports can be verified and added in bulk or one reference at a time. The first save action opens an import-destination prompt with three explicit choices: **Import to Library only**, **Add to an existing project**, or **Create a new project** without leaving the import. The choice is remembered for the current import and can be changed before another save. Duplicate DOI or ISBN records are cancelled individually and identify the existing library item; valid records in the same batch continue importing. The result panel shows exactly which references were added, skipped as duplicates or could not be saved. In **My Library**, select a source and use the project menu in the toolbar to file an existing record into a project.

### Zotero RDF interchange

ResearchFlow imports and exports Zotero RDF for a more seamless move between the two libraries. An RDF import preserves structured creators, titles, dates, identifiers, journal/container metadata, abstracts, tags and collection names. With **Preserve Zotero collections** enabled, collection membership is retained as searchable source tags. The destination prompt remains authoritative: Library-only imports stay unfiled, while existing/new project choices put the records into the selected project. The **Citations** page exports the current library as `researchflow-library.rdf`, and the import completion page can export the records from that import.

Zotero describes Zotero RDF as its least lossy interchange format and the only standard export that preserves collections, notes and attachment relationships. A standalone `.rdf` file does not contain linked attachment binaries, so ResearchFlow does not claim to transfer PDF files through RDF; copy or bundle those files separately. Zotero also cautions that export/import is not a replacement for a complete Zotero backup.

## Soundness Review

**Soundness Review** is a separate document-analysis section. Open or drop a PDF, DOCX, RTF, TXT or Markdown file, or paste academic text directly. Select whether the document is a research proposal, academic essay, thesis, dissertation, research report or journal article. An optional research question, central claim or proposal aim gives the review a more precise target.

The review separates internal reasoning from evidential support. It reports an overall advisory score and individual findings for argument clarity, logical coherence, evidence and citation, critical balance, structural completeness, and method/approach fit. Expected elements vary by document type. A claim-by-claim view identifies substantive assertions, detects whether a citation is present, and marks claims as supported, potentially contradicted, contextual, unsupported or needing verification.

Library cross-checking can use all saved sources, unfiled sources or one project. ResearchFlow compares each detected claim with saved source metadata, abstracts and deliberately saved evidence, states which basis was used and links back to the candidate Library record. An attachment is not silently treated as evidence merely because it is stored. The user must open the source and verify the exact passage before relying on a suggestion.

The opened document is not imported into the Library, saved to SQLite or rewritten. A transparent structured local review is the default. When the existing optional OpenAI integration is configured, the user can explicitly enable a more contextual assessment for that review; the interface explains that the review text and shortlisted Library evidence will be sent with `store: false`. If the service is unavailable, it explicitly falls back to the local review. In both modes, the result is guidance rather than a truth certificate, plagiarism decision, grading decision or substitute for academic judgement.

Version 3.8.1 makes review coverage explicit. The file preview can be expanded, but the preview length does not control the scan: ResearchFlow reviews the entire available extracted text, reports any 240,000-character extraction limit, and no longer stops after forty substantive claims. Summary counts are clickable and open searchable, paginated claim results. Every claim includes its paragraph and exact extracted-text location, so unsupported findings and Library matches can be inspected directly.

Unsupported and verification-needed claims can also search the public Crossref and DataCite metadata APIs for journal articles, preprints, reports, theses and dissertations. Results show the provider, topic-overlap score, DOI or stable link, abstract when supplied, and whether the record is already in the ResearchFlow Library. Suggested records can be added to the Library, but remain marked **Needs Review** until the original work and exact supporting passage are checked. ResearchFlow does not scrape Google Scholar because Google Scholar has no supported public search API.

If an OpenAI key is not configured, the interface now shows a clear **Configure AI** action instead of an unexplained disabled control. Local whole-document review and Crossref/DataCite discovery remain available without an OpenAI key. When enabled, the AI contextual pass receives the entire available review text and up to sixty priority claims for individual reassessment; all detected claims remain visible with their local cross-check.

## Microsoft Word integration

ResearchFlow 3.8.9 uses the existing precompiled Word Startup template, following the dependable desktop pattern used by traditional reference managers. The installer never starts or automates Word. It does not require the Office Store, connected experiences, COM registration, RegAsm, a certificate, administrator access, Windows Developer Mode or the .NET SDK.

1. Close every Microsoft Word window.
2. Install `ResearchFlow-Setup-3.8.9.exe` normally; it lets you choose the destination, copies the prebuilt `ResearchFlow.dotm` into the current user's Word Startup folder and records the installed desktop executable for Word.
3. Open the ResearchFlow desktop app, or let the Word ribbon start it automatically.
4. Restart Word and use the **ResearchFlow** ribbon tab.

The ribbon provides:

- **Add/Edit Citation**, which opens a full desktop library picker with search, project/favourite/unfiled filters, multi-source selection, page locators, prefixes and suffixes;
- **Citation Find/Replace**, which scans existing plain-text author-year citations, grades library candidates as full, semi, partial or unmatched, and converts only approved matches into live ResearchFlow fields;
- **Citation Usage**, which lists every live citation occurrence, selects its exact location in Word, shows the surrounding paragraph and checks relevance to that claim or a research question;
- **Add/Edit Bibliography**, generated from the live ResearchFlow citations in the document;
- **Add Annotation** for a Word comment on selected text and **Add Note** for a footnote;
- **Document Preferences** for document-wide Cite Them Right Harvard, Institution Harvard, Generic Harvard, APA 7th, IEEE or MLA 9th style;
- **Refresh**, **Unlink Citations**, and **Open ResearchFlow** commands.

Click inside an existing ResearchFlow citation and choose **Add/Edit Citation** to reopen its saved references and locators. ResearchFlow 3.8.9 also reads citations created by 3.2, 3.3 and earlier builds and upgrades them when they are edited.

### Citation Find and Replace

Choose **Citation Find/Replace** on the ResearchFlow ribbon to scan the active Word document. Existing ResearchFlow citations and bibliographies are masked before scanning, so they are never offered for conversion again. The desktop reviewer compares each detected author-year citation with saved creator and year metadata and explains whether the result is a full, semi, partial or unreliable match.

Use **Find in document** on any result to bring Word forward and select the exact text ResearchFlow matched. The review request remains open, so after cross-checking the surrounding paragraph you can return to ResearchFlow without rescanning. Use **Tag full matches**, **Tag full + semi**, or the individual checkboxes to prepare a batch. Resolve uncertain parts by choosing a suggested source or searching the complete library, then correct locators, prefixes and suffixes if necessary. **Replace this citation** commits one row; **Replace all tagged** commits the checked batch. Grouped citations are replaced only when every part has a valid source. Before selection and before each edit, Word confirms that the original text still occupies the scanned range; changed, protected, or already-live fields are skipped. Each successful replacement becomes a normal live ResearchFlow content control, so **Refresh** and **Add/Edit Bibliography** use it immediately. Cite Them Right, Institution and Generic Harvard, APA 7th, IEEE and MLA 9th are available as replacement styles.

### Citation Usage and relevance

Choose **Citation Usage** on the ResearchFlow Word ribbon to open a document-wide review window. It lists every live ResearchFlow citation in reading order, the saved source or grouped sources behind it and the containing Word paragraph. **Go to citation in Word** selects the exact content-control range without ending the review session.

Enter a research question or argument once to assess every citation against the same goal, or leave it blank to assess each source against its surrounding paragraph. Every result includes a 0-100 relevance score, relevance label, likely relationship to the claim, short reason, evidence basis and limitation. ResearchFlow distinguishes saved evidence, an abstract and metadata-only assessment; it never presents metadata-only similarity as proof.

The local comparison works without an account and reports that it is lexical. Under **Settings -> Citation relevance assessment**, an optional OpenAI API key enables structured model assessment with `gpt-5.6-terra`. The installed Electron app encrypts the key with the operating system and never returns it to the interface or stores it in SQLite. Requests use `store: false` and include only the research question/claim plus the selected records' metadata, abstract and saved evidence. If the API is unavailable, the result explicitly falls back to the local comparison.

NotebookLM was reviewed as a possible provider. Its supported API is the Google Cloud Gemini Enterprise notebook/source API, which requires an enterprise project, licensing and OAuth setup. ResearchFlow therefore uses a small provider boundary and ships the simpler optional OpenAI connection first; a NotebookLM Enterprise connector can be added later without changing the Word citation format.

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
npm ci
npm run dist:win
```

For a portable executable instead of an installer:

```bash
npm run dist:portable
```

## Run from source

Requirements: Node.js 22.3 or newer.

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
- Word Citation Find/Replace with confidence review, one-at-a-time replacement and checked batch commit
- Live Word Citation Usage navigator with exact location selection and contextual relevance assessment
- Separate Soundness Review for proposals, essays, theses, dissertations, reports and articles, with Library evidence cross-checking
- Zotero RDF import/export with structured creators, tags and collection/project mapping
- Developer-mode diagnostic window with copy/downloadable crash reports
- Project-specific libraries and reading queues
- Persistent standalone and project research notes
- Literature review matrix generated only from saved records
- Harvard/APA/MLA/Chicago/IEEE bibliography workspace
- Source deletion and restoration
- Zotero RDF, Word, Excel and CSV bibliography extraction
- DOI/ISBN/PMID/URL detection and Crossref verification
- Confidence scoring, duplicate warnings and manual metadata approval
- Plain-language verification reasons with a show/hide toggle, missing-field tags and preserved verification evidence
- Zotero RDF, CSV, BibTeX, RIS and formatted bibliography exports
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

1. Verify or offer to install Node.js, check npm and required build assets, and confirm the Windows-only installer toolset.
2. Remove the failed legacy `winCodeSign-2.6.0` cache when detected.
3. Install the exact locked packages and rebuild the native SQLite dependency for Electron.
4. Run the test suite.
5. Rebuild the React interface and generate a replacement Windows installer.

The builder uses the tested package-lock versions and the same direct electron-builder command proven by the working source. A failed `npm ci` is automatically followed by `npm cache verify` and one clean retry. Installer errors are printed directly in the build window and are separated from dependency, test and interface failures.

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
- `POST /api/references/export` — produces Zotero RDF, CSV, BibTeX, RIS or styled text
- `POST /api/relevance/assess` — evaluates a citation against document context or a research question
- `POST /api/soundness/extract` — extracts review text from PDF, DOCX, RTF, TXT or Markdown without importing the file
- `POST /api/soundness/analyze` — reviews document soundness and cross-checks detected claims against a selected Library scope
- `POST /api/soundness/discover` — searches public Crossref and DataCite metadata for research relevant to one reviewed claim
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
