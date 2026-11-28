async function chatHandler(ctx) {
    ctx.socket.write("Chat coming soon.\n");
}

module.exports = { chatHandler };