const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

async function saveJson(file, data) {
    const tmp = `${file}.${process.pid}.tmp`;
    const json = JSON.stringify(data, null, 2);
    const handle = await fsp.open(tmp, 'w');
    try {
        await handle.writeFile(json);
        await handle.sync();
    } finally {
        await handle.close();
    }
    await fsp.rename(tmp, file);
}

function loadJson(file, fallback) {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
        if (err.code === 'ENOENT') return fallback;
        fs.renameSync(file, `${file}.corrupt-${Date.now()}`);
        return fallback;
    }
}

let queue = Promise.resolve();
function queueSave(file, data) {
    queue = queue.then(() => saveJson(file, data)).catch(console.error);
    return queue;
}

const stores = [];

function register(file, fallback) {
    const store = { file, data: loadJson(file, fallback), dirty: false };
    stores.push(store);
    return store;
}

async function flush() {
    for (const s of stores) {
        if (!s.dirty) continue;
        s.dirty = false;
        await queueSave(s.file, s.data);
    }
}

const timer = setInterval(flush, 10_000);
timer.unref();

let shuttingDown = false;
async function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(timer);
    for (const s of stores) s.dirty = true;
    await flush();
    process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

module.exports = { queueSave, loadJson, register, flush };