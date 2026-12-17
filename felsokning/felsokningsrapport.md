# Felsökningsrapport – Uptime Kuma 2.5.13 testsvit

**Datum:** 2026-12-08, uppdaterad 2026-12-14
**Kurs:** 1DV609, Assignment 2
**Kod:** tag `2.5.13` (commit `949f45d0`), opåverkad originalkod
**Detaljerade loggar:** `alla-loggar-kombinerade.txt` (filerna 00–23)

## Sammanfattning

När miljön väl är förberedd går nästan hela testsviten igenom på Windows: **290 av 291 backendtester** och **24 av 25 e2e-tester**. Backendtesterna täcker **51 % av raderna och 54 % av funktionerna** i de filer de laddar, och **43 % respektive 46 %** om även de serverfiler som inget test laddar räknas. Vi har inte hittat något bevisat fel i själva Uptime Kuma, men ett möjligt fel i svarscachen. Däremot hittade vi flera problem med testerna själva:

- ett e2e-test som beror på timing (flaky)
- ett e2e-test som krockar med svarscachen
- en backendfil som inte städar efter sig och som kan få körningen att hänga
- ett test som aldrig kan bli rött (falskt grönt)
- tester som tyst hoppas över
- nästan inga tester för notistjänsterna

| Datum | Svit | Miljö | Resultat | Logg |
|---|---|---|---|---|
| 12-08 | Backend | Windows, frontend ej byggd | 277 pass, 2 fail, 1 skip | 01 |
| 12-08 | E2E | Windows, Chromium | 23 pass, 2 fail | 03, 04 |
| 12-08 | E2E | Windows, cachen avstängd | 24 pass, 1 fail | 06 |
| 12-08 | Backend | Linux utan Docker, Node 22 | 226 pass, 41 fail, 17 avbrutna (miljö) | 07 |
| 12-08 | E2E | Linux (moln), Chrome | 23 pass, 2 fail | 09 |
| 12-08 | Lint | Linux (moln) | 0 fel, 72 varningar | 10 |
| 12-11 | Backend | Windows, `npm run test` | fastnade på push-monitor | 14 |
| 12-11 | Backend | Windows, `--test-force-exit` | 281 pass, 9 avbrutna, 1 skip | 15 |
| 12-11 | **Backend** | **Windows, alla förberedelser** | **290 pass, 0 fail, 1 skip** | **11** |
| 12-11 | **E2E** | **Windows** | **24 pass, 1 fail** | **12** |
| 12-14 | Backend med täckning | Windows, Nodes inbyggda täckning | 290 pass, 0 fail, 1 skip; 50,84 % rader | 18, 19 |
| 12-14 | Backend med täckning + lcov | Windows | 290 pass, 0 fail, 1 skip; 50,82 % rader, 54,33 % funktioner | 20, 21 |

På Windows körs skriptet `test-backend-22`, alltså Node 22 eller senare.

## Så kör man hela sviten på Windows

Från projektroten i Git Bash, med Docker Desktop igång:

```bash
export PATH="$PATH:/c/Users/swat_/AppData/Roaming/Python/Python314/Scripts"   # Apprise
rm -rf data/test data/test-*                                                     # gamla testdatabaser
npm run build
npx cross-env TEST_BACKEND=1 node --test --test-reporter=spec --test-timeout=120000 --test-force-exit "test/backend-test/**/*.js" 2>&1 | tee felsokning/11-backend-alla.txt
npm run test-e2e 2>&1 | tee felsokning/12-e2e.txt
```

## Miljöproblem (åtgärdade)

