# LAN Drop — 代理环境友好的局域网/跨设备文件快传

**LAN Drop** 是一个轻量级、开箱即用的跨设备文件传输工具，专为**“两台电脑在同一局域网内，但双方都开启了代理（HTTP/SOCKS/TUN）”**的常见痛点场景而设计。

---

## 为什么能解决“同局域网 + 双方开代理”传文件难题？

在日常开发或办公中，两台设备即使连着同一个 Wi-Fi 或路由器，只要开启了 Clash、v2rayN、Surge 等代理工具，很多局域网互传工具就会因为流量被代理接管、mDNS 发现失效或 NAT 环回受阻而无法连接。

LAN Drop 通过**双模传输架构**彻底解决这一问题：

1. **WebRTC P2P 优先直连 (`host` / `srflx`)**
   - 浏览器通过轻量级 WebSocket 信令房间（6 位房间号 + 二维码/链接分享）交换连接信息。
   - WebRTC 会尝试收集本地网卡的 `host` ICE 候选地址，即使系统配置了 HTTP/HTTPS 代理，浏览器仍可绕过代理直接在局域网内建立 `RTCDataChannel` 点对点传输（64KB 分片 + 背压控制），跑满内网带宽。
2. **WebSocket 中继自动兜底 (`WS Relay`)**
   - 如果双方或单方开启了严格的 **TUN 模式 / 全局虚拟网卡代理**，导致 WebRTC ICE 协商超时或失败，LAN Drop 会自动（或由用户手动切换“强制中继模式”）无缝回退到 WebSocket 中继协议（`/ws`）。
   - **无需关闭代理、无需修改系统路由**，只要双方都能访问部署好的服务地址，即可稳定完成文件发送与接收。
3. **局域网满速优化建议**
   - 界面内附带代理绕过提示：若希望稳定触发内网 P2P 满速直连，可在代理客户端中放行私有网段 `192.168.0.0/16`、`10.0.0.0/8`、`172.16.0.0/12`。

---

## 本地开发与运行

### 环境要求
- Node.js >= 20（推荐 Node 22 LTS）
- npm >= 9

### 1. 安装依赖
```bash
# 安装根目录（后端）依赖
npm install

# 安装前端依赖
npm --prefix client install
```

### 2. 启动开发环境
需要同时运行后端信令/静态服务器与前端 Vite 开发服务器（可开两个终端）：

```bash
# 终端 1：启动后端服务（默认监听 http://localhost:3000）
npm run dev

# 终端 2：启动前端开发服务（默认监听 http://localhost:5173，已配置 /ws 与 /api 代理到 3000）
npm --prefix client run dev
```

打开浏览器访问 `http://localhost:5173` 即可使用。

### 3. 生产构建与启动
```bash
# 编译后端 (dist/server/) 并构建前端静态产物 (client/dist/)
npm run build

# 启动生产服务（默认端口 3000，可通过 PORT 环境变量修改）
npm start
```

健康检查接口：`GET /api/health` 返回 `{"ok": true}`。

---

## 在线部署指南

LAN Drop 前后端打包为单一 Node.js 服务（同时提供静态页面、`GET /api/health` 和 `/ws` WebSocket 服务），支持零配置或一键部署到主流云平台。

### 方式一：Render.com（推荐，支持一键 Blueprint）

仓库根目录已内置 [`render.yaml`](render.yaml)：

1. 将代码推送到 GitHub / GitLab。
2. 登录 [Render Dashboard](https://dashboard.render.com/)，点击 **New +** -> **Blueprint**。
3. 选择你的仓库，Render 会自动读取 `render.yaml`：
   - **Build Command**: `npm install && npm run build`
   - **Start Command**: `npm start`
   - **Health Check Path**: `/api/health`
4. 点击 **Apply** 等待构建完成，即可获得自带 HTTPS / WSS 的公网访问地址。

> **提示**：Render 免费实例在无访问一段时间后会休眠，首次唤醒约需 30 秒；WebSocket 连接可正常使用。

---

### 方式二：Fly.io（全球边缘节点 + 原生 WebSocket）

仓库根目录已内置 [`fly.toml`](fly.toml) 与 [`Dockerfile`](Dockerfile)：

1. 安装并登录 `flyctl`：
   ```bash
   fly auth login
   ```
2. 在项目根目录 `lan-drop/` 下初始化并部署（若 `lan-drop` 应用名已被占用，请修改 `fly.toml` 中的 `app` 名称）：
   ```bash
   fly launch --no-deploy
   fly deploy
   ```
3. Fly.io 会自动使用 `Dockerfile` 构建镜像，并通过 `[http_service]` 在 `443` 端口提供 HTTPS 与 WSS 支持，健康检查指向 `/api/health`。
4. 查看状态与访问地址：
   ```bash
   fly status
   fly open
   ```

---

### 方式三：Railway（自动识别 Dockerfile）

1. 将代码推送到 GitHub。
2. 登录 [Railway](https://railway.app/)，点击 **New Project** -> **Deploy from GitHub repo**。
3. 选择本仓库，Railway 会自动检测根目录的 `Dockerfile` 进行构建（或使用 `npm install && npm run build` 与 `npm start`）。
4. 在服务 **Settings -> Networking** 中点击 **Generate Domain** 生成公网域名（自动支持 HTTPS 与 WSS）。
5. 如需自定义端口，可设置环境变量 `PORT=3000`（Railway 会自动注入 `PORT`，应用已通过 `process.env.PORT || 3000` 适配）。

---

### 方式四：Docker + Nginx 反向代理（自建 VPS / HTTPS & WSS）

如果你有自己的云服务器，推荐使用 Docker 运行服务，并用 Nginx 配置 HTTPS 与 WebSocket 反向代理（浏览器仅在 HTTPS/localhost 下允许完整的 WebRTC 与剪贴板能力）。

#### 1. 构建并运行 Docker 容器
```bash
# 构建镜像
docker build -t lan-drop .

# 后台运行，将容器 3000 端口映射到宿主机 3000 端口
docker run -d \
  --name lan-drop \
  --restart unless-stopped \
  -p 127.0.0.1:3000:3000 \
  lan-drop
```

验证容器健康状态：
```bash
curl http://127.0.0.1:3000/api/health
# 预期输出: {"ok":true}
```

#### 2. 配置 Nginx（支持 HTTPS 与 `/ws` WebSocket 中继）
在 `/etc/nginx/sites-available/lan-drop.conf` 中添加如下配置（替换 `drop.example.com` 和证书路径）：

```nginx
server {
    listen 80;
    server_name drop.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name drop.example.com;

    ssl_certificate     /etc/letsencrypt/live/drop.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/drop.example.com/privkey.pem;

    # 静态页面与 API
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # WebSocket 信令与中继转发 (/ws)
    location /ws {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # 避免大文件通过 WS Relay 中继时连接超时或被缓冲
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
        proxy_buffering off;
    }
}
```

启用配置并重载 Nginx：
```bash
sudo nginx -t && sudo systemctl reload nginx
```
