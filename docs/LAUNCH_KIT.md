# LAN-Drop 商业化与冷启动运营指南 (Launch Kit)

本指南配套 `lan-drop` 已内置的 **Free / Pro 分级限额**、**收款外链跳转** 与 **轻量运营统计 (`/api/metrics`)**，帮助你把项目上线并跑通首批付费转化。

---

## 一、 商业化环境变量配置（零改代码上线）

在 Render / Fly.io / Railway / Docker 部署面板中配置以下环境变量即可开启变现闭环：

| 变量名 | 示例值 | 作用说明 |
| :--- | :--- | :--- |
| `MAX_RELAY_FILE_MB` | `50` | 免费版 `/ws` 代理中继单文件上限（MB），保护服务器带宽钱包 |
| `PRO_MAX_RELAY_FILE_MB` | `500` | Pro 版 `/ws` 代理中继单文件上限（MB） |
| `PRO_ACCESS_CODES` | `LANDROP-VIP1,LANDROP-VIP2` | 英文逗号分隔的 Pro 激活码列表（可配合爱发电/Lemon Squeezy 自动发卡） |
| `PAYMENT_URL` | `https://afdian.com/a/你的主页` | 前端「获取 Pro 激活码」按钮跳转的收款/发卡链接 |
| `PRO_PRICE_TEXT` | `¥19 / 月` | 卡片上展示的价格文案 |
| `ADMIN_TOKEN` | `自定义强随机字符串` | 保护 `GET /api/metrics` 运营看板接口（不设则公开可见） |

### 查看实时运营数据
部署后访问（带 `ADMIN_TOKEN`）：
```bash
curl -H "Authorization: Bearer <你的ADMIN_TOKEN>" https://你的域名/api/metrics
```
可观测指标包括：
* `wsConnectionsTotal` / `roomsJoinedTotal`（总连接与房间数）
* `relayTransfersStarted` / `relayTransfersCompleted` / `relayBytesTotal`（中继次数与总流量消耗）
* `proVerifySuccess` / `proVerifyFailed`（激活码转化情况）
* `events.upgrade_click`（升级/购买按钮点击数，用于计算点击转化率）

---

## 二、 冷启动变现路径建议

1. **第一阶段（0→1 验证，1 天内上线）**：
   * 免费托管在 Render / Fly.io，配置 `MAX_RELAY_FILE_MB=50` 防止被白嫖刷爆流量。
   * 在「爱发电」或「Lemon Squeezy」上架一个 `¥9.9 ~ ¥19` 的 Pro 激活码商品（开启自动回复发送 `PRO_ACCESS_CODES` 中的激活码），把商品链接填入 `PAYMENT_URL`。
2. **第二阶段（引流与 SEO）**：
   * 围绕痛点词 **“局域网 开代理 传文件”**、**“Clash TUN 模式 局域网传文件 失败”** 发帖引流。
   * 引导用户在微信/企业微信/飞书之外的大文件快传场景收藏网站。

---

## 三、 多平台首发推广文案模板

### 1. V2EX（分享创造 / 程序员节点）
**标题**：`做了个解决“同局域网但两台电脑都开了代理”传文件痛点的 Web 工具：LAN-Drop`

**正文**：
> 平时两台电脑在同一个 Wi-Fi 下，但两边都开了 Clash / TUN 代理，很多局域网快传工具经常互相扫不到，或者流量绕了一圈代理跑得极慢。
>
> 于是写了个开源的 Web 端快传工具 **LAN-Drop**（不用装客户端，打开网页就能传）：
> - **WebRTC 局域网 P2P 优先**：通过信令配对后优先走内网 `host` 候选直连，绕过 HTTP 代理，跑满局域网带宽（永久免费不限速）；
> - **WebSocket 代理中继自动兜底**：遇到严格 TUN/企业防火墙打洞失败时，6 秒自动切换服务端中继，保证传得通；
> - **扫码即传**：支持 6 位房间号 + 二维码，手机和电脑也能直接配对。
>
> 在线体验地址：`https://你的域名`
> GitHub 开源地址：`https://github.com/jackgurong-arch/lan-drop`
> 欢迎大家提建议，如果觉得好用也欢迎体验支持大文件中继服务！

---

### 2. X (Twitter) / 即刻短推文
> Built **LAN-Drop** — a zero-install web file transfer tool built for a super annoying niche problem:
> **Two devices on the same LAN, both behind HTTP/TUN proxies.**
>
> - Tries WebRTC local `host` P2P first (full LAN speed)
> - Auto-falls back to WebSocket binary relay if proxy/firewall blocks P2P
> - QR code + 6-digit room pairing, zero sign-up
>
> Try it live: `https://你的域名`

---

### 3. 小红书图文文案
**标题**：`两台电脑开着代理在同一个 Wi-Fi 下怎么高速传文件？`

**正文**：
> 每次用某些局域网快传，只要两边电脑开着代理就死活连不上，关了代理又麻烦😫
> 自己做了一个网页版快传小工具 **LAN-Drop**：
> 1️⃣ 浏览器打开就能用，不用下载 App
> 2️⃣ 电脑和手机扫二维码 / 输 6 位房间码直接配对
> 3️⃣ 优先走局域网 P2P 直连不限速，连不上时自动切中继兜底
>
> 评论区或主页置顶自取在线地址～
