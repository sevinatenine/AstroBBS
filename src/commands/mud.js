const chalk = require('chalk').default;
const fs = require('node:fs');
const path = require('node:path');

const { register } = require('../data');
const { bbsShort, bbsDate } = require('../util');
const { getUser, displayName: disp } = require("../users");
const { sendAs } = require("./chat");

const MUD_FILE = path.join(__dirname, '../../data', 'mud.json');
fs.mkdirSync(path.dirname(MUD_FILE), { recursive: true });

const TOWN_MAP_FILE = path.join(__dirname, '../../maps', 'town.json');
const TOWN_AREA = JSON.parse(fs.readFileSync(TOWN_MAP_FILE, "utf-8"));

const store = register(MUD_FILE, Object.create(null));

if (!store.data || (store.data instanceof Array) ) {
    store.data = {};
    store.dirty = true;
}

if (!store.data.houses) { store.data.houses = {}; store.dirty = true; }
delete store.data.claimedHouses;
for (const h of Object.values(store.data.houses)) {
    const start = h.rooms[h.startRoom];
    if (start && start.x === undefined) { start.x = 0; start.y = 0; store.dirty = true; }
    if (!Array.isArray(h.guests)) { h.guests = []; store.dirty = true; }
}

const own = (obj, k) => Object.hasOwn(obj, k) ? obj[k] : undefined;
const clean = (text, max = 80) =>
    String(text ?? "")
        .replace(/[\x00-\x1f\x7f-\x9f]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max);

const ROOM_COLORS = [
    "white", "gray", "red", "green", "yellow", "blue", "magenta", "cyan",
    "redBright", "greenBright", "yellowBright", "blueBright", "magentaBright", "cyanBright", "whiteBright",
];

function getHouse(username) {
    return own(store.data.houses, username.toLowerCase());
}

function claimHouse(username) {
    const key = username.toLowerCase();

    const existing = own(store.data.houses, key);
    if (existing) return existing;

    const plot = pickPlot(TOWN_AREA, Object.values(store.data.houses));
    if (!plot) return null;

    const house = {
        owner: key,
        x: plot.x, y: plot.y,
        created: Date.now(),
        startRoom: "1",
        nextRoomId: 2,
        guests: [],
        rooms: {
            "1": {
                name: `Front Door`,
                description: "A bare, freshly built room. It's yours to make something of.",
                x: 0, y: 0,
                exits: {},
            },
        },
    };
    store.data.houses[key] = house;
    store.dirty = true;
    return house;
}

if (!store.data.players) { store.data.players = {}; store.dirty = true; }

const online = new Map();

function samePlace(a, b) {
    if (!a.inside && !b.inside) return a.x === b.x && a.y === b.y;
    return !!a.inside && !!b.inside
        && a.inside.owner === b.inside.owner
        && a.inside.room === b.inside.room;
}

function othersOnline(ctx, filter = () => true) {
    const me = ctx.username.toLowerCase();
    const out = [];
    for (const name of online.keys()) {
        if (name === me) continue;
        const p = store.data.players[name];
        if (p && filter(p)) out.push({ name, ...p });
    }
    return out;
}

function announce(ctx, player, text) {
    const me = ctx.username.toLowerCase();
    for (const [name, c] of online) {
        if (name === me) continue;
        const p = store.data.players[name];
        if (p && samePlace(player, p)) c.socket.write(`\n${text}\n`);
    }
}

function getPlayer(username) {
    const key = username.toLowerCase();
    let p = own(store.data.players, key);
    
    if (!p) {
        p = store.data.players[key] = { x: TOWN_AREA.spawn.x, y: TOWN_AREA.spawn.y };
        store.dirty = true;
    }
    return p;
}

function houseAt(x, y) {
    return Object.values(store.data.houses).find(h => h.x === x && h.y === y);
}

