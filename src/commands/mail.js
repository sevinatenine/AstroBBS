const chalk = require('chalk').default;
const fs = require('node:fs');
const path = require('node:path');

const { register } = require('../data');
const { bbsShort, bbsDate } = require('../util');
const { getUser, displayName } = require("../users");

const MAIL_FILE = path.join(__dirname, '../../data', 'mail.json');
fs.mkdirSync(path.dirname(MAIL_FILE), { recursive: true });

const PAGE_SIZE = 10;

const store = register(MAIL_FILE, Object.create(null));

if (!store.data || !(store.data instanceof Array) ) {
    store.data = [];
    store.dirty = true;
}

const MENU = `
${chalk.bold.cyan("---[ Mail ]---")}

Page {p}/{m}.

{mail}

${chalk.bold.green("N")} ${chalk.underline("N")}ext page | ${chalk.bold.green("P")} ${chalk.underline("P")}revious page
${chalk.bold.green("Q")} ${chalk.underline("Q")}uit      | ${chalk.bold.green("W")} ${chalk.underline("W")}rite

`;

function inboxFor(ctx) {
    return store.data
        .filter(m => m.to === ctx.username.toLowerCase())
        .reverse();
}

function pageCount(list) {
    return Math.max(1, Math.ceil(list.length / PAGE_SIZE));
}

function getMail(list, p) {
    if (list.length === 0) return "No mail.";

    const start = p * PAGE_SIZE;
    return list
        .slice(start, start + PAGE_SIZE)
        .map((item, i) => {
            const subject = item.unread ? chalk.bold(item.subject) : item.subject;
            return `${chalk.bold.green(start + i + 1)}. ${item.unread ? chalk.bold.yellow("* ") : ""}${subject}` +
                ` ${chalk.dim(`from ${displayName(item.from)}`)}` +
                (item.date ? ` ${chalk.dim(`(${item.date})`)}` : "");
        })
        .join("\n") + "\n\nEnter the number of the message you wish to read or one of the commands below.";
}

function render(ctx, list, p) {
    ctx.socket.write(
        MENU
            .replace("{p}", () => p + 1)
            .replace("{m}", () => pageCount(list))
            .replace("{mail}", () => getMail(list, p))
    );
}

async function showItem(ctx, item) {
    const when = item.longDate || item.date;
    ctx.socket.write(
        `\n${chalk.bold.cyan(item.subject)}\n` +
        (when ? `${chalk.dim(when)}\n` : "") +
        `From: ${chalk.green(displayName(item.from))}\n` +
        `\n${item.body}\n
${chalk.bold.green("D")} ${chalk.underline("D")}elete | ${chalk.bold.green("U")} Mark ${chalk.underline("u")}nread
(Press Enter to go back)
\n`
    );
    var r = (await ctx.prompt("Message > ")).trim().toLowerCase();

    if (r == "d") {
        const confirm = (await ctx.prompt("Confirm (y/n): "));

        if (confirm.trim().toLowerCase() == "y") {
            item.deleted = true;
        }
    } else if (r == "u") {
        item.unread = true;
    }
}

async function mailHandler(ctx) {
    let page = 0;
    render(ctx, inboxFor(ctx), page);

    while (true) {
        const choice = (await ctx.prompt("Mail > ")).trim().toLowerCase();
        const inbox = inboxFor(ctx);
        const last = pageCount(inbox) - 1;
        page = Math.min(page, last);

        if (choice === "n" || choice === "next") {
            page = Math.min(page + 1, last);
        } else if (choice === "p" || choice === "previous" || choice === "prev") {
            page = Math.max(page - 1, 0);
        } else if (choice === "q" || choice === "quit") {
            return;
        } else if (choice === "w" || choice === "write") {
            var subject;
            var to;
            while (true) {
                to = (await ctx.prompt("Who would you like to send the message to: ")).trim().toLowerCase();
                if (!getUser(to)) {
                    ctx.socket.write(chalk.red("Invalid user.\n"));
                    continue;
                }
                break;
            }

            while (true) {
                subject = (await ctx.prompt("Enter the subject: ")).trim();
                const confirm = (await ctx.prompt("Confirm (y/n): "));
                if (confirm.trim().toLowerCase() == "y") {
                    break;
                }
            }

            ctx.socket.write(chalk.green("\nEnter the body of the message. You can use as many lines as needed. Enter DONE in a new line when you are finished.\n\n"));

            while (true) {
                var body = "";
                while (true) {
                    var line = (await ctx.prompt(": "));
                    if (line == "DONE") {
                        if (body.length > 0) {
                            body = body.slice(0, -1);
                        }
                        break;
                    } else {
                        body += line + "\n";
                    }
                }

                const confirm = (await ctx.prompt("Confirm (y/n): "));
                if (confirm.trim().toLowerCase() == "y") {
                    break;
                }
            }

            var n = Date.now();

            store.data.push({
                subject,
                body,
                to,
                unread: true,
                from: ctx.username,
                longDate: bbsDate(n, 'America/Denver'),
                date: bbsShort(n, 'America/Denver')
            })

            store.dirty = true;

            ctx.socket.write(chalk.blue("\nYour message has been sent\n"));
            
        } else if (/^\d+$/.test(choice)) {
            const item = inbox[Number(choice) - 1];
            if (item) {
                item.unread = false;
                await showItem(ctx, item);
                store.data = store.data.filter(e => !e.deleted);
                store.dirty = true;
            } else ctx.socket.write("No such item.\n");
        } else if (choice !== "") {
            ctx.socket.write("Unknown command.\n");
        }

        const current = inboxFor(ctx);
        page = Math.min(page, pageCount(current) - 1);
        render(ctx, current, page);
    }
}

function unreadCount(username) {
    const u = username.toLowerCase();
    return store.data.filter(m => m.to === u && m.unread).length;
}

module.exports = { mailHandler, unreadCount };