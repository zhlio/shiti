# 构建与测试题库脚本

| 脚本 | 用途 |
| --- | --- |
| [build-apk.sh](build-apk.sh) | 编译 Android 容器、打包离线资源、生成并校验 APK |
| [generate-test-bank.py](generate-test-bank.py) | 生成 45 道单选、15 道多选、15 道判断测试题，以及可用于导入的 DOCX |

## 构建 APK

在项目根目录执行：

```bash
bash scripts/build-apk.sh /tmp/shiti-1.4.6.apk
```

省略输出路径时生成 `/tmp/shiti.apk`。需要 JDK 17、Android SDK Platform 23，以及 `aapt`、`dx`、`zipalign`、`apksigner`。可用 `ANDROID_JAR` 和 `DX_COMMAND` 指定非默认工具路径。

## 生成测试题库

```bash
python3 scripts/generate-test-bank.py
```

脚本仅使用 Python 标准库，确定性生成基础算术和逻辑题，写入内置题库文件与测试夹具，并输出 `/tmp/shiti-test-75.docx`。可用该 DOCX 验证三种题型的导入数量、答案和解析。

详细构建环境见 [项目介绍](../README.md#源码构建)。