function drawPlayer(ctx, player, others = othersOnline(ctx, p => !p.inside), radiusX = 8, radiusY = 3, roomDesc = true) {
    const here = others.filter(p => p.x === player.x && p.y === player.y).map(p => disp(p.name));

    const tile = tileGrid(TOWN_AREA).get(`${player.x},${player.y}`);
    const type = tile ? TOWN_AREA.tileTypes[tile.type] : undefined;
    const house = houseAt(player.x, player.y);

    let text = "\n" + generateMap(TOWN_AREA, player.x, player.y, {
        others,
        radiusX,
        radiusY,
        overrides: houseOverrides(ctx.username),
    }) + "\n";

    if (roomDesc) {
        if (house) {
            text += `\n${chalk.bold("House")}\nThe front door of ${disp(house.owner)}'s house\n\n`;
        } else if (type) {
            text += `\n${chalk.bold(type.name)}\n${type.description}\n\n`;
        }
    }
    
    if (here.length) text += `Here: ${here.join(", ")}\n\n`;

    ctx.socket.write(text);
}

function pickPlot(area, claimed) {
    const at = tileGrid(area);
    const chosen = [...claimed];
    const near = (x, y) => chosen.some(c => Math.abs(c.x - x) <= 1 && Math.abs(c.y - y) <= 1);
    const dist = t => Math.abs(t.x - area.spawn.x) + Math.abs(t.y - area.spawn.y);
    const ortho = [[1, 0], [-1, 0], [0, 1], [0, -1]];

    const ok = t => {
        if (t.type !== "grass" || near(t.x, t.y)) return false;
        const ns = ortho.map(([dx, dy]) => at.get(`${t.x + dx},${t.y + dy}`));
        return ns.some(n => n?.type === "brick_road")
            && ns.every(n => !n || n.type === "grass" || n.type === "brick_road");
    };

    return area.tiles.filter(ok).sort((a, b) => dist(a) - dist(b))[0] ?? null;
}

const gridCache = new WeakMap();

function tileGrid(area) {
    let grid = gridCache.get(area);
    if (!grid) {
        grid = new Map(area.tiles.map(t => [`${t.x},${t.y}`, t]));
        gridCache.set(area, grid);
    }
    return grid;
}

function generateMap(area, x, y, {
    radiusX = 20, radiusY = 7,
    others = [], showSelf = true,
    overrides = [],
} = {}) {
    const grid = tileGrid(area);
    const otherAt = new Set(others.map(o => `${o.x},${o.y}`));
    const overrideAt = new Map(overrides.map(o => [`${o.x},${o.y}`, o]));
    const rows = [];

    for (let dy = -radiusY; dy <= radiusY; dy++) {
        let row = "";
        for (let dx = -radiusX; dx <= radiusX; dx++) {
            const tx = x + dx, ty = y + dy;
            const key = `${tx},${ty}`;

            if (showSelf && dx === 0 && dy === 0) {
                row += chalk.bold.whiteBright("@");
                continue;
            }
            if (otherAt.has(key)) {
                row += chalk.bold.white("o");
                continue;
            }

            const tile = grid.get(key);
            const type = tile ? area.tileTypes[tile.type] : undefined;
            const ov = overrideAt.get(key);

            if (!tile && !ov) {
                row += " ";
                continue;
            }

            const symbol = ov?.symbol ?? type?.symbol ?? "?";
            const paint = chalk[ov?.color ?? type?.color] ?? (s => s);
            row += paint(symbol);
        }
        rows.push(row);
    }

    return rows.join("\n");
}

