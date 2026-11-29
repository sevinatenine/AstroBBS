const net = require('node:net');
const chalk = require('chalk').default;
const { createUser, getUser, verifyUser, getDisplay } = require('./users');
const { aliasToCommand, handlers, GUEST_BLOCKED, menu } = require('./commands');
const { unreadCount } = require('./commands/mail');
const { unreadDmCount } = require('./commands/chat');
const { unreadNewsCount } = require('./commands/news');
const { logConnectFailed, logConnectSuccess } = require('./log');
const { callerStart, callerEnd } = require('./commands/callers');
const { addSession, removeSession } = require('./sessions');

const { queueSave, loadJson, register, flush } = require("./data");

const FAIL_LIMIT = 6, FAIL_WINDOW = 10 * 60_000;
const failures = new Map(); // ip -> { n, first }

function throttled(ip) {
    const f = failures.get(ip);
    if (!f) return false;
    if (Date.now() - f.first > FAIL_WINDOW) { failures.delete(ip); return false; }
    return f.n >= FAIL_LIMIT;
}
function noteFailure(ip) {
    const f = failures.get(ip);
    if (!f || Date.now() - f.first > FAIL_WINDOW) failures.set(ip, { n: 1, first: Date.now() });
    else f.n++;
}

setInterval(() => {
    const now = Date.now();
    for (const [ip, f] of failures) if (now - f.first > FAIL_WINDOW) failures.delete(ip);
}, 60_000).unref();

const WELCOME_ART = chalk.green(String.raw`                             ______  ______    _    
   /\        _              (____  \(____  \  | |   
  /  \   ___| |_   ____ ___  ____)  )____)  )  \ \  
 / /\ \ /___)  _) / ___) _ \|  __  (|  __  (    \ \ 
| |__| |___ | |__| |  | |_| | |__)  ) |__)  )____) )
|______(___/ \___)_|   \___/|______/|______(______/ `) + `

Welcome to ${chalk.green("AstroBBS!")}

Enter your username, GUEST or NEW.
`;

function welcome(socket) {
    socket.write(WELCOME_ART);
}

const MAX_BUF = 4096;

function makeReader(socket) {
    let line = '', curPrompt = '', masked = false;
    let waiting = null, closed = false;
    let state = 0, verb = 0, sawCR = false, serverEcho = false;
    const queue = [];

    let negotiated = false;

    const echo = s => { if (serverEcho) socket.write(s); };

    function submit() {
        echo("\r\n");
        const l = line; line = '';
        if (waiting) { const w = waiting; waiting = null; w.resolve(l); }
        else queue.push(l);
    }

    socket.on('data', chunk => {
        for (const b of chunk) {
            if (state === 1) { verb = b; state = (b >= 251 && b <= 254) ? 2 : b === 250 ? 3 : 0; continue; }
            if (state === 2) { if (verb === 253 && b === 1) serverEcho = true; state = 0; continue; }
            if (state === 3) { if (b === 240) state = 0; continue; }
            if (b === 255) {
                state = 1;
                if (!negotiated) {
                    negotiated = true;
                    socket.write(Buffer.from([255,251,1, 255,251,3, 255,253,3]));
                }
                continue;
            }

            if (b === 13) { sawCR = true; submit(); continue; }
            if (b === 10) { if (!sawCR) submit(); sawCR = false; continue; }
            sawCR = false;
            if (b === 0) continue;

            if (b === 8 || b === 127) {
                if (line.length) { line = line.slice(0, -1); echo("\b \b"); }
            } else if (b >= 32 && b < 127 && line.length < MAX_BUF) {
                line += String.fromCharCode(b);
                echo(masked ? "*" : String.fromCharCode(b));
            }
        }
    });

    socket.on('close', () => {
        closed = true;
        if (waiting) { waiting.reject(new Error('closed')); waiting = null; }
    });

    function prompt(p, { mask = false } = {}) {
        curPrompt = p; masked = mask;
        socket.write(chalk.cyan(p));
        return new Promise((resolve, reject) => {
            if (closed) return reject(new Error('closed'));
            if (queue.length) return resolve(queue.shift());
            waiting = { resolve, reject };
        });
    }

    prompt.redraw = () => {
        socket.write("\r\x1b[K" + chalk.cyan(curPrompt) + (masked ? "*".repeat(line.length) : line));
    };

    return prompt;
}

const passwordReq = "8 to 128 characters long and only using printable ASCII (letters, numbers, symbols, spaces).";

function validPassword(p) {
    return p.length >= 8
        && p.length <= 128
        && /^[\x20-\x7E]+$/.test(p);
}

