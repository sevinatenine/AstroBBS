const path = require('node:path');
const fs = require('node:fs');

const LOG_FILE = path.join(__dirname, '../private', 'private-log.log');
fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });

function logData(level, message) {
    const line = `[${new Date().toISOString()}] [${level.toUpperCase().padEnd(5)}] ${message}\n`;
    try {
        fs.appendFileSync(LOG_FILE, line, { mode: 0o600 });
    } catch (err) {
        console.error('Log write failed:', err.message);
    }
}

const q = s => JSON.stringify(String(s ?? "").slice(0, 40));

const logConnectFailed  = (username, ip) => logData("WARN", `Failed login for username ${q(username)} from ${ip}.`);
const logConnectSuccess = (username, ip) => logData("INFO", `Login for username ${q(username)} from ${ip}.`);
const logServerStart    = () => logData("INFO", "Server started.");
const logServerStop     = () => logData("INFO", "Server stopped.");

module.exports = { logData, logConnectFailed, logConnectSuccess, logServerStart, logServerStop };