function drawRoom(ctx, player) {
    const house = store.data.houses[player.inside.owner];
    const room = house?.rooms[player.inside.room];
    if (!room) {
        player.inside = null;
        store.dirty = true;
        return drawPlayer(ctx, player);
    }

    const nearby = othersOnline(ctx, p => p.inside?.owner === player.inside.owner);
    const occupied = new Set(nearby.map(p => {
        const r = house.rooms[p.inside.room];
        return r && `${r.x},${r.y}`;
    }));
    const mates = nearby.filter(p => p.inside.room === player.inside.room).map(p => disp(p.name));

    const radiusX = 6, radiusY = 2;
    const rows = [];
    for (let dy = -radiusY; dy <= radiusY; dy++) {
        let row = "";
        for (let dx = -radiusX; dx <= radiusX; dx++) {
            if (dx === 0 && dy === 0) {
                row += chalk.bold.whiteBright("@");
                continue;
            }
            if (occupied.has(`${room.x + dx},${room.y + dy}`)) {
                row += chalk.bold.white("o");
                continue;
            }
            const hit = roomAt(house, room.x + dx, room.y + dy);
            const paint = chalk[ROOM_COLORS.includes(hit?.[1].color) ? hit[1].color : "white"];
            row += hit ? paint(hit[1].symbol ?? "#") : " ";
        }
        rows.push(row);
    }

    const exitList = ["north", "south", "east", "west"]
        .filter(e => room.exits[e])
        .map(e => `[${e[0].toUpperCase()}] ${house.rooms[room.exits[e]]?.name}`);

    if (player.inside.room === house.startRoom) exitList.push(chalk.yellowBright("[Leave]") + " Outside");

    const exits = exitList.join(" ");

    ctx.socket.write(
        `\n${rows.join("\n")}\n\n${chalk.bold(room.name)}\n${room.description}\n\n` +
        (mates.length ? `Also here: ${mates.join(", ")}\n` : "") +
        `Exits: ${exits || "none"}\n\n`
    );
}

function enterHouse(ctx, player) {
    const h = houseAt(player.x, player.y);
    if (!h) return ctx.socket.write(chalk.red("There's nothing to enter here.\n"));
    const me = ctx.username.toLowerCase();
    if (h.locked && h.owner !== me && !h.guests?.includes(me))
        return ctx.socket.write(chalk.red("The door is locked.\n"));

    announce(ctx, player, `${ctx.display} goes inside.`);
    player.inside = { owner: h.owner, room: h.startRoom };
    store.dirty = true;
    announce(ctx, player, `${ctx.display} comes in through the front door.`);
    drawRoom(ctx, player);
}

function leaveHouse(ctx, player) {
    const house = store.data.houses[player.inside.owner];
    if (player.inside.room !== house.startRoom)
        return ctx.socket.write(chalk.red("You can only leave through the front door.\n"));

    announce(ctx, player, `${ctx.display} leaves the house.`);
    player.inside = null;
    store.dirty = true;
    announce(ctx, player, `${ctx.display} comes out of the house.`);
    drawPlayer(ctx, player);
}

const DIRS = { n: "north", s: "south", e: "east", w: "west" };
const DELTA = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
const OPPOSITE = { north: "south", south: "north", east: "west", west: "east" };
const MAX_ROOMS = 50;

function roomAt(house, x, y) {
    return Object.entries(house.rooms).find(([, r]) => r.x === x && r.y === y);
}

function dig(ctx, player, dir, name) {
    const house = store.data.houses[player.inside.owner];
    if (player.inside.owner !== ctx.username.toLowerCase())
        return ctx.socket.write(chalk.red("You can only build in your own house.\n"));
    if (!DELTA[dir] || !name)
        return ctx.socket.write(chalk.red("Usage: dig <north|south|east|west> <room name>\n"));

    const fromId = player.inside.room;
    const from = house.rooms[fromId];
    const x = from.x + DELTA[dir][0], y = from.y + DELTA[dir][1];

    if (from.exits[dir]) return ctx.socket.write(chalk.red("There's already an exit that way.\n"));
    if (roomAt(house, x, y)) return ctx.socket.write(chalk.red("There's already a room there.\n"));
    if (Object.keys(house.rooms).length >= MAX_ROOMS)
        return ctx.socket.write(chalk.red("Room limit reached.\n"));

    const id = String(house.nextRoomId++);
    house.rooms[id] = {
        name, description: "An empty room.", x, y,
        exits: { [OPPOSITE[dir]]: fromId },
    };
    from.exits[dir] = id;
    store.dirty = true;
    ctx.socket.write(chalk.green(`You dig ${dir} and make "${name}".\n`));
}

