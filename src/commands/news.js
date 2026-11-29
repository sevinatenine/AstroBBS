const chalk = require('chalk').default;
const fs = require('node:fs');
const path = require('node:path');

const { register } = require('../data');
const { bbsShort, bbsDate } = require('../util');
const { newsSeenAt, markNewsSeen } = require('../users');

function unreadNewsCount(username) {
    const seen = newsSeenAt(username);
    return store.data.filter(i => (i.ts ?? 0) > seen).length;
}

const NEWS_FILE = path.join(__dirname, '../../data', 'news.json');
fs.mkdirSync(path.dirname(NEWS_FILE), { recursive: true });

const PAGE_SIZE = 10;

const store = register(NEWS_FILE, Object.create(null));

if (!store.data || !(store.data instanceof Array) ) {
    store.data = [];
    store.dirty = true;
}

function newsList() {
    return [...store.data].reverse();
}

const MENU = `
${chalk.bold.cyan("---[ News ]---")}

Page {p}/{m}.

{news}

${chalk.bold.green("N")} ${chalk.underline("N")}ext page | ${chalk.bold.green("P")} ${chalk.underline("P")}revious page
${chalk.bold.green("Q")} ${chalk.underline("Q")}uit{admin}

`;

function pageCount() {
    return Math.max(1, Math.ceil(store.data.length / PAGE_SIZE));
}

function getNews(p, seen) {
    if (store.data.length === 0) return "No news yet.";

    const start = p * PAGE_SIZE;
    return newsList()
        .slice(start, start + PAGE_SIZE)
        .map((item, i) => {
            const unread = (item.ts ?? 0) > seen;
            const title = unread ? chalk.bold(item.title) : item.title;
            return `${chalk.bold.green(start + i + 1)}. ${unread ? chalk.bold.yellow("* ") : ""}${title}` +
                (item.date ? ` ${chalk.dim(`(${item.date})`)}` : "");
        })
        .join("\n") + "\n\nEnter the number of the item you wish to view or one of the commands below.";
}

function render(ctx, p, seen) {
    ctx.socket.write(
        MENU
            .replace("{p}", () => p + 1)
            .replace("{m}", () => pageCount())
            .replace("{news}", () => getNews(p, seen))
            .replace("{admin}", () => ctx.isAdmin ? `      | ${chalk.bold.green("C")} ${chalk.underline("C")}reate` : "")
    );
}

async function showItem(ctx, item) {
    const when = item.longDate || item.date;
    ctx.socket.write(
        `\n${chalk.bold.cyan(item.title)}\n` +
        (when ? `${chalk.dim(when)}\n` : "") +
        `\n${item.body}\n\n`
    );
    await ctx.prompt("Press Enter to go back. ");
}

async function newsHandler(ctx) {
    const seen = ctx.guestUser ? Infinity : newsSeenAt(ctx.username);
    if (!ctx.guestUser) markNewsSeen(ctx.username);

    let page = 0;
    render(ctx, page, seen);

    while (true) {
        const choice = (await ctx.prompt("News > ")).trim().toLowerCase();
        const last = pageCount() - 1;
        page = Math.min(page, last);

        if (choice === "n" || choice === "next") {
            page = Math.min(page + 1, last);
        } else if (choice === "p" || choice === "previous" || choice === "prev") {
            page = Math.max(page - 1, 0);
        } else if (choice === "q" || choice === "quit") {
            return;
        } else if (choice === "c" || choice === "create") {
            if (!ctx.isAdmin) {
                ctx.socket.write("Unknown command.\n");
                render(ctx, page, seen);
                continue;
            }

            var name;
            while (true) {
                name = (await ctx.prompt("Enter news name: ")).trim();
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
                title: name,
                body,
                ts: n,
                longDate: bbsDate(n, 'America/Denver'),
                date: bbsShort(n, 'America/Denver')
            })

            store.dirty = true;

            markNewsSeen(ctx.username);

            ctx.socket.write(chalk.blue("\nYour message has been sent\n"));
            
        } else if (/^\d+$/.test(choice)) {
            const item = newsList()[Number(choice) - 1];
            if (item) await showItem(ctx, item);
            else ctx.socket.write("No such item.\n");
        } else if (choice !== "") {
            ctx.socket.write("Unknown command.\n");
        }

        render(ctx, page, seen);
    }
}

module.exports = { newsHandler, unreadNewsCount };