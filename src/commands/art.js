async function artHandler(ctx) {
    ctx.socket.write("Art coming soon.\n");
}

module.exports = { artHandler };