1. **`dist/` saknades.** `test-monitor-timeout.js` och `test-push-monitor.js` kräver det byggda frontend-gränssnittet. Åtgärd: `npm run build`. CONTRIBUTING säger faktiskt att man ska bygga före `npm test`, men det missade vi första gången.
2. **Playwright saknade webbläsare.** Alla e2e-tester föll eller hoppades över. Åtgärd: `npx playwright install chromium`.
3. **Fel arbetskatalog.** En inre mapp `uptime-kuma/uptime-kuma` gjorde att Playwright inte hittade sin konfiguration. Åtgärd: kör från projektroten.
4. **Docker krävs.** Testerna för MSSQL, MariaDB, MySQL, Postgres, Oracle, RabbitMQ, MQTT, SNMP och SFTP startar riktiga tjänster med Testcontainers. Utan Docker föll 41 tester och 17 avbröts (logg 07).
5. **Apprise saknades.** Apprise-testerna hoppar över sig själva om kommandot `apprise` inte finns. Efter `py -m pip install --user apprise` måste mappen `...\Python314\Scripts` också läggas i PATH (logg 13).
6. **`npm run test` fastnade** efter PM2-testerna. Nästa fil, `test-push-monitor.js`, blev aldrig klar. Node skriver ut resultat i filordning, så resten av utskriften och e2e-testerna väntade (logg 14). Åtgärd: kör backendtesterna direkt med `--test-timeout` och `--test-force-exit`.
7. **Kvarlämnad testdatabas.** Efter Ctrl+C låg `data/test-push-monitor` kvar, och nästa körning avbröt alla 9 push-monitor-tester (logg 15). Åtgärd: `rm -rf data/test-push-monitor`.

## Fel 1 – Omladdning efter sparning (flaky tester)

- **Symptom:** `status-page.spec.js › create and edit` föll på Windows den 8 december. Där läste testet sidans `<head>` innan den hade laddats om. I Linux passerade testet, men `incident-history.spec.js` föll i stället med `ERR_ABORTED`. Den 11 december passerade `create and edit` på Windows. Det bekräftar att testet beror på timing.
- **Orsak:** efter Save laddar frontend om sidan med `location.href` efter cirka 100 ms (`StatusPage.vue`, `save()`). Testerna väntar inte på omladdningen. Beroende på maskinens hastighet läser testet för tidigt, eller så avbryts testets egen navigering.
- **Förslag:** låt testerna vänta på det nya innehållet, till exempel med `page.waitForFunction(...)` eller `page.waitForURL(...)`, innan de gör sina assertions.

## Fel 2 – Svarscachen och RSS-testet

- **Symptom:** `status-page.spec.js › RSS feed escapes malicious monitor names` föll i alla körningar på Windows med cachen på, senast den 11 december. Testet passerade med cachen avstängd.
- **Orsak:** `server/utils/response-cache.js` cachar `/status/:slug/rss` i 5 minuter. Svaret lagras först när requesten är klar, och det kontrolleras inte om `clear()` har körts under tiden. Hamnar ett gammalt svar i cachen får testets 10 nya försök samma svar varje gång. Riktiga användare kan på samma sätt få se gammal status en stund.
- **Förslag:** en generationsräknare i cachen, så att svar som startade före `clear()` inte lagras. Alternativt en cache-buster i testet.

## Fel 3 – Push-monitor-testet städar bara efteråt och kan hänga

- **Symptom:** `npm run test` fastnade på `test-push-monitor.js` på Windows. Efter avbrottet avbröts alla 9 tester nästa gång med `UNIQUE constraint failed: user.username`.
- **Orsak:** testdatabasen `data/test-push-monitor` tas bort i `after()`, men aldrig i `before()`. En avbruten körning förstör därför nästa. Varför filen hängde vet vi inte säkert. Troligen avslutas inte processen för att något, till exempel en timer eller en anslutning, lämnas öppet. Med `--test-force-exit` gick alla 9 tester igenom.
- **Förslag:** rensa testdatabasen i `before()` eller använd en unik mapp per körning. Undersök vad som håller processen vid liv.

## Fel 4 – Domäntestet kan aldrig bli rött (falskt grönt)

- **Symptom:** testet `getExpiryDate() returns correct expiry date for .wiki domain` förväntar sig att `google.wiki` går ut 2026-11-26. Domänen går nu ut 2027-11-26, men testet blir ändå grönt.
- **Orsak:** hjälpfunktionen `retryExternalService` i `test-util.js` gör om ett misslyckat test till en varning efter fem försök (logg 16).
- **Förslag:** mocka RDAP-svaret, eller låt testet hoppas över (skip) i stället för att bli grönt när den externa tjänsten inte svarar som väntat.

