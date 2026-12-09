import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import express, { type Request, type Response } from "express";
import { getMetricsSnapshot, recordMetricEvent, recordProVerify } from "./metrics.js";
import { attachSignalingServer, getRelayLimits, verifyProAccessCode } from "./ws-signaling.js";

function resolveClientDistDir(): string {
  const candidates = [
    path.resolve(process.cwd(), "client", "dist"),
    path.resolve(__dirname, "..", "client", "dist"),
    path.resolve(__dirname, "..", "..", "client", "dist"),
  ];

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "index.html"))) {
      return dir;
    }
  }
  return candidates[0];
}

export function createAppServer(): { app: express.Express; server: http.Server } {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb" }));

  const server = http.createServer(app);
  const { getStats } = attachSignalingServer(server);

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true, ws: getStats() });
  });

  app.get("/api/config", (_req: Request, res: Response) => {
    const limits = getRelayLimits();
    res.json({
      ...limits,
      paymentUrl: (process.env.PAYMENT_URL || "").trim(),
      proPriceText: (process.env.PRO_PRICE_TEXT || "¥19 / 月").trim(),
      proEnabled: Boolean((process.env.PRO_ACCESS_CODES || "").trim()),
    });
  });

  app.post("/api/pro/verify", (req: Request, res: Response) => {
    const result = verifyProAccessCode(req.body?.code);
    recordProVerify(result.valid);
    if (!result.configured) {
      res.status(503).json({
        valid: false,
        configured: false,
        maxRelayFileMb: result.maxRelayFileMb,
        maxRelayFileBytes: result.maxRelayFileBytes,
        message: "站长尚未配置 PRO_ACCESS_CODES，当前仅开放免费版额度。",
      });
      return;
    }
    if (!result.valid) {
      res.status(401).json({
        valid: false,
        configured: true,
        maxRelayFileMb: result.maxRelayFileMb,
        maxRelayFileBytes: result.maxRelayFileBytes,
        message: "激活码无效或已过期。",
      });
      return;
    }
    res.json({
      valid: true,
      configured: true,
      maxRelayFileMb: result.maxRelayFileMb,
      maxRelayFileBytes: result.maxRelayFileBytes,
      message: `已解锁 Pro 高速大文件中继（单文件上限 ${result.maxRelayFileMb} MB）`,
    });
  });

  app.post("/api/metrics/event", (req: Request, res: Response) => {
    const ok = recordMetricEvent(req.body?.event);
    res.status(ok ? 204 : 400).end();
  });

  app.get("/api/metrics", (req: Request, res: Response) => {
    const adminToken = (process.env.ADMIN_TOKEN || "").trim();
    if (adminToken) {
      const auth = req.headers.authorization || "";
      const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
      const queryToken = typeof req.query.token === "string" ? req.query.token.trim() : "";
      if (bearer !== adminToken && queryToken !== adminToken) {
        res.status(401).json({ error: "Unauthorized" });
        return;
      }
    }
    res.json({
      ...getMetricsSnapshot(),
      ws: getStats(),
    });
  });

  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ error: "Not found" });
  });

  const clientDistDir = resolveClientDistDir();
  const indexHtmlPath = path.join(clientDistDir, "index.html");

  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
  }

  app.get("*", (_req: Request, res: Response) => {
    if (fs.existsSync(indexHtmlPath)) {
      res.sendFile(indexHtmlPath);
      return;
    }
    res
      .status(404)
      .type("text/plain")
      .send("Frontend build not found. Run `npm run build:client` first.");
  });

  return { app, server };
}

function getLanIpv4Addresses(): string[] {
  const interfaces = os.networkInterfaces();
  const addresses: string[] = [];
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === "IPv4" && !info.internal) {
        addresses.push(info.address);
      }
    }
  }
  return addresses;
}

function start(): void {
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || "0.0.0.0";
  const { server } = createAppServer();

  server.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") {
      console.error(
        `[lan-drop] 启动失败：端口 ${port} 已被占用 (EADDRINUSE)。请关闭占用该端口的程序，或使用其他端口启动（例如 PowerShell: $env:PORT=3001; npm start）。`
      );
      process.exit(1);
    }
    console.error("[lan-drop] 服务器启动失败:", err);
    process.exit(1);
  });

  server.listen(port, host, () => {
    console.log(`[lan-drop] 服务已启动 (WebSocket: /ws)`);
    if (host === "0.0.0.0" || host === "::") {
      console.log(`  - 本机访问:   http://localhost:${port}`);
      const lanIps = getLanIpv4Addresses();
      for (const ip of lanIps) {
        console.log(`  - 局域网访问: http://${ip}:${port}`);
      }
    } else {
      console.log(`  - 访问地址:   http://${host}:${port}`);
    }
  });

  const shutdown = (signal: string) => {
    console.log(`[lan-drop] Received ${signal}, shutting down...`);
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

if (require.main === module) {
  start();
}
