# Live2D 相关许可声明

本项目(`live2d` 分支)用 Live2D Cubism 渲染桌宠。下面这些东西**不属于本项目的 MIT 许可**,各有各的条款;仓库里不包含它们,由 `npm run setup` 从官方来源下载,打包产物(Release)里会带上。

## Live2D Cubism Core(`vendor/live2dcubismcore.min.js`)

Live2D Inc. 的专有软件,受 **Live2D Proprietary Software License Agreement** 约束:
https://www.live2d.com/eula/live2d-proprietary-software-license-agreement_en.html

发布内嵌 Cubism SDK 的作品时,**个人及年营收 1000 万日元以下的小规模企业免于签订发布许可协议、无需付费**(可扩展应用除外);超过该规模须与 Live2D Inc. 签订 Publication License Agreement。详见:
https://www.live2d.com/en/sdk/license/

## Cubism Web Framework(随 pixi-live2d-display 打包)

Live2D Open Software License Agreement(宽松许可):
https://www.live2d.com/eula/live2d-open-software-license-agreement_en.html

## 示例模型「Mao」(`assets/live2d/mao/`)

来自 Live2D 官方示例数据集,受 **Free Material License Agreement** 与 **Terms of Use for Live2D Cubism Sample Data** 约束:
- https://www.live2d.com/eula/live2d-free-material-license-agreement_en.html
- https://www.live2d.com/eula/live2d-sample-model-terms_en.html

要点:个人 / 小规模企业(年营收 1000 万日元以下)可将示例模型用于发布的作品(含商用);**不得修改角色设计**;不得把模型文件当作素材单独再分发;作品中须附下列声明。中型及以上企业仅限内部或审阅用途。

**规定的版权声明:**

> This content uses sample data owned and copyrighted by Live2D Inc.
> The sample data are utilized in accordance with terms and conditions set by Live2D Inc.

## 换成自己的模型

把你的 Live2D 模型目录(含 `*.model3.json`)放进 `~/.remi-pet/models/<名字>/`,写一份 `pet.json` 动作映射(格式见 `assets/live2d/mao/pet.json`),托盘「模型」里切换即可。模型的权利与许可由你自己负责——**从游戏客户端或官方资源里提取的素材,无论运行时换成什么,都不能分发**。
