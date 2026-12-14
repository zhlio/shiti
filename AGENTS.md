# 拾题开发约束

目录与文件职责见 [项目结构](README.md#项目结构与文件职责)，检查命令的覆盖范围见 [测试说明](tests/README.md)。

本项目是离线 Android 刷题 App。Android `MainActivity` 只加载 APK 内的 `static/` 页面；题库、答题进度和外观偏好保存在手机本地。改动应保持这一使用方式。

按用户最新明确要求，本版本保留 75 道内置示例题（45 单选、15 多选、15 判断），首次安装或升级仅导入一次；保留已有题库和记录，删除内置库后不自动重建。其他自动化测试数据不打包。

永久错题库与错题重练分别保存记录。永久库收录曾经答错的题，练对不自动删除；库内练习统计独立，不改变普通练习记录或错题重练的连对次数。原错题重练仍按连续答对 3 次移出。

## 模块职责

- 答题状态、判分、错题规则与组卷由 `static/study-model.js` 管理，不依赖 DOM、存储或 Android。
- `static/views.js` 只读取状态生成界面，不得在渲染时修改答案、题号或记录。
- `static/study-repository.js` 管理独立快照、保存顺序、失败重试与删除封锁；控制器通过它访问持久数据。
- `static/app.js` 处理事件、焦点、滚动及模块协调。新增业务规则优先补 `node tests/modules.cjs` 的独立行为测试。
- 架构及后续优化范围见 [设计审计](docs/ARCHITECTURE.md)。

## 界面与交互

- 新页面、新控件先阅读 [docs/UI_STYLE_GUIDE.md](docs/UI_STYLE_GUIDE.md)，沿用现有拾题的紫蓝强调色、卡片和按钮，不建立另一套视觉语言。
- 每个新增页面和弹窗都要覆盖浅色、深色以及宽度 320px 的手机屏幕。文字、操作按钮和关闭方式在这些状态下都必须可用。
- 业务交互使用应用内 `.ui-dialog`，统一走 `openAppDialog`、`renderAppDialog`、`closeAppDialog`。不要在业务页面调用原生 `alert`、`confirm`、`prompt`，也不要用原生 `select` 呈现外观或操作菜单。Android 系统文件选择器用于 DOCX/PDF 导入，可以保留。
- 弹窗开关与主题切换不得清掉滚动位置、已选答案、未提交答案或考试状态。关闭弹窗后恢复先前焦点；Esc 和 Android 返回键先关闭弹窗。
- Android 返回键和系统返回手势统一调用 `ShitiNavigation.back()`：先处理弹窗、导入、侧栏，再返回总览；仅在总览连续两次返回时退出。返回总览不得自动交卷或清空本轮作答，需保留继续入口。

## 改动校验

- 修改答题、弹窗或导入行为时，运行 `node tests/smoke.cjs`；修改外观或系统主题同步时，运行 `node tests/theme.cjs`。新增行为应补能验证用户结果的测试。
- 修改答题进度保存或交卷时，同时运行 `node tests/smoke.cjs --legacy-webview` 和 `node tests/layout.cjs --submission`。不能直接依赖旧版 Android WebView 缺少的 `structuredClone`；学习记录必须保持独立副本。
- 修改题库保存、重命名或删除时，运行 `node tests/storage.cjs`；重命名必须保留题库 ID、题目 ID、错题记录、收藏和考试记录。
- Android 代码用 SDK 23 编译，避免直接引用更高 API 的常量或方法。项目使用旧版 `dx`，Java 代码不要使用 lambda。
- 交付 APK 前运行 `bash scripts/build-apk.sh`，确认脚本完成签名并通过 `apksigner verify --verbose /tmp/shiti.apk`。版本更新需同步递增 Manifest 的 `versionCode` 和 `versionName`。

## 项目说明

- 当前版本为 1.4.7。版本更新时，Manifest、README 与更新记录保持一致。
- 项目介绍保持产品使用说明，不加入其他产品的参考说明或内部发布流程。

## 提交与文档维护

- 提交说明写明改动模块和具体内容。可以独立审阅的 Android、界面、存储、测试及文档改动分别提交；不可分割的跨模块功能保持完整提交，避免产生不可用的中间版本。
- 目录职责维护在对应 README，项目首页提供入口。GitHub 文件列表展示该路径最近一次提交说明，后续提交会自动改变这段文字；不要用空提交或无意义代码改动伪造目录描述。
- 发布后的文档修订使用新提交，已发布版本标签保持对应构建源码。提交前检查待提交文件，避免带入临时截图、个人题库、签名文件或授权信息。
