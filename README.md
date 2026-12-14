<div align="center">
  <img src="docs/images/logo.svg" width="88" alt="拾题图标" />
  <h1>拾题 · Shiti</h1>
  <p>导入自己的题库，在手机上练习、背题、模拟考试。</p>
  <p>离线运行 · 本地保存 · 无需账号</p>
  <p>
    <a href="https://github.com/zhlio/shiti/tree/v1.4.7"><img src="https://img.shields.io/badge/version-1.4.7-6973e9" alt="版本 1.4.7" /></a>
    <img src="https://img.shields.io/badge/Android-8.0%2B-3caa79" alt="Android 8.0 及以上" />
    <img src="https://img.shields.io/badge/data-local_only-6473f6" alt="数据仅保存在本机" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-65728c" alt="Apache 2.0 许可证" /></a>
  </p>
  <p>
    <a href="https://github.com/zhlio/shiti/releases/latest">下载 APK</a> ·
    <a href="#核心功能">核心功能</a> ·
    <a href="#界面预览">界面预览</a> ·
    <a href="#安装与使用">安装与使用</a> ·
    <a href="#题库导入">题库导入</a> ·
    <a href="#续答与本地备份">续答与备份</a> ·
    <a href="#项目结构与文件职责">项目结构</a> ·
    <a href="docs/CHANGELOG.md">更新记录</a> ·
    <a href="https://github.com/zhlio/shiti/issues">问题反馈</a>
  </p>
</div>

拾题是一款用于个人复习的离线 Android 刷题 App。支持导入 DOCX 和带文字层的 PDF，将试题整理为单选题、多选题和判断题，并提供练习、解析、错题复习与考试评分。

题库解析、答题和记录保存均在手机本地完成，不需要服务器或账号。当前版本 **1.4.7**，内置 **75 道示例题：45 道单选、15 道多选、15 道判断**，安装后即可体验。

## 核心功能

| 模块 | 已实现功能 |
| --- | --- |
| 断点续答 | 保存未提交答案、题序、乱序选项和已用时；重开应用后从总览继续本轮 |
| 本地备份 | 导出 JSON 文件；恢复前预览题量，默认保留重复题库，可选择替换 |
| 大题库 | 按题型分页显示答题卡，结果题号分页，支持输入题号跳转 |
| 题库管理 | DOCX / PDF 导入、切换题库、长按重命名、删除确认；保留各题库独立的学习记录 |
| 顺序练习 | 按题库顺序作答，即时判题与解析；支持跳题、再次作答和中途继续 |
| 随机练习 | 分别设置单选、多选、判断题数量，按题型分组随机抽取 |
| 背题模式 | 直接查看答案与解析，支持切题、返回总览与继续本轮 |
| 模拟考试 | 分题型设置数量和每题分值，交卷后展示得分、对错、未答情况与逐题回顾 |
| 选项乱序 | 随机练习与模拟考试可打乱单选、多选的选项；判断题固定为“正确、错误” |
| 分组答题卡 | 单选 → 多选 → 判断，各组从 1 编号；当前进度按当前题型显示，点击题号即可跳转 |
| 错题与收藏 | 永久错题库、连续答对 3 次移出的错题重练、题目收藏 |
| 外观与布局 | 日间、夜间、跟随系统；适配手机窄屏、手机横屏及平板侧栏 |
| 手机交互 | 左右滑动切题、默认收起答题卡、应用内确认框、系统返回键与返回手势适配 |

### 错题库与错题重练

|  | 永久错题库 | 错题重练 |
| --- | --- | --- |
| 收录方式 | 普通练习或考试答错后收录 | 普通练习或考试答错后列入 |
| 答对后的处理 | 保留记录，不自动移出 | 连续答对 3 次后移出 |
| 库内练习统计 | 单独记录练习次数和正确率 | 延续普通学习记录及连对次数 |
| 两者关系 | 库内练习不改变错题重练进度 | 从重练移出后，永久错题库仍保留 |

## 界面预览

以下为当前版本应用界面，使用内置测试题库展示。

<table>
  <tr>
    <th>学习总览</th>
    <th>答题与深色解析</th>
    <th>模拟考试设置</th>
  </tr>
  <tr>
    <td><img src="docs/images/overview.png" width="260" alt="拾题学习总览与本地题库统计" /></td>
    <td><img src="docs/images/practice-dark.png" width="260" alt="深色模式下的题目、答案与解析" /></td>
    <td><img src="docs/images/exam-setup.png" width="260" alt="单选、多选、判断题的数量与分值设置" /></td>
  </tr>
  <tr>
    <th>分组答题卡</th>
    <th>考试结果</th>
    <th>导入格式说明</th>
  </tr>
  <tr>
    <td><img src="docs/images/answer-card.png" width="260" alt="按单选、多选、判断题分组的答题卡" /></td>
    <td><img src="docs/images/exam-result.png" width="260" alt="模拟考试得分、对错统计与逐题回顾" /></td>
    <td><img src="docs/images/import-guide.png" width="260" alt="可复制的文档要求与可滚动的三种题型示例" /></td>
  </tr>