async function clientHandler(socket) {
    const ip = socket.remoteAddress;

    console.log('Client connected:', socket.remoteAddress, socket.remotePort);

    const prompt = makeReader(socket);

    welcome(socket);

    var next;
    var guestUser = false;
    var loggedIn = false;
    var username = null;

    while (true) {
        var usernameP = (await prompt("> ")).trim();

        const cmd = usernameP.toUpperCase();

        if (cmd == "NEW") {
            next = "new";
            break;
        } else if (cmd == "GUEST") {
            next = "guest";
            break;
        } else {
            next = "username";
            break;
        }
    }

    if (next == "new") {
        let name;
        while (true) {
            name = (await prompt("Enter a username: ")).trim();
            const RESERVED = new Set(['guest', 'new', '__proto__', 'constructor', 'prototype']);

            if (!/^[A-Za-z0-9_-]{3,20}$/.test(name) || RESERVED.has(name.toLowerCase())) {
                socket.write(chalk.red("Usernames are 3-20 characters: letters, numbers, _ or -.\n"));
                continue;
            }
            
            if (getUser(name)) {
                socket.write(chalk.red("A user with this username already exists.\n"));
                continue;
            }
            break;
        }
        while (true) {
            const pw = await prompt("Enter a password: ", { mask: true});
            if (!validPassword(pw)) {
                socket.write(chalk.red("Invalid password. Passwords need to be " + passwordReq + "\n"));
                continue;
            }
            const pw2 = await prompt("Confirm password: ", { mask: true});
            if (pw !== pw2) {
                socket.write(chalk.red("Passwords don't match.\n"));
                continue;
            }
            try {
                await createUser(name, pw);
            } catch (e) {
                socket.write(chalk.red("Failed to create user.\n"));
                socket.end();
                return;
            }
            break;
        }
        username = name;
        loggedIn = true;
        socket.write(`\nWelcome, ${getDisplay(name)}!\n`);
    } else if (next == "guest") {
        guestUser = true;
        loggedIn = false;
    } else if (next == "username") {
        username = usernameP;

        if (throttled(ip)) {
            socket.end("Too many failed attempts. Try again later.\n");
            return;
        }

        for (let i = 0; i < 3; i++) {
            const pw = await prompt("Password: ", { mask: true});
            if (await verifyUser(username, pw)) { loggedIn = true; break; }
            socket.write(chalk.red("Incorrect username or password.\n"));
            logConnectFailed(username, ip);
            noteFailure(ip);
            if (throttled(ip)) break;
        }
        if (!loggedIn) { socket.end("Too many failed attempts.\n"); return; }

        socket.write(`\nWelcome back, ${getDisplay(username)}!\n`);
    }

    const ctx = {
        socket, prompt,
        redraw: prompt.redraw,
        username: guestUser ? 'guest' : getUser(username).name,
        isAdmin: guestUser ? false : !!getUser(username)?.admin,
        guestUser,
        display: guestUser ? 'guest' : getDisplay(getUser(username).name),
    };

    addSession(ctx);
    socket.once('close', () => removeSession(ctx));

    if (!guestUser) {
        const mail = unreadCount(ctx.username);
        const dms = unreadDmCount(ctx.username)
        const news = unreadNewsCount(ctx.username);

        logConnectSuccess(ctx.username, ip);
        const session = callerStart(ctx.username);
        socket.once('close', () => callerEnd(session));

        if (news > 0) socket.write(chalk.yellow(`\nThere ${news === 1 ? "is 1 new news item" : `are ${news} new news items`}.`));;
        if (mail > 0) socket.write(chalk.yellow(`\nYou have ${mail} unread message${mail === 1 ? "" : "s"}.`));
        if (dms > 0) socket.write(chalk.yellow(`\nYou have ${dms} unread DM conversation${dms === 1 ? "" : "s"}.`));

        if (mail > 0 || dms > 0 || news > 0) socket.write("\n");
    }

    menu(ctx);

    while (true) {
        const input = (await prompt("> ")).trim().toLowerCase();
        if (!input) continue;

        const cmd = aliasToCommand.get(input);
        if (!cmd) {
            socket.write(chalk.red("Unknown command. Type ? for the menu.\n"));
            continue;
        }
        if (cmd === 'quit') {
            socket.end("Goodbye!\n");
            return;
        }
        if (guestUser && GUEST_BLOCKED.has(cmd)) {
            socket.write(chalk.red("You need to log in to use that.\n"));
            continue;
        }

        await handlers[cmd](ctx);
        if (cmd !== 'menu') menu(ctx);
    }

    // socket.write(u);

    // socket.on('data', (data) => {
    //     console.log('Received:', data.toString().trim());

    //     socket.write(`Echo: ${data}`);
    // });
}

module.exports = { clientHandler };