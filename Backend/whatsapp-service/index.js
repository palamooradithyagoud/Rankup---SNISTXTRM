const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { Client, LocalAuth } = require("whatsapp-web.js");
const QRCode = require("qrcode");
const qrcodeTerminal = require("qrcode-terminal");

const HOST = process.env.WHATSAPP_HOST || "127.0.0.1";
const PORT = Number.parseInt(process.env.WHATSAPP_PORT || "3002", 10);
const AUTH_DIR = path.join(__dirname, ".wwebjs_auth");

function resolveBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

const state = {
  status: "initializing", // initializing | qr | authenticated | ready | disconnected | error
  qrDataUrl: null,
  phoneNumber: null,
  pushname: null,
  lastError: null,
};

let client = null;
let initPromise = null;
let manualLogout = false;
const stateWaiters = new Set();

function notifyStateWaiters(status, errorMessage = null) {
  for (const waiter of stateWaiters) {
    waiter(status, errorMessage);
  }
}

function waitForReadyOrFailure(timeoutMs = 35000) {
  if (state.status === "ready") {
    return Promise.resolve();
  }
  if (state.status === "qr") {
    return Promise.reject(
      new Error(
        `WhatsApp session requires QR scan. Open http://${HOST}:${PORT} to link WhatsApp.`
      )
    );
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      stateWaiters.delete(onStateChange);
      reject(new Error("Timed out waiting for WhatsApp Web session to reconnect."));
    }, timeoutMs);

    function onStateChange(nextStatus, errMsg) {
      if (nextStatus === "ready") {
        clearTimeout(timer);
        stateWaiters.delete(onStateChange);
        resolve();
      } else if (nextStatus === "qr") {
        clearTimeout(timer);
        stateWaiters.delete(onStateChange);
        reject(
          new Error(
            `WhatsApp session requires QR scan. Open http://${HOST}:${PORT} to link WhatsApp.`
          )
        );
      } else if (nextStatus === "error") {
        clearTimeout(timer);
        stateWaiters.delete(onStateChange);
        reject(new Error(errMsg || "WhatsApp session failed to reconnect."));
      }
    }

    stateWaiters.add(onStateChange);
  });
}

function isFrameOrSessionError(err) {
  const msg = err instanceof Error ? err.message : String(err || "");
  return /detached frame|execution context was destroyed|target closed|session closed|protocol error|browser has disconnected|cannot read properties of null|frame was detached/i.test(
    msg
  );
}

function createClient() {
  const executablePath = resolveBrowserExecutable();
  const c = new Client({
    authStrategy: new LocalAuth({
      clientId: "rankup-otp-sender",
      dataPath: AUTH_DIR,
    }),
    puppeteer: {
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-accelerated-2d-canvas",
        "--no-first-run",
        "--no-zygote",
        "--disable-gpu",
        "--disable-features=IsolateOrigins,site-per-process",
        "--disable-site-isolation-trials",
      ],
    },
  });

  c.on("qr", async (qr) => {
    state.status = "qr";
    state.lastError = null;
    state.phoneNumber = null;
    state.pushname = null;
    try {
      state.qrDataUrl = await QRCode.toDataURL(qr, { width: 320, margin: 2 });
    } catch (err) {
      state.qrDataUrl = null;
      state.lastError = err instanceof Error ? err.message : "Failed to render QR code";
    }
    notifyStateWaiters("qr");
    console.log("\n[WhatsApp] Scan this QR code in WhatsApp -> Linked Devices:");
    qrcodeTerminal.generate(qr, { small: true });
    console.log(`[WhatsApp] Or open http://${HOST}:${PORT} in your browser to scan.\n`);
  });

  c.on("authenticated", () => {
    state.status = "authenticated";
    state.qrDataUrl = null;
    state.lastError = null;
    console.log("[WhatsApp] Authenticated! Syncing session...");
  });

  c.on("ready", () => {
    state.status = "ready";
    state.qrDataUrl = null;
    state.lastError = null;
    state.phoneNumber = c.info?.wid?.user || null;
    state.pushname = c.info?.pushname || null;
    notifyStateWaiters("ready");
    console.log(
      `[WhatsApp] Ready and connected as ${state.pushname || "WhatsApp User"} (+${state.phoneNumber || "unknown"})`
    );

    if (c.pupPage) {
      c.pupPage.once("close", () => {
        if (client === c && !manualLogout && !initPromise) {
          console.warn("[WhatsApp] Puppeteer page closed; scheduling reconnect...");
          state.status = "disconnected";
          state.lastError = "WhatsApp Web page closed; reconnecting...";
          void initWhatsApp({ destroyExisting: true });
        }
      });
    }
  });

  c.on("auth_failure", (msg) => {
    state.status = "error";
    state.qrDataUrl = null;
    state.lastError = `Authentication failed: ${msg}`;
    notifyStateWaiters("error", state.lastError);
    console.error("[WhatsApp] Auth failure:", msg);
  });

  c.on("disconnected", (reason) => {
    state.status = "disconnected";
    state.qrDataUrl = null;
    state.phoneNumber = null;
    state.pushname = null;
    state.lastError = `Disconnected: ${reason}`;
    console.warn("[WhatsApp] Disconnected:", reason);
    if (client === c && !manualLogout && String(reason).toUpperCase() !== "LOGOUT") {
      console.log("[WhatsApp] Reconnecting WhatsApp session automatically...");
      void initWhatsApp({ destroyExisting: true });
    }
  });

  return c;
}

