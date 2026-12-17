// Bekräftar: kan en angripare låsa ute admin genom att gissa lösenord?
const { io } = require("/home/claude/e2e/uk/node_modules/socket.io-client");
const URL = "http://localhost:3099", USER = "admin", PASS = "Rätt-lösen0rd!2026";
const t0 = Date.now(); const ts = () => ((Date.now() - t0) / 1000).toFixed(1).padStart(5) + " s";
class Client {
    constructor() { this.s = io(URL, { transports: ["websocket"], forceNew: true }); }
    ready() { return this.s.connected ? Promise.resolve() : new Promise(r => this.s.once("connect", r)); }
    login(password) {
        return Promise.race([
            new Promise(r => this.s.emit("login", { username: USER, password, token: "" }, r)),
            new Promise(r => setTimeout(() => r({ ok: false, msg: "inget svar" }), 5000)),
        ]);
    }
}
const blocked = r => !!(r.msg && /Too frequently/.test(r.msg));
(async () => {
    const attacker = new Client(), admin = new Client();
    await Promise.all([attacker.ready(), admin.ready()]);
    const r0 = await admin.login(PASS);
    console.log(ts(), "kontroll: admin loggar in innan attacken:", r0.ok ? "INLOGGAD" : r0.msg);
    let tried = 0, stopped = 0, first = null;
    for (let i = 1; i <= 25; i++) {
        const r = await attacker.login("fel" + i);
        if (blocked(r)) { stopped++; first = first ?? i; } else tried++;
    }
    console.log(ts(), `angripare: 25 gissningar, ${tried} prövades, ${stopped} stoppades (första stopp vid nr ${first})`);
    const r1 = await admin.login(PASS);
    console.log(ts(), "admin med RÄTT lösenord, egen anslutning:", r1.ok ? "INLOGGAD" : "STOPPAD (" + r1.msg + ")");
    for (let w = 10; w <= 90; w += 10) {
        await new Promise(r => setTimeout(r, 10000));
        const r = await admin.login(PASS);
        console.log(ts(), `admin försöker igen efter ${w} s:`, r.ok ? "INLOGGAD" : "STOPPAD");
        if (r.ok) break;
    }
    process.exit(0);
})();
