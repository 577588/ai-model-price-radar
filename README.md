# AI 模型比价站

聚合 44 家国内外与小众 API 中转站的公开模型价格（国内模型已汉化，国外模型保留英文原名），支持搜索、跨站横向比价、币种切换、深浅色主题与「只看稳健渠道」过滤。

- **在线地址**：https://577588.github.io/ai-model-price-radar/
- **自动刷新**：通过 GitHub Actions 每 **3 小时**自动抓取 44 站最新价格并重新部署 GitHub Pages（零仓库体积膨胀；单站若临时超时/失败自动保留上次快照数据）。
- **手动触发**：进入仓库 **Actions → Refresh API Relay Prices → Run workflow** 即可立即刷新。
