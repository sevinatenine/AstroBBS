async function mudHandler(ctx) {
    ctx.socket.write("MUD coming soon.\n");
}

module.exports = { mudHandler };