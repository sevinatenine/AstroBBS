const chalk = require('chalk').default;
const fs = require('node:fs');
const path = require('node:path');

const { register } = require('../data');
const { bbsShort } = require('../util');
const { displayName } = require('../users');

const FILE = path.join(__dirname, '../../data', 'oneliners.json');
fs.mkdirSync(path.dirname(FILE), { recursive: true });

const MAX = 100, SHOWN = 15, MAX_LEN = 70, COOLDOWN = 10_000;

const store = register(FILE, []);
if (!Array.isArray(store.data)) { store.data = []; store.dirty = true; }

const lastPost = new Map();

function wall() {
    const rows = store.data.slice(-SHOWN).map(o =>
        `${chalk.dim(bbsShort(o.ts, 'America/Denver'))} ${chalk.green(displayName(o.from))}: ${o.text}`
    );
    return `\n${chalk.bold.cyan("---[ Oneliners ]---")}\n\n` +
        `${rows.join("\n") || chalk.dim("The wall is empty. Be the first!")}\n\n`;
}

async function onelinersHandler(ctx) {
    ctx.socket.write(wall());

    if (ctx.guestUser) {
        ctx.socket.write(chalk.dim("Log in to post.\n"));
        return;
    }

    const text = (await ctx.prompt("Leave a oneliner (Enter to skip): ")).trim().slice(0, MAX_LEN);
    if (!text) return;

    const last = lastPost.get(ctx.username) ?? 0;
    const wait = COOLDOWN - (Date.now() - last);
    if (wait > 0) {
        ctx.socket.write(chalk.red(`Slow down, try again in ${Math.ceil(wait / 1000)}s.\n`));
        return;
    }

    store.data.push({ from: ctx.username, text, ts: Date.now() });
    if (store.data.length > MAX) store.data.splice(0, store.data.length - MAX);
    store.dirty = true;
    lastPost.set(ctx.username, Date.now());

    ctx.socket.write(wall());
}

module.exports = { onelinersHandler };