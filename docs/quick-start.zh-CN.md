# 安装 MCD 并下载第一门课程

**[下载 MCD.zip](https://github.com/yekunsong/MCD/releases/download/install/MCD.zip)** · [English](quick-start.md) · [返回项目首页](../README.zh-CN.md)

用桌面版 Edge 或 Chrome。先下载的 `MCD.zip` 是安装包。之后在 Moodle 里下载的是课程资料 ZIP，通常用课程名称命名。

## 1. 下载并解压 MCD

1. 点上方的**下载 MCD.zip**。
2. 在 Windows 右键 `MCD.zip`，选**全部解压缩 / Extract All**。macOS 直接双击 ZIP。
3. 打开解压后的文件夹，确认能看到 `manifest.json`。接下来就选这一层文件夹，安装后继续保留它。

```text
MCD/                 ← 选这个文件夹
├── manifest.json
├── background.js
└── …
```

## 2. 加载已解压的文件夹

1. 在 Edge 地址栏输入 `edge://extensions`，或在 Chrome 输入 `chrome://extensions`。
2. 开启**开发者模式 / Developer mode**。
3. 点击**加载已解压的扩展程序 / Load unpacked**，选择直接包含 `manifest.json` 的文件夹，确认。

![Edge 扩展管理页用红框标出了左下角的开发者模式和上方的 Load unpacked](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading-images/developermode-toggle.png)

*先开启左下角的 **Developer mode**，再点红框标出的 **Load unpacked**。 [Microsoft Edge 官方截图](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading)*

如果弹出 **Pack extension** 窗口并提示私钥，关掉弹窗，回到扩展管理页点 **Load unpacked**。列表出现下面这张 MCD 卡片，就装好了。 [Chrome 安装说明](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)

![Edge 已安装扩展列表中的 MCD 卡片](images/quick-start-installed.png)

## 3. 固定 MCD，再开始下载

1. 点地址栏旁的**扩展菜单**，通常是拼图图标。
2. 找到 **MCD — Moodle 课程下载 / Moodle Course Downloader**。Chrome 可以点 MCD 旁边的图钉，也可以打开它的 **⋯** 菜单，选择**固定到工具栏 / Pin to toolbar**。Edge 点 MCD 那一行的**在工具栏中显示 / Show in toolbar**。
3. 在同一个浏览器中登录 Moodle，打开课程首页或某个章节。看到**蓝色 MCD 图标**后点一下，下载时保持课程标签页打开。

| 点 MCD 那一行的 **⋯** | 选择 **Pin to toolbar** |
| --- | --- |
| ![浏览器扩展菜单显示 MCD — Moodle Course Downloader，右侧的三点按钮已高亮](images/quick-start-mcd-menu.png) | ![MCD 的三点菜单里包含 Pin to toolbar 选项](images/quick-start-mcd-pin.png) |

如果图标是灰色，先确认已登录并打开了课程页。 [Edge 固定说明](https://www.zotero.org/support/kb/no_toolbar_button#edge)

## 4. 找到并打开课程 ZIP

![MCD 结果面板显示 ZIP 已交给浏览器，并列出下载内容](images/course-export.png)

1. 面板显示 **ZIP 已交给浏览器 / ZIP sent to your browser** 后，从浏览器菜单打开**下载 / Downloads**。如果弹出保存窗口，先选保存位置。
2. 找到以课程命名的 ZIP，例如 `Introduction to Computer Graphics.zip`。在 Edge 可以点**打开所在文件夹 / Open containing folder**，找到 ZIP 后再解压。
3. 打开课程文件夹里的 `课程目录.html` 或 `Course index.html`，从目录进入本地课件、在线活动或查看缺项。

![Edge 下载页中的示例课程 ZIP，文件名下方有打开所在文件夹按钮](images/quick-start-downloads.png)
