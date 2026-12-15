#!/usr/bin/env node
// SmartStore store agent: every few minutes, read the POS reports and send them to SmartStore.
//   npm start                      run forever (MODE from .env)
//   node src/index.js --once       one sync, then exit
//   node src/index.js --mock       use sample data instead of a real Commander
//   node src/index.js --mock --once --backfill 60   also send the last 60 closed days (sample data)
//   node src/index.js --dry-run    print what would be sent, send nothing
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), quiet: true });
const parse = require('./parse');
const mock = require('./mock');
const { Commander, pluXml } = require('./commander');

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f, d) => (args.includes(f) ? args[args.indexOf(f) + 1] : d);

const config = {
    mode: flag('--mock') ? 'mock' : (process.env.MODE || 'mock'),
    url: (process.env.SMARTSTORE_URL || 'http://localhost:4000').replace(/\/+$/, ''),
    key: process.env.AGENT_KEY,
    pollMinutes: Math.max(1, Number(process.env.POLL_MINUTES) || 5),
    once: flag('--once'),
    dryRun: flag('--dry-run'),
    backfill: Number(opt('--backfill', 0)) || 0,
    // How queued price changes reach the POS: mock = mark them applied (no POS), log = only print the XML
    // and report failure (safe default for a real store until the write command is confirmed), live = send.
    pricePush: (process.env.PRICE_PUSH || (flag('--mock') || (process.env.MODE || 'mock') === 'mock' ? 'mock' : 'log')).toLowerCase(),
};
const log = (...m) => console.log(new Date().toLocaleString(), '-', ...m);

const commander = config.mode === 'live' ? new Commander({
    url: process.env.COMMANDER_URL,
    user: process.env.COMMANDER_USER,
    pass: process.env.COMMANDER_PASS,
    allowSelfSigned: process.env.COMMANDER_ALLOW_SELF_SIGNED !== 'false',
}) : null;

const post = async (path, body) => {
    if (config.dryRun) {
        console.log(JSON.stringify(body, null, 2).slice(0, 4000));
        return { success: true };
    }
    const res = await fetch(`${config.url}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Agent-Key': config.key },
        body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`SmartStore answered ${res.status}: ${json.message || ''}`);
    return json;
};

// Days to send this round, as parsed JSON
const collect = async (cycle) => {
    const days = [];
    let pricebook = [];
    const withPricebook = cycle === 0 || cycle % 12 === 0; // about once an hour at 5 min polling
    if (config.mode === 'mock') {
        const now = new Date();
        const back = cycle === 0 ? Math.max(config.backfill, 1) : 0; // always (re)send yesterday's close on start
        for (let i = back; i >= 1; i--) {
            const d = new Date(now);
            d.setDate(d.getDate() - i);
            days.push(parse.day(mock.reportsFor(mock.ymd(d), now)));
        }
        days.push(parse.day(mock.reportsFor(mock.ymd(now), now)));
        if (withPricebook) pricebook = parse.pricebook(mock.pricebookXml());
    } else {
        days.push(parse.day(await commander.reports()));
        if (withPricebook) pricebook = parse.pricebook(await commander.pricebook());
    }
    return { days, pricebook };
};

const sync = async (cycle) => {
    let data;
    try {
        data = await collect(cycle);
    } catch (err) {
        log('Could not read the POS:', err.message);
        await post('/pos/heartbeat', { mode: config.mode, error: `POS read failed: ${err.message}` }).catch(() => {});
        return false;
    }
    // Send in chunks so a 60 day backfill is not one huge request
    for (let i = 0; i < data.days.length; i += 15) {
        await post('/pos/ingest', {
            agent: { mode: config.mode, version: require('../package.json').version },
            days: data.days.slice(i, i + 15),
            pricebook: i === 0 ? data.pricebook : [],
        });
    }
    const today = data.days[data.days.length - 1];
    log(`Synced ${data.days.length} day(s). ${today.businessDate}: net $${today.summary.netSales.toFixed(2)}, ${today.summary.transactions} transactions`);
    return true;
};

const getJson = async (path) => {
    const res = await fetch(`${config.url}${path}`, { headers: { 'X-Agent-Key': config.key } });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`SmartStore answered ${res.status}: ${json.message || ''}`);
    return json;
};

// New prices from Scan Invoice -> POS price book
const pushPrices = async () => {
    if (config.dryRun) return;
    const { data: changes = [] } = await getJson('/pos/agent/price-changes');
    if (!changes.length) return;
    let results;
    if (config.pricePush === 'mock') {
        results = changes.map((c) => ({ id: c.id, ok: true }));
    } else if (config.pricePush === 'live' && commander) {
        try {
            results = await commander.updatePrices(changes);
        } catch (err) {
            results = changes.map((c) => ({ id: c.id, ok: false, error: `Could not reach the POS: ${err.message}` }));
        }
    } else {
        console.log(pluXml(changes));
        results = changes.map((c) => ({ id: c.id, ok: false, error: 'Price push to the POS is not turned on yet (PRICE_PUSH=log). Enter this price at the register.' }));
    }
    await post('/pos/agent/price-changes/result', { results });
    const ok = results.filter((r) => r.ok).length;
    log(`Price changes: ${ok} applied, ${results.length - ok} failed (${config.pricePush})`);
};

const main = async () => {
    if (!config.key && !config.dryRun) {
        console.error('AGENT_KEY is missing. Create one in SmartStore > Store Settings > POS connection and put it in .env');
        process.exit(1);
    }
    log(`SmartStore agent started in ${config.mode} mode, sending to ${config.url}, every ${config.pollMinutes} min`);
    let cycle = 0;
    do {
        try {
            await sync(cycle);
            await pushPrices().catch((err) => log('Price push failed, will retry next round:', err.message));
        } catch (err) {
            log('Sync failed, will retry next round:', err.message);
            if (config.once) process.exitCode = 1;
        }
        cycle += 1;
        if (!config.once) await new Promise((r) => setTimeout(r, config.pollMinutes * 60 * 1000));
    } while (!config.once);
};

main();
