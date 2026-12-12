# 自动化检查

在项目根目录运行下列命令。测试使用独立夹具或内置功能测试题库，不读取用户手机上的题库和学习记录。

| 命令 | 验证内容 |
| --- | --- |
| `node tests/modules.cjs` | 独立模型、只读渲染、快照与删除竞态，无 DOM 或存储全局依赖 |
| `node tests/smoke.cjs` | 练习、考试、弹窗、错题与收藏、判断题和内置题库安装 |
| `node tests/smoke.cjs --legacy-webview` | 缺少 `structuredClone` 时的答题与记录保存 |
| `node tests/storage.cjs` | localStorage 回退路径下的保存与重命名，不替代 IndexedDB 界面检查 |
| `node tests/importer.cjs` | 三种题型、判断答案写法、异常内容与题量统计 |
| `node tests/theme.cjs` | 外观偏好、系统主题变化与 Android 主题同步 |
| `node tests/storage-browser.cjs` | 真实 IndexedDB 的快照、重命名、事务回滚、重启持久化与删除；加 `--benchmark` 比较大库摘要读取 |
| `node tests/import-security.cjs` | 真实 DOCX/PDF、按需加载及失败重试、后台解析、兼容回退、异常文档和解压限制 |
| `node tests/security.cjs` | JVM 执行 Android 文件访问策略，实际页面的 CSP 与长文本窄屏布局 |
| `node tests/build.cjs` | 构建失败保留旧 APK、校验成功后替换与临时文件清理 |
| `node tests/layout.cjs` | 窄屏深浅色布局、题目顶置、返回与继续作答 |
| `node tests/layout.cjs --submission` | 提交后立即显示结果，保存答题记录 |
| `node tests/layout.cjs --answer-map` | 按题型分组编号、跨组跳题及当前题型进度 |
| `node tests/layout.cjs --feedback-colors` | 各答题模式、三种题型及结果回顾的反馈颜色 |
| `node tests/layout.cjs --copy-guard` | 导入说明可复制，其他页面限制复制，输入和长按重命名可用 |
| `node tests/layout.cjs --judgment` | 内置题库、DOCX 导入、判断题评分及可滚动导入示例 |
| `node tests/menu-layout.cjs` | 手机横屏与平板侧栏布局 |
| `node tests/selection.cjs` | 选择答案时保留节点、焦点和滚动；导入面板三种关闭方式恢复焦点；结果导航 |

`security.cjs` 还需 JDK 17 与 Android SDK Platform 23；可通过 `ANDROID_JAR` 指定 SDK。安全检查使用本机临时 HTTP 服务与虚构文档。

界面检查需要支持内置 `WebSocket` 的 Node.js，以及 Chromium / Chrome Headless Shell：

```bash
export SHITI_CHROME_BIN=/path/to/chrome-headless-shell
node tests/layout.cjs
```

运行 `--judgment` 检查前，先执行 `python3 scripts/generate-test-bank.py` 准备 `/tmp/shiti-test-75.docx`。浏览器检查使用临时数据目录，结束后清理；相关截图输出到 `/tmp`。

开发约束见 [AGENTS.md](../AGENTS.md)，界面验收标准见 [UI 规范](../docs/UI_STYLE_GUIDE.md)。

浏览器检查通过 `browser-process.cjs` 共享退出清理逻辑，先等待浏览器结束，再删除临时数据目录。
