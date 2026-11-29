const { artHandler } = require("./commands/art");
const { chatHandler } = require("./commands/chat");
const { gamesHandler } = require("./commands/games");
const { mailHandler } = require("./commands/mail");
const { mudHandler } = require("./commands/mud");
const { newsHandler } = require("./commands/news");
const { callersHandler } = require("./commands/callers");
const { settingsHandler } = require("./commands/settings");
const { whoHandler } = require("./commands/who");
const { onelinersHandler } = require("./commands/oneliners");


const chalk = require('chalk').default;

const MENU = `
${chalk.bold.cyan("---[ Menu ]---")}

${chalk.bold.green("C")} ${chalk.underline("C")}hat           | ${chalk.bold.green("N")} ${chalk.underline("N")}ews
${chalk.bold.green("M")} ${chalk.underline("M")}ail           | ${chalk.bold.green("A")} ${chalk.underline("A")}rt
${chalk.bold.green("O")} C${chalk.underline("o")}nnect to MUD | ${chalk.bold.green("?")} Menu
${chalk.bold.green("G")} ${chalk.underline("G")}ames          | ${chalk.bold.green("L")} Ca${chalk.underline("l")}lers
${chalk.bold.green("W")} ${chalk.underline("W")}ho's Online?  | ${chalk.bold.green("S")} ${chalk.underline("S")}ettings{admin}
${chalk.bold.green("1")} Oneliners      | ${chalk.bold.green("Q")} ${chalk.underline("Q")}uit

`;

function menu(ctx) {
    ctx.socket.write(MENU.replace("{admin}", ctx.isAdmin ? "/Admin" : ""));
}

const commands = {
    chat:      ["chat", "c"],
    mail:      ["mail", "m"],
    mud:       ["connect", "mud", "o"],
    games:     ["games", "g"],
    news:      ["news", "n"],
    art:       ["art", "a"],
    quit:      ["quit", "q"],
    menu:      ["menu", "?"],
    callers:   ["callers", "call", "caller", "l"],
    settings:  ["settings", "set", "s"],
    who:       ["who", "who's", "online", "w"],
    oneliners: ["one", "oneliner", "oneliners", "1"]
};

const aliasToCommand = new Map();
for (const [cmd, aliases] of Object.entries(commands)) {
    for (const a of aliases) aliasToCommand.set(a, cmd);
}

const handlers = {
    chat:      chatHandler,
    mail:      mailHandler,
    mud:       mudHandler,
    games:     gamesHandler,
    news:      newsHandler,
    art:       artHandler,
    callers:   callersHandler,
    who:       whoHandler,
    settings:  settingsHandler,
    oneliners: onelinersHandler,
    menu,
};

const GUEST_BLOCKED = new Set(['mail', 'settings']);

module.exports = { commands, aliasToCommand, handlers, GUEST_BLOCKED, menu };