function remove(ctx, player, dir) {
    if (player.inside.owner !== ctx.username.toLowerCase())
        return ctx.socket.write(chalk.red("You can only build in your own house.\n"));
    if (!DELTA[dir])
        return ctx.socket.write(chalk.red("Usage: remove <north|south|east|west>\n"));

    const house = store.data.houses[player.inside.owner];
    const fromId = player.inside.room;
    const from = house.rooms[fromId];
    const targetId = from.exits[dir];
    const target = targetId && house.rooms[targetId];

    if (!target)
        return ctx.socket.write(chalk.red("There's no room that way.\n"));
    if (targetId === house.startRoom)
        return ctx.socket.write(chalk.red("You can't remove the front door.\n"));

    const back = Object.keys(target.exits);
    if (back.length !== 1 || target.exits[OPPOSITE[dir]] !== fromId)
        return ctx.socket.write(chalk.red("That room still connects to other rooms. Remove those first.\n"));

    for (const [name, p] of Object.entries(store.data.players)) {
        if (p.inside?.owner === house.owner && p.inside.room === targetId) {
            p.inside.room = house.startRoom;
            const c = online.get(name);
            if (c) {
                c.socket.write(chalk.yellow("\nThe room around you is gone. You find yourself at the front door.\n"));
                drawRoom(c, p);
            }
        }
    }

    delete from.exits[dir];
    delete house.rooms[targetId];
    store.dirty = true;
    ctx.socket.write(chalk.green(`You remove "${target.name}".\n`));
}

function moveInside(ctx, player, dir) {
    const house = store.data.houses[player.inside.owner];
    const next = house.rooms[player.inside.room].exits[dir];
    if (!next) return ctx.socket.write(chalk.red("You can't go that way.\n"));

    announce(ctx, player, `${ctx.display} leaves ${dir}.`);
    player.inside.room = next;
    store.dirty = true;
    announce(ctx, player, `${ctx.display} arrives from the ${OPPOSITE[dir]}.`);
    drawRoom(ctx, player);
}

function step(ctx, player, dir) {
    const nx = player.x + DELTA[dir][0], ny = player.y + DELTA[dir][1];
    const tile = tileGrid(TOWN_AREA).get(`${nx},${ny}`);
    if (!tile || tile.blocked)
        return ctx.socket.write(chalk.red("You can't go that way.\n"));
    announce(ctx, player, `${ctx.display} leaves ${dir}.`);
    player.x += DELTA[dir][0];
    player.y += DELTA[dir][1];
    store.dirty = true;
    announce(ctx, player, `${ctx.display} arrives from the ${OPPOSITE[dir]}.`);
    drawPlayer(ctx, player);
}

function houseOverrides(username) {
    const me = username.toLowerCase();
    return Object.values(store.data.houses).map(h => ({
        x: h.x, y: h.y, symbol: "H",
        color: h.owner === me ? "greenBright" : "yellowBright",
    }));
}

async function editRoom(ctx, player, field) {
    if (player.inside.owner !== ctx.username.toLowerCase())
        return ctx.socket.write(chalk.red("You can only edit your own house.\n"));

    const max = field === "name" ? 40 : field === "symbol" ? 1 : field === "color" ? 20 : 200;
    const label = { name: "New room name", symbol: "New symbol", color: "New color", description: "New room description" }[field];
    const roomId = player.inside.room;
    const current = store.data.houses[player.inside.owner].rooms[roomId][field]
        ?? (field === "symbol" ? "#" : field === "color" ? "white" : "");

    ctx.socket.write(`Current ${field}: ${current}\n`);
    if (field === "color") ctx.socket.write(`Options: ${ROOM_COLORS.map(e => chalk[e](e)).join(", ")}\n`);

    let value = clean(await ctx.prompt(`${label} (blank to cancel): `), max);
    if (!value) return ctx.socket.write("Cancelled.\n");

    if (field === "color") {
        const match = ROOM_COLORS.find(c => c.toLowerCase() === value.toLowerCase());
        if (!match) return ctx.socket.write(chalk.red("Unknown color.\n"));
        value = match;
    }

    if (field === "symbol" && !/^[\x21-\x7e]$/.test(value))
        return ctx.socket.write(chalk.red("Pick a single visible character (not a space).\n"));
    if (field === "symbol" && (value === "@" || value === "o"))
        return ctx.socket.write(chalk.red("That symbol is reserved for players.\n"));

    const room = store.data.houses[player.inside?.owner]?.rooms[roomId];
    if (!room || player.inside?.room !== roomId)
        return ctx.socket.write(chalk.red("That room is gone.\n"));

    room[field] = value;
    store.dirty = true;
    ctx.socket.write(chalk.green(`Room ${field} updated.\n`));
}

