# RemiPet

一个常驻菜单栏或系统托盘的桌面伙伴。它从本机客户端接收状态，读、写、等待和完成时会切换不同动作。可以按住、连续点按或快速拖动，在设置里调整弹性手感。

当前版本使用固定蕾米模型。公开仓库提供程序源码和独立验证包构建方法。模型、贴图、动作用数据、Cubism SDK 和 Core 由有权使用这些文件的构建者在本地提供。没有这些输入也能测试和打包。历史 Spine 版见 [原始代码](https://github.com/haibara-brownie/RemiPet/tree/4b8b667)，旧演示图只代表历史版本。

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
|macOS arm64|dist/check/mac/RemiPet-Check-0.3.0-arm64.dmg|dist/full/mac/RemiPet-0.3.0-arm64.dmg|
|Windows x64|dist/check/win/RemiPet-Check-0.3.0-x64-Setup.exe|dist/full/win/RemiPet-0.3.0-x64-Setup.exe|

验证包用无角色的标签检查 Electron 外壳、托盘、渲染页与 IPC，使用临时配置，不连接真实客户端，无法验收角色动画。Actions 中的 **Verify packages** 只允许手动运行，仅构建和启动验证包，不上传产物。每个产物附同名 .sha256。构建命令不发布。macOS 上可以用 `bash scripts/verify-installer.sh` 检查验证镜像、挂载复制、验签和启动。Windows CI 限定 GitHub 托管的临时机器，使用无模型包静默安装、检查注册项与快捷方式、启动、重装并卸载。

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

请先从可信来源独立核对 SHA-256。两个安装包均未获得平台开发者身份签名。不要关闭系统保护、删除隔离属性或忽略损坏、恶意软件、设备管理等警告。

### macOS 13 及以上 · Apple Silicon

在 DMG 所在目录运行 `shasum -a 256 -c RemiPet-0.3.0-arm64.dmg.sha256` 和 `hdiutil verify RemiPet-0.3.0-arm64.dmg`。双击 DMG，把 RemiPet.app 拖到 Applications，再推出镜像，从应用程序打开。无系统目录写权限时可拖到个人的 ~/Applications。应用只用本地临时签名，无公证。仅在已确认来源、完整性且只是系统无法验证开发者时，参考 [Apple 的单应用说明](https://support.apple.com/zh-cn/102445)。

同一版本系列升级前退出旧进程，备份配置并替换同一位置的应用。若从 Spine 迁移，先保留旧应用，核对 Claude 的命令路径。仍指向旧应用时，在没有待审批的情况下从原安装方移除旧注册，退出旧版，再安装新应用并按需从设置重装独立 Hook。也可让两版处于不同目录并保留旧应用供兼容 Hook 使用，避免同时监听。不要先覆盖脚本仍被引用的同名应用。首次使用时可以在预览模式复制 Spine 布局。删除前按下方说明处理 Hook 并退出，再将应用移入废纸篓。

### Windows x64

建议 Windows 11。执行 `Get-FileHash -Algorithm SHA256 .\RemiPet-0.3.0-x64-Setup.exe`，比对可信摘要。运行安装向导，为当前用户选择独立目录，安装后从开始菜单或桌面打开 RemiPet。不要指向已有其他文件的目录。更新前退出应用，再用同一产品的新版安装程序覆盖安装。卸载前关闭接入并卸载本版 Hook，再到“设置 → 应用 → 已安装的应用”选择 RemiPet 卸载。个人设置保留。旧便携包没有安装记录，退出后移走旧程序目录，勿同时运行。

## 开始使用

在菜单栏或托盘点 **设置… → 接入与用量**。新安装默认全部关闭。想先看桌宠，可以只打开某行的「显示」，到「弹性手感」试拖，或到「动作演示」播放。打开「接入」需单独确认，重启恢复。隐藏窗口仍会计量。「停止全部」可关闭并记住所有接入。

|来源|所需的本地输入|限制|
|---|---|---|
|Codex|本地 sessions 日志，支持 CODEX_HOME|只读增量，审批留在客户端|
|Claude Code|本地 Hook、Node.js、可用的回环端口 41560|需启用 Hook，普通聊天不适用。仅可见窗口和支持的请求能显示审批卡|
|agy CLI|本机活动日志，可选 Google Hook|不查询订阅额度|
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

原创代码适用 [MIT + NO CLAUDE (MITNC-1.0)](LICENSE)，请阅读第 2 条对排除方和传递的限制。代码许可不涵盖美术、模型和 SDK。素材按提供者确认的条件仅可免费分发、不得收费，不含可编辑工程的独立授权。另见 [Live2D 和依赖声明](LICENSE-Live2D.md) 与 [历史 Spine 声明](THIRD-PARTY-NOTICES.md)。本仓库不提供私有输入、安装包或签名凭据。
