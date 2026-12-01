# MCD — Moodle Course Downloader

**Save a Moodle course as a ZIP that follows its original layout.**

[简体中文](README.zh-CN.md) · [Install](#install) · [Browser compatibility](#browser-compatibility) · [Architecture](#architecture)

![A sample computer graphics course with the export panel in the lower-right corner](docs/images/course-export.png)

*The export panel on a sample Moodle course.*

## Install

1. Extract `MCD.zip`, or find the `extension/` directory in the project.
2. Open `chrome://extensions` in Chrome or `edge://extensions` in Edge. Turn on **Developer mode** and select **Load unpacked**.
3. Choose the folder that directly contains `manifest.json`. In the project, that folder is `extension/`.
4. Open the browser's Extensions menu and pin **MCD — Moodle Course Downloader**.

To update, put the new files in the original installation folder, select **Reload** on the extensions page, then refresh open Moodle tabs. [Chrome installation guide](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked) · [Edge installation guide](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading)

## Export a course

Sign in to Moodle in the browser that has the extension. Open a course or section page and click the toolbar icon when it turns **blue**. Keep the tab open until the browser starts saving the ZIP. The icon is **gray** on other pages.

Extract the ZIP and open `Course index.html` or `课程目录.html`, depending on the export language. The index links to files and activities and lists any items that could not be exported.

| Moodle content | In the ZIP |
| --- | --- |
| Sections and nested sections | Folders in course order |
| File and Folder resources | Original files and subfolders |
| Assignments | An activity link and teacher attachments or embedded files visible on the assignment overview page |
| Quizzes, tests, and other online activities | Links to the original activities when available |

## Browser compatibility

| Desktop browser | Project support |
| --- | --- |
| Chrome, Edge | Supported targets. Follow the installation steps above. |
| Brave, Vivaldi, Opera | Their Chromium extension loaders may work with this package. Compatibility with this project is unverified. [Brave](https://support.brave.app/hc/en-us/articles/360017909112-How-can-I-add-extensions-to-Brave) · [Vivaldi](https://help.vivaldi.com/desktop/appearance-customization/extensions/) · [Opera](https://help.opera.com/en/extensions/testing/) |
| Firefox | Requires a port because Firefox lacks `declarativeContent`, which the extension uses for course detection and toolbar activation. [Firefox API differences](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Chrome_incompatibilities#declarativecontent_api) |
| Safari | Requires Safari Web Extension packaging and a separate API compatibility check. [Safari packaging](https://developer.apple.com/documentation/safariservices/packaging-a-web-extension-for-safari) |

A different browser or profile may require a fresh Moodle login. Managed browser policies can block extension installation or page access. The browser's download settings determine where the completed ZIP is saved and whether you see a save prompt.

## Language and ZIP layout

Right-click the toolbar icon and open **Extension options**. Under **Download language**, pick **Automatic**, **English**, or **简体中文**, then click **Save**. Automatic checks the Moodle page language first, then the browser language, then falls back to English. The selected language controls the panel and course index. The extension name displayed by the browser follows its own locale.

**Compact** puts a folder's sole ZIP directly in its course section when they have the same name. **Keep all Moodle folders** preserves that folder level.

![Extension options with native controls for download language and ZIP folder layout](docs/images/extension-options.png)

## Architecture

```mermaid
flowchart LR
    A["Toolbar click"] --> B["Read course structure"]
    B --> C["Fetch files and record links"]
    C --> D["Build the ZIP and index"]
    D --> E["Hand the ZIP to the browser"]
```

The service worker recognizes course pages by URL and Moodle markup. Clicking the action grants temporary access to the current tab via `activeTab`. Course discovery uses Moodle's course state when available and falls back to the rendered page. File requests use the current session and stay on the same origin. The archive is assembled in the browser and preferences are stored locally.

| Source in `extension/` | Responsibility |
| --- | --- |
| `background.js` | Course detection, toolbar state, and export startup |
| `discover.js` | Course sections, activity order, and activity links |
| `files.js` | File, Folder, and Assignment attachment retrieval |
| `download.js` | Export coordination, progress panel, paths, and index generation |
| `zip.js` | In-browser ZIP writer |
| `options.html`, `options.js`, `locale.js`, `_locales/` | Settings, language selection, and browser translations |

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Browser reports a missing manifest | Select the folder that directly contains `manifest.json`. |
| Icon stays gray | Sign in and open a Moodle course or section page. After an update, reload the extension and refresh the tab. |
| Panel says the ZIP was sent, but you cannot find it | Open the browser's download history and check for a pending save prompt. |
| A file is missing | Check the index for access restrictions, expired login, or the 256 MiB export limit. Open the original activity for external files or material shown only on a submission page. |

## Development

The extension uses plain JavaScript, HTML, and CSS. Load `extension/` directly and run the regression suite from the project root with Node.js.

```sh
node --test "tests/*.test.cjs"
```

## License

The extension and its documentation use the [MIT License](LICENSE). Downloaded course materials retain their own terms.