## Tester som tyst hoppas över

- **Apprise (3 tester):** hela gruppen hoppas över när `apprise` saknas. Node räknar inte med överhoppade grupper i totalen, så det syns knappt. Inget CI-flöde installerar Apprise, så testerna körs troligen aldrig automatiskt.
- **Systemtjänst-monitorn:** `check() returns UP for a running service` är avstängt på Windows. Kommentaren i koden säger att PowerShell verkar starta för långsamt i CI, "not sure". Det är det 1 test som räknas som överhoppat.
- **Inbyggd MariaDB:** gruppen hoppas över när inbyggd MariaDB inte finns.

## Notistjänsterna är nästan otestade

- 2.5.13 har 108 notistjänster. Bara Apprise har egna tester, och Webhook testas indirekt via domäntesterna. Discord, Telegram, Slack och e-post (SMTP) saknar tester.
- Logiken som avgör *när* en notis skickas (`Monitor.isImportantForNotification()`) har inget eget test, fast alla 108 tjänster beror på den.
- CONTRIBUTING förklarar varför: testning av notistjänster tar för mycket tid och lämnas till den som bidrar, som ska bifoga skärmdumpar.
- I 3.0 (master) har 9 tjänster fått egna tester, bland annat SMTP.

## Testtäckning (backend)

Mätt 2026-12-14 med Nodes inbyggda täckning, samma metod som projektet börjat använda i 3.0 (logg 18, analys i logg 19):

```bash
npx cross-env TEST_BACKEND=1 node --test --experimental-test-coverage --test-coverage-exclude="test/**" --test-reporter=spec --test-timeout=120000 --test-force-exit "test/backend-test/**/*.js"
```

| Mått | Värde |
|---|---|
| Rader | 50,84 % |
| Grenar | 77,75 % |
| Funktioner | 54,33 % |
| Funktioner, om även filer som inget test laddar räknas | cirka 46,2 % |
| Rader, om även filer som inget test laddar räknas | cirka 42,7 % |

Per del av koden, där filer som inget test laddar räknas som 0 % (samma indelning som i presentationen; körning 20, analys i logg 21):

| Del | Rader | Funktioner | Antal rader |
|---|---|---|---|
| Villkor för monitorer | 95,9 % | 97,6 % | 543 |
| Monitortyper | 75,2 % | 77,2 % | 3476 |
| Upptidsberäkning | 73,0 % | 65,5 % | 891 |
| Databas och migreringar | 66,7 % | 65,9 % | 3567 |
| Hjälpkod och övrigt | 53,8 % | 43,3 % | 4507 |
| Datamodeller | 44,6 % | 30,8 % | 3928 |
| Notistjänster | 28,4 % | 41,2 % | 8563 |
| Inloggning och säkerhet | 10,9 % | 5,6 % | 320 |
| Server, API och jobb | 9,7 % | 4,4 % | 5502 |
| Totalt, alla serverfiler | 42,6 % | 46,2 % | 31297 |

Funktionstäckning är andelen funktioner som anropas minst en gång. Notistjänsterna får högre funktions- än radtäckning eftersom varje tjänst skapas när notismodulen laddas, men `send()` körs aldrig. Node räknar inte inre funktioner i funktioner som aldrig körs; räknas alla funktioner i källkoden blir funktionstäckningen cirka 41 %.

- **Siffran är för hög.** Node räknar bara filer som testerna laddar. 22 serverfiler med 5 039 rader saknas helt i rapporten, bland andra `server.js`, `auth.js`, `2fa.js`, `rate-limiter.js`, `status-page-router.js`, alla socket-handlers och jobbet som rensar gammal data. Inloggning, tvåfaktor och begränsningen av inloggningsförsök har alltså 0 % täckning från backendtesterna.
- **Bäst täckt:** villkorslogiken (`monitor-conditions`, nästan 100 %) och monitortyper som testas mot riktiga tjänster i Docker, till exempel MSSQL (98,5 %) och TCP (96 %).
- **Sämst täckt:** notistjänsterna. Discord 7,9 %, SMTP 13 %, Slack 20 % och Telegram 24 %. De procenten kommer nästan bara från att filerna laddas, inte från att något skickas. `sendNotification()` i `monitor.js` körs aldrig.
- **Täckning är inte samma sak som kontroll.** `isImportantForNotification()` körs via push-monitor-testerna, men inget test kontrollerar vad den returnerar.
- **Hög täckning betyder inte felfri kod.** `response-cache.js` har 93,75 % radtäckning men innehåller ändå felet i Fel 2.
- E2e-testerna mättes inte. Det kräver att frontend byggs med instrumentering.

