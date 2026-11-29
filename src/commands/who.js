const path = require('node:path');
const fs = require('node:fs');
const chalk = require('chalk').default;

const { bbsShort } = require('../util');
const { displayName } = require('../users');
const { sessions } = require("../sessions");

async function whoHandler(ctx) {
    console.log(sessions);
    const rows = [...sessions].map(e => displayName(e.username));

    ctx.socket.write(
        `\n${chalk.bold.cyan("---[ Who's Online? ]---")}\n\n` +
        `${rows.join("\n")}\n`
    );
}

module.exports = { whoHandler };