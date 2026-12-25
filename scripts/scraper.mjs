// Zero-dependency Node.js scraper & data store for API 中转站价格表 (44 sites)
// Cross-platform (Linux CI & local Windows) scraper for 44 API relay stations

import fs from "node:fs";
import path from "node:path";
import { execFile, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, "..", "data"));
const SKIP_SQLITE = process.env.SKIP_SQLITE === "1";
const PYTHON_BIN = process.env.PYTHON_BIN || (process.platform === "win32" ? "python" : "python3");
const PRICES_JSON = path.join(DATA_DIR, "app-prices.json");
const PRICES_CSV = path.join(DATA_DIR, "app-prices.csv");
const STATUS_JSON = path.join(DATA_DIR, "app-site_status.json");
const STATUS_CSV = path.join(DATA_DIR, "app-site_status.csv");
const FX_JSON = path.join(DATA_DIR, "app-fx_rate.json");
const FX_CSV = path.join(DATA_DIR, "app-fx_rate.csv");
const OVERRIDES_JSON = path.join(DATA_DIR, "app-price_overrides.json");
const DB_PATH = path.join(DATA_DIR, "app.db");
const SNAPSHOT_JS = path.resolve(process.env.SNAPSHOT_JS || path.join(__dirname, "..", "dashboard-snapshot.js"));

export const SITES = [
  // ---- 原有 15 站（国际平台 / 国内主流） ----
  { id: "openrouter", name: "OpenRouter", url: "https://openrouter.ai", auto: true, tier: "global" },
  { id: "vercel", name: "Vercel AI Gateway", url: "https://vercel.com/ai-gateway", auto: true, tier: "global" },
  { id: "apimart", name: "APIMart", url: "https://apimart.ai", auto: true, tier: "domestic" },
  { id: "fullpeace", name: "风平算力", url: "https://aitoken.fullpeace.net/pricing", auto: true, tier: "domestic" },
  { id: "laozhang", name: "老张 API", url: "https://laozhang.ai", auto: true, tier: "domestic" },
  {
    id: "packyapi", name: "PackyAPI", url: "https://www.packyapi.ai", auto: true, tier: "domestic",
    caveat: "国际站 packyapi.com 本站网络连接被重置，已改抓站方 2026-07 启用的国内站 packyapi.ai（同一后台，账户余额互通）。",
  },
  { id: "apiyi", name: "APIYI", url: "https://api.apiyi.com", auto: true, tier: "domestic" },
  { id: "fal", name: "fal.ai", url: "https://fal.ai", auto: true, tier: "global" },
  {
    id: "302ai", name: "302.AI", url: "https://302.ai/pricing", auto: true, tier: "domestic",
    caveat: "抓其官网价格表背后的公开接口，取折后平台价；任务查询、下载等 0 元子项不收录，少数「价格待定」模型无价跳过。",
  },
  {
    id: "lmuai", name: "灵眸AI", url: "https://api.lmuai.ai/models", auto: true, tier: "domestic",
    caveat: "抓官网模型广场公开表（人民币最低价，同名多渠道只留最低）；套餐价不在此表，缓存价页面未列。",
  },
  {
    id: "aihubmix", name: "AIHubMix", url: "https://aihubmix.com", auto: true, tier: "domestic",
    caveat: "抓公开模型接口的计费配置；多档位模型显示最低档起价，下线（deprecated）模型不收录。",
  },
  {
    id: "poloapi", name: "PoloAPI", url: "https://poloapi.com/models", auto: true, tier: "domestic",
    caveat: "抓官网模型页的公开价格文件（美元标价）；分组折扣站方未公开（页面写扫码咨询），实际成交价通常低于标价，人民币按实时汇率估算。",
  },
  {
    id: "wavespeed", name: "WaveSpeedAI", url: "https://wavespeed.ai/models", auto: true, tier: "global",
    caveat: "抓公开模型目录，显示已含站方折扣的最低档起价；分辨率、时长等参数会加价。",
  },
  {
    id: "replicate", name: "Replicate", url: "https://replicate.com/pricing", auto: true, tier: "global",
    caveat: "全量目录接口需 API Token，公开价格页只有少数示例模型 + 硬件按秒价，本表如实只收这些，不是全量。",
  },
  {
    id: "kie", name: "Kie.ai", url: "https://kie.ai/pricing", auto: true, tier: "global",
    caveat: "抓价格页内嵌的价格索引（每模型多档位的最低起价，1 credit = $0.005）；文本模型的起价可能是缓存档，不等于输入价，故放在其他计费列。",
  },
  // ---- 2026-12-25 新增 New-API / One-API 国内主流与小众站（19 站） ----
  { id: "deerapi", name: "DeerAPI", url: "https://api.deerapi.com", auto: true, tier: "domestic", caveat: "国内聚合中转，充值汇率约 ¥7.3/$。" },
  { id: "burncloud", name: "BurnCloud", url: "https://ai.burncloud.com", auto: true, tier: "domestic", caveat: "多折扣分组（28%/50%/75%/官方），表内取最低可用分组，人民币按 ¥6.8/$ 折算。" },
  { id: "tuzi", name: "兔子API", url: "https://api.tu-zi.com", auto: true, tier: "domestic", caveat: "充值汇率 ¥0.7/$；部分模型 quota_type=1 但 model_price=0，已按 model_ratio 兼容解析。" },
  { id: "bianxie", name: "便携AI", url: "https://api.bianxie.ai", auto: true, tier: "domestic", caveat: "充值汇率 ¥7.3/$。" },
  { id: "aigcbest", name: "钱多多 (AIGCBest)", url: "https://api2.aigcbest.top", auto: true, tier: "domestic", caveat: "充值汇率 ¥3.5/$，覆盖 900+ 模型。" },
  { id: "n1n", name: "N1N AI", url: "https://api.n1n.ai", auto: true, tier: "domestic", caveat: "充值汇率 ¥1/$，多线路分组取最低。" },
  { id: "xiaojing", name: "小镜AI (Whale)", url: "https://open.xiaojingai.com", auto: true, tier: "domestic", caveat: "充值汇率 ¥1/$，多通道分组取最低。" },
  { id: "xty", name: "XTY API (AiCore)", url: "https://api.xty.app", auto: true, tier: "niche", caveat: "小众中转站，充值汇率 ¥0.8/$。" },
  { id: "9527code", name: "9527Code", url: "https://9527code.com", auto: true, tier: "niche", caveat: "小众中转站，充值汇率 ¥1/$。" },
  { id: "dragonapi", name: "DragonAPI", url: "https://newapi.dragon3api.com", auto: true, tier: "niche", caveat: "小众中转站，充值汇率 ¥1/$。" },
  { id: "kksj", name: "KK API", url: "https://api.kksj.org", auto: true, tier: "niche", caveat: "小众中转站，充值汇率 ¥1/$。" },
  { id: "smartaipro", name: "Smartaipro", url: "https://fast.smartaipro.cn", auto: true, tier: "niche", caveat: "小众中转站，充值汇率 ¥7.3/$。" },
  { id: "8yes", name: "8Yes API", url: "https://8yes.cc", auto: true, tier: "niche", caveat: "小众中转站，充值汇率 ¥1/$。" },
  { id: "4router", name: "4Router", url: "https://4router.net", auto: true, tier: "niche", caveat: "小众中转站，人民币 1:1 计价（CNY），含 tiered_expr 阶梯计价。" },
  { id: "180txt", name: "180txt API", url: "https://www.180txt.cn", auto: true, tier: "niche", caveat: "小众中转站，充值汇率 ¥1/$，含 tiered_expr 阶梯计价。" },
  { id: "franklybuilds", name: "FranklyBuilds中转站", url: "https://api.franklybuilds.com", auto: true, tier: "niche", caveat: "小众中转站，人民币 1:1 计价（CNY）。" },
  { id: "aifox", name: "AIFox", url: "https://api.aifoxspa.com", auto: true, tier: "niche", caveat: "小众中转站，充值汇率 ¥7.3/$。" },
  { id: "sudocode", name: "SudoCode", url: "https://sudocode.chat", auto: true, tier: "niche", caveat: "小众中转站；/api/status 未公开充值汇率，人民币暂按实时汇率估算。" },
  { id: "hejuapi", name: "JuAPI (禾聚)", url: "https://www.hejuapi.com", auto: true, tier: "niche", caveat: "小众中转站；/api/status 未公开充值汇率，人民币暂按实时汇率估算。" },
  // ---- 2026-12-25 新增 Sub2API ai-transit.v1 公开快照小众站（8 站） ----
  { id: "mfttai", name: "MFAPI", url: "https://mfttai.com/public/transit", auto: true, tier: "niche", caveat: "Sub2API ai-transit.v1 公开快照（小众站），按站内最低正价分组展示。" },
  { id: "wawazz", name: "WAWA ZZ API", url: "https://wawazz.xyz/public/transit", auto: true, tier: "niche", caveat: "Sub2API ai-transit.v1 公开快照（小众站），按站内最低正价分组展示。" },
  { id: "apinode", name: "APINode", url: "https://apinode.ltd/public/transit", auto: true, tier: "niche", caveat: "Sub2API ai-transit.v1 公开快照（小众站，体积较大），按站内最低正价分组展示。" },
  { id: "subcallai", name: "Sub Callai One", url: "https://sub.callai.one/public/transit", auto: true, tier: "niche", caveat: "Sub2API ai-transit.v1 公开快照（小众站），按站内最低正价分组展示。" },
  { id: "aliuapi", name: "A6-API", url: "https://aliuapi.top/public/transit", auto: true, tier: "niche", caveat: "Sub2API ai-transit.v1 公开快照（小众站），按站内最低正价分组展示。" },
  { id: "codex666ai", name: "codex666ai", url: "https://codex666ai.com/public/transit", auto: true, tier: "niche", caveat: "Sub2API ai-transit.v1 公开快照（小众站），按站内最低正价分组展示。" },
  { id: "neko7900", name: "鑫旺Neko API", url: "https://790053500.com/public/transit", auto: true, tier: "niche", caveat: "Sub2API ai-transit.v1 公开快照（小众站），按站内最低正价分组展示。" },
  { id: "rtoc", name: "RTOC AI", url: "https://api.rtoc.cc/public/transit", auto: true, tier: "niche", caveat: "Sub2API ai-transit.v1 公开快照（小众站），按站内最低正价分组展示。" },
  // ---- 2026-12-25 新增自定义公开接口中转站（2 站） ----
  { id: "zivv", name: "Zivv", url: "https://zivv.pro/model-hub", auto: true, tier: "niche", caveat: "抓公开 model-hub 接口；跳过已下线模型，按站方 1:1 充值（¥1=$1 额度）取最低分组价。" },
  { id: "onehop", name: "OneHop", url: "https://onehop.ai/platform/models", auto: true, tier: "domestic", caveat: "抓公开模型接口并按游标分页拉全量；人民币按站方充值汇率 ¥6.8/$ 折算。" },
];

