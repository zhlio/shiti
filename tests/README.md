# 自动化检查

在项目根目录运行下列命令。测试使用独立夹具或内置功能测试题库，不读取用户手机上的题库和学习记录。

| 命令 | 验证内容 |
| --- | --- |
| `node tests/smoke.cjs` | 练习、考试、弹窗、错题与收藏、判断题和内置题库安装 |
| `node tests/smoke.cjs --legacy-webview` | 缺少 `structuredClone` 时的答题与记录保存 |
| `node tests/storage.cjs` | localStorage 回退路径下的保存与重命名，不替代 IndexedDB 界面检查 |
| `node tests/importer.cjs` | 三种题型、判断答案写法、异常内容与题量统计 |
| `node tests/theme.cjs` | 外观偏好、系统主题变化与 Android 主题同步 |
| `node tests/layout.cjs` | 窄屏深浅色布局、题目顶置、返回与继续作答 |
| `node tests/layout.cjs --submission` | 提交后立即显示结果，保存答题记录 |
| `node tests/layout.cjs --answer-map` | 按题型分组编号、跨组跳题及当前题型进度 |
| `node tests/layout.cjs --feedback-colors` | 各答题模式、三种题型及结果回顾的反馈颜色 |
| `node tests/layout.cjs --copy-guard` | 导入说明可复制，其他页面限制复制，输入和长按重命名可用 |
| `node tests/layout.cjs --judgment` | 内置题库、DOCX 导入、判断题评分及可滚动导入示例 |
| `node tests/menu-layout.cjs` | 手机横屏与平板侧栏布局 |
| `node tests/selection.cjs` | 选择答案时保留未操作选项节点、焦点和滚动位置 |

界面检查需要支持内置 `WebSocket` 的 Node.js，以及 Chromium / Chrome Headless Shell：

```bash
export SHITI_CHROME_BIN=/path/to/chrome-headless-shell
node tests/layout.cjs
```

运行 `--judgment` 检查前，先执行 `python3 scripts/generate-test-bank.py` 准备 `/tmp/shiti-test-75.docx`。浏览器检查使用临时数据目录，结束后清理；相关截图输出到 `/tmp`。

开发约束见 [AGENTS.md](../AGENTS.md)，界面验收标准见 [UI 规范](../docs/UI_STYLE_GUIDE.md)。
