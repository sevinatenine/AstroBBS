const chalk = require('chalk').default;
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { broadcast, sessions } = require('../sessions');
const { logData } = require('../log');

const { bbsShort, bbsDate } = require('../util');
const { getUser, displayName } = require("../users");

function mainMenu(ctx) {
    var admin = ctx.isAdmin ? ` | ${chalk.bold.green("A")} ${chalk.underline("A")}dmin` : "";
    var admin2 = ctx.isAdmin ? "/Admin" : "";

    return `
${chalk.bold.cyan(`---[ Settings${admin2} ]---`)}

${chalk.bold.green("G")} ${chalk.underline("G")}eneral${admin}
${chalk.bold.green("Q")} ${chalk.underline("Q")}uit

`;
}

function makeSettingsMenu(ctx, dms) {
    return "";
}

async function settingsHandler(ctx) {
    ctx.socket.write(mainMenu(ctx));

    while (true) {
        const choice = (await ctx.prompt("Settings > ")).trim().toLowerCase();

        if (choice == "q" || choice == "quit") {
            return;
        } else if (choice == "g" || choice == "gen" || choice == "general") {
            ctx.socket.write("Settings coming in the future.\n");
        } else if (ctx.isAdmin && (choice == "a" || choice == "admin" || choice == "mod")) {

            // ctx.socket.write(CHANNELS_MENU);

            while (true) {
                const prompt = (await ctx.prompt("$ "));
                const cmdSplit = prompt.split(" ");
                const args = cmdSplit.slice(1);
                const cmd = cmdSplit[0].trim().toLowerCase();

                if (cmd == "q" || cmd == "quit" || cmd == "exit") {
                    break;
                } else if (cmd == "broadcast" || cmd == "bc") {
                    const text = args.join(" ").trim();
                    if (!text) { ctx.socket.write(chalk.red("Usage: broadcast <message>\n")); continue; }
                    const n = broadcast(text);
                    logData("INFO", `Broadcast by ${ctx.username}: ${JSON.stringify(text.slice(0, 100))}`);
                    ctx.socket.write(chalk.green(`Sent to ${n} session${n === 1 ? "" : "s"}.\n`));

                } else if (cmd === "kick" || cmd === "k") {
                    const name = (args[0] ?? "").toLowerCase();
                    const reason = args.slice(1).join(" ").slice(0, 100) || "No reason given";

                    if (!name) { ctx.socket.write(chalk.red("Usage: kick <user> [reason]\n")); continue; }

                    const target = getUser(name);
                    if (!target) { ctx.socket.write(chalk.red(`No user named "${name}".\n`)); continue; }
                    if (name === ctx.username.toLowerCase()) { ctx.socket.write(chalk.red("You can't kick yourself.\n")); continue; }
                    if (target.admin) { ctx.socket.write(chalk.red("You can't kick another admin.\n")); continue; }

                    const victims = [...sessions].filter(c => !c.guestUser && c.username.toLowerCase() === name);
                    if (!victims.length) { ctx.socket.write(chalk.red(`${target.name} isn't online.\n`)); continue; }

                    for (const c of victims) {
                        c.socket.write(`\n\n${chalk.red("You have been kicked by an admin.")}\nReason: ${reason}\n\n`);
                        c.socket.end();
                    }

                    logData("INFO", `Kick: ${ctx.username} kicked ${JSON.stringify(target.name)}: ${JSON.stringify(reason)}`);
                    ctx.socket.write(chalk.green(`Kicked ${target.name} (${victims.length} session${victims.length === 1 ? "" : "s"}).\n`));
                } else if (cmd == "") {

                } else {
                    ctx.socket.write(chalk.red("Command not found.\n"));
                }
            }
        } else if (choice !== "") {
            ctx.socket.write("Unknown command.\n");
        }
    }
}

module.exports = { settingsHandler };