function say(ctx, player, text) {
    const msg = clean(text, 200);
    if (!msg) return ctx.socket.write(chalk.red("Say what?\n"));
    ctx.socket.write(`You say, "${msg}"\n`);
    announce(ctx, player, `${ctx.display} says, "${msg}"`);
}

const lastShout = new Map();
function shout(ctx, text) {
    const msg = clean(text, 200);
    if (!msg) return ctx.socket.write(chalk.red("Shout what?\n"));
    const me = ctx.username.toLowerCase();
    if (Date.now() - (lastShout.get(me) ?? 0) < 5000)
        return ctx.socket.write(chalk.red("You're out of breath. Wait a few seconds.\n"));
    lastShout.set(me, Date.now());
    ctx.socket.write(`You shout, "${msg}"\n`);
    sendAs("#mud", me, msg);
    for (const [name, c] of online)
        if (name !== me) c.socket.write(`\n${chalk.yellowBright(`${ctx.display} shouts`)}, "${msg}"\n`);

}

function tell(ctx, targetName, text) {
    const msg = clean(text, 200);
    const target = online.get(String(targetName ?? "").toLowerCase());
    if (!target || target === ctx) return ctx.socket.write(chalk.red("They aren't here.\n"));
    if (!msg) return ctx.socket.write(chalk.red("Usage: tell <name> <message>\n"));
    ctx.socket.write(`You tell ${target.display}, "${msg}"\n`);
    target.socket.write(`\n${chalk.cyan(`${ctx.display} tells you`)}, "${msg}"\n`);
}

function who(ctx) {
    const lines = [];
    for (const [name, c] of online) {
        const p = store.data.players[name];
        const where = p?.inside ? `inside ${disp(p.inside.owner)}'s house` : `outside at (${p?.x}, ${p?.y})`;
        lines.push(`${c.display} - ${where}`);
    }
    ctx.socket.write(`\nOnline (${lines.length}):\n${lines.join("\n")}\n\n`);
}

const MAX_GUESTS = 50;

function invite(ctx, targetName) {
    const h = getHouse(ctx.username);
    if (!h) return ctx.socket.write(chalk.red("You don't have a house.\n"));

    const typed = clean(targetName, 20);
    const name = typed.toLowerCase();
    if (!name) return ctx.socket.write(chalk.red("Usage: invite <username>\n"));
    if (name === h.owner) return ctx.socket.write(chalk.red("You don't need an invite to your own house.\n"));
    if (!getUser(typed)) return ctx.socket.write(chalk.red(`There's no user named "${typed}". Check the spelling.\n`));
    if (h.guests.includes(name)) return ctx.socket.write(chalk.red(`${disp(name)} is already on your guest list.\n`));
    if (h.guests.length >= MAX_GUESTS) return ctx.socket.write(chalk.red("Your guest list is full.\n"));

    h.guests.push(name);
    store.dirty = true;
    ctx.socket.write(`${disp(name)} can now enter your house, even when it's locked.\n`);
    online.get(name)?.socket.write(`\n${chalk.green(`${ctx.display} invited you to their house.`)}\n`);
}

function uninvite(ctx, targetName) {
    const h = getHouse(ctx.username);
    if (!h) return ctx.socket.write(chalk.red("You don't have a house.\n"));

    const name = clean(targetName, 20).toLowerCase();
    if (!name) return ctx.socket.write(chalk.red("Usage: uninvite <username>\n"));
    if (!h.guests.includes(name)) return ctx.socket.write(chalk.red(`${disp(name)} isn't on your guest list.\n`));

    h.guests = h.guests.filter(g => g !== name);
    store.dirty = true;
    ctx.socket.write(`${disp(name)} is no longer on your guest list.\n`);
}

