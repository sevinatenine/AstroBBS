const net = require('node:net');

const { clientHandler } = require("./clientHandler");

const server = net.createServer((socket) => {
    clientHandler(socket).catch(err => {
        if (err.message !== 'closed') console.error('Handler error:', err);
        socket.destroy();
    });

    socket.on('error', (err) => {
        console.error('Socket error:', err.message);
    });

    socket.on('end', () => {
        console.log('Client disconnected');
    });
});

server.on('error', (err) => {
    console.error('Server error:', err.message);
});

const PORT = 2323;
server.listen(PORT, '127.0.0.1', () => {
    console.log(`TCP server listening on 127.0.0.1:${PORT}`);
});