async function initWhatsApp({ destroyExisting = false } = {}) {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      manualLogout = false;
      state.status = "initializing";
      state.qrDataUrl = null;
      state.lastError = null;

      if (destroyExisting && client) {
        const oldClient = client;
        client = null;
        await oldClient.destroy().catch(() => {});
      }

      const nextClient = createClient();
      client = nextClient;
      await nextClient.initialize();
    } catch (err) {
      state.status = "error";
      state.lastError = err instanceof Error ? err.message : String(err);
      notifyStateWaiters("error", state.lastError);
      console.error("[WhatsApp] Initialization error:", err);
    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
}

async function ensureReadyClient(timeoutMs = 35000) {
  if (initPromise) {
    await initPromise;
  }

  let needsRestart = !client || state.status !== "ready";
  if (!needsRestart && client) {
    const page = client.pupPage;
    if (!page || page.isClosed() || page.mainFrame()?.detached) {
      needsRestart = true;
    }
  }

  if (needsRestart) {
    if (!initPromise && state.status !== "initializing" && state.status !== "authenticated") {
      void initWhatsApp({ destroyExisting: Boolean(client) });
    }
    await waitForReadyOrFailure(timeoutMs);
  }
}

async function sendTextWithRecovery(fullDigits, message) {
  const sendOnce = async () => {
    let chatId = `${fullDigits}@c.us`;
    try {
      const numberDetails = await client.getNumberId(fullDigits);
      if (numberDetails && numberDetails._serialized) {
        chatId = numberDetails._serialized;
      } else if (numberDetails === null) {
        const notRegistered = new Error("This mobile number is not registered on WhatsApp.");
        notRegistered.statusCode = 400;
        throw notRegistered;
      }
    } catch (lookupErr) {
      if (lookupErr?.statusCode === 400 || isFrameOrSessionError(lookupErr)) {
        throw lookupErr;
      }
      console.warn("[WhatsApp] getNumberId fallback to direct JID:", lookupErr?.message);
    }
    await client.sendMessage(chatId, message, { sendSeen: false });
  };

  await ensureReadyClient();
  try {
    await sendOnce();
  } catch (err) {
    if (!isFrameOrSessionError(err)) {
      throw err;
    }
    console.warn("[WhatsApp] Detached frame detected; restarting client and retrying OTP send...", err.message);
    state.status = "initializing";
    const readyPromise = waitForReadyOrFailure(35000);
    await initWhatsApp({ destroyExisting: true });
    await readyPromise;
    await sendOnce();
  }
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 64 * 1024) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function renderStatusHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Rank Up — WhatsApp OTP Linker</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #141416; color: #fafafa; min-height: 100vh; display: grid; place-items: center; padding: 24px; }
    .card { width: 100%; max-width: 420px; background: #1d1d21; border: 1px solid rgba(255,255,255,0.12); border-radius: 20px; padding: 28px; text-align: center; }
    h1 { margin: 0 0 8px; font-size: 20px; font-weight: 700; }
    p { margin: 0 0 18px; font-size: 14px; color: #a1a1aa; line-height: 1.5; }
    .qr-wrap { background: #ffffff; border-radius: 16px; padding: 14px; display: inline-block; margin: 8px 0 18px; }
    .qr-wrap img { display: block; width: 256px; height: 256px; }
    .badge { display: inline-block; padding: 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 600; margin-bottom: 14px; }
    .ready { background: rgba(16,185,129,0.15); color: #34d399; border: 1px solid rgba(16,185,129,0.35); }
    .wait { background: rgba(230,0,153,0.14); color: #f472b6; border: 1px solid rgba(230,0,153,0.3); }
    .err { background: rgba(239,68,68,0.15); color: #f87171; border: 1px solid rgba(239,68,68,0.3); }
    ol { text-align: left; font-size: 13px; color: #d4d4d8; padding-left: 18px; margin: 0; line-height: 1.7; }
    button { margin-top: 16px; border: 1px solid rgba(255,255,255,0.16); background: #27272a; color: #fff; padding: 9px 16px; border-radius: 999px; font-size: 13px; font-weight: 600; cursor: pointer; }
    button:hover { background: #3f3f46; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Rank Up WhatsApp OTP Sender</h1>
    <div id="content"><p>Checking WhatsApp connection...</p></div>
  </div>
  <script>
    async function refresh() {
      try {
        const res = await fetch('/status');
        const data = await res.json();
        const el = document.getElementById('content');
        if (data.status === 'ready') {
          el.innerHTML =
            '<div class="badge ready">Connected</div>' +
            '<p>Linked to <strong>' + (data.pushname || 'WhatsApp') + '</strong> (+' + (data.phoneNumber || '') + ').<br/>OTPs will be sent from this number.</p>' +
            '<button onclick="logoutWa()">Disconnect / Switch Number</button>';
        } else if (data.status === 'qr' && data.qrDataUrl) {
          el.innerHTML =
            '<div class="badge wait">Scan QR Code</div>' +
            '<div class="qr-wrap"><img src="' + data.qrDataUrl + '" alt="WhatsApp QR Code" /></div>' +
            '<ol><li>Open <strong>WhatsApp</strong> on your phone</li><li>Tap <strong>Linked Devices</strong> &rarr; <strong>Link a Device</strong></li><li>Point your camera at this QR code</li></ol>';
        } else if (data.status === 'error' || data.status === 'disconnected') {
          el.innerHTML =
            '<div class="badge err">' + data.status + '</div>' +
            '<p>' + (data.lastError || 'Connection lost.') + '</p>' +
            '<button onclick="reconnectWa()">Reconnect</button>';
        } else {
          el.innerHTML = '<div class="badge wait">' + data.status + '</div><p>Waiting for WhatsApp Web session...</p>';
        }
      } catch (e) {
        document.getElementById('content').innerHTML = '<p>Service unreachable.</p>';
      }
    }
    async function logoutWa() {
      await fetch('/logout', { method: 'POST' });
      setTimeout(refresh, 800);
    }
    async function reconnectWa() {
      await fetch('/reconnect', { method: 'POST' });
      setTimeout(refresh, 800);
    }
    refresh();
    setInterval(refresh, 2000);
  </script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || "/").split("?")[0];

  if (req.method === "GET" && urlPath === "/") {
    const html = renderStatusHtml();
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(html);
    return;
  }

  if (req.method === "GET" && urlPath === "/status") {
    sendJson(res, 200, {
      status: state.status,
      ready: state.status === "ready",
      qrDataUrl: state.qrDataUrl,
      phoneNumber: state.phoneNumber,
      pushname: state.pushname,
      lastError: state.lastError,
    });
    return;
  }

  if (req.method === "POST" && urlPath === "/send-otp") {
    if (state.status === "qr") {
      sendJson(res, 503, {
        error: `WhatsApp sender is not connected yet. Open http://${HOST}:${PORT} and scan the QR code with your WhatsApp.`,
      });
      return;
    }

    try {
      const body = await readJsonBody(req);
      const rawDigits = String(body.phone || "").replace(/\D/g, "");
      const countryCode = String(body.countryCode || "91").replace(/\D/g, "") || "91";
      const message = String(body.message || "").trim();

      if (rawDigits.length < 10 || !message) {
        sendJson(res, 400, { error: "Valid phone number and message are required." });
        return;
      }

      const fullDigits = rawDigits.length === 10 ? `${countryCode}${rawDigits}` : rawDigits;
      await sendTextWithRecovery(fullDigits, message);
      sendJson(res, 200, {
        sent: true,
        to: fullDigits,
        senderPhone: state.phoneNumber,
        senderName: state.pushname,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to send WhatsApp message";
      const code = err?.statusCode === 400 ? 400 : 500;
      console.error("[WhatsApp] Send OTP error:", err);
      sendJson(res, code, { error: msg });
    }
    return;
  }

  if (req.method === "POST" && urlPath === "/logout") {
    try {
      manualLogout = true;
      if (client) {
        await client.logout().catch(() => {});
        await client.destroy().catch(() => {});
        client = null;
      }
      fs.rmSync(AUTH_DIR, { recursive: true, force: true });
      void initWhatsApp();
      sendJson(res, 200, { ok: true });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : "Logout failed" });
    }
    return;
  }

  if (req.method === "POST" && urlPath === "/reconnect") {
    try {
      void initWhatsApp({ destroyExisting: true });
      sendJson(res, 200, { ok: true });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : "Reconnect failed" });
    }
    return;
  }

  sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, HOST, () => {
  console.log(`[WhatsApp] HTTP service listening on http://${HOST}:${PORT}`);
  initWhatsApp();
});

async function shutdown() {
  try {
    if (client) {
      await client.destroy();
    }
  } finally {
    process.exit(0);
  }
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