function guests(ctx) {
    const h = getHouse(ctx.username);
    if (!h) return ctx.socket.write(chalk.red("You don't have a house.\n"));
    ctx.socket.write(h.guests.length
        ? `\nGuest list (${h.guests.length}): ${h.guests.map(disp).join(", ")}\n\n`
        : "Your guest list is empty.\n");
}

const COMMANDS = `
---[ General Commands ]---

help (?) - Shows this menu
north (n) - Moves the player north
south (s) - Moves the player south
east (e) - Moves the player east
west (w) - Moves the player west
look (l) - Causes the player to look around
enter - Causes the player to enter a house or structure
house [name] - Shows where your house, or another player's, is
lock / unlock - Locks or unlocks your front door
invite <name> - Lets someone in even when your house is locked
uninvite <name> - Removes someone from your guest list
guests - Shows your guest list
say <text> (') - Talk to everyone in your spot
shout <text> - Talk to everyone online
tell <name> <text> - Private message
who - Lists who's online
quit (q) - Leaves the MUD

`;

const INDOOR_COMMANDS = `
---[ Indoor Commands ]---

help (?) - Shows this menu
north (n) - Moves the player north
south (s) - Moves the player south
east (e) - Moves the player east
west (w) - Moves the player west
look (l) - Causes the player to look around
name - Edits the current room's name
desc (d) - Edits the current room's description
symbol (sym) - Sets the room's map symbol
color - Sets the room's map color
dig <dir> <name> - Digs a room in a direction and assigns it a name
remove <dir> - Removes a room in a direction
invite <name> - Lets someone in even when your house is locked
uninvite <name> - Removes someone from your guest list
guests - Shows your guest list
say <text> (') - Talk to everyone in your spot
shout <text> - Talk to everyone online
tell <name> <text> - Private message
who - Lists who's online
quit (q) - Leaves the MUD
leave - Causes the player to leave a house

`;

