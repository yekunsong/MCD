# Moodle 课程下载

[English](README.md)

在 Chrome 或 Edge 中一键把 Moodle 课程导出为 ZIP，保留课程原有的章节、活动顺序和文件夹层级。ZIP 内附课程目录，可以离线打开文件，也可以跳回 Moodle 活动页。

## 安装与更新

1. 如果拿到的是项目文件夹，找到其中的 `extension/`。如果拿到的是 `Moodle-Course-Downloader.zip`，先解压。
2. 在 Chrome 打开 `chrome://extensions`，或在 Edge 打开 `edge://extensions`。开启**开发者模式**，选择**加载已解压的扩展程序**。
3. 选择直接包含 `manifest.json` 的文件夹。使用项目文件夹时，选择其中的 `extension/`。
4. 打开浏览器工具栏的扩展菜单，把 **Moodle 课程下载**固定到工具栏。

更新时，将新文件放入之前加载的目录，在扩展管理页点击**重新加载**，然后刷新已打开的 Moodle 课程页。 [Chrome 安装说明](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked) · [Edge 安装说明](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading)

## 导出课程

登录 Moodle，打开课程首页或章节页。工具栏图标变蓝后点一下，保留标签页直到浏览器开始保存 ZIP。解压后打开 `课程目录.html`，即可查看文件、活动链接和未能导出的项目。

- 支持课程文件、Moodle 文件夹，以及教师在 Assignment 查看页发布的附件和嵌入文件。
- 测验等在线活动以 Moodle 链接保留。第三方网盘链接和仅在提交页面显示的资料可从原作业入口查看。
- 每次可导出最多 256 MiB 的文件数据。课程目录会记录下载失败和受限活动。

## 语言和设置

右键工具栏图标，打开**扩展选项**。可选择**自动识别**、**简体中文**或 **English**，再点击**保存**。自动模式先看 Moodle 页面语言，再看浏览器语言，两者都未匹配时使用英文。浏览器显示的扩展名和初始提示跟随浏览器语言。课程标题和文件名沿用原文，文件名中的不安全字符会被替换。

**紧凑布局**会把文件夹中唯一的同名 ZIP 直接放到所属章节下。**保留所有 Moodle 文件夹**会保留这一层目录。

## 隐私

点击扩展图标后，扩展使用当前 Moodle 登录会话读取课程。文件从 Moodle 站点下载并在浏览器中归档，设置保存在本机。

## 开发

`extension/` 可直接加载。在项目目录用 Node.js 运行回归测试。

```sh
node --test "tests/*.test.cjs"
```
