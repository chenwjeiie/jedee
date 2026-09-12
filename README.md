# jedee

杰哥的企业 AI 落地服务落地页（`index.html`，纯静态，PPT 式翻页）。

## 用 Nano Banana 生成图片

`tools/nanobanana.mjs` 直接调用 Gemini 图片模型（Nano Banana），零依赖，只需要 Node 20+ 和一个 [Google AI Studio API Key](https://aistudio.google.com/apikey)。不需要安装 Gemini CLI。

```bash
export GEMINI_API_KEY=你的Key

# 文生图
node tools/nanobanana.mjs --prompt "深色背景、橙色点缀的企业 AI 服务海报" --aspect 16:9

# 改图
node tools/nanobanana.mjs --prompt "把背景换成纯白" --edit ./input.png

# 多张、指定目录、指定模型
node tools/nanobanana.mjs --prompt "..." --n 3 --out ./assets --model gemini-3-pro-image-preview

# 只看请求体，不真正调用
node tools/nanobanana.mjs --prompt "..." --dry-run
```

生成的图片默认保存在 `./nanobanana-output/`。可用模型：`gemini-3.1-flash-image-preview`（默认）、`gemini-3-pro-image-preview`、`gemini-2.5-flash-image`。
