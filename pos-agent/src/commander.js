// Talks to a Verifone Commander on the store network over its CGI interface.
//
// What is known: the Commander serves XML over HTTPS at /cgi-bin/CGILink. You first sign in
// (cmd=validate) and get a session cookie, then ask for reports with that cookie.
// What is NOT confirmed yet: the exact report command names and periods on your Commander's
// software version. They live in REPORT_COMMANDS below so they can be changed in one place
// once your Verifone dealer turns on access and confirms them.
const https = require('https');

const REPORT_COMMANDS = {
    // name used by SmartStore -> query string sent to CGILink (period 2 = day, filename=current = open period)
    summary: 'cmd=vrubyrept&reptname=summary&period=2&filename=current',
    department: 'cmd=vrubyrept&reptname=department&period=2&filename=current',
    plu: 'cmd=vrubyrept&reptname=plu&period=2&filename=current',
    fuel: 'cmd=vrubyrept&reptname=fuelProduct&period=2&filename=current',
    tender: 'cmd=vrubyrept&reptname=mop&period=2&filename=current',
    hourly: 'cmd=vrubyrept&reptname=hourly&period=2&filename=current',
};
const PRICEBOOK_COMMAND = 'cmd=vPLUs';

class Commander {
    constructor({ url, user, pass, allowSelfSigned = true }) {
        if (!url || !user || !pass) throw new Error('COMMANDER_URL, COMMANDER_USER and COMMANDER_PASS are required in live mode');
        this.url = url.replace(/\/+$/, '');
        this.user = user;
        this.pass = pass;
        this.agent = new https.Agent({ rejectUnauthorized: !allowSelfSigned });
        this.cookie = null;
    }

    get(query) {
        return new Promise((resolve, reject) => {
            const req = https.get(`${this.url}/cgi-bin/CGILink?${query}`, { agent: this.agent, timeout: 30000 }, (res) => {
                let body = '';
                res.setEncoding('utf8');
                res.on('data', (c) => { body += c; });
                res.on('end', () => (res.statusCode === 200 ? resolve(body)
                    : reject(new Error(`Commander answered ${res.statusCode}`))));
            });
            req.on('timeout', () => req.destroy(new Error('Commander timed out')));
            req.on('error', reject);
        });
    }

    async login() {
        const xml = await this.get(`cmd=validate&user=${encodeURIComponent(this.user)}&passwd=${encodeURIComponent(this.pass)}`);
        const m = xml.match(/<cookie>([^<]+)<\/cookie>/i);
        if (!m) throw new Error('Commander sign-in failed (no cookie in answer). Check user and password.');
        this.cookie = m[1];
    }

    async request(query) {
        if (!this.cookie) await this.login();
        let xml = await this.get(`${query}&cookie=${this.cookie}`);
        // An expired session comes back as a fault; sign in again once
        if (/<(\w+:)?faultCode|Invalid cookie|session/i.test(xml.slice(0, 500))) {
            await this.login();
            xml = await this.get(`${query}&cookie=${this.cookie}`);
        }
        return xml;
    }

    async reports() {
        const out = {};
        for (const [name, query] of Object.entries(REPORT_COMMANDS)) out[name] = await this.request(query);
        return out;
    }

    pricebook() {
        return this.request(PRICEBOOK_COMMAND);
    }
}

module.exports = { Commander, REPORT_COMMANDS };
