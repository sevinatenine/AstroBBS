const chalk = require('chalk').default;
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const { register } = require('../data');
const { bbsShort, bbsDate } = require('../util');
const { getUser, displayName } = require("../users");
const { sessions } = require('../sessions');

const CHAT_FILE = path.join(__dirname, '../../data', 'chat.json');
fs.mkdirSync(path.dirname(CHAT_FILE), { recursive: true });

const MAX_HISTORY = 1000;
const HISTORY_SHOWN = 40;
const MAX_MSG_LEN = 500;

const store = register(CHAT_FILE, Object.create(null));

if (!store.data.dms || Array.isArray(store.data.dms)) {
    store.data.dms = {};
    store.dirty = true;
}

function dmKey(a, b) {
    return [a.toLowerCase(), b.toLowerCase()].sort().join(":");
}

if (!store.data.channels) store.data.channels = {};


// const MENU = `
// ${chalk.bold.cyan("---[ Chat ]---")}

// Page {p}/{m}.

// {mail}

// ${chalk.bold.green("N")} ${chalk.underline("N")}ext page | ${chalk.bold.green("P")} ${chalk.underline("P")}revious page
// ${chalk.bold.green("Q")} ${chalk.underline("Q")}uit      | ${chalk.bold.green("W")} ${chalk.underline("W")}rite

// `;

function chatMenu(ctx) {
    const n = unreadDmCount(ctx.username);
    const badge = n > 0 ? " " + chalk.bold.yellow(`(${n} unread)`) : "";
    return `
${chalk.bold.cyan("---[ Chat ]---")}

${chalk.bold.green("D")} ${chalk.underline("D")}irect Messages${badge}
${chalk.bold.green("C")} ${chalk.underline("C")}hannels
${chalk.bold.green("Q")} ${chalk.underline("Q")}uit

`;
}

const channels = [
    "#general",
    "#random",
    "#help",
    "#news",
    "#games",
    "#mud",
    "#art",
    "#tech",
    "#music",
    "#offtopic",
];

for (var i of channels) {
    if (!store.data.channels[i]) {
        store.data.channels[i] = [];
    }
}

const bus = new EventEmitter();
bus.setMaxListeners(0);

const present = {};
for (const c of channels) present[c] = new Set();


function fmt(msg) {
    const stamp = chalk.dim(bbsShort(msg.ts, 'America/Denver'));
    if (msg.system) return `${stamp} ${chalk.yellow("* " + msg.text)}`;
    return `${stamp} ${chalk.green(displayName(msg.from))}: ${msg.text}`;
}

function getDms(username) {
    const me = username.toLowerCase();
    return Object.entries(store.data.dms)
        .filter(([, d]) => d.users.includes(me))
        .map(([key, d]) => ({
            key,
            with: d.users.find(u => u !== me) ?? me,
            last: d.messages[d.messages.length - 1],
            unread: isUnread(d, me),
        }))
        .sort((a, b) => (b.last?.ts ?? 0) - (a.last?.ts ?? 0));
}

function announce(channel, ctx, text) {
    bus.emit(channel, { system: true, text, ts: Date.now() }, ctx);
}

async function enterChannel(ctx, name) {
    ctx.socket.write(`\n${chalk.bold.cyan(`---[ ${name} ]---`)}\n`);
    ctx.socket.write(chalk.dim("/leave to exit, /who to see who's here.\n\n"));
    for (const m of store.data.channels[name].slice(-HISTORY_SHOWN)) {
        ctx.socket.write(fmt(m) + "\n");
    }

    const listener = (msg, sender) => {
        if (sender === ctx) return;
        ctx.socket.write("\r\x1b[K" + fmt(msg) + "\n");
        ctx.redraw();
    };

    bus.on(name, listener);
    present[name].add(ctx);
    announce(name, ctx, `${ctx.display} joined`);

    try {
        while (true) {
            const text = clean((await ctx.prompt("] ")).trim());
            if (!text) continue;
            if (text === "/leave") break;
            if (text === "/help") {
                ctx.socket.write("Commands:\n/leave - Leaves the channel\n/who - Lists the users in the channel\n/help - Displays this menu\n");
                continue;
            };
            if (text === "/who") {
                const names = [...present[name]].map(c => c.display).join(", ");
                ctx.socket.write(chalk.dim(`Here: ${names}\n`));
                continue;
            }
            if (name == "#mud") {
                ctx.socket.write(chalk.dim("You can't send messages here! This is just a mirror of the MUD's shouted messages!\n"));
                continue;
            }
            sendMessage(name, ctx, text);
        }
    } finally {
        bus.off(name, listener);
        present[name].delete(ctx);
        announce(name, ctx, `${ctx.display} left`);
    }
}

