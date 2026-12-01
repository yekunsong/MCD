# Install MCD and download your first course

**[Download MCD.zip](https://github.com/yekunsong/MCD/releases/download/install/MCD.zip)** · [简体中文](quick-start.zh-CN.md) · [Project home](../README.md)

Use desktop Edge or Chrome. `MCD.zip` installs the extension. The ZIP you get later contains the course materials and normally uses the course name.

## 1. Download and extract MCD

1. Click **Download MCD.zip** above.
2. In Windows, right-click `MCD.zip` and choose **Extract All**. On macOS, double-click it.
3. Open the extracted folder and look for `manifest.json`. This is the folder Edge or Chrome will ask you to select. Keep it in place after installation.

```text
MCD/                 ← select this folder
├── manifest.json
├── background.js
└── …
```

## 2. Load the extracted folder

1. Enter `edge://extensions` in Edge or `chrome://extensions` in Chrome.
2. Turn on **Developer mode**.
3. Click **Load unpacked**. Select the folder that directly contains `manifest.json` and confirm.

![Edge extensions page with Developer mode and Load unpacked outlined in red](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading-images/developermode-toggle.png)

*Switch on **Developer mode** at the lower left, then click the highlighted **Load unpacked** button. [Microsoft Edge screenshot](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading)*

If a **Pack extension** dialog asks for a private key, close it and click **Load unpacked**. Installation is complete when this MCD card appears. [Chrome installation guide](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)

![The installed MCD card in Edge](images/quick-start-installed.png)

## 3. Pin MCD and start a download

1. Open the **Extensions** menu beside the address bar. It usually has a puzzle-piece icon.
2. Find **MCD — Moodle Course Downloader**. In Chrome, click the pin beside MCD, or open its **⋯** menu and choose **Pin to toolbar**. In Edge, choose **Show in toolbar** on the MCD row.
3. In the same browser, sign in to Moodle and open a course homepage or a course section. Click the **blue MCD icon** once. Keep the course tab open while MCD works.

| Open **⋯** on the MCD row | Choose **Pin to toolbar** |
| --- | --- |
| ![MCD — Moodle Course Downloader in the Extensions menu, with its three-dot button highlighted](images/quick-start-mcd-menu.png) | ![The MCD menu with the Pin to toolbar option](images/quick-start-mcd-pin.png) |

If the icon is gray, check that you are on a course page and signed in. [Where to find Show in toolbar in Edge](https://www.zotero.org/support/kb/no_toolbar_button#edge)

## 4. Open the course ZIP

![MCD's export panel says ZIP sent to your browser and lists what was collected](images/course-export.png)

1. When the panel says **ZIP sent to your browser**, open **Downloads** from the browser menu. If prompted, choose where to save the file.
2. Find the ZIP named after your course, such as `Introduction to Computer Graphics.zip`. In Edge, click **Open containing folder** to find the ZIP, then extract it.
3. Open `Course index.html` or `课程目录.html` in the extracted course folder. The index has links to local files, activities, and any items that could not be downloaded.

![An example course ZIP in the Edge downloads page with Open containing folder below its name](images/quick-start-downloads.png)
