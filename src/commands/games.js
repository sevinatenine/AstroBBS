const chalk = require("chalk").default;

const games = {
    ticTacToe: {
        name: "Tic-tac-toe",
        fn: (ctx) => { ctx.socket.write("\nTic-tac-toe: Not made yet\n") } 
    },
    chess: {
        name: "Chess",
        fn: (ctx) => { ctx.socket.write("\nChess: Not made yet\n") } 
    },
    hangman: {
        name: "Hangman",
        fn: (ctx) => { ctx.socket.write("\nHangman: Not made yet\n") } 
    },
};

const gamesList = Object.values(games).map((v, i) => `${chalk.green(String(i + 1))}. ${v.name}`).join("\n");

const GAMES_MENU = `
${chalk.bold.cyan("---[ Games ]---")}

${gamesList}

Enter the number of the game you wish to play or one of the commands below.

${chalk.bold.green("Q")} ${chalk.underline("Q")}uit

`

async function gamesHandler(ctx) {
    while (true) {
        ctx.socket.write(GAMES_MENU);
        const choice = (await ctx.prompt("Games > "));

        if (choice == "q" || choice == "quit") {
            return;
        } else if (/^\d+$/.test(choice)) {
            var c = parseInt(choice);
            var name = Object.keys(games)[c - 1];
            var game = games[name];

            if (!game) {
                ctx.socket.write(chalk.red("\nInvalid choice.\n\n"));
            } else {
                game.fn(ctx);
            }
        } 
    }
}

module.exports = { gamesHandler };