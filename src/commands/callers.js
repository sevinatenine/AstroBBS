const path = require('node:path');
const fs = require('node:fs');
const chalk = require('chalk').default;

const { register } = require('../data');
const { bbsShort } = require('../util');
const { displayName } = require('../users');

const FILE = path.join(__dirname, '../../data', 'callers.json');
fs.mkdirSync(path.dirname(FILE), { recursive: true });

const MAX = 200;
const SHOWN = 15;
const NAME_WIDTH = 30;

const store = register(FILE, []);

if (!Array.isArray(store.data)) {
    store.data = [];
    store.dirty = true;
}

for (const c of store.data) {
    if (c.off == null) {
        c.off = c.on;
        c.dropped = true;
        store.dirty = true;
    }
}

function callerStart(name) {
    const entry = { user: name, on: Date.now(), off: null };
    store.data.push(entry);
    if (store.data.length > MAX) store.data.splice(0, store.data.length - MAX);
    store.dirty = true;
    return entry;
}

function callerEnd(entry) {
    entry.off = Date.now();
    store.dirty = true;
}

const stripAnsi = s => s.replace(/\x1b\[[0-9;]*m/g, "");

function padVisible(s, width) {
    return s + " ".repeat(Math.max(1, width - stripAnsi(s).length));
}

function mins(ms) {
    return Math.max(1, Math.round(ms / 60000));
}

async function callersHandler(ctx) {
    const rows = store.data.slice(-SHOWN).reverse().map(c => {
        const when = chalk.dim(bbsShort(c.on, 'America/Denver'));
        const dur = c.off == null ? chalk.green("online now")
            : c.dropped ? chalk.dim("(dropped)")
            : chalk.dim(`${mins(c.off - c.on)} min`);
        return `${when}  ${padVisible(displayName(c.user), NAME_WIDTH)}${dur}`;
    });

    ctx.socket.write(
        `\n${chalk.bold.cyan("---[ Last Callers ]---")}\n\n` +
        `${rows.join("\n") || "No callers yet."}\n`
    );
}

module.exports = { callersHandler, callerStart, callerEnd };