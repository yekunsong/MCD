# MCD — Moodle Course Downloader

**[Download MCD.zip](https://github.com/yekunsong/MCD/releases/download/install/MCD.zip)** · [Illustrated quick start](docs/quick-start.md) · [简体中文](README.zh-CN.md)

Download Moodle course materials in one click on desktop Chrome or Edge. The ZIP keeps the course's section order and folder structure.

## Install

1. Download and extract `MCD.zip` to a folder you can keep.
2. Open `chrome://extensions` in Chrome or `edge://extensions` in Edge.
3. Turn on **Developer mode**. Click **Load unpacked** and choose the extracted folder that directly contains `manifest.json`.
4. Open the **Extensions** menu beside the address bar and pin **MCD** to the toolbar.

To update, extract a fresh installer, copy its files into the folder you originally loaded, and click **Reload** on the extensions page.

## Download a course

1. Sign in to Moodle in the same browser and open a course homepage or section.
2. Click the **blue MCD icon** once. Keep the tab open until the ZIP appears in your browser's downloads.
3. Extract the course ZIP and open `Course index.html` or `课程目录.html`. The index links to files and activities and lists anything MCD could not download.

![MCD shows the number of archived files and online links after a course download](docs/images/course-export.png)

<details>
<summary>Settings and supported content</summary>

Right-click the MCD icon and choose **Extension options**. Select **Automatic**, **English**, or **简体中文** for the export language, then click **Save**. Automatic follows the Moodle page first, then the browser, with English as the fallback.

**Compact** puts a folder's sole ZIP in the course section when they share a name. Choose **Keep all Moodle folders** to keep that extra folder level.

MCD saves course files, folders, and teacher attachments visible on Assignment overview pages. Quizzes and other online activities are saved as links when available.

![MCD settings for language and ZIP folder layout](docs/images/extension-options.png)

</details>

<details>
<summary>Compatibility and troubleshooting</summary>

- **The manifest is missing.** Pick the folder that directly contains `manifest.json`.
- **The MCD icon is gray.** Sign in and open a Moodle course or section page. After an update, reload the extension and refresh the Moodle tab.
- **A file is missing.** Check the course index for access restrictions, expired login, or the 256 MiB limit. Open the original activity for external files or material shown only on a submission page.

Chrome and Edge are the supported targets. Brave, Vivaldi, and Opera may work through their Chromium extension loaders. Firefox and Safari require separate ports. [Firefox API differences](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Chrome_incompatibilities#declarativecontent_api) · [Safari extension packaging](https://developer.apple.com/documentation/safariservices/packaging-a-web-extension-for-safari)

</details>

<details>
<summary>Architecture and development</summary>

```mermaid
flowchart LR
    A["Toolbar click"] --> B["Read Moodle course structure"]
    B --> C["Fetch files and record links"]
    C --> D["Build the ZIP and index"]
```

MCD reads the current tab after you click the toolbar icon. It uses the current Moodle session for same-origin file requests, builds the ZIP in the browser, and stores preferences locally.

| Source in `extension/` | Role |
| --- | --- |
| `background.js` | Course detection and toolbar action |
| `discover.js`, `files.js` | Read Moodle sections and fetch supported files |
| `download.js`, `zip.js` | Coordinate the export, render progress, and build the ZIP and index |
| `options.html`, `options.js`, `locale.js`, `_locales/` | Settings and translations |

Load `extension/` directly when developing. Run the tests from the project root with Node.js.

```sh
node --test "tests/*.test.cjs"
```

</details>

[MIT License](LICENSE). Downloaded course materials retain their own terms.
