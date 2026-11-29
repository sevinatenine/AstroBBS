const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(crypto.scrypt);
const { default: chalk } = require('chalk');

const { register } = require('./data');

const USERS_FILE = path.join(__dirname, '../data', 'users.json');
fs.mkdirSync(path.dirname(USERS_FILE), { recursive: true });

const store = register(USERS_FILE, Object.create(null))

const normalize = n => n.toLowerCase();

function getUser(name) {
    const k = normalize(name);
    return Object.hasOwn(store.data, k) ? store.data[k] : undefined;
}

async function createUser(name, password) {
    if (getUser(name)) throw new Error('exists');
    const salt = crypto.randomBytes(16);
    const hash = await scrypt(password, salt, 64);
    if (getUser(name)) throw new Error('exists');
    store.data[normalize(name)] = {
        name,
        salt: salt.toString('hex'),
        pass: hash.toString('hex'),
        created: Date.now(),
        admin: false
    };
    store.dirty = true;
}

const DUMMY_SALT = crypto.randomBytes(16);

async function verifyUser(name, password) {
    const u = getUser(name);
    if (!u) { await scrypt(password, DUMMY_SALT, 64); return false; }
    const hash = await scrypt(password, Buffer.from(u.salt, 'hex'), 64);
    const stored = Buffer.from(u.pass, 'hex');
    return hash.length === stored.length && crypto.timingSafeEqual(hash, stored);
}

const SPECIAL_USERNAMES = {
    simon: {
        prefix: chalk.cyan("[OWNER] ")
    },
    tester: {
        prefix: chalk.magenta("[TESTER] ")
    },
    tester2: {
        prefix: chalk.magenta("[TESTER] ")
    },
    tester3: {
        prefix: chalk.magenta("[TESTER] ")
    },
    tester4: {
        prefix: chalk.magenta("[TESTER] ")
    },

};

function getDisplay(username) {
    const s = SPECIAL_USERNAMES[username.toLowerCase()];
    if (!s) return username;

    let u = s.color ? s.color(username) : username;
    if (s.prefix) u = s.prefix + u;
    if (s.postfix) u = u + s.postfix;
    return u;
}

function listUsers() { return store.data; }

function newsSeenAt(name) {
    const u = getUser(name);
    return u ? (u.newsSeen ?? u.created ?? 0) : Infinity;
}

function markNewsSeen(name) {
    const u = getUser(name);
    if (!u) return;
    u.newsSeen = Date.now();
    store.dirty = true;
}

function displayName(name) {
    const u = getUser(name);
    return getDisplay(u?.name ?? name);
}

module.exports = { createUser, listUsers, getUser, verifyUser, getDisplay, newsSeenAt, markNewsSeen, displayName };