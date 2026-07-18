# ResearchFlow Browser Connector

This original Manifest V3 extension saves citation metadata from Chrome or Edge to the running ResearchFlow desktop app. It reads standard Highwire `citation_*` metadata, Dublin Core, Open Graph and Schema.org JSON-LD, then sends the result to the authenticated local connector.

## Install

1. Keep this `browser-extension` folder on your computer.
2. Open `chrome://extensions` or `edge://extensions`.
3. Enable **Developer mode**.
4. Choose **Load unpacked** and select this folder.
5. In ResearchFlow, open **Browser Connector**, generate a six-digit pairing code, and enter it in the extension popup.

The pairing token and last selected project stay in the browser profile and remain valid after ResearchFlow restarts. Choose a project in the popup before saving, or use the desktop Browser panel to set the default capture project. Captures are checked for duplicate DOI or URL records and DOI pages are enriched through Crossref before being saved.

If an article page was already open when the unpacked extension was installed or reloaded, the connector automatically attaches its page reader and retries once. Browser internal pages, extension pages, web-store pages, and protected built-in PDF viewers cannot be captured; open the normal publisher webpage instead. Recovery attempts and failures appear in ResearchFlow's Developer Diagnostics report.

## Update

Chrome and Edge do not automatically update extensions loaded with **Load unpacked**. After installing a newer ResearchFlow build, extract its new source, return to the Extensions page, and either select the new `browser-extension` folder with **Load unpacked** or press **Reload** if you replaced the old folder in place. The popup reports when its version is older than the running ResearchFlow app.
