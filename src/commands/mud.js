const chalk = require('chalk').default;
const fs = require('node:fs');
const path = require('node:path');

const { register } = require('../data');
const { bbsShort, bbsDate } = require('../util');
const { getUser } = require("../users");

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

function getHouse(username) {
    return store.data.houses[username.toLowerCase()];
}

function claimHouse(username) {
    const key = username.toLowerCase();
    if (store.data.houses[key]) return store.data.houses[key];

    const plot = pickPlot(TOWN_AREA, Object.values(store.data.houses));
    if (!plot) return null;

    const house = {
        owner: key,
        x: plot.x, y: plot.y,
        created: Date.now(),
        startRoom: "1",
        nextRoomId: 2,
        rooms: {
            "1": {
                name: `${username}'s house`,
                description: "A bare, freshly built room. It's yours to make something of.",
                exits: {},
            },
        },
    };
    store.data.houses[key] = house;
    store.dirty = true;
    return house;
}

if (!store.data.players) { store.data.players = {}; store.dirty = true; }

function getPlayer(username) {
    const key = username.toLowerCase();
    let p = store.data.players[key];
    if (!p) {
        p = store.data.players[key] = { x: TOWN_AREA.spawn.x, y: TOWN_AREA.spawn.y };
        store.dirty = true;
    }
    return p;
}

function houseAt(x, y) {
    return Object.values(store.data.houses).find(h => h.x === x && h.y === y);
}

function drawPlayer(ctx, player, others = [], radiusX = 8, radiusY = 3, roomDesc = true) {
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
            text += `\n${chalk.bold("House")}\nThe front door of ${house.owner}'s house.\n\n`;
        } else if (type) {
            text += `\n${chalk.bold(type.name)}\n${type.description}\n\n`;
        }
    }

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

function houseOverrides(username) {
    const me = username.toLowerCase();
    return Object.values(store.data.houses).map(h => ({
        x: h.x, y: h.y, symbol: "H",
        color: h.owner === me ? "greenBright" : "yellowBright",
    }));
}

const COMMANDS = `
help (?) - Shows this menu
north (n) - Moves the player north
south (s) - Moves the player south
east (e) - Moves the player east
west (w) - Moves the player west
enter - Causes the player to enter a house or structure

`;

async function mudHandler(ctx) {
    if (ctx.guestUser) {
        ctx.socket.write(chalk.red("Log in to play the MUD.\n"));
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
        ctx.socket.write(`You've been given a house at (${house.x}, ${house.y}). Here it is (${chalk.yellowBright("H")}):\n\n`);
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

    drawPlayer(ctx, getPlayer(ctx.username));

    while (true) {
        const command = (await ctx.prompt("> ")).trim().toLowerCase();

        if (command == "n" || command == "north") {
            getPlayer(ctx.username).y--;
            drawPlayer(ctx, getPlayer(ctx.username));
        } else if (command == "s" || command == "south") {
            getPlayer(ctx.username).y++;
            drawPlayer(ctx, getPlayer(ctx.username));
        } else if (command == "w" || command == "west") {
            getPlayer(ctx.username).x--;
            drawPlayer(ctx, getPlayer(ctx.username));
        } else if (command == "e" || command == "east") {
            getPlayer(ctx.username).x++;
            drawPlayer(ctx, getPlayer(ctx.username));
        } else if (command == "help" || command == "h" || command == "?") {
            ctx.socket.write(COMMANDS);
        } else {
            ctx.socket.write(chalk.red("Unknown command\n"));
        }
    }
}

module.exports = { mudHandler };