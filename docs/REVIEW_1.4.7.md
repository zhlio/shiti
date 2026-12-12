# 1.4.7 代码审计与回归记录

本轮检查覆盖 Android 容器、答题与组卷、本地存储、DOCX/PDF 导入、主题与布局、构建和题库生成脚本。三个审查任务分别负责答题与数据、文档解析、Android 与界面，整合时复核交叉影响。第三方解析组件检查版本、已知公告及调用配置，未改写其压缩源码。

## 修复结果

| 范围 | 触发与影响 | 修复及验证 |
| --- | --- | --- |
| 学习记录 | 提交后立即切库可能读到旧进度；并发加载可能混用题库与记录 | 等待写入、失败快照重试、最新加载请求生效，完整读取后一起更新状态 |
| 删除与失败恢复 | 未保存快照不能在删除后再次写回 | 成功删除后清除待写快照；真实 IndexedDB 检查删除隔离与事务回滚 |
| 组卷设置 | 开关侧栏或导入面板会丢失编辑中的题量、分值、乱序与空输入 | 独立保存草稿，保持本轮考试计分配置，切换题库清理旧草稿 |
| 存储与输入 | 特殊字典键可能误读；分值校验依赖浏览器表单 | 回退存储使用无原型字典；逻辑层同步验证有限数、范围及步长 |
| 导入交互 | 解析期间重新选文件会错配内容与来源名称 | 固定本次文件，解析中禁用替换 |
| 题目识别 | 缺答案题吞并后题；非法答案被截断；重复/空选项入库；解析数字列表被误判 | 独立题目边界、完整答案验证、选项校验与解析列表保留 |
| DOCX | 过大解压正文或 XML 实体声明造成不受控解析 | 同时检查声明大小与实际解压输出，拒绝 DTD/实体声明 |
| PDF | 无界页数/文本、异常任务未释放、大量文本行分组开销过高 | 流式限额、超时销毁、逐页清理、排序后归组；恢复按需后台 Worker |
| Android 文件访问 | 文件选择器返回地址未经信任校验 | 仅接收单个已授权的 content 文档，拒绝私有文件地址和自有 provider；覆盖工作资料与第三方 provider |
| 离线资源 | 请求拦截不足以覆盖所有页面连接与脚本执行方式 | 增加 CSP；实际接收端验证 HTTP/WebSocket 请求数为零，禁止外部/内联脚本、动态编译、iframe 和表单导航 |
| 页面恢复 | WebView 状态恢复失败可能停留空白页 | 恢复失败时加载本地首页 |
| 手机布局 | 长文本撑宽页面；700×320 横屏导入面板关闭按钮超出屏幕 | 窄屏换行、网格最小宽度、弹窗限高滚动和 44px 关闭触控区，覆盖深浅色 |
| 构建 | 失败构建可能影响旧输出，临时目录未清理 | 校验成功后替换 APK，成功/失败均清理临时文件 |

## 导入边界

单文件最多 20 MiB（界面标作 20 MB）；DOCX 正文解压最多 16 MiB；提取文字最多 200 万字符。PDF 最多 1000 页、单页 5 万文本片段，解析超时 120 秒。超限时提示拆分，不创建半成品题库。

## 验证

- `node tests/smoke.cjs` 与 `--legacy-webview`：各答题模式、错题统计、题型、弹窗、竞态及保存失败恢复。
- `node tests/storage.cjs`、`node tests/storage-browser.cjs`：回退存储、真实 IndexedDB、副本隔离、重命名、重启保留、失败回滚、删除隔离。
- `node tests/importer.cjs`、`node tests/import-security.cjs`：真实虚构 DOCX/PDF、三种题型、双栏 PDF、后台 Worker 与兼容回退、损坏文件、压缩正文超限、伪造 ZIP 大小及失败后再导入。
- `node tests/security.cjs`：SDK 23 编译与 JVM 文件访问策略、实际页面资源限制、320px 长文本及 700×320 横屏导入。
- `node tests/theme.cjs`：外观与系统主题同步。
- `node tests/layout.cjs` 及 `--submission`、`--answer-map`、`--feedback-colors`、`--copy-guard`、`--judgment`、`--wrong-library`，以及 `menu-layout.cjs`、`selection.cjs`：10 组整合检查（含 theme）通过。
- `node tests/build.cjs`：模拟编译、签名、校验失败，确认旧 APK 保留及临时文件清理。

本轮未进行小米等实体手机测试；厂商文件选择器、工作资料授权与系统返回手势仍需安装包实测。

APK 由 JDK 17 / SDK 23 构建，版本为 1.4.7（versionCode 16），`apksigner verify --verbose` 通过；证书与已发布 1.4.6 相同，内置资源逐项与本次源码一致。

## 依赖安全说明

PDF.js 保留 3.11.174，并显式设置 `isEvalSupported: false`，这是 CVE-2024-4367 的官方缓解方式；回归测试检查该配置，页面 CSP 同时禁止动态编译。该处理并非把库升级到修补版本。[Mozilla 公告](https://github.com/mozilla/pdf.js/security/advisories/GHSA-wgrm-67xf-hhpq)

文件选择结果按不可信输入校验，依据 Android 对 `FileChooserParams` 返回 URI 的要求。[Android 官方说明](https://developer.android.com/reference/android/webkit/WebChromeClient.FileChooserParams)