## Mutationstestning

Gjord 2026-12-14 med StrykerJS. Konfiguration, vårt nya test och HTML-rapporter ligger i mappen `mutation/`, och detaljerna finns i logg 22.

| Fil | Test | Radtäckning | Mutationspoäng |
|---|---|---|---|
| `monitor-conditions/operators.js` | befintligt | 99,4 % | 65,8 % (73 av 111 dödade) |
| `utils/response-cache.js` | befintligt | 93,8 % | 62,4 % (68 av 109 dödade) |
| Notislogiken i `model/monitor.js` | vårt nya tabelldrivna test | – | 100 % (92 av 92 dödade) |

- **Hög täckning betyder inte starka tester.** Båda de befintliga filerna har över 90 % radtäckning men bara cirka 65 % mutationspoäng.
- **Svarscachen:** inget test kontrollerar att POST-anrop inte cachas, att `Set-Cookie` inte sparas, att ogiltig varaktighet avvisas, att antalet poster begränsas eller att svar som inte får lagras hoppas över.
- **Operatorerna:** id-strängarna som sparas i monitorns villkor kan ändras utan att något test märker det, och listorna med standardoperatorer testas inte. Array-grenen i `contains` är en ekvivalent mutant och inget riktigt testhål.
- **Notislogiken** testas inte direkt av projektet. Vårt test `mutation/tester/test-notislogik.js` går igenom alla 16 statusövergångar och dödar alla mutanter.
- **Av de 79 överlevande mutanterna är 48 riktiga testhål och 31 ofarliga eller ekvivalenta** (logg 23). Två hål kontrollerades för hand: om svarscachen tappar värdet på `X-Forwarded-Host` i nyckeln får en förfrågan för en värd svaret som skapades för en annan (cacheförgiftning), och om `Math.max` byts mot `Math.min` gäller "5 minutes" bara i en sekund. Inget befintligt test märker någotdera.
- Mutationstest med push-monitor-testerna hoppades över: de är för långsamma och krockar när de körs parallellt eftersom de delar testdatabas.

## Övriga observationer

- `monitor-form.spec.js › successful condition` föll i molnmiljön för att utgående HTTP-anrop blockerades. Det är ett miljöfel.
- Backend-sviten väljer skript efter Node-version: `test-backend-20` eller `test-backend-22`. Därför bör Node-versionen alltid anges när man redovisar testresultat.
- CI kör backendtesterna på tre operativsystem: macOS, Linux (Ubuntu, både x64 och ARM) och Windows, med Node 20 och 24 (plus 25 på Ubuntu). E2E och lint körs bara på Linux.
- Projektet mäter ingen testtäckning i 2.5.13. Vi mätte själva, se nästa avsnitt.

## Nästa steg

- Logga headern `x-cache` i RSS-testets retry-loop för att bekräfta fel 2.
- Lägg till väntan på omladdningen i de berörda testerna och kör om på båda maskinerna.
- Skriv ett enhetstest för `response-cache.js`: ett svar som startar före `clear()` ska inte lagras.
- Skriv ett tabelldrivet test för `isImportantForNotification()` och tester mot en låtsasserver för de vanligaste notistjänsterna.
- Låt push-monitor-testet rensa sin testdatabas innan det startar.
- Mät täckning med `c8 --all` för en exakt siffra som även räknar filer som inget test laddar.
- Skriv tester som dödar de överlevande mutanterna i svarscachen (POST, Set-Cookie).
- Explorativ testning (ej påbörjad).
