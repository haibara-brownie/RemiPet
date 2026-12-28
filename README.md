# RemiPet

[![License: MITNC-1.1](https://img.shields.io/badge/license-MITNC--1.1-blue)](LICENSE)

RemiPet 是常驻菜单栏或系统托盘的桌面伙伴。内置蕾米会随本机编程助手的活动切换阅读、赶稿、思考、等待、完成等 11 种动作。

## 0.3.4 · 一眼认出每只蕾米

下图来自隔离的实际桌宠窗口，使用演示事件与纯色背景。

![五端的名牌和气泡配色](docs/media/clients.png)

从左至右为 Codex、Claude Code、agy CLI、Antigravity 桌面、DeepSeek Harness。每个客户端有自己的气泡颜色。等待、完成、审批和出错都有文字标记。

![五端动作和名牌开关演示](docs/media/activity.gif)

在爪印菜单选择「设置 → 外观与布局 → 显示名牌」。默认开启。可单独关闭某个客户端，或暂时隐藏全部名牌。重新打开总开关时保留原有的单独选择。隐藏名牌仍可拖动角色、右键打开会话菜单。接入与显示独立。

![隐藏名牌后的五色气泡](docs/media/bubbles.png)

<details>
<summary>查看外观与布局设置</summary>

![显示名牌和五项独立开关](docs/media/appearance.png)

</details>

[本版更新与安装说明](RELEASE.md) · [发布核对](docs/RELEASE-CHECKLIST.md)

## 0.3.3 更新

- 修复 Claude Code 接入约 30 秒后误报 Hook 配置变化并断开的问题。启动和定时复查使用同一配置目录。真正停用、缺失或冲突时仍会停止接入，修复配置后可在设置里的 Claude Code 详情中重试。
- Codex 自动跟随时，旧会话的定时等回复提示不再遮住另一会话的新动作。真实审批提示仍优先，手选会话保持锁定。
- 修复 Orca 内 agy 会话与当天旧记录并存时，活跃会话被漏掉的问题。只打开会话不会触发完成。
- 设置 → 接入与用量 → agy CLI 详情中新增「显示回复摘要」，默认关闭。开启后会在桌面显示新完成回复的首句片段，完全在本地处理。共享屏幕或处理敏感内容时建议关闭。此选项也适用于 Orca 内的 agy，不影响独立 Antigravity 桌面。

## 首次使用

首次正常打开应用会显示「设置 → 接入与用量」，只有设置窗口，没有桌宠。五端的「接入」和「显示」默认全部关闭。只想看角色时打开「显示」即可。确认「接入」后才会读取对应的活动记录并启动所需的监听。

- 即使什么都没选就关闭，下一次也会在后台启动。点击 Mac 菜单栏爪印，或右键点击 Windows 通知区域爪印，选择「设置…」可随时找回。
- 已有配置的用户升级后不弹引导，原有接入、显示、位置和手感设置继续生效。主动关闭全部后仍会保持关闭。
- 应用不自行注册开机自启。如需自行配置后台启动，请附加 `--background` 或 `--login`。Windows 通过这些参数区分后台启动与手动打开。macOS 也会检查系统登录启动标记。

## 客户端与名牌

|客户端|名牌|接入说明|
|---|---|---|
|Claude Code|珊瑚橙|沿用本地 Hook 和可见窗口的审批卡|
|Codex|石墨灰|读取本地会话，审批仍在原客户端|
|agy CLI|青绿色|也用于 Orca 内的 Antigravity ACP 会话|
|Antigravity 桌面|紫色|独立桌面应用使用这一行|
|DeepSeek Harness（DSH）|蓝色|识别本地会话记录|

- 在 Mac 上按 Orca 已确认的 ACP 原生会话标识匹配独立日志目录，补齐工具动作和今日 token。相同会话的标准日志与镜像合并，手选锁定仍按来源与会话区分。
- 结合当前轮的 ACP 结果、Stop 或最新空闲摘要判断完成。单个工具步骤结束不会直接触发完工。只有日志而缺乏明确结束证据时，可能仍需等待客户端写入终态。
- 修复桌面端重用步骤编号时漏计不同时间记录的问题。计量基于本机日志，不能用来推算订阅余额。
- 已安装的旧 Google Hook 可继续提供标准路径信号。需要新脚本时可在本机 Hook 管理中明确卸载再安装。仅使用已识别的标准或 Orca 日志无需额外安装 Hook。

## 下载与快速上手

[RemiPet 0.3.4 发行页](https://github.com/haibara-brownie/RemiPet/releases/tag/v0.3.4) 提供含运行模型的安装包。请选择对应系统，并下载同名校验文件。

|系统|安装包|校验文件|
|---|---|---|
|macOS 13+，Apple Silicon|[DMG](https://github.com/haibara-brownie/RemiPet/releases/download/v0.3.4/RemiPet-0.3.4-arm64.dmg)|[SHA-256](https://github.com/haibara-brownie/RemiPet/releases/download/v0.3.4/RemiPet-0.3.4-arm64.dmg.sha256)|
|Windows x64|[Setup.exe](https://github.com/haibara-brownie/RemiPet/releases/download/v0.3.4/RemiPet-0.3.4-x64-Setup.exe)|[SHA-256](https://github.com/haibara-brownie/RemiPet/releases/download/v0.3.4/RemiPet-0.3.4-x64-Setup.exe.sha256)|

Mac 使用本地 ad hoc 签名，未经 Apple 公证。Windows 使用测试自签名，系统默认不信任此证书。含模型的 Windows 安装包已解包验签，尚未在 Windows 实机运行。请先阅读下方的安装与安全说明。

1. 安装并打开应用。新用户会直接进入「接入与用量」。关闭设置后，桌宠仍可从爪印菜单管理。
2. 首次使用时，先打开任意一行的「显示」即可看到桌宠。可以只体验动作与交互，也可以按需开启对应客户端的「接入」。
3. 轻点轻弹，按约 0.3 秒达到常用力度，约 1 秒蓄满，松手后回弹。支持连点和快速拖动。「弹性手感」页可在整个预览框试用。
4. 右键点击角色，或在 Mac 上使用辅助点按或 Control 点击，打开所属桌宠的快捷菜单，可以选择已接入的监听会话、隐藏桌宠或打开设置。

[爪印矢量源](design/Paw.svg) 和 [Windows 双色版本](design/PawWin.svg) 可编辑。对应的托盘 PNG 随源码提供。

当前版本使用固定蕾米模型。公开仓库提供程序源码和独立验证包构建方法。模型、贴图、动作数据、Cubism SDK 和 Core 由有权使用这些文件的构建者在本地提供。没有这些输入也能测试和打包。历史 Spine 版见 [原始代码](https://github.com/haibara-brownie/RemiPet/tree/4b8b667)，旧演示图只代表历史版本。

## 从公开源码验证

使用 Node.js 24 和 npm，先安装锁定的构建依赖。在 **macOS Apple Silicon** 或 **Windows x64** 上选择本机对应命令。

~~~sh
npm ci
npm test
npm run build:mac
~~~

Windows 将最后一行换成 `npm run build:win`。在打包的同一台目标平台执行 `node scripts/smoke.cjs`，会启动已打包的验证窗口，核实页面和预加载脚本就绪后自动退出。直接运行 `npm start` 也可查看验证界面。

|目标|公开验证安装包|本地完整安装包|
|---|---|---|
|macOS arm64|dist/check/mac/RemiPet-Check-0.3.4-arm64.dmg|dist/full/mac/RemiPet-0.3.4-arm64.dmg|
|Windows x64|dist/check/win/RemiPet-Check-0.3.4-x64-Setup.exe|dist/full/win/RemiPet-0.3.4-x64-Setup.exe|

验证包用无角色的标签检查 Electron 外壳、托盘、渲染页与 IPC，使用临时配置，不连接真实客户端，无法验收角色动画。Actions 中的 **Verify packages** 只允许手动运行，只用无模型包验证安装、首次显示与再次静默启动，不上传产物。每个产物附同名 .sha256。构建命令不发布。macOS 上可以用 `bash scripts/verify-installer.sh` 检查验证镜像、挂载复制、验签和启动。Windows CI 限定 GitHub 托管的临时机器，使用无模型包静默安装、检查注册项与快捷方式、启动、重装并卸载。

可选便携 ZIP 使用 `npm run zip:mac` 或 `npm run zip:win`，支持与安装包相同的外部输入参数。便携程序仍使用本机配置目录。

## 本地完整构建

准备一个位于仓库**之外**的可信目录。不要把它放进工作树或 CI。目录下应有以下文件。

~~~text
integrity.json
assets/live2d/Remi/
  pet.json  model.model3.json  model.cdi3.json  model.moc3
  textures/0.png ... （从零连续编号）
  motions/{Idle,Think,Read,Write,Wait,Done,Error,Sleep,Happy,Shy,Sad,Blink,Breathe,Combined}.motion3.json
vendor/{live2dcubismcore.min.js,pixi.min.js,cubism4.min.js}
notices/{earcut,eventemitter3,object-assign,pixi-live2d-display,pixi.js,promise-polyfill,punycode,querystring,url}.txt
~~~

使用匹配的 Core for Web、PixiJS 6 和 pixi-live2d-display Cubism 4 浏览器构建。integrity.json 是相对路径到小写 SHA-256 的 JSON 对象，使用 / 分隔，必须覆盖上述 assets 和 vendor 文件。先从可信来源核对摘要。此清单不能替代来源验证。构建器检查引用、哈希、文件格式、动作和 remi-sitting-1 驱动，只带入指定文件，详见 [输入校验](scripts/assets.cjs)。其他角色和通用模型无法直接使用此驱动。运行时只加载随包校验过的内置资源，不扫描或导入外部模型。

~~~sh
# macOS
npm run build:mac -- --input "/path/to/private-input"
# Windows PowerShell
npm run build:win -- --input "D:\private-input"
~~~

## 安装、升级与移除

请先从可信来源独立核对 SHA-256。校验文件只能帮助确认文件一致性，不能证明发布者身份。不要关闭系统保护、删除隔离属性或忽略损坏、恶意软件、设备管理等警告。

### macOS 13 及以上 · Apple Silicon

在 DMG 所在目录运行 `shasum -a 256 -c RemiPet-0.3.4-arm64.dmg.sha256` 和 `hdiutil verify RemiPet-0.3.4-arm64.dmg`。双击 DMG，把 RemiPet.app 拖到 Applications，再推出镜像，从应用程序打开。无系统目录写权限时可拖到个人的 ~/Applications。应用只用本地临时签名，无公证。仅在已确认来源、完整性且只是系统无法验证开发者时，参考 [Apple 的单应用说明](https://support.apple.com/zh-cn/102445)。

同一版本系列升级前退出旧进程，备份配置并替换同一位置的应用。若从 Spine 迁移，先保留旧应用，核对 Claude 的命令路径。仍指向旧应用时，在没有待审批的情况下从原安装方移除旧注册，退出旧版，再安装新应用并按需从设置重装独立 Hook。也可让两版处于不同目录并保留旧应用供兼容 Hook 使用，避免同时监听。不要先覆盖脚本仍被引用的同名应用。首次使用时可以在预览模式复制 Spine 布局。删除前按下方说明处理 Hook 并退出，再将应用移入废纸篓。

### Windows x64

建议 Windows 11。执行 `Get-FileHash -Algorithm SHA256 .\RemiPet-0.3.4-x64-Setup.exe`，比对可信摘要。发行包的主程序、卸载程序和安装器使用同一份 Authenticode 测试自签名，无可信时间戳。系统仍可能提示未知发布者或显示 [SmartScreen 警告](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)。本地源码构建默认不使用发行者签名。运行安装向导，为当前用户选择独立目录，安装后从开始菜单或桌面打开 RemiPet。不要指向已有其他文件的目录。更新前退出应用，再用同一产品的新版安装程序覆盖安装。卸载前关闭接入并卸载本版 Hook，再到“设置 → 应用 → 已安装的应用”选择 RemiPet 卸载。个人设置保留。旧便携包没有安装记录，退出后移走旧程序目录，勿同时运行。

## 开始使用

在菜单栏或托盘点 **设置… → 接入与用量**。新安装默认全部关闭。想先看桌宠，可以只打开某行的「显示」，到「弹性手感」试拖，或到「动作演示」播放。打开「接入」需单独确认，重启恢复。隐藏窗口仍会计量。「停止全部」可关闭并记住所有接入。

|来源|所需的本地输入|限制|
|---|---|---|
|Codex|本地 sessions 日志，支持 CODEX_HOME|只读增量，审批留在客户端|
|Claude Code|本地 Hook、Node.js、可用的回环端口 41560|需启用 Hook，普通聊天不适用。仅可见窗口和支持的请求能显示审批卡|
|agy CLI|标准日志、Orca ACP 元数据及对应作用域日志，可选 Google Hook|纯 CLI 无可靠标签时请手动回原端|
|Antigravity 桌面|本机桌面日志，与 agy 共用可选 Hook|重复计量按相同记录去重|
|DeepSeek Harness|本地会话日志，压缩文件另需 zstd|仅支持可识别的记录格式|

托盘「监听会话」列出最近 60 分钟有活动的会话，可能已关闭。按真实会话 ID 选择或切回自动跟随，手选只限制动作和提示，用量仍按来源统计。没有可靠数据时不显示虚构数值。菜单可能出现本地聊天标题，桌面可能显示回复摘要，请注意投屏隐私。

macOS 的 Orca、终端和桌面定位依赖客户端版本、安装位置与系统授权，无法唯一匹配时请回原客户端。Windows 支持构建，客户端路径和日志格式有差异。Windows 未启用 macOS 专有的「去回复」和终端自动化，依赖系统 sqlite3 的标题查询可能降级。请在目标机分别验证客户端与 Hook，验证包通过只证明其覆盖的界面路径。

## Hook 管理与卸载

在「本机 Hook 管理」查看 Claude Code 和 Google 的注册、脚本与归属。安装状态、接入开关、是否收到事件彼此独立。仅在需要时点「安装…」并确认，按客户端要求重开会话。兼容旧版可直接复用，须通过原安装方卸载。遇到冲突、禁用、脚本缺失或配置格式问题，先核对配置和权限。请勿同时运行两个 Claude 监听器，端口冲突时只会停用这一项。

- 命令 Hook 需要独立的 Node.js，macOS 建议安装在 Homebrew 或 /usr/local/bin，Windows 使用标准 Node.js 安装目录。zstd 在 macOS 使用标准安装目录，Windows 使用 PATH。
- 配置位置为用户主目录下的 .claude/settings.json 和 .gemini/config/hooks.json。仅管理本版写入且未改动的条目。源码用户可运行 `npm run hook-status`，明确需要时运行 `npm run install-hook` 或 `npm run uninstall-hook` 管理 Claude 适配器。
- 更新前停止接入并退出，备份同版应用和设置。卸载前关闭接入，在设置中移除本版管理的 Hook，再退出并删除应用。个人配置默认保留。原 Spine 版的配置、脚本与卸载入口独立。不要删除客户端会话目录。

## 许可

本项目的原创代码采用 [MIT + No Capture License（MITNC-1.1）](LICENSE)，源码可见。我们希望 AI 企业服务公众，支持开放研究，让更多人受益于技术进步。

许可第 2 条针对利用公开的第三方作品训练模型、又对合法研究或前沿模型访问施加不对等限制的行为。非排除方遵守许可条款即可商用。

代码许可不涵盖角色、美术、模型和 SDK。素材按提供者确认的条件仅可免费分发、不得收费，不含可编辑工程的独立授权。另见 [Live2D 和依赖声明](LICENSE-Live2D.md) 与 [历史 Spine 声明](THIRD-PARTY-NOTICES.md)。

LICENSE 附录中不提供安装包的说明仅针对历史 Spine 版本。0.3.4 仍适用[发布时的许可](https://github.com/haibara-brownie/RemiPet/blob/v0.3.4/LICENSE)，只提供内置 Live2D 角色的成品与校验文件，不含 Spine Runtime。Git 源码不包含私有模型、SDK 运行库、安装包或签名凭据。