const NEW_API_SITES = [
  { siteId: "fullpeace", pricingUrl: "https://aitoken.fullpeace.net/api/pricing", statusUrl: "https://aitoken.fullpeace.net/api/status" },
  { siteId: "laozhang", pricingUrl: "https://api.laozhang.ai/api/pricing", statusUrl: "https://api.laozhang.ai/api/status" },
  { siteId: "packyapi", pricingUrl: "https://www.packyapi.ai/api/pricing", statusUrl: "https://www.packyapi.ai/api/status" },
  { siteId: "apiyi", pricingUrl: "https://api.apiyi.com/api/pricing", statusUrl: "https://api.apiyi.com/api/status" },
  { siteId: "deerapi", pricingUrl: "https://api.deerapi.com/api/pricing", statusUrl: "https://api.deerapi.com/api/status" },
  { siteId: "burncloud", pricingUrl: "https://ai.burncloud.com/api/pricing", statusUrl: "https://ai.burncloud.com/api/status" },
  { siteId: "tuzi", pricingUrl: "https://api.tu-zi.com/api/pricing", statusUrl: "https://api.tu-zi.com/api/status" },
  { siteId: "bianxie", pricingUrl: "https://api.bianxie.ai/api/pricing", statusUrl: "https://api.bianxie.ai/api/status" },
  { siteId: "aigcbest", pricingUrl: "https://api2.aigcbest.top/api/pricing", statusUrl: "https://api2.aigcbest.top/api/status" },
  { siteId: "n1n", pricingUrl: "https://api.n1n.ai/api/pricing", statusUrl: "https://api.n1n.ai/api/status" },
  { siteId: "xiaojing", pricingUrl: "https://open.xiaojingai.com/api/pricing", statusUrl: "https://open.xiaojingai.com/api/status" },
  { siteId: "xty", pricingUrl: "https://api.xty.app/api/pricing", statusUrl: "https://api.xty.app/api/status" },
  { siteId: "9527code", pricingUrl: "https://9527code.com/api/pricing", statusUrl: "https://9527code.com/api/status" },
  { siteId: "dragonapi", pricingUrl: "https://newapi.dragon3api.com/api/pricing", statusUrl: "https://newapi.dragon3api.com/api/status" },
  { siteId: "kksj", pricingUrl: "https://api.kksj.org/api/pricing", statusUrl: "https://api.kksj.org/api/status" },
  { siteId: "smartaipro", pricingUrl: "https://fast.smartaipro.cn/api/pricing", statusUrl: "https://fast.smartaipro.cn/api/status" },
  { siteId: "8yes", pricingUrl: "https://8yes.cc/api/pricing", statusUrl: "https://8yes.cc/api/status" },
  { siteId: "4router", pricingUrl: "https://4router.net/api/pricing", statusUrl: "https://4router.net/api/status" },
  { siteId: "180txt", pricingUrl: "https://www.180txt.cn/api/pricing", statusUrl: "https://www.180txt.cn/api/status" },
  { siteId: "franklybuilds", pricingUrl: "https://api.franklybuilds.com/api/pricing", statusUrl: "https://api.franklybuilds.com/api/status" },
  { siteId: "aifox", pricingUrl: "https://api.aifoxspa.com/api/pricing", statusUrl: "https://api.aifoxspa.com/api/status" },
  { siteId: "sudocode", pricingUrl: "https://sudocode.chat/api/pricing", statusUrl: "https://sudocode.chat/api/status" },
  { siteId: "hejuapi", pricingUrl: "https://www.hejuapi.com/api/pricing", statusUrl: "https://www.hejuapi.com/api/status" },
];

const TRANSIT_SNAPSHOT_SITES = [
  { siteId: "mfttai", snapshotUrl: "https://mfttai.com/api/public/transit/v1/snapshot" },
  { siteId: "wawazz", snapshotUrl: "https://wawazz.xyz/api/public/transit/v1/snapshot" },
  { siteId: "apinode", snapshotUrl: "https://apinode.ltd/api/public/transit/v1/snapshot" },
  { siteId: "subcallai", snapshotUrl: "https://sub.callai.one/api/public/transit/v1/snapshot" },
  { siteId: "aliuapi", snapshotUrl: "https://aliuapi.top/api/public/transit/v1/snapshot" },
  { siteId: "codex666ai", snapshotUrl: "https://codex666ai.com/api/public/transit/v1/snapshot" },
  { siteId: "neko7900", snapshotUrl: "https://790053500.com/api/public/transit/v1/snapshot" },
  { siteId: "rtoc", snapshotUrl: "https://api.rtoc.cc/api/public/transit/v1/snapshot" },
];

const siteById = (id) => SITES.find((s) => s.id === id) ?? { id, name: id, url: "", auto: false, tier: "niche" };

const num = (v) => {
  const n = typeof v === "string" ? Number.parseFloat(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
};

const cleanPosOrZero = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

async function fetchViaPython(url, accept, timeoutMs) {
  const sec = Math.max(5, Math.ceil(timeoutMs / 1000));
  const py = [
    "import sys, urllib.request, ssl",
    "ctx = ssl.create_default_context()",
    "req = urllib.request.Request(sys.argv[1], headers={'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36', 'Accept': sys.argv[2]})",
    "with urllib.request.urlopen(req, timeout=int(sys.argv[3]), context=ctx) as r:",
    "    sys.stdout.buffer.write(r.read())",
  ].join("\n");
  const { stdout } = await execFileAsync(PYTHON_BIN, ["-c", py, url, accept, String(sec)], {
    timeout: timeoutMs + 5000,
    maxBuffer: 40 * 1024 * 1024,
    encoding: "buffer",
  });
  return stdout.toString("utf-8");
}

async function fetchWithRetry(url, accept, timeoutMs) {
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
          Accept: accept,
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) return res;
      if (res.status < 429) throw new Error(`HTTP ${res.status}`);
      lastError = new Error(`HTTP ${res.status}`);
    } catch (e) {
      if (e instanceof Error && /^HTTP 4\d\d$/.test(e.message) && e.message !== "HTTP 429") throw e;
      lastError = e;
    }
    if (attempt < 1) await new Promise((r) => setTimeout(r, 600));
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function fetchJson(url, timeoutMs = 25000) {
  try {
    const res = await fetchWithRetry(url, "application/json", timeoutMs);
    return await res.json();
  } catch (e) {
    // Fallback to Python urllib for Node undici TLS/HTTP compatibility quirks
    const txt = await fetchViaPython(url, "application/json", timeoutMs);
    return JSON.parse(txt);
  }
}

async function fetchText(url, timeoutMs = 30000) {
  try {
    const res = await fetchWithRetry(url, "text/html", timeoutMs);
    return await res.text();
  } catch (e) {
    return await fetchViaPython(url, "text/html", timeoutMs);
  }
}

function unitZh(raw) {
  const u = String(raw ?? "").toLowerCase().replace(/^[\s/]+/, "").replace(/^per\s+/, "").trim();
  const map = {
    "1m tokens": "/百万 tokens", "million tokens": "/百万 tokens",
    "1m": "/百万 tokens", m: "/百万 tokens", tokens: "/百万 tokens",
    image: "/张", images: "/张", pic: "/张", "output image": "/张",
    "generated image": "/张", "1k image output": "/张（1K）",
    second: "/秒", seconds: "/秒", sec: "/秒", s: "/秒",
    "second of output video": "/秒", "video second": "/秒",
    minute: "/分钟", minutes: "/分钟",
    request: "/次", requests: "/次", run: "/次", gen: "/次生成",
    generation: "/次生成", call: "/次", video: "/个视频",
    "1000 characters": "/千字符", "thousand characters": "/千字符",
    megapixel: "/百万像素", model: "/个模型", page: "/页",
    "search unit": "/次检索", search_unit: "/次检索",
  };
  if (map[u]) return map[u];
  if (/second/.test(u)) return "/秒";
  if (/image/.test(u)) return "/张";
  if (/minute/.test(u)) return "/分钟";
  if (/token/.test(u)) return "/百万 tokens";
  if (/character/.test(u)) return "/千字符";
  if (/video/.test(u)) return "/个视频";
  if (/megapixel/.test(u)) return "/百万像素";
  if (/hour/.test(u)) return "/小时";
  if (/song|track|soundtrack/.test(u)) return "/首";
  if (/credit/.test(u)) return "/点";
  if (/lyrics/.test(u)) return "/份歌词";
  if (/voice/.test(u)) return "/个声音";
  if (/model/.test(u)) return "/个模型";
  if (/step/.test(u)) return "/步";
  if (/request|run|generation|action|unit|upload|region|extension/.test(u)) return "/次";
  return u ? `/ ${u}` : "/次";
}

function guessCategory(model) {
  const m = String(model ?? "").toLowerCase();
  if (/embedding|embed/.test(m)) return "向量";
  if (/video|kling|seedance|hailuo|sora|veo|wan|mini?max-h3|runway|pika|vidu/.test(m)) return "视频";
  if (/image|flux|seedream|nano-banana|dall|imagen|midjourney|stable-diffusion|sdxl/.test(m)) return "图片";
  if (/tts|whisper|audio|speech|voice/.test(m)) return "音频";
  return "文本";
}