async function mudHandler(ctx) {
    if (ctx.guestUser) {
        ctx.socket.write(chalk.red("Log in to play the MUD.\n"));
        return;
    }

    if (online.has(ctx.username.toLowerCase())) {
        ctx.socket.write(chalk.red("You're already in the MUD from another session.\n"));
        return;
    }

    let house = getHouse(ctx.username);

    if (!house) {
        house = claimHouse(ctx.username);
        if (!house) {
            ctx.socket.write(chalk.red("The town is full, there are no plots left.\n"));
            return;
        }

        ctx.socket.write("It looks like this is your first time playing the MUD.\n");
        ctx.socket.write(`You've been given a house at (${house.x}, ${house.y}). Here it is (${chalk.greenBright("H")}):\n\n`);
        ctx.socket.write(generateMap(TOWN_AREA, house.x, house.y, {
            radiusX: 10, radiusY: 4, showSelf: false,
            overrides: houseOverrides(ctx.username),
        }) + "\n\n");

        let keep = false;
        try {
            while (true) {
                const answer = (await ctx.prompt("Keep this house? (y/n): ")).trim().toLowerCase();
                if (answer === "y" || answer === "yes") { keep = true; break; }
                if (answer === "n" || answer === "no") break;
            }
        } finally {
            if (!keep) {
                delete store.data.houses[ctx.username.toLowerCase()];
                store.dirty = true;
            }
        }

        if (!keep) {
            ctx.socket.write("No problem. Come back whenever you want a house.\n");
            return;
        }
        ctx.socket.write(chalk.green("\nIt's yours!\n\nType help to get started\n"));
    }

    const p0 = getPlayer(ctx.username);
    if (p0.inside) drawRoom(ctx, p0);
    else drawPlayer(ctx, p0);

    const key = ctx.username.toLowerCase();
    online.set(key, ctx);
    announce(ctx, p0, `${ctx.display} appears.`);

    const leaveMud = () => {
        if (online.get(key) !== ctx) return;
        const p = store.data.players[key];
        if (p) announce(ctx, p, `${ctx.display} disappears.`);
        online.delete(key);
    };
    ctx.socket.once("close", leaveMud);

    try {
        while (true) {
            const raw = (await ctx.prompt("> ")).trim();
            const command = raw.toLowerCase();

            const player = getPlayer(ctx.username);
            const cmd = DIRS[command] ?? command;

            const [word, ...rest] = raw.split(/\s+/);
            const w = word.toLowerCase();

            if (command === "quit" || command === "q") {
                ctx.socket.write("Goodbye.\n");
                return;
            }
            if (w === "say" || w === "'") { say(ctx, player, rest.join(" ")); continue; }
            if (w === "shout")            { shout(ctx, rest.join(" ")); continue; }
            if (w === "tell")             { tell(ctx, rest[0], rest.slice(1).join(" ")); continue; }
            if (command === "who")        { who(ctx); continue; }

            if (w === "invite")           { invite(ctx, rest[0]); continue; }
            if (w === "uninvite")         { uninvite(ctx, rest[0]); continue; }
            if (command === "guests")     { guests(ctx); continue; }
            if (command == "")            { continue; }

            if (player.inside) {
                if (["north","south","east","west"].includes(cmd)) moveInside(ctx, player, cmd);
                else if (cmd === "leave") leaveHouse(ctx, player);
                else if (cmd === "look" || cmd === "l") drawRoom(ctx, player);
                else if (cmd === "help" || cmd === "?" || command === "h") ctx.socket.write(INDOOR_COMMANDS);
                else if (command === "name") {
                    await editRoom(ctx, player, "name");
                } else if (command === "desc" || command === "d") {
                    await editRoom(ctx, player, "description");
                } else if (command === "symbol" || command === "sym") {
                    await editRoom(ctx, player, "symbol");
                } else if (command === "color" || command === "colour") {
                    await editRoom(ctx, player, "color");
                } else if (command.startsWith("dig ")) {
                    const [, d, ...rest] = raw.split(/\s+/);
                    const dir = DIRS[d.toLowerCase()] ?? d.toLowerCase();
                    const name = clean(rest.join(" "), 40);
                    dig(ctx, player, dir, name);
                } else if (command === "remove" || command.startsWith("remove ")) {
                    const d = raw.split(/\s+/)[1]?.toLowerCase();
                    remove(ctx, player, DIRS[d] ?? d);
                }
                else ctx.socket.write(chalk.red("Unknown command\n"));
            } else {
                if (DELTA[cmd]) {
                    step(ctx, player, cmd);
                } else if (command == "help" || command == "h" || command == "?") {
                    ctx.socket.write(COMMANDS);
                } else if (command == "enter") {
                    enterHouse(ctx, getPlayer(ctx.username));
                } else if (command == "look" || command == "l") {
                    drawPlayer(ctx, getPlayer(ctx.username));
                } else if (command === "house" || command.startsWith("house ")) {
                    const target = command.slice(5).trim();
                    const h = getHouse(target || ctx.username);
                    if (!h) {
                        ctx.socket.write(chalk.red(target ? `${target} doesn't have a house.\n` : "You don't have a house.\n"));
                    } else {
                        const dx = h.x - player.x, dy = h.y - player.y;
                        const parts = [];
                        if (dy) parts.push(`${Math.abs(dy)} ${dy < 0 ? "north" : "south"}`);
                        if (dx) parts.push(`${Math.abs(dx)} ${dx < 0 ? "west" : "east"}`);
                        const whose = target ? `${disp(h.owner)}'s house` : "Your house";
                        ctx.socket.write(
                            `${whose} is at (${h.x}, ${h.y})` +
                            (parts.length ? `, ${parts.join(" and ")} of you.` : ", right where you're standing.") +
                            (h.locked && target ? " The door is locked." : "") + "\n"
                        );
                    }
                } else if (command == "lock" || command == "unlock") {
                    const mine = getHouse(ctx.username);
                    mine.locked = (command == "lock");
                    store.dirty = true;
                    ctx.socket.write(`Your house is now ${mine.locked ? "locked" : "unlocked"}.\n`);
                } else {
                    ctx.socket.write(chalk.red("Unknown command\n"));
                }
            }
        }
    } finally {
        ctx.socket.off("close", leaveMud);
        leaveMud();
    }
}

module.exports = { mudHandler };