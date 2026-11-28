const net = require('node:net');
const chalk = require('chalk').default;
const { createUser, getUser, verifyUser, getDisplay } = require('./users');
const { aliasToCommand, handlers, GUEST_BLOCKED, menu } = require('./commands');

const { queueSave, loadJson, register, flush } = require("./data");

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
    socket.setEncoding('utf8');
    let buf = '';
    let waiting = null;
    let closed = false;

    function pump() {
        if (!waiting) return;
        const i = buf.search(/\r\n|\n|\r/);
        if (i === -1) return;
        const line = buf.slice(0, i);
        buf = buf.slice(i).replace(/^(\r\n|\n|\r)/, '');
        const w = waiting; waiting = null;
        w.resolve(line);
    }

    socket.on('data', d => {
        buf += d;
        pump();
        if (buf.length > MAX_BUF) {
            socket.end(chalk.red('\nInput too long.\n'));
            socket.destroy();
        }
    });
    socket.on('close', () => {
        closed = true;
        if (waiting) { waiting.reject(new Error('closed')); waiting = null; }
    });

    return function prompt(p) {
        socket.write(chalk.cyan(p));
        return new Promise((resolve, reject) => {
            if (closed) return reject(new Error('closed'));
            waiting = { resolve, reject };
            pump();
        });
    };
}

const passwordReq = "8 to 128 characters long and only using printable ASCII (letters, numbers, symbols, spaces).";

function validPassword(p) {
    return p.length >= 8
        && p.length <= 128
        && /^[\x20-\x7E]+$/.test(p);
}

async function clientHandler(socket) {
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
            if (!/^[A-Za-z0-9_-]{3,20}$/.test(name) || name.toUpperCase() === 'GUEST' || name.toUpperCase() === 'NEW') {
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
            const pw = await prompt("Enter a password: ");
            if (!validPassword(pw)) {
                socket.write(chalk.red("Invalid password. Passwords need to be " + passwordReq + "\n"));
                continue;
            }
            const pw2 = await prompt("Confirm password: ");
            if (pw !== pw2) {
                socket.write(chalk.red("Passwords don't match.\n"));
                continue;
            }
            try {
                await createUser(name, pw);
            } catch (e) {
                socket.write(chalk.red("Failed to create user.\n"));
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
        for (let i = 0; i < 3; i++) {
            const pw = await prompt("Password: ");
            if (await verifyUser(username, pw)) { loggedIn = true; break; }
            socket.write(chalk.red("Incorrect username or password.\n"));
        }
        if (!loggedIn) { socket.end("Too many failed attempts.\n"); return; }
        socket.write(`\nWelcome back, ${getDisplay(username)}!\n`);
    }

    const ctx = { socket, prompt, username: guestUser ? 'guest' : username, isAdmin: getUser(username)?.admin ,guestUser };
    menu(socket);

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
        if (cmd !== 'menu') menu(socket);
    }

    // socket.write(u);

    // socket.on('data', (data) => {
    //     console.log('Received:', data.toString().trim());

    //     socket.write(`Echo: ${data}`);
    // });
}

module.exports = { clientHandler };