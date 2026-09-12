#!/usr/bin/env node
/**
 * nanobanana.mjs — 直接调用 Gemini "Nano Banana" 图片模型生成 / 编辑图片。
 *
 * 零依赖，只需要 Node 20+（自带 fetch）和一个 Google AI Studio 的 API Key。
 * 不需要安装 Gemini CLI，也不受 Gemini CLI 账号停服影响。
 *
 * 用法：
 *   export GEMINI_API_KEY=xxx        # 或 NANOBANANA_API_KEY
 *   node tools/nanobanana.mjs --prompt "一张深色背景、橙色点缀的企业 AI 服务海报"
 *   node tools/nanobanana.mjs --prompt "把背景换成纯白" --edit ./input.png
 *   node tools/nanobanana.mjs --prompt "..." --aspect 16:9 --size 2K --n 3 --out ./assets
 *
 * 参数：
 *   --prompt <text>     必填，描述要生成的图片；编辑模式下描述要怎么改
 *   --edit <file>       可选，传入一张 png/jpg/webp 进行编辑
 *   --out <dir>         输出目录，默认 ./nanobanana-output
 *   --model <id>        默认 gemini-3.1-flash-image-preview，
 *                       也可用 gemini-3-pro-image-preview / gemini-2.5-flash-image
 *   --aspect <ratio>    1:1 / 16:9 / 9:16 / 4:3 / 3:4 等
 *   --size <1K|2K|4K>   分辨率，部分模型可能忽略
 *   --n <count>         生成几张（顺序调用），默认 1
 *   --dry-run           只打印请求体，不真正调用 API
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';

const DEFAULT_MODEL = 'gemini-3.1-flash-image-preview';
// 可用 NANOBANANA_API_BASE 覆盖，例如走自建代理或本地测试
const API_BASE = process.env.NANOBANANA_API_BASE || 'https://generativelanguage.googleapis.com/v1beta/models';

function parseArgs(argv) {
  const args = { out: './nanobanana-output', model: DEFAULT_MODEL, n: 1, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    switch (a) {
      case '--prompt': args.prompt = next(); break;
      case '--edit': args.edit = next(); break;
      case '--out': args.out = next(); break;
      case '--model': args.model = next(); break;
      case '--aspect': args.aspect = next(); break;
      case '--size': args.size = next(); break;
      case '--n': args.n = Number.parseInt(next(), 10); break;
      case '--dry-run': args.dryRun = true; break;
      case '-h':
      case '--help': args.help = true; break;
      default:
        throw new Error(`未知参数: ${a}`);
    }
  }
  return args;
}

function usage() {
  console.log(`用法: node tools/nanobanana.mjs --prompt "<描述>" [--edit <图片>] [--out <目录>] [--model <id>] [--aspect 16:9] [--size 2K] [--n 2] [--dry-run]`);
  console.log(`环境变量: GEMINI_API_KEY 或 NANOBANANA_API_KEY（https://aistudio.google.com/apikey）`);
}

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

const EXT_BY_MIME = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
};

async function buildRequest(args) {
  const parts = [{ text: args.prompt }];
  if (args.edit) {
    const mimeType = MIME_BY_EXT[extname(args.edit).toLowerCase()];
    if (!mimeType) throw new Error(`--edit 只支持 png/jpg/webp，收到: ${args.edit}`);
    const data = (await readFile(resolve(args.edit))).toString('base64');
    parts.push({ inlineData: { mimeType, data } });
  }

  const generationConfig = { responseModalities: ['IMAGE'] };
  if (args.aspect || args.size) {
    generationConfig.imageConfig = {};
    if (args.aspect) generationConfig.imageConfig.aspectRatio = args.aspect;
    if (args.size) generationConfig.imageConfig.imageSize = args.size;
  }

  return { contents: [{ role: 'user', parts }], generationConfig };
}

function extractImages(response) {
  const parts = response?.candidates?.[0]?.content?.parts ?? [];
  const images = parts
    .filter((p) => p.inlineData?.data)
    .map((p) => ({ mimeType: p.inlineData.mimeType || 'image/png', data: p.inlineData.data }));
  const texts = parts.filter((p) => p.text).map((p) => p.text);
  return { images, texts };
}

function slug(prompt) {
  return prompt
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'image';
}

async function callApi(model, apiKey, body) {
  const url = `${API_BASE}/${model}:generateContent`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json?.error?.message || res.statusText;
    throw new Error(`Gemini API ${res.status}: ${msg}`);
  }
  const block = json?.promptFeedback?.blockReason;
  if (block) throw new Error(`请求被安全策略拦截: ${block}`);
  return json;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.prompt) {
    usage();
    process.exit(args.help ? 0 : 1);
  }
  if (!Number.isInteger(args.n) || args.n < 1 || args.n > 8) {
    throw new Error('--n 必须是 1 到 8 之间的整数');
  }

  const body = await buildRequest(args);

  if (args.dryRun) {
    const preview = JSON.parse(JSON.stringify(body));
    for (const p of preview.contents[0].parts) {
      if (p.inlineData) p.inlineData.data = `<base64, ${p.inlineData.data.length} chars>`;
    }
    console.log(`POST ${API_BASE}/${args.model}:generateContent`);
    console.log(JSON.stringify(preview, null, 2));
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY || process.env.NANOBANANA_API_KEY;
  if (!apiKey) throw new Error('缺少 GEMINI_API_KEY 或 NANOBANANA_API_KEY 环境变量');

  const outDir = resolve(args.out);
  await mkdir(outDir, { recursive: true });
  const base = slug(args.prompt);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

  let saved = 0;
  for (let i = 0; i < args.n; i++) {
    const json = await callApi(args.model, apiKey, body);
    const { images, texts } = extractImages(json);
    if (images.length === 0) {
      const hint = texts.length ? `模型只返回了文字: ${texts.join(' ').slice(0, 200)}` : '响应里没有图片';
      throw new Error(hint);
    }
    for (const [k, img] of images.entries()) {
      const ext = EXT_BY_MIME[img.mimeType] || '.png';
      const suffix = args.n > 1 || images.length > 1 ? `-${i + 1}${images.length > 1 ? `-${k + 1}` : ''}` : '';
      const file = join(outDir, `${base}-${stamp}${suffix}${ext}`);
      await writeFile(file, Buffer.from(img.data, 'base64'));
      console.log(`已保存: ${file}`);
      saved++;
    }
  }
  console.log(`完成，共 ${saved} 张图片，模型 ${args.model}`);
}

main().catch((err) => {
  console.error(`错误: ${err.message}`);
  process.exit(1);
});
