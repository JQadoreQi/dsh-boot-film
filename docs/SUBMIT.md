# 提交到 DSH 插件市场（dsh.market）

两种方式任选其一，推荐第 1 种（自动收录，次日 06:00 生效）：

## 方式 1：给 GitHub 仓库打 topic（自动收录）

1. 在 GitHub 新建仓库 `dsh-boot-film`（public）。
2. 把本目录全部文件推到仓库根目录。
3. 仓库 Settings → Topics 添加：`dsh-plugin`（可再加 `dsh`、`deepseek-harness`）。
4. 次日 06:00 自动收录管道会扫到并入库。

## 方式 2：提交收集 issue

打开 https://github.com/2BingLing/dsh-market/issues/new?template=submit_plugin.md ，填：

- **GitHub 仓库地址**：https://github.com/OWNER/dsh-boot-film
- **插件类型**：cordis-plugin
- **一句话简介**：DeepSeek Harness 开机动画 —— 透明开场点击开播，26 个可自定义音效槽位 + 内嵌控制台 + 可配置用户名
- **是否已打 dsh-plugin 相关 topic**：是
- **补充说明**：装好后 DSH 右下角有「🎛 开机动画」按钮，可拖入音效并实时预览；17s 处 CONFIRM 下方显示用户名（留空居中）。