function stripHtml(s) {
  return String(s ?? "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function parseTieredExpr(expr) {
  const stdMatch = String(expr).match(/tier\(\s*["']standard["']\s*,\s*([^)]*)\)/i);
  const seg = stdMatch?.[1] ?? String(expr);
  const pick = (coef) => {
    const m = seg.match(new RegExp(`\\b${coef}\\s*\\*\\s*([0-9]+(?:\\.[0-9]+)?)`, "i"));
    if (!m?.[1]) return null;
    const v = Number.parseFloat(m[1]);
    return Number.isFinite(v) && v >= 0 ? v : null;
  };
  const input = pick("p");
  if (input === null || input <= 0) return null;
  return { input, output: pick("c"), cache: pick("cr") };
}

async function fetchFx() {
  try {
    const j = await fetchJson("https://open.er-api.com/v6/latest/USD", 15000);
    const rate = num(j.rates?.CNY);
    if (!rate) throw new Error("汇率接口无 CNY 数据");
    const date = j.time_last_update_unix ? new Date(j.time_last_update_unix * 1000).toISOString().slice(0, 10) : "";
    return { rate, sourceDate: date };
  } catch {
    const j = await fetchJson("https://api.frankfurter.dev/v1/latest?base=USD&symbols=CNY", 15000);
    const rate = num(j.rates?.CNY);
    if (!rate) throw new Error("汇率接口无 CNY 数据");
    return { rate, sourceDate: j.date ?? "" };
  }
}

async function fetchOpenRouter(fx) {
  const j = await fetchJson("https://openrouter.ai/api/v1/models");
  const rows = [];
  for (const d of j.data ?? []) {
    const pricing = d.pricing ?? {};
    const prompt = num(pricing.prompt);
    const completion = num(pricing.completion);
    if (prompt === null && completion === null) continue;
    const out = d.architecture?.output_modalities ?? [];
    const category = out.includes("image") ? "图片" : out.includes("audio") ? "音频" : "文本";
    const inputUsd = prompt === null ? null : prompt * 1e6;
    const outputUsd = completion === null ? null : completion * 1e6;
    const cacheRaw = num(pricing.input_cache_read);
    const cacheUsd = cacheRaw === null ? null : cacheRaw * 1e6;
    rows.push({
      siteId: "openrouter", model: String(d.id ?? ""), vendor: String(d.name ?? "").split(":")[0] ?? "",
      category, billing: "token", unitLabel: "/百万 tokens",
      inputUsd, outputUsd, cacheUsd, flatUsd: null,
      inputCny: inputUsd === null ? null : inputUsd * fx,
      outputCny: outputUsd === null ? null : outputUsd * fx,
      cacheCny: cacheUsd === null ? null : cacheUsd * fx,
      flatCny: null, groupName: "",
      note: inputUsd === 0 && (outputUsd ?? 0) === 0 ? "免费模型（有限流）" : inputUsd === 0 ? "输入标价为 0" : "",
    });
  }
  return rows;
}

async function fetchVercel(fx) {
  const j = await fetchJson("https://ai-gateway.vercel.sh/v1/models");
  const typeMap = {
    language: "文本", image: "图片", video: "视频", embedding: "向量",
    speech: "音频", transcription: "音频", realtime: "音频",
    reranking: "重排", evaluation: "评测", extraction: "文本",
  };
  const rows = [];
  for (const d of j.data ?? []) {
    const pricing = d.pricing ?? null;
    if (!pricing) continue;
    const category = typeMap[String(d.type ?? "")] ?? "其他";
    const input = num(pricing.input);
    const output = num(pricing.output);
    const cache = num(pricing.input_cache_read);
    let billing = "token";
    let unitLabel = "/百万 tokens";
    let flatUsd = null;
    let note = pricing.input_tiers ? "阶梯价，显示基础档" : "";
    if (input === null && Array.isArray(pricing.video_duration_pricing)) {
      const costs = pricing.video_duration_pricing.map((t) => num(t.cost_per_second)).filter((v) => v !== null);
      if (costs.length) { flatUsd = Math.min(...costs); billing = "per_second"; unitLabel = "/秒"; note = "最低分辨率档价"; }
    }
    if (input === null && flatUsd === null && pricing.video_token_pricing) {
      const tiers = pricing.video_token_pricing.tiers ?? [];
      const costs = [];
      for (const t of tiers) {
        for (const key of ["no_video_input", "with_video_input"]) {
          const c = num(t[key]?.cost_per_million_tokens);
          if (c !== null && c > 0) costs.push(c);
        }
      }
      if (costs.length) {
        flatUsd = Math.min(...costs); billing = "flat"; unitLabel = "/百万视频 tokens 起";
        note = "按视频 token 计费，分辨率/是否带视频输入分档，显示最低档";
      }
    }
    if (input === null && flatUsd === null) {
      const flatFields = [
        ["image", "per_image", "/张"],
        ["speech_output_cost_per_second", "per_second", "/秒"],
        ["realtime_session_duration_cost_per_second", "per_second", "/秒"],
        ["request", "per_call", "/次"],
      ];
      for (const [k, b, u] of flatFields) {
        const n = num(pricing[k]);
        if (n !== null && n > 0) {
          flatUsd = n; billing = b; unitLabel = u;
          note = pricing.image_dimension_quality_pricing ? "基础档价，尺寸/质量分档加价" : "";
          break;
        }
      }
    }
    if (input === null && flatUsd === null) continue;
    const inputUsd = input === null ? null : input * 1e6;
    const outputUsd = output === null ? null : output * 1e6;
    const cacheUsd = cache === null ? null : cache * 1e6;
    rows.push({
      siteId: "vercel", model: String(d.id ?? ""), vendor: String(d.owned_by ?? ""),
      category, billing, unitLabel, inputUsd, outputUsd, cacheUsd, flatUsd,
      inputCny: inputUsd === null ? null : inputUsd * fx,
      outputCny: outputUsd === null ? null : outputUsd * fx,
      cacheCny: cacheUsd === null ? null : cacheUsd * fx,
      flatCny: flatUsd === null ? null : flatUsd * fx,
      groupName: "", note,
    });
  }
  return rows;
}

async function fetchNewApi(cfg, fx) {
  const [pricingJson, statusJson] = await Promise.all([
    fetchJson(cfg.pricingUrl, 25000),
    fetchJson(cfg.statusUrl, 15000).catch(() => null),
  ]);
  const status = statusJson?.data ?? {};
  const rawPrice = num(status.price);
  const rechargeRate = rawPrice !== null && rawPrice > 0 ? rawPrice : fx;
  const displayCurrency = String(status.quota_display_type ?? "USD");
  const groupRatio = pricingJson.group_ratio ?? {};
  const usableGroup = pricingJson.usable_group ?? {};
  const modelGroupRatio = pricingJson.model_group_ratio ?? {};
  const vendors = new Map();
  for (const v of pricingJson.vendors ?? []) {
    const id = num(v.id);
    if (id !== null) vendors.set(id, String(v.name ?? ""));
  }
  const rows = [];
  for (const d of pricingJson.data ?? []) {
    const model = String(d.model_name ?? "");
    if (!model) continue;
    const rawGroups = (d.enable_groups ?? []).filter(Boolean);
    const nonTest = rawGroups.filter((g) => g.toLowerCase() !== "test" && !g.includes("测试"));
    const groups = nonTest.length > 0 ? nonTest : rawGroups;
    let bestGroup = "";
    let bestRatio = 1;
    let first = true;
    for (const g of groups) {
      const r = num(modelGroupRatio[g]?.[model]) ?? num(groupRatio[g]) ?? 1;
      if (first || r < bestRatio) { bestRatio = r; bestGroup = g; first = false; }
    }
    if (!(bestRatio > 0)) bestRatio = 1;
    const discount = num(d.default_discount) ?? 1;
    const currency = String(d.price_currency ?? displayCurrency);
    const quotaType = num(d.quota_type) ?? 0;
    const notes = [];
    if (d.billing_mode === "tiered_expr") notes.push("阶梯计费，显示标准基础档");
    if (discount !== 1) notes.push(`已含 ${Math.round(discount * 100) / 10} 折`);
    if (currency === "CNY") notes.push("原价人民币，美元列为汇率换算");
    const convert = (nominal) => {
      if (currency === "CNY") {
        const cny = nominal * discount;
        return { usd: cny / fx, cny };
      }
      return { usd: nominal, cny: nominal * rechargeRate * discount };
    };
    const vendorId = num(d.vendor_id);
    const vendor = String(d.vendor_name ?? (vendorId !== null ? vendors.get(vendorId) ?? "" : ""));
    const category = num(d.model_type) === 3 ? "视频" : guessCategory(model);
    const groupLabel = bestGroup ? `${usableGroup[bestGroup] ?? bestGroup} ×${bestRatio}` : "";
    const flatBase = num(d.model_price) ?? 0;
    const useFlat = quotaType === 1 && flatBase > 0;
    if (useFlat) {
      const flatNominal = flatBase * bestRatio;
      if (flatNominal <= 0) continue;
      const { usd, cny } = convert(flatNominal);
      const perSecond = d.billing_mode === "per_second";
      rows.push({
        siteId: cfg.siteId, model, vendor, category,
        billing: perSecond ? "per_second" : "per_call",
        unitLabel: perSecond ? "/秒" : "/次",
        inputUsd: null, outputUsd: null, cacheUsd: null, flatUsd: usd,
        inputCny: null, outputCny: null, cacheCny: null, flatCny: cny,
        groupName: groupLabel, note: notes.join("；"),
      });
    } else {
      const parsed = d.billing_mode === "tiered_expr" && typeof d.billing_expr === "string"
        ? parseTieredExpr(d.billing_expr)
        : null;
      let inp, out, cache;
      if (parsed) {
        inp = convert(parsed.input * bestRatio);
        out = convert((parsed.output ?? parsed.input) * bestRatio);
        cache = parsed.cache !== null ? convert(parsed.cache * bestRatio) : null;
      } else {
        const ratio = num(d.model_ratio) ?? 0;
        if (ratio <= 0) continue;
        const inputNominal = ratio * 2 * bestRatio;
        const completionRatio = num(d.completion_ratio) ?? 1;
        const cacheRatio = num(d.cache_ratio);
        inp = convert(inputNominal);
        out = convert(inputNominal * completionRatio);
        cache = cacheRatio === null ? null : convert(inputNominal * cacheRatio);
      }
      rows.push({
        siteId: cfg.siteId, model, vendor, category,
        billing: "token", unitLabel: "/百万 tokens",
        inputUsd: inp.usd, outputUsd: out.usd, cacheUsd: cache?.usd ?? null, flatUsd: null,
        inputCny: inp.cny, outputCny: out.cny, cacheCny: cache?.cny ?? null, flatCny: null,
        groupName: groupLabel, note: notes.join("；"),
      });
    }
  }
  return rows;
}

async function fetchTransitSnapshot(cfg, fx) {
  const payload = await fetchJson(cfg.snapshotUrl, 45000);
  const billing = payload.billing ?? {};
  const mult = num(billing.recharge_multiplier);
  const cnyPerCredit = mult !== null && mult > 0 ? 1 / mult : fx;
  const groups = payload.groups ?? [];
  const nonTest = groups.filter((g) => {
    const n = String(g.name ?? "");
    return !n.toLowerCase().includes("test") && !n.includes("测试");
  });
  const activeGroups = nonTest.length > 0 ? nonTest : groups;
  const bestByModel = new Map();

  for (const g of activeGroups) {
    const gName = String(g.name ?? "default");
    const rate = num(g.rate_multiplier) ?? 1;
    if (rate <= 0) continue;
    for (const m of g.models ?? []) {
      const model = String(m.standard_model || m.raw_model || "").trim();
      if (!model) continue;
      const price = m.price ?? {};
      const vendor = String(m.platform ?? "");
      const billingMode = String(m.billing_mode ?? "token");
      const category = guessCategory(model);
      const groupName = `${gName} ×${rate}`;
      const inTok = num(price.input_usd_per_token);
      const outTok = num(price.output_usd_per_token);
      const cacheTok = num(price.cache_read_usd_per_token);
      const perReq = num(price.per_request_usd);
      if (billingMode === "per_request" || (perReq !== null && perReq > 0 && inTok === null)) {
        const flatUsd = (perReq ?? 0) * rate;
        if (flatUsd <= 0) continue;
        const flatCny = flatUsd * cnyPerCredit;
        const row = {
          siteId: cfg.siteId, model, vendor, category,
          billing: "per_call", unitLabel: "/次",
          inputUsd: null, outputUsd: null, cacheUsd: null, flatUsd,
          inputCny: null, outputCny: null, cacheCny: null, flatCny,
          groupName, note: "Sub2API 公开快照（按次）",
        };
        const cur = bestByModel.get(model);
        if (!cur || flatCny < cur.score) bestByModel.set(model, { score: flatCny, row });
      } else if (inTok !== null && inTok > 0) {
        const inputUsd = inTok * 1e6 * rate;
        const outputUsd = outTok !== null && outTok >= 0 ? outTok * 1e6 * rate : inputUsd;
        const cacheUsd = cacheTok !== null && cacheTok >= 0 ? cacheTok * 1e6 * rate : null;
        const inputCny = inputUsd * cnyPerCredit;
        const outputCny = outputUsd * cnyPerCredit;
        const cacheCny = cacheUsd !== null ? cacheUsd * cnyPerCredit : null;
        const row = {
          siteId: cfg.siteId, model, vendor, category,
          billing: "token", unitLabel: "/百万 tokens",
          inputUsd, outputUsd, cacheUsd, flatUsd: null,
          inputCny, outputCny, cacheCny, flatCny: null,
          groupName, note: "Sub2API 公开快照",
        };
        const cur = bestByModel.get(model);
        if (!cur || inputCny < cur.score) bestByModel.set(model, { score: inputCny, row });
      }
    }
  }
  return [...bestByModel.values()].map((v) => v.row);
}

async function fetchZivv() {
  const payload = await fetchJson("https://zivv.pro/api/models/hub", 25000);
  const rows = [];
  for (const item of payload.data ?? []) {
    if (String(item.deprecated_at ?? "").trim()) continue;
    const model = String(item.id || item.name || item.model || "").trim();
    if (!model) continue;
    let bestIn = null, bestOut = null, bestCache = null, bestFlat = null, bestGroup = "";
    for (const g of item.groups ?? []) {
      const gn = String(g.name ?? "");
      const mult = num(g.multiplier);
      const label = mult !== null ? `${gn} ×${mult}` : gn;
      const inR = num(g.input_rate);
      const outR = num(g.output_rate);
      const crR = num(g.cache_read_rate);
      if (inR !== null && inR > 0 && (bestIn === null || inR < bestIn)) {
        bestIn = inR; bestOut = outR !== null && outR >= 0 ? outR : inR;
        bestCache = crR !== null && crR >= 0 ? crR : null; bestGroup = label;
      }
    }
    const fixed = num(item.fixed_price);
    if (bestIn === null && fixed !== null && fixed > 0) bestFlat = fixed;
    if (bestIn !== null) {
      rows.push({
        siteId: "zivv", model, vendor: model.split(/[-/]/)[0] ?? "", category: guessCategory(model),
        billing: "token", unitLabel: "/百万 tokens",
        inputUsd: bestIn, outputUsd: bestOut, cacheUsd: bestCache, flatUsd: null,
        inputCny: bestIn, outputCny: bestOut, cacheCny: bestCache, flatCny: null,
        groupName: bestGroup, note: "充值 1:1（¥1=$1 额度）",
      });
    } else if (bestFlat !== null) {
      rows.push({
        siteId: "zivv", model, vendor: model.split(/[-/]/)[0] ?? "", category: guessCategory(model),
        billing: "per_call", unitLabel: "/次",
        inputUsd: null, outputUsd: null, cacheUsd: null, flatUsd: bestFlat,
        inputCny: null, outputCny: null, cacheCny: null, flatCny: bestFlat,
        groupName: bestGroup, note: "充值 1:1（¥1=$1 额度）",
      });
    }
  }
  return rows;
}

async function fetchOneHop() {
  const cnyPerUsd = 6.8;
  const rows = [];
  let cursor = "";
  for (let page = 0; page < 20; page++) {
    const url = `https://api.onehop.ai/public/models?locale=zh-Hans&limit=100` + (cursor ? `&cursor=${encodeURIComponent(cursor)}` : "");
    const payload = await fetchJson(url, 25000);
    const items = payload.data?.items ?? [];
    for (const item of items) {
      if (item.retired || item.comingSoon || item.available === false) continue;
      const model = String(item.fullSlug || item.modelSlug || item.displayName || "").trim();
      if (!model) continue;
      const inUsd = num(item.inputPricePer1m);
      const outUsd = num(item.outputPricePer1m);
      const cacheUsd = num(item.tokenPricingBands?.[0]?.cacheReadPricePer1m);
      if (inUsd === null || inUsd <= 0) continue;
      const outFinal = outUsd !== null && outUsd >= 0 ? outUsd : inUsd;
      rows.push({
        siteId: "onehop", model, vendor: String(item.provider ?? item.authorSlug ?? ""),
        category: guessCategory(model), billing: "token", unitLabel: "/百万 tokens",
        inputUsd: inUsd, outputUsd: outFinal, cacheUsd: cacheUsd !== null && cacheUsd >= 0 ? cacheUsd : null, flatUsd: null,
        inputCny: inUsd * cnyPerUsd, outputCny: outFinal * cnyPerUsd,
        cacheCny: cacheUsd !== null && cacheUsd >= 0 ? cacheUsd * cnyPerUsd : null, flatCny: null,
        groupName: String(item.source ?? ""), note: "人民币按站方充值汇率 ¥6.8/$ 折算",
      });
    }
    const next = payload.data?.nextCursor;
    if (!next || items.length === 0) break;
    cursor = String(next);
  }
  return rows;
}

async function fetchFal(fx) {
  const first = await fetchJson("https://fal.ai/api/models?page=1");
  const pages = Math.min(first.pages ?? 1, 40);
  const items = [...(first.items ?? [])];
  for (let start = 2; start <= pages; start += 8) {
    const batch = [];
    for (let p = start; p < Math.min(start + 8, pages + 1); p++) batch.push(fetchJson(`https://fal.ai/api/models?page=${p}`));
    for (const r of await Promise.allSettled(batch)) if (r.status === "fulfilled") items.push(...(r.value.items ?? []));
  }
  const catMap = {
    "text-to-image": "图片", "image-to-image": "图片",
    "text-to-video": "视频", "image-to-video": "视频", "video-to-video": "视频",
    "text-to-audio": "音频", "text-to-speech": "音频", "speech-to-text": "音频",
    llm: "文本", vision: "文本",
  };
  const rows = [];
  for (const item of items) {
    const text = item.pricingInfoOverride;
    if (!text || !item.id) continue;
    const category = catMap[item.category ?? ""] ?? "其他";
    const tokenMatch = text.match(/\$([\d.]+)\**\s*input[^\n$]*\$([\d.]+)\**\s*output/i);
    if (/per 1M/i.test(text) && tokenMatch) {
      const inputUsd = Number.parseFloat(tokenMatch[1] ?? "");
      const outputUsd = Number.parseFloat(tokenMatch[2] ?? "");
      if (Number.isFinite(inputUsd)) {
        rows.push({
          siteId: "fal", model: item.id, vendor: item.modelLab ?? "", category,
          billing: "token", unitLabel: "/百万 tokens",
          inputUsd, outputUsd: Number.isFinite(outputUsd) ? outputUsd : null, cacheUsd: null, flatUsd: null,
          inputCny: inputUsd * fx, outputCny: Number.isFinite(outputUsd) ? outputUsd * fx : null, cacheCny: null, flatCny: null,
          groupName: "", note: "价格说明文本解析，分辨率等加价未计",
        });
        continue;
      }
    }
    const flatMatch = text.match(/\*\*\$([\d.]+)\*\*\s*per\s+([a-z][a-z ]*?)(?:\.|,| for|$)/i)
      ?? text.match(/\$([\d.]+)\s*per\s+([a-z][a-z ]*?)(?:\.|,| for|$)/i);
    if (!flatMatch) continue;
    const flatUsd = Number.parseFloat(flatMatch[1] ?? "");
    if (!Number.isFinite(flatUsd) || flatUsd <= 0) continue;
    const unit = (flatMatch[2] ?? "").trim();
    rows.push({
      siteId: "fal", model: item.id, vendor: item.modelLab ?? "", category,
      billing: /second/.test(unit) ? "per_second" : /image/.test(unit) ? "per_image" : "flat",
      unitLabel: unitZh(unit), inputUsd: null, outputUsd: null, cacheUsd: null, flatUsd,
      inputCny: null, outputCny: null, cacheCny: null, flatCny: flatUsd * fx,
      groupName: "", note: "价格说明文本解析，分辨率等加价未计",
    });
  }
  return rows;
}

async function fetchApimart(fx) {
  const html = await fetchText("https://apimart.ai/pricing", 40000);
  const rows = [];
  for (const section of html.split(/<h3[^>]*>/).slice(1)) {
    const nameEnd = section.indexOf("</h3>");
    if (nameEnd < 0) continue;
    const model = stripHtml(section.slice(0, nameEnd));
    if (!model) continue;
    const tableEnd = section.indexOf("</table>");
    const body = tableEnd >= 0 ? section.slice(nameEnd, tableEnd) : section.slice(nameEnd, nameEnd + 20000);
    for (const trMatch of body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
      const text = stripHtml(trMatch[1] ?? "");
      const priceMatch = text.match(/~\$([\d.]+)\s*\/\s*([A-Za-z]+)/);
      if (!priceMatch) continue;
      const flatUsd = Number.parseFloat(priceMatch[1] ?? "");
      if (!Number.isFinite(flatUsd) || flatUsd <= 0) continue;
      const unit = priceMatch[2] ?? "";
      const spec = text.split(/\s+[\d.]+\s+Credits/)[0]?.trim() ?? "";
      rows.push({
        siteId: "apimart",
        model: spec && spec.toLowerCase() !== "default" ? `${model} · ${spec}` : model,
        vendor: "", category: guessCategory(model),
        billing: /sec/i.test(unit) ? "per_second" : /pic|image/i.test(unit) ? "per_image" : "flat",
        unitLabel: unitZh(unit), inputUsd: null, outputUsd: null, cacheUsd: null, flatUsd,
        inputCny: null, outputCny: null, cacheCny: null, flatCny: flatUsd * fx,
        groupName: "", note: "价格页解析的当前价（Credits 折算），会员档价未计",
      });
      if (rows.length >= 500) return rows;
    }
  }
  if (!rows.length) throw new Error("价格页解析出 0 行，页面结构可能已变");
  return rows;
}

async function fetch302(fx) {
  const catMap = {
    LLM: "文本", "Video Generation": "视频", "Image Generations": "图片",
    "Image Processing": "图片", "Audio-Video Processing": "音频",
    "Data Processing": "文本", "RAG-related": "向量",
  };
  const products = [];
  for (let page = 1; page <= 10; page++) {
    const j = await fetchJson(`https://api.302.ai/products/price?page=${page}&page_size=300&lang=zh-CN`, 40000);
    const batch = j.data?.products ?? [];
    products.push(...batch);
    if (!batch.length || products.length >= (j.data?.total_count ?? 0)) break;
  }
  const rows = [];
  const seen = new Set();
  for (const product of products) {
    const name = String(product.name ?? "");
    if (!name) continue;
    const category = catMap[String(product.tag ?? "")] ?? guessCategory(name);
    const infos = product.price_info ?? [];
    for (const info of infos) {
      const input = num(info.platform_input_price) ?? 0;
      const output = num(info.platform_output_price) ?? 0;
      const rate = num(info.rate) ?? 1;
      const suffix = String(info.suffix ?? "");
      const special = String(info.special_pricing ?? "");
      const desc = String(info.description ?? "").trim();
      const infoName = String(info.name ?? "").trim();
      if (/task query|fetch task|get task|query results|task result|download|status inquiry|retrieval task|query .*status|fetch results/i.test(`${infoName} ${desc}`)) continue;
      const label = desc && desc !== "-" && desc !== name ? `${name} · ${desc}` : infoName && infoName !== name && infos.length > 1 ? `${name} · ${infoName}` : name;
      const notes = [];
      if (rate !== 1) notes.push(`已含 ${Math.round(rate * 100) / 10} 折`);
      const push = (row) => { if (!seen.has(row.model)) { seen.add(row.model); rows.push(row); } };
      const base = { siteId: "302ai", model: label, vendor: String(product.brand ?? ""), category, groupName: "" };
      if (suffix === "1M tokens" && (input > 0 || output > 0)) {
        push({
          ...base, billing: "token", unitLabel: "/百万 tokens",
          inputUsd: input > 0 ? input : null, outputUsd: output > 0 ? output : null, cacheUsd: null, flatUsd: null,
          inputCny: input > 0 ? input * fx : null, outputCny: output > 0 ? output * fx : null, cacheCny: null, flatCny: null,
          note: notes.join("；"),
        });
      } else if (suffix && (output > 0 || input > 0)) {
        const flatUsd = output > 0 ? output : input;
        push({
          ...base, billing: suffix === "second" ? "per_second" : suffix === "image" ? "per_image" : "per_call",
          unitLabel: unitZh(suffix), inputUsd: null, outputUsd: null, cacheUsd: null, flatUsd,
          inputCny: null, outputCny: null, cacheCny: null, flatCny: flatUsd * fx, note: notes.join("；"),
        });
      } else if (special) {
        const token = special.match(/USD\s*([\d.]+)\s*in\s*\/\s*([\d.]+)\s*out/i);
        const flat = special.match(/USD\s*([\d.]+)\s*per\s+(.+)$/i);
        if (token) {
          const inputUsd = Number.parseFloat(token[1] ?? "");
          const outputUsd = Number.parseFloat(token[2] ?? "");
          if (inputUsd > 0) push({
            ...base, billing: "token", unitLabel: "/百万 tokens",
            inputUsd, outputUsd: outputUsd > 0 ? outputUsd : null, cacheUsd: null, flatUsd: null,
            inputCny: inputUsd * fx, outputCny: outputUsd > 0 ? outputUsd * fx : null, cacheCny: null, flatCny: null,
            note: /^from/i.test(special) ? "起价（站方文字标价）" : "站方文字标价",
          });
        } else if (flat) {
          const flatUsd = Number.parseFloat(flat[1] ?? "");
          if (flatUsd > 0) push({
            ...base, billing: "flat", unitLabel: unitZh(flat[2] ?? ""),
            inputUsd: null, outputUsd: null, cacheUsd: null, flatUsd,
            inputCny: null, outputCny: null, cacheCny: null, flatCny: flatUsd * fx, note: "站方文字标价",
          });
        }
      }
    }
  }
  if (!rows.length) throw new Error("公开价格接口返回 0 行可用价");
  return rows;
}

async function fetchLmuai(fx) {
  const html = await fetchText("https://api.lmuai.ai/models", 40000);
  const byModel = new Map();
  for (const tr of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const cells = [...(tr[1] ?? "").matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => stripHtml(c[1] ?? ""));
    if (cells.length < 4) continue;
    const model = (cells[0] ?? "").replace(/（[^）]*）\s*$/, "").trim();
    const vendor = cells[1] ?? "";
    const inCell = cells[2] ?? "";
    const outCell = cells[3] ?? "";
    if (!model) continue;
    const inMatch = inCell.match(/¥\s*([\d.]+)\s*(?:\/\s*(.+))?/);
    if (!inMatch) continue;
    const inCny = Number.parseFloat(inMatch[1] ?? "");
    if (!(inCny > 0)) continue;
    const flatUnit = (inMatch[2] ?? "").trim();
    const outMatch = outCell.match(/¥\s*([\d.]+)/);
    const outCny = outMatch ? Number.parseFloat(outMatch[1] ?? "") : null;
    const row = flatUnit
      ? {
          siteId: "lmuai", model, vendor,
          category: flatUnit.includes("张") ? "图片" : flatUnit.includes("字符") ? "音频" : guessCategory(model),
          billing: flatUnit.includes("张") ? "per_image" : "flat", unitLabel: `/${flatUnit}`,
          inputUsd: null, outputUsd: null, cacheUsd: null, flatUsd: inCny / fx,
          inputCny: null, outputCny: null, cacheCny: null, flatCny: inCny,
          groupName: "", note: "原价人民币（模型广场最低价），美元列为汇率换算",
        }
      : {
          siteId: "lmuai", model, vendor,
          category: /embedding/.test(model.toLowerCase()) ? "向量" : guessCategory(model),
          billing: "token", unitLabel: "/百万 tokens",
          inputUsd: inCny / fx, outputUsd: outCny ? outCny / fx : null, cacheUsd: null, flatUsd: null,
          inputCny: inCny, outputCny: outCny, cacheCny: null, flatCny: null,
          groupName: "", note: "原价人民币（模型广场最低价），美元列为汇率换算",
        };
    const prev = byModel.get(model);
    const price = row.inputCny ?? row.flatCny ?? Infinity;
    const prevPrice = prev ? (prev.inputCny ?? prev.flatCny ?? Infinity) : Infinity;
    if (!prev || price < prevPrice) byModel.set(model, row);
  }
  const rows = [...byModel.values()];
  if (!rows.length) throw new Error("模型广场解析出 0 行，页面结构可能已变");
  return rows;
}

async function fetchAihubmix(fx) {
  const j = await fetchJson("https://aihubmix.com/api/v1/models", 40000);
  const rows = [];
  for (const d of j.data ?? []) {
    if (d.retire_stage === "deprecated") continue;
    const model = String(d.model_id ?? "");
    if (!model) continue;
    const types = String(d.types ?? "");
    const category = types.includes("video") ? "视频" : types.includes("image") ? "图片" : types.includes("embedding") ? "向量" : /tts|stt|t2a/.test(types) ? "音频" : types.includes("llm") || types.includes("ocr") ? "文本" : "其他";
    const vendor = String(d.vendor ?? "");
    const pricing = d.pricing ?? {};
    const input = num(pricing.input) ?? 0;
    const output = num(pricing.output) ?? 0;
    const cache = num(pricing.cache_read);
    if (input > 0) {
      rows.push({
        siteId: "aihubmix", model, vendor, category, billing: "token", unitLabel: "/百万 tokens",
        inputUsd: input, outputUsd: output > 0 ? output : null, cacheUsd: cache !== null && cache > 0 ? cache : null, flatUsd: null,
        inputCny: input * fx, outputCny: output > 0 ? output * fx : null, cacheCny: cache !== null && cache > 0 ? cache * fx : null, flatCny: null,
        groupName: "", note: Array.isArray(pricing.tiers) && pricing.tiers.length ? "长上下文分档，显示基础档" : "",
      });
      continue;
    }
    const lines = (d.pricing_lines ?? []).filter((l) => (num(l.cost_usd) ?? 0) > 0 && l.billable !== "web_search_requests" && l.billable !== "upstream_cost" && l.unit !== "million_tokens");
    if (!lines.length) {
      if (/-free$/.test(model)) {
        rows.push({
          siteId: "aihubmix", model, vendor, category, billing: "token", unitLabel: "/百万 tokens",
          inputUsd: 0, outputUsd: 0, cacheUsd: null, flatUsd: null,
          inputCny: 0, outputCny: 0, cacheCny: null, flatCny: null, groupName: "", note: "免费模型（有限流）",
        });
      }
      continue;
    }
    const priority = ["image_generation", "video_generation", "generate", "audio_generation", "audio_input_seconds", "input_characters"];
    lines.sort((a, b) => {
      const pa = priority.indexOf(String(a.billable));
      const pb = priority.indexOf(String(b.billable));
      return (pa < 0 ? 99 : pa) - (pb < 0 ? 99 : pb);
    });
    const primary = String(lines[0]?.billable ?? "");
    const variants = lines.filter((l) => String(l.billable) === primary);
    const best = variants.reduce((a, b) => ((num(a.cost_usd) ?? 0) <= (num(b.cost_usd) ?? 0) ? a : b));
    let flatUsd = num(best.cost_usd) ?? 0;
    const unit = String(best.unit ?? "");
    let unitLabel = unitZh(unit);
    if (unit === "character") { flatUsd *= 1000; unitLabel = "/千字符"; }
    if (unit === "unit") { flatUsd *= 10000; unitLabel = "/万计费单位"; }
    if (unit === "token") { flatUsd *= 1e6; unitLabel = "/百万 tokens"; }
    if (unit === "megapixel") unitLabel = "/百万像素";
    if (unit === "page") unitLabel = "/页";
    if (unit === "search_unit") unitLabel = "/次检索";
    rows.push({
      siteId: "aihubmix", model, vendor, category,
      billing: unit === "second" ? "per_second" : unit === "image" ? "per_image" : "flat",
      unitLabel, inputUsd: null, outputUsd: null, cacheUsd: null, flatUsd,
      inputCny: null, outputCny: null, cacheCny: null, flatCny: flatUsd * fx,
      groupName: "", note: variants.length > 1 ? "多档位（分辨率等），显示最低档起价" : "",
    });
  }
  if (!rows.length) throw new Error("公开模型接口返回 0 行可用价");
  return rows;
}

async function fetchPolo(fx) {
  const res = await fetchWithRetry("https://poloapi.com/js/model-pricing.json", "application/json", 30000);
  const lastModified = res.headers.get("last-modified");
  const fileDate = lastModified ? new Date(lastModified).toISOString().slice(0, 10) : "";
  const data = await res.json();
  const rows = [];
  const note = `官网标价，分组折扣未公开${fileDate ? `；价格文件更新于 ${fileDate}` : ""}`;
  for (const d of data) {
    const model = String(d.model_name ?? "");
    if (!model) continue;
    const groups = d.enable_groups ?? [];
    const groupName = groups.length ? `${groups.length} 个分组` : "";
    if ((num(d.quota_type) ?? 0) === 1) {
      const flatUsd = num(d.model_price) ?? 0;
      if (flatUsd <= 0) continue;
      rows.push({
        siteId: "poloapi", model, vendor: "", category: guessCategory(model),
        billing: "per_call", unitLabel: "/次",
        inputUsd: null, outputUsd: null, cacheUsd: null, flatUsd,
        inputCny: null, outputCny: null, cacheCny: null, flatCny: flatUsd * fx, groupName, note,
      });
    } else {
      const ratio = num(d.model_ratio) ?? 0;
      if (ratio <= 0) continue;
      const inputUsd = ratio * 2;
      const outputUsd = inputUsd * (num(d.completion_ratio) ?? 1);
      const cacheRatio = num(d.cache_ratio);
      const cacheUsd = cacheRatio === null ? null : inputUsd * cacheRatio;
      rows.push({
        siteId: "poloapi", model, vendor: "", category: guessCategory(model),
        billing: "token", unitLabel: "/百万 tokens",
        inputUsd, outputUsd, cacheUsd, flatUsd: null,
        inputCny: inputUsd * fx, outputCny: outputUsd * fx, cacheCny: cacheUsd === null ? null : cacheUsd * fx, flatCny: null,
        groupName, note,
      });
    }
  }
  if (!rows.length) throw new Error("公开价格文件返回 0 行");
  return rows;
}

async function fetchWavespeed(fx) {
  const rows = [];
  for (let page = 1; page <= 20; page++) {
    const j = await fetchJson(`https://wavespeed.ai/api/models?page=${page}&page_size=200`, 30000);
    const items = j.items ?? [];
    for (const item of items) {
      const model = String(item.model_name ?? "");
      const micro = num(item.min_price) ?? num(item.base_price) ?? 0;
      if (!model || micro <= 0) continue;
      const discount = num(item.discount_rate) ?? 100;
      const flatUsd = (micro / 1e6) * (discount / 100);
      const type = String(item.type ?? "");
      const category = /video/.test(type) ? "视频" : /image|3d/.test(type) ? "图片" : /speech|audio|music|voice|lyrics|sound/.test(type) ? "音频" : type === "llm" ? "文本" : "其他";
      rows.push({
        siteId: "wavespeed", model, vendor: model.split("/")[0] ?? "", category,
        billing: item.price_unit === "second" ? "per_second" : "per_call",
        unitLabel: item.price_unit === "second" ? "/秒" : "/次",
        inputUsd: null, outputUsd: null, cacheUsd: null, flatUsd,
        inputCny: null, outputCny: null, cacheCny: null, flatCny: flatUsd * fx,
        groupName: type, note: discount < 100 ? `最低档起价，已含 ${discount / 10} 折` : "最低档起价",
      });
    }
    if (!items.length || rows.length >= (j.total ?? 0)) break;
  }
  if (!rows.length) throw new Error("公开模型目录返回 0 行");
  return rows;
}

async function fetchKie(fx) {
  let html = await fetchText("https://kie.ai/pricing", 40000);
  let match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  let index = match?.[1] ? (JSON.parse(match[1]).props?.pageProps?.pricingIndex?.rows ?? []) : [];
  if (!index.length) {
    html = await fetchViaPython("https://kie.ai/pricing", "text/html", 40000);
    match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    index = match?.[1] ? (JSON.parse(match[1]).props?.pageProps?.pricingIndex?.rows ?? []) : [];
  }
  if (!match?.[1]) throw new Error("价格页没有内嵌数据，结构可能已变");
  const rows = [];
  for (const r of index) {
    const model = String(r.name ?? "").trim();
    const flatUsd = num(r.fromUsd) ?? 0;
    if (!model || flatUsd <= 0) continue;
    const unit = String(r.unit ?? "");
    const variants = num(r.variants) ?? 1;
    const category = /image|megapixel/.test(unit) ? "图片" : /second|video|minute/.test(unit) ? (guessCategory(model) === "音频" ? "音频" : "视频") : /character/.test(unit) ? "音频" : /token/.test(unit) ? "文本" : guessCategory(model);
    rows.push({
      siteId: "kie", model, vendor: "", category,
      billing: /second/.test(unit) ? "per_second" : /image/.test(unit) ? "per_image" : "flat",
      unitLabel: `${unitZh(unit)} 起`, inputUsd: null, outputUsd: null, cacheUsd: null, flatUsd,
      inputCny: null, outputCny: null, cacheCny: null, flatCny: flatUsd * fx,
      groupName: "", note: `${variants} 个档位的最低起价（credits 折算）${/token/.test(unit) ? "，起价可能是缓存档，不等于输入价" : ""}`,
    });
  }
  if (!rows.length) throw new Error("价格索引解析出 0 行");
  return rows;
}

async function fetchReplicate(fx) {
  const html = await fetchText("https://replicate.com/pricing", 40000);
  const rows = [];
  const seen = new Set();
  for (const card of html.matchAll(/<a href="https:\/\/replicate\.com\/([a-z0-9-]+\/[a-z0-9._-]+)"[\s\S]*?<\/a>/g)) {
    const model = card[1] ?? "";
    if (!model || seen.has(model) || model.startsWith("docs/")) continue;
    const text = stripHtml(card[0]);
    const prices = [...text.matchAll(/\$([\d.]+)\s*\/\s*([a-z][a-z ]*?)(?=\s*\$|\s*$)/g)];
    if (!prices.length) continue;
    seen.add(model);
    const tokenIn = prices.find((p) => /million input tokens/.test(p[2] ?? ""));
    const tokenOut = prices.find((p) => /thousand output tokens/.test(p[2] ?? ""));
    if (tokenIn) {
      const inputUsd = Number.parseFloat(tokenIn[1] ?? "");
      const outputUsd = tokenOut ? Number.parseFloat(tokenOut[1] ?? "") * 1000 : null;
      rows.push({
        siteId: "replicate", model, vendor: model.split("/")[0] ?? "", category: "文本",
        billing: "token", unitLabel: "/百万 tokens",
        inputUsd, outputUsd, cacheUsd: null, flatUsd: null,
        inputCny: inputUsd * fx, outputCny: outputUsd === null ? null : outputUsd * fx, cacheCny: null, flatCny: null,
        groupName: "", note: "价格页示例模型，非全量目录",
      });
      continue;
    }
    const first = prices[0];
    if (!first) continue;
    let flatUsd = Number.parseFloat(first[1] ?? "");
    let unit = (first[2] ?? "").trim();
    if (/thousand output images/.test(unit)) { flatUsd /= 1000; unit = "output image"; }
    if (!(flatUsd > 0)) continue;
    rows.push({
      siteId: "replicate", model, vendor: model.split("/")[0] ?? "",
      category: /video/.test(unit) ? "视频" : "图片",
      billing: /second/.test(unit) ? "per_second" : "per_image",
      unitLabel: unitZh(unit), inputUsd: null, outputUsd: null, cacheUsd: null, flatUsd,
      inputCny: null, outputCny: null, cacheCny: null, flatCny: flatUsd * fx,
      groupName: "", note: "价格页示例模型，非全量目录",
    });
  }
  const text = stripHtml(html);
  for (const m of text.matchAll(/((?:\d+x\s+)?(?:Nvidia\s+[A-Z0-9]+(?:\s*\(\d+GB\))?\s+GPU|CPU))\s+((?:gpu|cpu)[a-z0-9-]*)\s+\$\s*([\d.]+)\s*\/sec/g)) {
    const model = `硬件 · ${m[1]}（${m[2]}）`;
    if (seen.has(model)) continue;
    seen.add(model);
    const flatUsd = Number.parseFloat(m[3] ?? "");
    if (!(flatUsd > 0)) continue;
    rows.push({
      siteId: "replicate", model, vendor: "Replicate", category: "算力",
      billing: "per_second", unitLabel: "/秒",
      inputUsd: null, outputUsd: null, cacheUsd: null, flatUsd,
      inputCny: null, outputCny: null, cacheCny: null, flatCny: flatUsd * fx,
      groupName: "", note: `硬件运行时计费，约 $${(flatUsd * 3600).toFixed(2)}/小时`,
    });
  }
  if (!rows.length) throw new Error("价格页解析出 0 行，结构可能已变");
  return rows;
}

// ---------- Persistence helpers ----------

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf-8"));
  } catch {
    return fallback;
  }
}

function csvEsc(v) {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function writeCsv(file, headers, rows) {
  const lines = [headers.join(",")];
  for (const r of rows) {
    lines.push(headers.map((h) => csvEsc(r[h])).join(","));
  }
  fs.writeFileSync(file, "\uFEFF" + lines.join("\r\n"), "utf-8");
}

function syncSqlite(pricesRows, statusRows, fxRow, overrideRows) {
  const pyCode = `
import sqlite3, json, sys, pathlib
data_dir = pathlib.Path(sys.argv[1])
db_path = data_dir / "app.db"
conn = sqlite3.connect(str(db_path))
cur = conn.cursor()
cur.execute("""CREATE TABLE IF NOT EXISTS prices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site_id TEXT NOT NULL, site_name TEXT NOT NULL, site_url TEXT NOT NULL,
  model TEXT NOT NULL, vendor TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '文本',
  billing TEXT NOT NULL DEFAULT 'token', unit_label TEXT NOT NULL DEFAULT '',
  input_usd REAL, output_usd REAL, cache_usd REAL, flat_usd REAL,
  input_cny REAL, output_cny REAL, cache_cny REAL, flat_cny REAL,
  group_name TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', fetched_at INTEGER NOT NULL
)""")
cur.execute("""CREATE TABLE IF NOT EXISTS site_status (
  site_id TEXT PRIMARY KEY, state TEXT NOT NULL DEFAULT 'never',
  model_count INTEGER NOT NULL DEFAULT 0, message TEXT NOT NULL DEFAULT '', fetched_at INTEGER
)""")
cur.execute("""CREATE TABLE IF NOT EXISTS fx_rate (
  id INTEGER PRIMARY KEY, rate REAL NOT NULL, source_date TEXT NOT NULL DEFAULT '', fetched_at INTEGER NOT NULL
)""")
cur.execute("""CREATE TABLE IF NOT EXISTS price_overrides (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  site_id TEXT NOT NULL, model TEXT NOT NULL,
  input_usd REAL, output_usd REAL, cache_usd REAL, flat_usd REAL,
  input_cny REAL, output_cny REAL, cache_cny REAL, flat_cny REAL,
  updated_at INTEGER NOT NULL
)""")

prices = json.loads((data_dir / "app-prices.json").read_text(encoding="utf-8"))
statuses = json.loads((data_dir / "app-site_status.json").read_text(encoding="utf-8"))
fx_list = json.loads((data_dir / "app-fx_rate.json").read_text(encoding="utf-8"))
overrides = json.loads((data_dir / "app-price_overrides.json").read_text(encoding="utf-8"))

cur.execute("DELETE FROM prices")
cur.executemany(
  "INSERT INTO prices (id,site_id,site_name,site_url,model,vendor,category,billing,unit_label,input_usd,output_usd,cache_usd,flat_usd,input_cny,output_cny,cache_cny,flat_cny,group_name,note,fetched_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  [(r["id"], r["site_id"], r["site_name"], r["site_url"], r["model"], r["vendor"], r["category"], r["billing"], r["unit_label"],
    r["input_usd"], r["output_usd"], r["cache_usd"], r["flat_usd"], r["input_cny"], r["output_cny"], r["cache_cny"], r["flat_cny"],
    r["group_name"], r["note"], r["fetched_at"]) for r in prices]
)
cur.execute("DELETE FROM site_status")
cur.executemany(
  "INSERT INTO site_status (site_id,state,model_count,message,fetched_at) VALUES (?,?,?,?,?)",
  [(s["site_id"], s["state"], s["model_count"], s["message"], s["fetched_at"]) for s in statuses]
)
cur.execute("DELETE FROM fx_rate")
cur.executemany(
  "INSERT INTO fx_rate (id,rate,source_date,fetched_at) VALUES (?,?,?,?)",
  [(f["id"], f["rate"], f["source_date"], f["fetched_at"]) for f in fx_list]
)
cur.execute("DELETE FROM price_overrides")
cur.executemany(
  "INSERT INTO price_overrides (site_id,model,input_usd,output_usd,cache_usd,flat_usd,input_cny,output_cny,cache_cny,flat_cny,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
  [(o["site_id"], o["model"], o["input_usd"], o["output_usd"], o["cache_usd"], o["flat_usd"],
    o["input_cny"], o["output_cny"], o["cache_cny"], o["flat_cny"], o["updated_at"]) for o in overrides]
)
conn.commit()
conn.close()
`;
  if (SKIP_SQLITE) return;
  const r = spawnSync(PYTHON_BIN, ["-c", pyCode, DATA_DIR], { encoding: "utf-8" });
  if (r.status !== 0) {
    console.warn("[warn] sqlite sync failed:", (r.stderr || r.stdout || "").slice(0, 300));
  }
}

export function writeSnapshotJs() {
  const dash = loadDashboard();
  fs.mkdirSync(path.dirname(SNAPSHOT_JS), { recursive: true });
  fs.writeFileSync(SNAPSHOT_JS, "window.__INITIAL_DASHBOARD__ = " + JSON.stringify(dash) + ";\n", "utf-8");
}

function persistAll(pricesRows, statusRows, fxRow, overrideRows) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(PRICES_JSON, JSON.stringify(pricesRows, null, 2), "utf-8");
  fs.writeFileSync(STATUS_JSON, JSON.stringify(statusRows, null, 2), "utf-8");
  fs.writeFileSync(FX_JSON, JSON.stringify([fxRow], null, 2), "utf-8");
  fs.writeFileSync(OVERRIDES_JSON, JSON.stringify(overrideRows, null, 2), "utf-8");

  writeCsv(PRICES_CSV, [
    "id", "site_id", "site_name", "site_url", "model", "vendor", "category", "billing", "unit_label",
    "input_usd", "output_usd", "cache_usd", "flat_usd", "input_cny", "output_cny", "cache_cny", "flat_cny",
    "group_name", "note", "fetched_at",
  ], pricesRows);
  writeCsv(STATUS_CSV, ["site_id", "state", "model_count", "message", "fetched_at"], statusRows);
  writeCsv(FX_CSV, ["id", "rate", "source_date", "fetched_at"], [fxRow]);

  syncSqlite(pricesRows, statusRows, fxRow, overrideRows);
  writeSnapshotJs();
}

export function loadDashboard() {
  const pricesRaw = readJson(PRICES_JSON, []);
  const statusRaw = readJson(STATUS_JSON, []);
  const fxRaw = readJson(FX_JSON, []);
  const overridesRaw = readJson(OVERRIDES_JSON, []);
  const statusById = new Map(statusRaw.map((s) => [s.site_id, s]));
  const overrideByKey = new Map(overridesRaw.map((o) => [`${o.site_id}|${o.model}`, o]));
  const fx = fxRaw[0] ?? null;
  const lastFetch = Math.max(0, ...statusRaw.map((s) => s.fetched_at ?? 0));

  const prices = pricesRaw
    .map((r) => {
      const o = overrideByKey.get(`${r.site_id}|${r.model}`);
      return {
        siteId: r.site_id,
        siteName: r.site_name,
        siteUrl: r.site_url,
        model: r.model,
        vendor: r.vendor ?? "",
        category: r.category ?? "文本",
        billing: r.billing ?? "token",
        unitLabel: r.unit_label ?? "",
        inputUsd: o ? o.input_usd : r.input_usd,
        outputUsd: o ? o.output_usd : r.output_usd,
        cacheUsd: o ? o.cache_usd : r.cache_usd,
        flatUsd: o ? o.flat_usd : r.flat_usd,
        inputCny: o ? o.input_cny : r.input_cny,
        outputCny: o ? o.output_cny : r.output_cny,
        cacheCny: o ? o.cache_cny : r.cache_cny,
        flatCny: o ? o.flat_cny : r.flat_cny,
        groupName: r.group_name ?? "",
        note: r.note ?? "",
        fetchedAt: r.fetched_at ?? 0,
        manuallyEdited: Boolean(o),
        overrideUpdatedAt: o?.updated_at ?? null,
      };
    })
    .sort((a, b) => a.siteName.localeCompare(b.siteName, "zh-CN") || a.model.localeCompare(b.model));

  return {
    fxRate: fx?.rate ?? null,
    fxDate: fx?.source_date ?? "",
    fxFetchedAt: fx?.fetched_at ?? null,
    stale: prices.length === 0 || Date.now() - lastFetch > 60 * 60 * 1000 || SITES.some((s) => s.auto && !statusById.has(s.id)),
    sites: SITES.map((site) => {
      const st = statusById.get(site.id);
      return {
        id: site.id,
        name: site.name,
        url: site.url,
        auto: site.auto,
        tier: site.tier ?? "niche",
        state: st?.state ?? "never",
        modelCount: st?.model_count ?? 0,
        message: [st?.message ?? "", site.caveat ?? ""].filter(Boolean).join(" "),
        fetchedAt: st?.fetched_at ?? null,
      };
    }),
    prices,
  };
}

export function saveOverride(args) {
  if (!SITES.some((s) => s.id === args.siteId && s.auto)) {
    throw new Error("未知站点，无法保存修正价");
  }
  const fields = [args.inputUsd, args.outputUsd, args.cacheUsd, args.flatUsd];
  if (!fields.some((v) => typeof v === "number" && Number.isFinite(v) && v >= 0)) {
    throw new Error("至少填写一个非负价格");
  }
  const overrides = readJson(OVERRIDES_JSON, []);
  const now = Date.now();
  const next = {
    site_id: args.siteId,
    model: args.model,
    input_usd: cleanPosOrZero(args.inputUsd),
    output_usd: cleanPosOrZero(args.outputUsd),
    cache_usd: cleanPosOrZero(args.cacheUsd),
    flat_usd: cleanPosOrZero(args.flatUsd),
    input_cny: cleanPosOrZero(args.inputCny),
    output_cny: cleanPosOrZero(args.outputCny),
    cache_cny: cleanPosOrZero(args.cacheCny),
    flat_cny: cleanPosOrZero(args.flatCny),
    updated_at: now,
  };
  const idx = overrides.findIndex((o) => o.site_id === args.siteId && o.model === args.model);
  if (idx >= 0) overrides[idx] = next;
  else overrides.push(next);
  fs.writeFileSync(OVERRIDES_JSON, JSON.stringify(overrides, null, 2), "utf-8");
  syncSqlite(readJson(PRICES_JSON, []), readJson(STATUS_JSON, []), readJson(FX_JSON, [{}])[0] ?? { id: 1, rate: 6.6887, source_date: "", fetched_at: now }, overrides);
  writeSnapshotJs();
  return { ok: true, updatedAt: now };
}

export function clearOverride(args) {
  const overrides = readJson(OVERRIDES_JSON, []).filter((o) => !(o.site_id === args.siteId && o.model === args.model));
  fs.writeFileSync(OVERRIDES_JSON, JSON.stringify(overrides, null, 2), "utf-8");
  syncSqlite(readJson(PRICES_JSON, []), readJson(STATUS_JSON, []), readJson(FX_JSON, [{}])[0] ?? { id: 1, rate: 6.6887, source_date: "", fetched_at: Date.now() }, overrides);
  writeSnapshotJs();
  return { ok: true };
}


function loadSeedFromSnapshot() {
  try {
    if (!fs.existsSync(SNAPSHOT_JS)) return null;
    const raw = fs.readFileSync(SNAPSHOT_JS, "utf-8");
    const m = raw.match(/^window\.__INITIAL_DASHBOARD__\s*=\s*([\s\S]*);\s*$/);
    if (!m) return null;
    const d = JSON.parse(m[1]);
    const prices = (d.prices || []).map((p, i) => ({
      id: i + 1,
      site_id: p.siteId, site_name: p.siteName, site_url: p.siteUrl,
      model: p.model, vendor: p.vendor || "", category: p.category || "文本",
      billing: p.billing || "token", unit_label: p.unitLabel || "",
      input_usd: p.inputUsd, output_usd: p.outputUsd, cache_usd: p.cacheUsd, flat_usd: p.flatUsd,
      input_cny: p.inputCny, output_cny: p.outputCny, cache_cny: p.cacheCny, flat_cny: p.flatCny,
      group_name: p.groupName || "", note: p.note || "", fetched_at: p.fetchedAt || 0,
    }));
    const statuses = (d.sites || []).map((s) => ({
      site_id: s.id, state: s.state || "never", model_count: s.modelCount || 0,
      message: s.message || "", fetched_at: s.fetchedAt || null,
    }));
    const fx = d.fxRate ? { id: 1, rate: d.fxRate, source_date: d.fxDate || "", fetched_at: d.fxFetchedAt || 0 } : null;
    return { prices, statuses, fx };
  } catch {
    return null;
  }
}

export async function refreshAll({ verbose = false } = {}) {
  const now = Date.now();
  const seed = !fs.existsSync(PRICES_JSON) ? loadSeedFromSnapshot() : null;
  const prevPrices = seed ? seed.prices : readJson(PRICES_JSON, []);
  const prevStatuses = seed ? seed.statuses : readJson(STATUS_JSON, []);
  const prevFx = seed ? seed.fx : readJson(FX_JSON, [])[0];
  const overrides = readJson(OVERRIDES_JSON, []);

  let fx = prevFx?.rate ?? 6.6887;
  let fxDate = prevFx?.source_date ?? "2026-12-25";
  try {
    const fetched = await fetchFx();
    fx = fetched.rate;
    fxDate = fetched.sourceDate;
  } catch (e) {
    if (verbose) console.warn("[fx] fallback to cached:", e.message);
  }
  const fxRow = { id: 1, rate: fx, source_date: fxDate, fetched_at: now };

  const jobs = [
    { siteId: "openrouter", run: () => fetchOpenRouter(fx) },
    { siteId: "vercel", run: () => fetchVercel(fx) },
    { siteId: "apimart", run: () => fetchApimart(fx) },
    ...NEW_API_SITES.map((cfg) => ({ siteId: cfg.siteId, run: () => fetchNewApi(cfg, fx) })),
    ...TRANSIT_SNAPSHOT_SITES.map((cfg) => ({ siteId: cfg.siteId, run: () => fetchTransitSnapshot(cfg, fx) })),
    { siteId: "zivv", run: () => fetchZivv() },
    { siteId: "onehop", run: () => fetchOneHop() },
    { siteId: "fal", run: () => fetchFal(fx) },
    { siteId: "302ai", run: () => fetch302(fx) },
    { siteId: "lmuai", run: () => fetchLmuai(fx) },
    { siteId: "aihubmix", run: () => fetchAihubmix(fx) },
    { siteId: "poloapi", run: () => fetchPolo(fx) },
    { siteId: "wavespeed", run: () => fetchWavespeed(fx) },
    { siteId: "replicate", run: () => fetchReplicate(fx) },
    { siteId: "kie", run: () => fetchKie(fx) },
  ];

  const settled = [];
  for (let start = 0; start < jobs.length; start += 8) {
    const slice = jobs.slice(start, start + 8);
    if (verbose) console.log(`[batch] ${slice.map((j) => j.siteId).join(", ")}`);
    const batch = await Promise.allSettled(slice.map((j) => j.run()));
    settled.push(...batch);
  }

  const prevPricesBySite = new Map();
  for (const r of prevPrices) {
    if (!prevPricesBySite.has(r.site_id)) prevPricesBySite.set(r.site_id, []);
    prevPricesBySite.get(r.site_id).push(r);
  }
  const prevStatusById = new Map(prevStatuses.map((s) => [s.site_id, s]));

  const nextPrices = [];
  const nextStatuses = [];
  const results = [];
  let idSeq = 1;

  for (let i = 0; i < jobs.length; i++) {
    const job = jobs[i];
    const outcome = settled[i];
    const site = siteById(job.siteId);
    if (outcome.status === "fulfilled" && outcome.value.length > 0) {
      const byModel = new Map();
      for (const r of outcome.value) {
        if (!r.model || byModel.has(r.model)) continue;
        byModel.set(r.model, {
          ...r,
          inputUsd: cleanPosOrZero(r.inputUsd),
          outputUsd: cleanPosOrZero(r.outputUsd),
          cacheUsd: cleanPosOrZero(r.cacheUsd),
          flatUsd: cleanPosOrZero(r.flatUsd),
          inputCny: cleanPosOrZero(r.inputCny),
          outputCny: cleanPosOrZero(r.outputCny),
          cacheCny: cleanPosOrZero(r.cacheCny),
          flatCny: cleanPosOrZero(r.flatCny),
        });
      }
      const rows = [...byModel.values()];
      for (const r of rows) {
        nextPrices.push({
          id: idSeq++,
          site_id: r.siteId,
          site_name: site.name,
          site_url: site.url,
          model: r.model,
          vendor: r.vendor ?? "",
          category: r.category ?? "文本",
          billing: r.billing ?? "token",
          unit_label: r.unitLabel ?? "",
          input_usd: r.inputUsd,
          output_usd: r.outputUsd,
          cache_usd: r.cacheUsd,
          flat_usd: r.flatUsd,
          input_cny: r.inputCny,
          output_cny: r.outputCny,
          cache_cny: r.cacheCny,
          flat_cny: r.flatCny,
          group_name: r.groupName ?? "",
          note: r.note ?? "",
          fetched_at: now,
        });
      }
      nextStatuses.push({ site_id: job.siteId, state: "ok", model_count: rows.length, message: "", fetched_at: now });
      results.push({ siteId: job.siteId, ok: true, count: rows.length, message: "" });
      if (verbose) console.log(`  OK   ${job.siteId.padEnd(15)} ${String(rows.length).padStart(4)} rows`);
    } else {
      const message = outcome.status === "rejected"
        ? (outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason))
        : "返回 0 个模型";
      const kept = prevPricesBySite.get(job.siteId) ?? [];
      for (const r of kept) {
        nextPrices.push({ ...r, id: idSeq++ });
      }
      const prev = prevStatusById.get(job.siteId);
      nextStatuses.push({
        site_id: job.siteId,
        state: "failed",
        model_count: kept.length || prev?.model_count || 0,
        message,
        fetched_at: prev?.fetched_at ?? null,
      });
      results.push({ siteId: job.siteId, ok: false, count: kept.length, message });
      if (verbose) console.log(`  FAIL ${job.siteId.padEnd(15)} kept=${kept.length} err=${message}`);
    }
  }

  persistAll(nextPrices, nextStatuses, fxRow, overrides);
  return { fxRate: fx, fxDate, totalRows: nextPrices.length, results };
}

// Direct CLI execution
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const t0 = Date.now();
  console.log(`Starting live crawl of ${SITES.length} relay stations...`);
  const summary = await refreshAll({ verbose: true });
  const okCount = summary.results.filter((r) => r.ok).length;
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\nDONE in ${elapsed}s | FX $1=¥${summary.fxRate} (${summary.fxDate}) | OK ${okCount}/${SITES.length} sites | ${summary.totalRows} total rows`);
}