</table>

## 安装与使用

运行要求：**Android 8.0 及以上**。

- [下载最新版本](https://github.com/zhlio/shiti/releases/latest)
- [直接下载拾题 1.4.7 APK](https://github.com/zhlio/shiti/releases/download/v1.4.7/shiti-1.4.7.apk)
- 也可按[源码构建](#源码构建)步骤自行生成 APK。

1. 将 `shiti.apk` 传到手机，打开安装；首次安装时按手机提示允许当前文件管理器安装应用。
2. 启动拾题，可先体验内置测试题库，或点击“导入题库”选择自己的文件。
3. 选择顺序练习、随机练习、背题或模拟考试，开始作答。
4. 需要暂停时返回总览，之后通过“继续本轮”恢复题号和已选答案。

左右滑动可切换题目；最后一题继续从右向左滑动会询问是否结束，从左向右滑动仍返回上一题。也可点击底部“结束答题”，未提交但已选择的答案会一并判题。

系统返回键优先关闭弹窗、导入面板或侧栏，再返回总览。仅在总览连续两次返回时退出 App。

## 题库导入

### 支持的文件

| 文件类型 | 内容要求 |
| --- | --- |
| `.docx` | 文字可以编辑；不支持旧版 `.doc` 或只有试题图片的文档 |
| `.pdf` | 含可选中的文字；扫描件、图片 PDF 需先转换为含文字的文件 |

单个文件不超过 **20 MB**；PDF 不超过 **1000 页**，提取文字不超过 **200 万字符**。大型题库请拆分为多个文件导入。

打开导入入口后，会先显示格式要求及三种题型示例。说明和示例可长按选中、复制，粘贴到其他 AI 软件按要求整理题库；示例框支持上下滚动。拾题本身在本地解析文档，不提供图片文字识别。

### 推荐排版

使用单栏排版，每题连续列出题号、题干、选项、答案和解析。题号可写为 `1.` 或 `1、`，选项单独分行，答案必填，解析可选。

```text
1. 【单选题】1 + 1 等于几？
A. 1
B. 2
答案：B
解析：1 + 1 = 2。

2. 【多选题】以下哪些数是偶数？
A. 2
B. 3
C. 4
答案：AC
解析：2 和 4 是偶数。

3. 【判断题】2 + 2 = 4。
答案：正确
解析：两个 2 相加等于 4。
```

- 多选答案支持 `ACD` 或 `A、C、D`，需选中全部正确选项才得分。
- 判断题使用“判断题”章节或 `【判断题】` 标记；答案支持“正确 / 错误”“对 / 错”“√ / ×”，可省略正确、错误选项。
- 尽量避免复杂表格、多栏混排和题目间插图。缺少答案或格式不完整的题目会跳过，导入后请核对题量、选项及答案。

## 本地数据

题库、练习进度、错题、收藏、考试记录和外观偏好保存在手机上的应用数据目录中。卸载 App 或清除应用数据会删除这些记录；删除某个题库会一并删除该题库的学习记录。

内置测试题库仅在首次安装或升级时添加一次，不覆盖已有题库与记录。用户删除内置库后，后续启动不会自动重建。

## 续答与本地备份

选择答案、提交、切题和返回总览时自动保存本轮状态。重新打开应用后进入学习总览，点击“继续本轮”恢复题号、未提交答案、解析状态及考试分值；每个题库分别保存。关机到重新继续之间的时间不计入本轮用时。结束答题后不再显示该轮续答入口。

打开左侧菜单的“本地备份”，选择“导出备份”，通过系统文件选择器指定保存位置。备份包含题库、学习记录、错题、收藏、考试历史、未完成答题和外观设置。

恢复时选择拾题导出的 JSON 文件，先核对题库数量。默认保留本机已有的重复题库；勾选“替换重复题库及其学习记录”后才用备份覆盖对应题库，其他题库保留。名称相同但独立导入的题库视为不同题库。外观设置随备份恢复。

备份文件最多 50 MiB（界面标作 50 MB），最多 1000 个题库、合计 50 万题；还会检查答案、记录关联及续答内容。异常文件不会部分恢复。备份保存到应用外部后，可用于重装或换机；清除应用数据会删除尚未导出的本机记录。

大题库答题卡按单选、多选、判断题分页，每种题型每页最多 60 题，输入的跳转题号为该题型内编号；结果页每页最多 60 题，跳转使用整轮题号。75 道内置示例题继续保留。

## 源码构建

### 环境要求

- JDK 17
- Android SDK Platform 23
- Android 构建工具：`aapt`、`dx`、`zipalign`、`apksigner`
- Bash

项目使用脚本构建 Android APK。构建平台使用 SDK 23，手机最低运行版本为 Android 8.0。

```bash
git clone https://github.com/zhlio/shiti.git
cd shiti

bash scripts/build-apk.sh
```

默认生成 `/tmp/shiti.apk`，也可指定输出路径：

```bash
bash scripts/build-apk.sh /tmp/shiti-1.4.7.apk
```

Android SDK 不在默认路径时，可通过 `ANDROID_JAR` 指定 `android.jar`，通过 `DX_COMMAND` 指定 `dx`。构建脚本会完成打包、签名与 APK 校验。

### 开发检查

基础检查使用 Node.js：

```bash
node tests/smoke.cjs
node tests/smoke.cjs --legacy-webview
node tests/storage.cjs
node tests/importer.cjs
node tests/theme.cjs
```

界面检查需要支持内置 `WebSocket` 的 Node.js，以及 Chromium / Chrome Headless Shell。通过 `SHITI_CHROME_BIN` 指定浏览器可执行文件：

```bash
export SHITI_CHROME_BIN=/path/to/chrome-headless-shell
node tests/layout.cjs
node tests/layout.cjs --submission
node tests/layout.cjs --answer-map
node tests/layout.cjs --feedback-colors
node tests/layout.cjs --copy-guard
```

新增界面遵循 [UI 风格与交互规范](docs/UI_STYLE_GUIDE.md)。版本变化见 [更新记录](docs/CHANGELOG.md)。

## 技术组成

| 层级 | 技术与职责 |
| --- | --- |
| Android 容器 | Java / Android WebView，加载 APK 内置页面，处理文件选择、系统返回和主题同步 |
| 应用界面 | HTML、CSS、原生 JavaScript |
| 本地存储 | IndexedDB，必要时使用 localStorage 回退 |
| DOCX 解析 | JSZip，首次导入 DOCX 时加载，读取文档中的试题文字 |
| PDF 解析 | PDF.js，首次导入 PDF 时加载，在后台读取文字层并整理题目 |
| 自动化检查 | Node.js 与 Chromium 界面测试 |

### 项目结构与文件职责

| 目录 / 文件 | 用途 |
| --- | --- |
| [android/](android/README.md) | Android 容器、系统返回、文件选择、图标及安装信息 |
| [static/](static/README.md) | 离线页面、答题与渲染模块、数据流和修改入口 |
| [static/app.js](static/app.js) | 事件处理、导航、焦点与滚动，协调答题、界面和存储 |
| [static/study-model.js](static/study-model.js) | 答题状态、组卷、判分、错题与收藏规则，不依赖界面和存储 |
| [static/views.js](static/views.js) | 页面、答题卡和弹窗模板，只读取状态 |
| [static/study-repository.js](static/study-repository.js) | 进度快照、保存队列、失败重试与题库操作 |
| [static/importer.js](static/importer.js) | 在本机解析 DOCX / PDF，识别题型、选项、答案和解析 |
| [static/storage.js](static/storage.js) | 本地题库、学习记录及整批备份恢复事务 |
| [static/backup.js](static/backup.js) | 备份格式、关联记录和续答快照校验 |
| [static/theme.js](static/theme.js) | 日间、夜间、跟随系统及外观偏好同步 |
| [static/styles.css](static/styles.css) | 统一的卡片、按钮、提示配色和手机 / 平板布局 |
| [static/builtin-test-bank.js](static/builtin-test-bank.js) | 75 道内置示例题 |
| [static/vendor/](static/vendor/) | DOCX / PDF 解析依赖、字符映射及其许可文件 |
| [scripts/](scripts/README.md) | 构建 APK，生成内置测试题库和 DOCX 测试文件 |
| [tests/](tests/README.md) | 答题、旧版 WebView、存储、导入与实际界面检查 |
| [docs/](docs/README.md) | 架构审计、版本记录、界面截图和 UI 交互规范 |
| [AGENTS.md](AGENTS.md) | 离线架构、开发约束与改动校验要求 |
| [LICENSE](LICENSE) | Apache License 2.0 开源许可 |

## 问题反馈

欢迎通过 [Issues](https://github.com/zhlio/shiti/issues) 反馈问题。请尽量提供 App 版本、手机型号、Android / WebView 版本、操作步骤和截图；导入问题可附不含个人信息的最小示例文件。

## 开源许可

项目采用 [Apache License 2.0](LICENSE)。随项目分发的 JSZip、PDF.js 及字体映射资源保留其各自的许可声明，见 `static/vendor/`。
