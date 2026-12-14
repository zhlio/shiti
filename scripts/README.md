# 构建与测试题库脚本

| 脚本 | 用途 |
| --- | --- |
| [build-apk.sh](build-apk.sh) | 编译 Android 容器、打包离线资源、生成并校验 APK |
| [generate-test-bank.py](generate-test-bank.py) | 生成 45 道单选、15 道多选、15 道判断测试题，以及可用于导入的 DOCX |

## 构建 APK

在项目根目录执行：

```bash
bash scripts/build-apk.sh /tmp/shiti-1.4.7.apk
```

省略输出路径时生成 `/tmp/shiti.apk`。需要 JDK 17、Android SDK Platform 23，以及 `aapt`、`dx`、`zipalign`、`apksigner`。可用 `ANDROID_JAR` 和 `DX_COMMAND` 指定非默认工具路径。

## 生成测试题库

```bash
python3 scripts/generate-test-bank.py
```

脚本仅使用 Python 标准库，确定性生成基础算术和逻辑题，写入内置题库文件与测试夹具，并输出 `/tmp/shiti-test-75.docx`。可用该 DOCX 验证三种题型的导入数量、答案和解析。

详细构建环境见 [项目介绍](../README.md#源码构建)。

## 输出与失败行为

| 操作 | 输出 | 说明 |
| --- | --- | --- |
| 构建 APK | 指定路径，默认 `/tmp/shiti.apk` | 编译、打包和签名校验全部成功后才替换原输出；失败保留上一次 APK，临时构建目录自动清理 |
| 生成内置题库 | [builtin-test-bank.js](../static/builtin-test-bank.js) | 更新仓库内的 75 道示例题资源 |
| 生成测试夹具 | [builtin-test-75.json](../tests/fixtures/builtin-test-75.json) | 与内置题库保持一致，用于自动化校验 |
| 生成导入样例 | `/tmp/shiti-test-75.docx` | 可复制到手机测试导入；不作为文档附件打包进 APK |

仅需要改变 DOCX 输出位置时，使用：

```bash
python3 scripts/generate-test-bank.py --docx /tmp/my-shiti-test.docx
```

`--docx` 只改变 DOCX 路径；该命令仍会重新生成内置资源和测试夹具。构建脚本自身的失败保护由 [build.cjs](../tests/build.cjs) 验证，样例导入行为由 [测试说明](../tests/README.md) 中的判断题检查验证。
