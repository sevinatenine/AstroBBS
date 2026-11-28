async function gamesHandler(ctx) {
    ctx.socket.write("Games coming soon.\n");
}

module.exports = { gamesHandler };