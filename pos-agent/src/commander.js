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
// NOT CONFIRMED: command and XML layout for writing price book items. Commander back-office
// integrations update PLUs by POSTing a PLU document to CGILink; the command name (uPLUs) and the
// element names below must be checked against your Commander's version with your Verifone dealer
// before PRICE_PUSH=live is turned on. Until then the agent only logs what it would send.
const PRICE_UPDATE_COMMAND = 'cmd=uPLUs';
const xmlEscape = (s) => String(s ?? '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
const pluXml = (changes) => `<?xml version="1.0" encoding="UTF-8"?>
<domain:PLUs xmlns:domain="urn:vfi-sapphire:np.domain.2001-07-01">
${changes.map((c) => `  <domain:PLU>
    <upc>${xmlEscape(c.upc)}</upc>
    <upcModifier>000</upcModifier>
    <description>${xmlEscape(String(c.description || '').slice(0, 40))}</description>
    ${c.dept_number ? `<department>${xmlEscape(c.dept_number)}</department>` : ''}
    <price>${Number(c.price).toFixed(2)}</price>
  </domain:PLU>`).join('\n')}
</domain:PLUs>`;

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

    post(query, body) {
        return new Promise((resolve, reject) => {
            const req = https.request(`${this.url}/cgi-bin/CGILink?${query}`, {
                method: 'POST', agent: this.agent, timeout: 60000,
                headers: { 'Content-Type': 'text/xml', 'Content-Length': Buffer.byteLength(body) },
            }, (res) => {
                let out = '';
                res.setEncoding('utf8');
                res.on('data', (c) => { out += c; });
                res.on('end', () => (res.statusCode === 200 ? resolve(out) : reject(new Error(`Commander answered ${res.statusCode}`))));
            });
            req.on('timeout', () => req.destroy(new Error('Commander timed out')));
            req.on('error', reject);
            req.end(body);
        });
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

    // Writes new prices. Returns [{ id, ok, error }]. The whole batch succeeds or fails together.
    async updatePrices(changes) {
        if (!this.cookie) await this.login();
        const answer = await this.post(`${PRICE_UPDATE_COMMAND}&cookie=${this.cookie}`, pluXml(changes));
        const fault = answer.match(/<(?:\w+:)?faultString>([^<]+)</i) || answer.match(/<(?:\w+:)?faultCode>([^<]+)</i);
        return changes.map((c) => (fault ? { id: c.id, ok: false, error: `Commander: ${fault[1]}` } : { id: c.id, ok: true }));
    }
}

module.exports = { Commander, REPORT_COMMANDS, pluXml };
