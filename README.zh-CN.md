# MCD — Moodle 课程下载

**[下载 MCD.zip](https://github.com/yekunsong/MCD/releases/download/install/MCD.zip)** · [图文入门](docs/quick-start.zh-CN.md) · [English](README.md)

在桌面版 Chrome 或 Edge 中一键下载 Moodle 课程资料。ZIP 保留课程原有的章节顺序和文件夹结构。

## 安装

1. 下载 `MCD.zip`，解压到一个可以长期保留的位置。
2. 在 Chrome 打开 `chrome://extensions`，或在 Edge 打开 `edge://extensions`。
3. 开启**开发者模式 / Developer mode**，点**加载已解压的扩展程序 / Load unpacked**，选择解压后直接包含 `manifest.json` 的文件夹。
4. 打开地址栏旁的**扩展菜单**，把 **MCD** 固定到工具栏。

更新时，重新下载并解压安装包，把解压出的文件覆盖到原先加载的文件夹，再到扩展管理页点**重新加载 / Reload**。

## 下载课程

1. 在同一个浏览器中登录 Moodle，打开课程首页或章节页。
2. 点一下工具栏上变为**蓝色的 MCD 图标**。保留页面，直到课程 ZIP 出现在浏览器的下载记录里。
3. 解压课程 ZIP，打开 `课程目录.html` 或 `Course index.html`，查看文件、活动链接和下载缺项。

![MCD 导出结果面板，显示已归档文件和在线活动链接的数量](docs/images/course-export.png)

<details>
<summary>设置与导出范围</summary>

右键 MCD 图标，选**扩展选项 / Extension options**。下载语言可选**自动识别**、**简体中文**或 **English**，修改后点击**保存**。自动模式先跟随 Moodle 页面，再跟随浏览器，最后默认用英文。

**紧凑布局**会把文件夹中唯一的同名 ZIP 直接放到所属章节下。需要保留这一层时，选**保留所有 Moodle 文件夹**。

MCD 会保存课件、文件夹和教师在作业查看页发布的附件。有可用入口时，测验等在线活动以链接保存。

![MCD 设置页，包含语言和 ZIP 目录布局选项](docs/images/extension-options.png)

</details>

<details>
<summary>浏览器兼容性与常见问题</summary>

- **提示找不到清单。** 选择直接包含 `manifest.json` 的文件夹。
- **MCD 图标是灰色的。** 登录 Moodle，打开课程首页或章节页。更新后重新加载扩展，再刷新 Moodle 页面。
- **缺少某个文件。** 查课程目录中的访问限制、登录失效或 256 MiB 容量提示。第三方链接和仅在提交页显示的资料可从原活动查看。

项目支持 Chrome 和 Edge。Brave、Vivaldi、Opera 可以尝试加载 Chromium 扩展。Firefox 和 Safari 需要单独适配。 [Firefox API 差异](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Chrome_incompatibilities#declarativecontent_api) · [Safari 扩展打包说明](https://developer.apple.com/documentation/safariservices/packaging-a-web-extension-for-safari)

</details>

<details>
<summary>工作原理与开发</summary>

```mermaid
flowchart LR
    A["点击工具栏图标"] --> B["读取 Moodle 课程结构"]
    B --> C["下载文件并收集链接"]
    C --> D["生成 ZIP 和课程目录"]
```

用户点击工具栏图标后，MCD 临时访问当前标签页。文件使用当前登录会话从同一 Moodle 站点读取，ZIP 在浏览器内生成，设置保存在本机。

| `extension/` 中的文件 | 职责 |
| --- | --- |
| `background.js` | 识别课程页和控制工具栏按钮 |
| `discover.js`、`files.js` | 读取章节、下载受支持的文件 |
| `download.js`、`zip.js` | 调度导出、显示进度、生成 ZIP 和课程目录 |
| `options.html`、`options.js`、`locale.js`、`_locales/` | 设置与翻译 |

开发时可直接加载 `extension/`。在项目根目录用 Node.js 运行测试。

```sh
node --test "tests/*.test.cjs"
```

</details>

[MIT 许可证](LICENSE)。下载的课程资料沿用各自的授权条款。
