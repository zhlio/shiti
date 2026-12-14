# Android 应用容器

拾题通过 Android WebView 加载 APK 内的 `static/` 页面，题库解析和答题均在本机完成。

| 文件 | 职责 |
| --- | --- |
| [AndroidManifest.xml](AndroidManifest.xml) | 应用包名、版本、最低 Android 版本、启动 Activity 和主题配置 |
| [MainActivity.java](src/com/shiti/app/MainActivity.java) | 加载离线页面，处理系统文件选择、备份导出、同步续答检查点、返回手势及主题同步 |
| [ic_launcher.xml](res/drawable/ic_launcher.xml) | 与应用内标识一致的安装图标 |
| [日间主题](res/values/styles.xml) | 日间窗口与系统栏样式 |
| [夜间主题](res/values-night/styles.xml) | 系统夜间模式下的窗口与系统栏样式 |

MainActivity 通过应用内部地址加载打包资源，不依赖外部网站或业务服务器。DOCX/PDF 及 JSON 备份通过 Android 系统文件选择器获取；备份导出使用系统创建文档界面并只写入授权目标。续答检查点保存在应用私有目录，以题库 ID 哈希命名，通过 AtomicFile 同步写入和 fsync 完成。返回操作交由页面统一处理，保留未完成的作答。

源码使用 JDK 17 和 Android SDK Platform 23 编译，安装运行要求 Android 8.0 及以上。Java 代码兼容项目使用的 `dx` 构建工具。

构建命令见 [脚本说明](../scripts/README.md)，界面行为见 [UI 交互规范](../docs/UI_STYLE_GUIDE.md)。

## 原生与页面如何协作

| 操作 | Android 负责 | 页面负责 |
| --- | --- | --- |
| 导入 DOCX / PDF / JSON | 打开系统文件选择器，检查返回文件的访问授权 | 解析并校验内容，完整成功后保存题库或恢复备份 |
| 导出备份 | `ShitiFiles.exportBackup` 打开保存位置并写入 UTF-8 文件，回调保存、取消或失败结果 | 生成通过格式校验的 JSON，显示进度和结果 |
| 保存续答 | `writeCheckpoint` 同步保存检查点；`readCheckpoint` 区分无文件与读取失败 | 仓库比较版本、验证题库关联，再恢复答题状态和学习记录 |
| 系统返回 | 调用 `ShitiNavigation.back()`，根据返回结果决定是否退出 | 依次关闭弹窗、导入或侧栏，再返回总览并保留继续入口 |
| 外观切换与旋转 | `ShitiAppearance` 同步系统栏，旋转时保留 WebView | 更新页面配色，保持当前作答和滚动位置 |

原生层不判断答案、不维护错题连对次数，也不组卷。业务规则集中在 [答题模型](../static/study-model.js)，状态保存由 [仓库模块](../static/study-repository.js) 协调。

原生导出与检查点故障注入见 [backup-native.cjs](../tests/backup-native.cjs)，文档授权策略见 [security.cjs](../tests/security.cjs)。系统文件选择器和厂商杀后台行为还需实体手机验证。
