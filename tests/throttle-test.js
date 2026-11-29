// Usage: node throttle-test.js [username] [connections] [host] [port]
// Defaults: simon 5 127.0.0.1 2323
//
// Opens connections one after another, enters the username, then keeps sending
// wrong passwords until the server hangs up. With FAIL_LIMIT = 6 you should see:
//   #1 and #2 use up 3 attempts each and get locked out,
//   #3 onward are refused before any password is asked.

const net = require('node:net');

const USER = process.argv[2] ?? 'simon';
const CONNECTIONS = Number(process.argv[3] ?? 5);
const HOST = process.argv[4] ?? '127.0.0.1';
const PORT = Number(process.argv[5] ?? 2323);
const TIMEOUT_MS = 8000;

const strip = s => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');

function attempt(n) {
    return new Promise(resolve => {
        const sock = net.connect(PORT, HOST);
        let stage = 'user', buf = '', all = '', sent = 0, done = false;

        const finish = reason => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            sock.destroy();

            const text = strip(all);
            let result;
            if (/Try again later/.test(text)) result = 'REFUSED (throttled before any password prompt)';
            else if (/Too many failed attempts/.test(text)) result = 'locked out after failed attempts';
            else if (/Welcome back/.test(text)) result = 'LOGGED IN (the password somehow worked!)';
            else result = `ended (${reason})`;

            resolve({ n, sent, result, refused: /Try again later/.test(text) });
        };

        const timer = setTimeout(() => finish('timeout'), TIMEOUT_MS);

        sock.setEncoding('latin1');

        sock.on('data', chunk => {
            all += chunk;
            buf += chunk;
            const text = strip(buf);

            if (stage === 'user' && text.endsWith('> ')) {
                sock.write(`${USER}\r\n`);
                stage = 'pw';
                buf = '';
            } else if (stage === 'pw' && text.endsWith('Password: ')) {
                sent++;
                sock.write(`wrong-password-${n}-${sent}\r\n`);
                buf = '';
            }
        });

        sock.on('close', () => finish('closed'));
        sock.on('error', e => finish(e.code ?? e.message));
    });
}

(async () => {
    console.log(`Target ${HOST}:${PORT}, username "${USER}", up to ${CONNECTIONS} connections\n`);

    let total = 0;
    let firstRefused = null;

    for (let i = 1; i <= CONNECTIONS; i++) {
        const r = await attempt(i);
        total += r.sent;
        console.log(`#${i}: sent ${r.sent} wrong password(s) (${total} total) -> ${r.result}`);
        if (r.refused && firstRefused === null) firstRefused = { conn: i, total };
        await new Promise(res => setTimeout(res, 300));
    }

    console.log();
    if (firstRefused) {
        console.log(`Throttle kicked in: connection #${firstRefused.conn} was refused after ${firstRefused.total} wrong passwords.`);
    } else {
        console.log('The throttle never kicked in. Check that throttled()/noteFailure() are wired in and that the IP is the same on every connection.');
        process.exitCode = 1;
    }
})();