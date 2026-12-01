# Moodle Course Downloader

[简体中文](README.zh-CN.md)

A Chrome and Edge extension that exports Moodle course files in one click. The ZIP follows the course's existing sections, activity order, and folder hierarchy. It includes a local HTML index for browsing files and opening activity links.

## Install and update

1. If you have the project folder, locate `extension/`. If you have `Moodle-Course-Downloader.zip`, extract it first.
2. Open `chrome://extensions` in Chrome or `edge://extensions` in Edge. Enable **Developer mode**, then choose **Load unpacked**.
3. Select the folder that directly contains `manifest.json`. For the project folder, select `extension/`.
4. Open the browser's Extensions menu and pin **Moodle Course Downloader** to the toolbar.

To update, replace the files in the folder you loaded. Click **Reload** on the extensions page and refresh any open Moodle course tabs. [Chrome installation guide](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked) · [Edge installation guide](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading)

## Export a course

Sign in to Moodle and open a course or section page. When the toolbar icon turns blue, click it once. Leave the tab open until the browser starts saving the ZIP. Extract it and open `Course index.html` to see the files, activity links, and any items that could not be exported.

- The export includes course files, Moodle folders, and teacher attachments and embedded files visible on Assignment overview pages.
- Activities such as quizzes stay as links to Moodle. Open the original Assignment page for external links or files shown only on the submission screen.
- Each export can include up to 256 MiB of file data. The index records failed downloads and restricted activities.

## Languages and settings

Right-click the toolbar icon and open **Extension options**. Choose **Automatic**, **English**, or **简体中文**, then click **Save**. Automatic uses the Moodle page language when supported, then the browser language, then English. The name and initial tooltip shown by the browser follow the browser's language. Course titles and file names keep their original text, with unsafe filename characters replaced where necessary.

**Compact** layout puts a folder's sole ZIP directly under its course section when the two share a name. **Keep all Moodle folders** preserves that additional folder level.

## Privacy

The extension uses your current Moodle session and accesses the course when you click the toolbar button. Files are fetched from the Moodle site and archived in the browser. Preferences are stored locally.

## Development

The files in `extension/` can be loaded directly. Run the regression tests with Node.js from the project directory.

```sh
node --test "tests/*.test.cjs"
```