function clean(text) {
    return text.replace(/[\x00-\x1f\x7f-\x9f]/g, "").slice(0, MAX_MSG_LEN);
}

function post(channel, from, text, sender = null) {
    const msg = { from, text, ts: Date.now() };
    const log = store.data.channels[channel];
    log.push(msg);
    if (log.length > MAX_HISTORY) log.splice(0, log.length - MAX_HISTORY);
    store.dirty = true;
    bus.emit(channel, msg, sender);
}

function sendMessage(channel, ctx, text) {
    post(channel, ctx.username, text, ctx);
}

function sendAs(channel, username, text) {
    if (!channels.includes(channel)) return false;

    const msg = clean(String(text ?? "")).trim();
    const from = getUser(String(username ?? ""))?.name
        ?? clean(String(username ?? "")).trim().slice(0, 20);
    if (!msg || !from) return false;

    post(channel, from, msg);
    return true;
}

function listChannels() {
    var out = "";

    for (var i = 0; i < channels.length; i++) {
        out += `${chalk.green(String(i + 1))}. ${channels[i]}\n`
    }

    return out;
}

const CHANNELS_MENU = `
${chalk.bold.cyan("---[ Chat | Channels ]---")}

${listChannels()}

Enter the number of the channel you wish to chat in or one of the commands below.

${chalk.bold.green("Q")} ${chalk.underline("Q")}uit
`;

function makeDmsMenu(ctx, dms) {
    const list = dms.length === 0
        ? chalk.dim("No conversations yet.\n")
        : dms.map((d, i) =>
            `${chalk.green(String(i + 1))}. ${d.unread ? chalk.bold.yellow("* ") + chalk.bold(displayName(d.with)) : displayName(d.with)}` +
            (d.last ? ` ${chalk.dim(`(${bbsShort(d.last.ts, 'America/Denver')})`)}` : "")
          ).join("\n") + "\n";

    return `
${chalk.bold.cyan("---[ Chat | Direct Messages ]---")}

${list}
Enter the number of the DM you wish to chat in or one of the commands below.

${chalk.bold.green("N")} ${chalk.underline("N")}ew conversation | ${chalk.bold.green("Q")} ${chalk.underline("Q")}uit

`;
}

function sendDm(key, ctx, other, text) {
    let dm = store.data.dms[key];
    if (!dm) {
        dm = store.data.dms[key] = {
            users: [ctx.username.toLowerCase(), other],
            messages: [],
        };
    }
    const msg = { from: ctx.username, text, ts: Date.now() };
    dm.messages.push(msg);
    if (dm.messages.length > MAX_HISTORY) dm.messages.splice(0, dm.messages.length - MAX_HISTORY);
    store.dirty = true;

    if (other !== ctx.username.toLowerCase()) {
        for (const c of sessions) {
            if (c.guestUser || c.socket.destroyed) continue;
            if (c.username.toLowerCase() !== other) continue;
            if (c.currentDm === key) continue;
            c.socket.write("\r\x1b[K" + chalk.yellow(`* New DM from ${ctx.display}`) + "\n");
            c.redraw();
        }
    }

    bus.emit("dm:" + key, msg, ctx);
}

