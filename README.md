# EchoFolio

把英语材料照片整理成可校对、可查词、可朗读的学习手账，并通过生词本和拼写训练巩固词汇。

[![EchoFolio 使用演示：点击查看视频](docs/images/demo-poster.png)](docs/media/echofolio-demo.mp4)

🎬 **[观看使用演示](docs/media/echofolio-demo.mp4)** · 约 1 分 20 秒 · 1080p · 中文字幕。展示导入校对、阅读查词、生词整理和拼写训练。

📖 **[查看图文使用说明](使用说明.md)**：从 API 配置、图片导入到朗读查词、生词整理和拼写训练，配有操作截图与编号标注。

## 环境

- Node.js 22 或更高版本
- Edge 或 Chrome

## 启动

在项目根目录运行：

```bash
npm install
npm run build
npm start
```

打开 <http://127.0.0.1:8787> 开始使用。

开发模式：

```bash
npm run dev
```

开发地址：<http://127.0.0.1:5173>。

## API 配置

推荐使用**阿里云百炼**，也可以使用其他提供 **OpenAI 兼容 Chat Completions 接口**的 API 服务。

在 **API Settings** 中填写所选服务的 API Host、API Key，以及可通过该接口调用的模型名称：

- **Image model**：支持图片输入的模型，用于提取英语正文和生成翻译。
- **Context model**：文本模型，用于解释单词在句子中的含义。

API Host 填写基础地址，程序自动补上 `/chat/completions`。配置完成后点击 **Save**。

## 本地词典

应用提供基础词条。下载 [ECDICT](https://github.com/skywind3000/ECDICT) 的 `ecdict.csv`，将文件放在项目根目录后运行：

```bash
npm run dictionary:import -- ./ecdict.csv
```

导入后重新启动服务。

## 数据

学习材料、图片、生词、书签与学习进度保存在 `data/`，API 配置密钥保存在 `.env.local`。
