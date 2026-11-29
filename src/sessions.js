const chalk = require('chalk').default;

const sessions = new Set();

const addSession = ctx => sessions.add(ctx);
const removeSession = ctx => sessions.delete(ctx);

function broadcast(text, label = "BROADCAST") {
    const clean = String(text).replace(/[\x00-\x1f\x7f-\x9f]/g, "").slice(0, 300);
    let sent = 0;
    for (const c of sessions) {
        if (c.socket.destroyed) continue;
        c.socket.write("\r\x1b[K" + chalk.bold.red(`[${label}] `) + clean + "\n");
        c.redraw();
        sent++;
    }
    return sent;
}

module.exports = { sessions, addSession, removeSession, broadcast };