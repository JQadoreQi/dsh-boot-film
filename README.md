# dsh开机动画 (dsh-boot-film)

![控制台](docs/console.jpg)

| 用户名留空（CONFIRM 居中） | 填了用户名 |
|---|---|
| ![empty](docs/confirm-empty.jpg) | ![filled](docs/confirm-filled.jpg) |

DeepSeek Harness 开机动画插件。装进 DSH 后：打开 DSH 冷启动时，屏幕上出现发光的 DeepSeek 鲸鱼（透明背景，能看到桌面）→ 点击开播 → 播放完整动画（代码隧道 → 加载界面 → 角色 → 主标题 → 白闪 → 线框到人物）→ 末尾淡出，会话窗口直接接手。

## 功能

- **冷启动才播**（与 dsh-boot-film 相同的 bootId 判定）
- **26 个可自定义音效槽位**（00–25，对应每个画面动作与时间点），拖入 wav / mp3 / ogg / m4a / aac / flac 即生效
- **用户名**：17 秒附近 CONFIRM 下方；留空只显示居中的 CONFIRM，填写显示 CONFIRM · 用户名
- **控制台**：右下角「🎛 开机动画」按钮 → 打开内嵌控制台：上方槽位（拖拽/选择/试听/静音/音量），下方实时预览播放器（播放/重播/拖动时间轴）
- 音效文件存在 DSH 的 IndexedDB 中，换窗口/重启后仍保留

## 安装

`ash
# 从 GitHub 安装
dsh plugin --profile desktop add github:JQadoreQi/dsh-boot-film

# 从 npm 安装（npm publish 之后可用）
dsh plugin --profile desktop add dsh-boot-film
`

也可以在 DSH 插件市场搜索 dsh-boot-film 安装。

- 直接在 DSH 插件市场搜索「dsh开机动画」安装
- 或手动：把整个 dsh-boot-film 文件夹放到 DSH 的插件目录（或 ~/.dsh/profiles/desktop/node_modules/），重启 DSH

## 控制台入口

装好后 DSH 右下角会出现「🎛 开机动画」按钮，点开即可配音效和用户名。

## 文件

- lib/client.js — 浏览器半：动画挂载、冷启动判定、控制台 UI 与 IndexedDB 音效存储
- lib/index.js — Node 半：bootId 路由
- sfx/sfx.json — 26 个槽位定义（编号/名称/时间点/说明）
- assets/icon.png — 插件图标
- cordis.patch.yml — DSH 插件清单
