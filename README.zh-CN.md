# MCD — Moodle 课程下载

**一键导出 Moodle 课程，按原有布局整理为 ZIP。**

[English](README.md) · [安装](#安装) · [浏览器兼容性](#浏览器兼容性) · [工作原理与架构](#工作原理与架构)

![示例计算机图形学课程和右下角的导出结果面板](docs/images/course-export.png)

*示例 Moodle 课程中的导出结果面板。*

## 安装

1. 解压 `MCD.zip`，或找到项目里的 `extension/` 文件夹。
2. 在 Chrome 打开 `chrome://extensions`，或在 Edge 打开 `edge://extensions`。开启**开发者模式**，选择**加载已解压的扩展程序**。
3. 选择直接包含 `manifest.json` 的文件夹。使用项目源码时，选择 `extension/`。
4. 打开浏览器的扩展菜单，把 **MCD — Moodle 课程下载**固定到工具栏。

更新时，把新文件放进原来的安装目录，在扩展管理页点**重新加载**，再刷新已打开的 Moodle 页面。 [Chrome 安装说明](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked) · [Edge 安装说明](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading)

## 导出课程

在安装了扩展的浏览器中登录 Moodle，打开课程首页或章节页。图标变成**蓝色**后点一下，保留标签页直到浏览器开始保存 ZIP。其他页面上的图标为**灰色**。

解压后打开 `课程目录.html` 或 `Course index.html`，具体文件名取决于导出语言。目录可直接打开本地文件，也记录在线活动入口和下载缺项。

| Moodle 内容 | ZIP 里有什么 |
| --- | --- |
| 章节与嵌套章节 | 按课程顺序排列的文件夹 |
| 文件和文件夹资源 | 原始文件与子目录 |
| 作业（Assignment） | 作业入口，以及教师在作业查看页发布的 Moodle 附件和嵌入文件 |
| 测验、测试等在线活动 | 有可用入口时，保留原活动链接 |

## 浏览器兼容性

| 桌面浏览器 | 支持情况 |
| --- | --- |
| Chrome、Edge | 项目支持目标，按上面的步骤安装。 |
| Brave、Vivaldi、Opera | 可尝试通过 Chromium 扩展机制加载，本项目尚未逐项验证。 [Brave](https://support.brave.app/hc/en-us/articles/360017909112-How-can-I-add-extensions-to-Brave) · [Vivaldi](https://help.vivaldi.com/desktop/appearance-customization/extensions/) · [Opera](https://help.opera.com/en/extensions/testing/) |
| Firefox | 需要移植。Firefox 缺少用于识别课程页和启用按钮的 `declarativeContent`。 [Firefox API 差异](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Chrome_incompatibilities#declarativecontent_api) |
| Safari | 需要转换为 Safari Web Extension，并检查所用 API 的兼容性。 [Safari 打包说明](https://developer.apple.com/documentation/safariservices/packaging-a-web-extension-for-safari) |

换浏览器或浏览器配置时，可能需要重新登录 Moodle。受组织管理的浏览器可能限制扩展安装或页面访问。浏览器的下载设置也会影响 ZIP 保存的位置和是否弹出保存对话框。

## 语言与 ZIP 布局

右键工具栏图标，打开**扩展选项 / Extension options**。语言可选**自动识别**、**简体中文**或 **English**，修改后点**保存**。自动模式优先跟随 Moodle 页面，其次跟随浏览器，最后默认用英文。所选语言用于下载面板和课程目录。浏览器里的扩展名称另行跟随浏览器语言。

**紧凑布局**把文件夹中唯一的同名 ZIP 直接放到所属章节下。**保留所有 Moodle 文件夹**会保留这一层目录。

![扩展设置页的语言和 ZIP 布局选项](docs/images/extension-options.png)

## 工作原理与架构

```mermaid
flowchart LR
    A["点击工具栏图标"] --> B["读取课程结构"]
    B --> C["下载文件并收集在线入口"]
    C --> D["生成 ZIP 与课程目录"]
    D --> E["交给浏览器保存"]
```

后台脚本通过课程 URL 和 Moodle 页面结构判断是否启用图标。用户点击后，扩展通过 `activeTab` 临时访问当前标签页。优先读取 Moodle 的课程状态，取不到时从渲染出的课程页面读取结构。文件使用当前会话从同一 Moodle 站点下载，ZIP 在浏览器本地生成，设置保存在本机。

| `extension/` 中的文件 | 职责 |
| --- | --- |
| `background.js` | 识别课程页、更新工具栏状态并启动导出 |
| `discover.js` | 读取课程结构、章节顺序和活动入口 |
| `files.js` | 下载原生文件、文件夹内容和作业附件 |
| `download.js` | 调度导出、显示进度、安排归档路径和生成课程目录 |
| `zip.js` | 在浏览器内写入 ZIP |
| `options.html`、`options.js`、`locale.js`、`_locales/` | 设置页面、语言选择和浏览器界面翻译 |

## 常见问题

| 现象 | 排查方式 |
| --- | --- |
| 提示找不到清单 | 选择直接包含 `manifest.json` 的目录。 |
| 图标一直是灰色 | 登录 Moodle 并打开课程首页或章节页。更新后重新加载扩展，再刷新页面。 |
| 面板显示已发送 ZIP，但找不到文件 | 检查浏览器下载记录和等待确认的保存对话框。 |
| 缺少某个文件 | 查课程目录中的访问限制、登录失效或 256 MiB 容量提示。外部链接或提交页专有资料可从原活动入口查看。 |

## 开发

扩展使用原生 JavaScript、HTML 和 CSS，可直接加载 `extension/`。在项目目录用 Node.js 运行回归测试。

```sh
node --test "tests/*.test.cjs"
```

## 许可证

扩展源码和文档采用 [MIT 许可证](LICENSE)。下载的课程材料沿用各自的授权条款。