async function enterDm(ctx, dm) {
    const event = "dm:" + dm.key;
    ctx.currentDm = dm.key;

    ctx.socket.write(`\n${chalk.bold.cyan(`---[ DM with ${displayName(dm.with)} ]---`)}\n`);
    ctx.socket.write(chalk.dim("/leave to exit, /help for commands.\n\n"));
    for (const m of (store.data.dms[dm.key]?.messages ?? []).slice(-HISTORY_SHOWN)) {
        ctx.socket.write(fmt(m) + "\n");
    }
    markRead(dm.key, ctx.username);

    const listener = (msg, sender) => {
        if (sender === ctx) return;
        markRead(dm.key, ctx.username);
        ctx.socket.write("\r\x1b[K" + fmt(msg) + "\n" + chalk.cyan("] "));
    };
    bus.on(event, listener);

    try {
        while (true) {
            const text = clean((await ctx.prompt("] ")).trim());
            if (!text) continue;
            if (text === "/leave") break;
            if (text === "/help") {
                ctx.socket.write("Commands:\n/leave - Leaves the conversation\n/help - Displays this menu\n");
                continue;
            }
            sendDm(dm.key, ctx, dm.with, text);
        }
    } finally {
        ctx.currentDm = null;
        bus.off(event, listener);
        markRead(dm.key, ctx.username);
    }
}

function markRead(key, username) {
    const dm = store.data.dms[key];
    if (!dm) return;
    dm.read ??= {};
    dm.read[username.toLowerCase()] = Date.now();
    store.dirty = true;
}

function isUnread(dm, me) {
    const readTs = dm.read?.[me] ?? 0;
    return dm.messages.some(m => m.from.toLowerCase() !== me && m.ts > readTs);
}

function unreadDmCount(username) {
    return getDms(username).filter(d => d.unread).length;
}

async function chatHandler(ctx) {
    ctx.socket.write(chatMenu(ctx));

    while (true) {
        const choice = (await ctx.prompt("Chat > ")).trim().toLowerCase();

        if (choice == "q" || choice == "quit") {
            return;
        } else if (choice == "d" || choice == "direct" || choice == "dm" || choice == "dms") {
            if (ctx.guestUser) { ctx.socket.write(chalk.red("Log in to use DMs.\n")); continue; }
            while (true) {
                const dms = getDms(ctx.username);
                ctx.socket.write(makeDmsMenu(ctx, dms));

                const dm = (await ctx.prompt("DM > ")).trim().toLowerCase();

                if (dm == "q" || dm == "quit") {
                    break;
                } else if (dm == "n" || dm == "new") {
                    const who = (await ctx.prompt("Message who: ")).trim().toLowerCase();
                    if (!getUser(who)) {
                        ctx.socket.write(chalk.red("Invalid user.\n"));
                        continue;
                    }
                    await enterDm(ctx, { key: dmKey(ctx.username, who), with: who });
                } else if (/^\d+$/.test(dm)) {
                    const c = dms[parseInt(dm) - 1];
                    if (!c) {
                        ctx.socket.write(chalk.red("Invalid DM.\n"));
                        continue;
                    }
                    await enterDm(ctx, c);
                }
            }
            ctx.socket.write(chatMenu(ctx));
        } else if (choice == "c" || choice == "channels" || choice == "channel") {

            ctx.socket.write(CHANNELS_MENU);

            while (true) {
                const channel = (await ctx.prompt("Channels > ")).trim().toLowerCase();

                if (channel == "q" || channel == "quit") {
                    break;
                } else if (/^\d+$/.test(channel)) {
                    var c = channels[parseInt(channel) - 1];

                    if (!c) {
                        ctx.socket.write(chalk.red("Invalid channel.\n") + CHANNELS_MENU);
                        continue;
                    }

                    await enterChannel(ctx, c);
                    ctx.socket.write(CHANNELS_MENU);
                }
            }
            ctx.socket.write(chatMenu(ctx));
        } else if (choice !== "") {
            ctx.socket.write("Unknown command.\n");
        }
    }
}

module.exports = { chatHandler, unreadDmCount, sendAs };