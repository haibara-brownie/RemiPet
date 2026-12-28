# RemiPet 0.3.4

## 看气泡就能认出是哪只蕾米

名牌、气泡边框、底色和尾巴使用同一套配色。从左至右依次为石墨灰 Codex、珊瑚橙 Claude Code、青绿 agy CLI（含 Orca agy）、紫色 Antigravity 桌面和蓝色 DeepSeek Harness。

![五个客户端在浅色桌面上的名牌和气泡](docs/media/clients.png)

## 只看角色和气泡

打开爪印菜单 → 设置 → 外观与布局，关闭「显示名牌」。也可以单独隐藏某个客户端的名牌。总开关会保留逐项选择。名牌默认显示，接入、会话和桌宠显隐都由原来的开关控制。

![隐藏名牌后的深色桌面，等待和完成状态仍有文字标识](docs/media/bubbles.png)

![显示名牌和五个客户端的独立开关](docs/media/appearance.png)

从阅读到赶稿再到完成，气泡底色跟随客户端，状态用文字和小标记提示。隐藏名牌后，仍可拖动角色或右键打开会话菜单。

![五只桌宠的工作动作及名牌切换](docs/media/activity.gif)

## 安装与更新

请核对同名 .sha256 文件及可信来源提供的摘要。已有用户请先处理待审请求并退出旧版。首次打开默认不接入客户端，也不显示桌宠。

- Apple Silicon Mac，macOS 13 及以上。打开 DMG，将应用拖入应用程序目录。更新时沿用原位置。
- Windows x64。运行 Setup.exe，按向导完成安装或更新。

下载校验文件后，在安装包所在目录执行对应命令，并与发行页的 SHA-256 比对。

- Mac · `shasum -a 256 -c RemiPet-0.3.4-arm64.dmg.sha256`
- Windows PowerShell · `Get-FileHash -Algorithm SHA256 .\RemiPet-0.3.4-x64-Setup.exe`

Mac 使用临时签名，未经 Apple 公证。Windows 使用测试自签名，其他电脑不会默认信任。Windows 原生安装测试使用无模型包，含模型包检查结构与签名。

请保留系统安全保护，来源不明、校验不符或出现恶意软件警告时停止。项目代码适用 MITNC-1.0。角色素材仅可免费分发，不得收费。模型、SDK 与第三方组件的权利独立。

截图和动图来自隔离窗口中的真实渲染，使用演示事件与纯色背景。
