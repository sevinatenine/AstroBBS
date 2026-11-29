const http = require("http");
const net = require("net");
const fs = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");

const HTTP_PORT = 8023;
const BBS_HOST = "127.0.0.1";
const BBS_PORT = 2323;
const PUBLIC = path.resolve(__dirname, "../public");

const TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".map": "application/json",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
};

const server = http.createServer((req, res) => {
    let rel;
    try { rel = decodeURIComponent(new URL(req.url, "http://x").pathname); }
    catch { res.writeHead(400).end("Bad request"); return; }

    if (rel.includes("\0")) { res.writeHead(400).end("Bad request"); return; }
    if (rel === "/") rel = "/index.html";

    const file = path.join(PUBLIC, rel);
    if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403).end("Forbidden"); return; }

    fs.readFile(file, (err, data) => {
        if (err) {
            res.writeHead(404, { "Content-Type": "text/plain" });
            res.end("404 Not Found");
            return;
        }
        res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" });
        res.end(data);
    });
});

// Telnet bytes
const IAC = 255, DONT = 254, DO = 253, WONT = 252, WILL = 251, SB = 250, SE = 240;
const OPT_ECHO = 1, OPT_SGA = 3;

const wss = new WebSocketServer({ server, path: "/ws" });

wss.on("connection", (ws, req) => {
    console.log("Web client connected");
    const bbs = net.connect(BBS_PORT, BBS_HOST);

    let state = 0, verb = 0;

    // The BBS only starts negotiating once it sees an IAC byte, so send one first.
    bbs.on("connect", () => bbs.write(Buffer.from([IAC, WILL, OPT_SGA])));

    bbs.on("data", chunk => {
        const out = [];
        const replies = [];

        for (const b of chunk) {
            if (state === 0) {
                if (b === IAC) state = 1; else out.push(b);
            } else if (state === 1) {
                if (b === IAC) { out.push(255); state = 0; }
                else if (b >= WILL && b <= DONT) { verb = b; state = 2; }
                else if (b === SB) state = 3;
                else state = 0;
            } else if (state === 2) {
                // Accept server echo and suppress-go-ahead, refuse everything else.
                if (verb === WILL) replies.push(IAC, (b === OPT_ECHO || b === OPT_SGA) ? DO : DONT, b);
                else if (verb === DO) replies.push(IAC, b === OPT_SGA ? WILL : WONT, b);
                state = 0;
            } else if (state === 3) {
                if (b === IAC) state = 4;
            } else if (state === 4) {
                state = b === SE ? 0 : 3;
            }
        }

        if (replies.length) bbs.write(Buffer.from(replies));
        if (out.length && ws.readyState === ws.OPEN) ws.send(Buffer.from(out));
    });

    ws.on("message", data => {
        if (bbs.destroyed) return;
        // Escape literal 0xFF so it isn't read as a telnet command.
        const buf = Buffer.from(data);
        bbs.write(buf.includes(IAC) ? Buffer.from([...buf].flatMap(b => b === IAC ? [IAC, IAC] : [b])) : buf);
    });

    bbs.on("error", () => {
        if (ws.readyState === ws.OPEN) ws.send("\r\nThe BBS is offline. Try again later.\r\n");
        ws.close();
    });
    bbs.on("close", () => ws.close());
    ws.on("close", () => { console.log("Web client disconnected"); bbs.destroy(); });
    ws.on("error", () => bbs.destroy());
});

server.listen(HTTP_PORT, () => {
    console.log(`Web client on http://0.0.0.0:${HTTP_PORT} (websocket at /ws) -> BBS ${BBS_HOST}:${BBS_PORT}`);
});