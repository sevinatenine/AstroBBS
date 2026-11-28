async function mailHandler(ctx) {
    ctx.socket.write("Mail coming soon.\n");
}

module.exports = { mailHandler };