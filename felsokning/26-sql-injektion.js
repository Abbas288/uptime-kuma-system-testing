// Utforskande säkerhetstest: SQL-injektion mot inloggningen (egen lokal instans)
const { io } = require("/home/claude/e2e/uk/node_modules/socket.io-client");
const URL = "http://localhost:3099", USER = "admin", REAL = "Rätt-lösen0rd!2026";
const t0 = Date.now(); const ts = () => ((Date.now() - t0) / 1000).toFixed(1).padStart(5) + " s";
class Client {
    constructor() { this.s = io(URL, { transports: ["websocket"], forceNew: true }); }
    ready() { return this.s.connected ? Promise.resolve() : new Promise(r => this.s.once("connect", r)); }
    login(username, password) {
        return Promise.race([
            new Promise(r => this.s.emit("login", { username, password, token: "" }, r)),
            new Promise(r => setTimeout(() => r({ ok: false, msg: "inget svar" }), 5000)),
        ]);
    }
}
// Payloads i användarnamnet som försöker kringgå lösenordet
const userPayloads = [
    `admin' --`,
    `admin'--`,
    `admin'/*`,
    `admin' OR '1'='1`,
    `admin' OR 1=1 --`,
    `' OR '1'='1' --`,
    `' OR 1=1 --`,
    `admin"--`,
    `admin';--`,
    `' UNION SELECT 1,'admin','x',1 --`,
    `admin' AND SLEEP(3) --`,  // tidsbaserad: svarar långsamt om sårbar
    `admin'; DROP TABLE "user"; --`,  // destruktiv: ska INTE påverka databasen
];
const blocked = r => !!(r.msg && /Too frequently/.test(r.msg));
(async () => {
    const c = new Client(); await c.ready();
    console.log(ts(), "SQL-injektion mot inloggningen. Alla ska avvisas; ingen ska logga in.");
    let loggedIn = 0, slow = 0;
    for (const p of userPayloads) {
        // vänta så att rate-limitern inte stör mätningen
        await new Promise(r => setTimeout(r, 3200));
        const start = Date.now();
        let r = await c.login(p, "vadsomhelst");
        if (blocked(r)) { await new Promise(r => setTimeout(r, 4000)); r = await c.login(p, "vadsomhelst"); }
        const dt = Date.now() - start;
        if (dt > 2500) slow++;
        if (r.ok) loggedIn++;
        console.log(ts(), `[${r.ok ? "INLOGGAD!" : "avvisad "}] ${dt}ms  ${JSON.stringify(p)}`);
    }
    // Kontroll: admin kan fortfarande logga in, och user-tabellen finns kvar (DROP TABLE gjorde inget)
    await new Promise(r => setTimeout(r, 5000));
    const ok = await c.login(USER, REAL);
    console.log(ts(), "Kontroll efter alla payloads – admin med rätt lösenord:", ok.ok ? "INLOGGAD (databasen intakt)" : "MISSLYCKADES (" + ok.msg + ")");
    console.log(ts(), `SAMMANFATTNING: ${loggedIn} payloads gav inloggning, ${slow} gav långsamt svar (tidsbaserad).`);
    process.exit(0);
})();
