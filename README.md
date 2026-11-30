# SQL Lab — PostgreSQL mācību laboratorija

SQL Lab ir Vercel lietotne SQL apgūšanai. **Visi jaunie darbi izmanto tikai PostgreSQL sintaksi**.
Skolēniem ir atsevišķas, ierobežotu tiesību PostgreSQL shēmas; skolotājs redz skolēnu progresu.
UI: Schema Explorer, SQL redaktors, vaicājumu rezultāti, tabulu datu priekšskatījums un vēsture.

## Arhitektūra

- **Vercel** izvieto statisku UI un Node.js API.
- **Neon projekts #1 — kontiem** (`DATABASE_URL`): skolēni, pieteikšanās, SQL vēsture un redaktora melnraksti.
- **Neon projekts #2 — mācību PostgreSQL** (`PG_LAB_ADMIN_URL`): katram skolēnam sava shēma un atsevišķa loma. Admin savienojumu izmanto tikai shēmu/lomu izveidei un skolotāja savienojuma pārbaudei, ne skolēnu SQL izpildei.
- PostgreSQL izpilde tiek veikta ar **skolēna ierobežotajām tiesībām**, ar laika ierobežojumiem. Šī ir uzraugāma **mācību MVP**, nevis sacietināta publiskā SQL-as-a-service platforma.

## Neon integrācija ar Vercel — automātiski izveidotie mainīgie

Ja SQL Lab pieslēgts Neon caur Vercel **Install Integration** ar
`Custom Prefix = PG_LAB_ADMIN`, Vercel var izveidot tādus mainīgos kā:

- `PG_LAB_ADMIN_DATABASE_URL_UNPOOLED` — **direct** connection string (ieteicamais).
- `PG_LAB_ADMIN_POSTGRES_URL_NON_POOLING` — direct connection string alternatīva.
- `PG_LAB_ADMIN_DATABASE_URL` — var būt pooled; SQL Lab šo nelieto automātiski.

SQL Lab izvēlas **pirmo pieejamo**:
`PG_LAB_ADMIN_URL` → `PG_LAB_ADMIN_DATABASE_URL_UNPOOLED` →
`PG_LAB_ADMIN_POSTGRES_URL_NON_POOLING`.

Šie mainīgie ir servera pusē. To vērtības nekad nav jāsūta skolēniem vai jāliek GitHub.
Pēc Neon integrācijas pievienošanas Vercel veic **Redeploy** ar atbilstošajiem Production
(ja vajag, arī Preview) mainīgajiem. `DATABASE_URL` un `SESSION_SECRET`
esošajā kontu datubāzē **nemaini**. Laboratorijas projektam jābūt atsevišķam.
Skolotāja panelī nospied **Pārbaudīt pieslēgumu**, pēc tam izveido testa skolēna
PostgreSQL darba vidi, jo `SELECT 1` nepārbauda `CREATE ROLE` un `CREATE SCHEMA`
tiesības.

## Ja skolēnam neizdodas "Izveidot manu datubāzi"

Skolotāja **Pārbaudīt pieslēgumu** tagad pārbauda ne tikai savienojumu, bet arī
`CREATE ROLE` un `CREATE SCHEMA` tiesības administratora lomai.
Ja tiesību nav, Neon **Connect** izvēlies projekta īpašnieka lomu
(parasti `neondb_owner`), nevis parastu SQL lomu, un **direct** savienojumu.

Izveidojot skolēna darba vidi, SQL Lab:
1. Ar laboratorijas administratoru izveido atsevišķu PostgreSQL lomu bez superlietotāja un citu lomu izveides tiesībām.
2. Izveido atsevišķu **administratora pārvaldītu** shēmu; nepieprasa
   `CREATE SCHEMA ... AUTHORIZATION student`, kurai var trūkt lomu dalības atļaujas.
3. Piešķir skolēna lomai tikai `USAGE, CREATE` tās shēmā, un noņem `PUBLIC`
   tiesības šajā shēmā.
4. Iestata skolēna `search_path` un vaicājumu ierobežojumus.
5. **Reāli pieslēdzas kā jaunais skolēns** un verificē `current_schema()`.
   Tikai pēc sekmīga testa atzīmē darba vidi kā izveidotu.

Ja kāds solis neizdodas, skolēna panelī parādās **posms** un PostgreSQL
**SQLSTATE kods**, ja pieejams; **nav** savienojuma paroles vai SQL teksta.
Skatīt Vercel servera žurnālos `[SQL Lab provisioning]` vai
`[SQL Lab provisioning login test]`. Pēc kļūdas var droši mēģināt vēlreiz:
lomas un shēmas izveides soļi ir atkārtojami, kad novērsts tiesību cēlonis.

**Svarīgi:** tas ir tikai mācību laboratorijas risinājums. Neizmanto
SQL Lab ārējo DB savienojumu produkcijas datubāzei.

## Palaišana

1. Izveido 2 **atsevišķus** Neon projektus, kas nav TicketLab un nav skolas produkcijas datubāzes:
   - SQL Lab kontu/metadatu datubāze.
   - PostgreSQL laboratorija, kuras administratora lomai atļauts `CREATE ROLE` un `CREATE SCHEMA`.
2. Metadatu projektā Neon SQL Editor izpildi `db/schema.sql`. **Neizpildi to laboratorijas projektā.**
3. Vercel importē GitHub repo `krievinsss/sqlab`: **Framework Other**, Build `npm run build`, Output `dist`.
4. Vercel **Settings → Environment Variables** aizpildi:
   - `DATABASE_URL`: kontu/metadatu datubāzes connection string
   - `PG_LAB_ADMIN_URL`: **atsevišķās** laboratorijas Neon **direct (ne pooled)** connection string ar lomu un shēmu izveides tiesībām
   - `SESSION_SECRET`: droši ģenerēta un **nemainīga** slepena virkne ar vismaz 32 rakstzīmēm
   - `CLASS_CODE`: jauniešu reģistrācijas kods (vismaz 6 rakstzīmes)
   - `ADMIN_USERNAME` un `ADMIN_PASSWORD` (admin parolei vismaz 12 rakstzīmes)
5. Pēc env iestatīšanas **Redeploy**. Atver `/api?action=health`; `postgres:true` norāda, ka env ir iestatīts, **nevis** ka savienojums darbojas.
6. Skolotāja panelī spied **Pārbaudīt pieslēgumu** (`pg-check`), lai pārbaudītu reālu PostgreSQL savienojumu.
7. Izveido **testa skolēnu**, klikšķini **Izveidot manu datubāzi** un pārbaudi `CREATE TABLE`, `INSERT`, `SELECT`, tabulu koku un pieteikšanos atkārtoti. Šis solis pārbauda arī admin lomas tiesības, ko vienkāršais savienojuma tests nepārbauda.

Ja nav konfigurēts `PG_LAB_ADMIN_URL`, aplikācija **nepārslēgsies uz SQLite**. Skolēnam parādīsies paskaidrojums, ka skolotājam jāpieslēdz PostgreSQL.

## Izmaiņas no iepriekšējās versijas

No saskarnes un lietotnes izpildes koda izņemts SQLite un MySQL:
- vairs nav DBVS izvēles, šo dzinēju SQL piemēru vai to izpildes API;
- nav `mysql2`, `sql.js` vai WASM būvēšanas;
- tabulu priekšskatījumam izmanto autentificētu `GET /api?action=inspect&engine=postgres` (bez redaktora pārrakstīšanas);
- dubultklikšķis uz tabulas ievieto `SELECT * FROM ... LIMIT 50;`.

**Svarīgi datu saglabāšanai:** šī izmaiņa **neizdzēš** agrākās `lab_workspaces` rindas, vecos SQLite datu failus metadatu datubāzē un vēsturiskos SQL žurnālus. `db/schema.sql` saglabā saderību ar vēsturiskajām `engine` vērtībām. Tomēr vecos SQLite/MySQL projektus **vairs nevar atvērt jaunajā SQL Lab interfeisā**; ja vajadzīgi, pirms pārslēgšanās tie jāeksportē vecajā versijā vai jāatjauno no dublējuma. Netiek veikta automātiska konvertācija uz PostgreSQL.

Nemaini `SESSION_SECRET` aizvietošanas gaitā: tas var padarīt esošo PostgreSQL skolēnu lomu paroles nederīgas. Nemaini arī esošo metadatu `DATABASE_URL`, ja vēlies saglabāt kontus.

## Minimālā pilnekrāna darba vide

Skolēna saskarne ir optimizēta SQL rakstīšanai bez liekām izvēlnēm:

- neliela augšējā josla: **SQLLAB** + **Izlogoties**;
- pilna platuma/augstuma darblauks: **Schema Explorer**, **SQL redaktors un Rezultāts**, **Available Tables**;
- vairs nav sidebar, kursa apraksta, datubāzes statusa bloka, piemēru izvēlnes,
  pogas "Notīrīt" vai SQL eksporta pogas;
- SQL izpilde, `Ctrl/⌘ + Enter`, saglabāšana, atsevišķās skolēnu shēmas,
  tabulu apskate un skolotāja panelis turpina darboties;
- izmaiņu saglabāšanas statuss ir pieejams ekrāna lasītājiem, bet netiek rādīts vizuāli;
- ja PostgreSQL vēl nav pieslēgts vai skolēna datubāze nav inicializēta,
  attiecīgais kļūdas/pieslēgšanas paziņojums **paliek redzams**.

Izmaiņas skar tikai interfeisu; tās neveic datubāzes migrācijas un nedzēš
iepriekšējos SQL vaicājumus vai skolēnu datus.

## Ikdienas darbs

1. Skolēns reģistrējas ar klases kodu.
2. Atver savu PostgreSQL darba vidi un pirmoreiz nospiež **Izveidot manu datubāzi**.
3. Raksta PostgreSQL vaicājumus, izpilda ar `Ctrl/⌘ + Enter`, apskata tabulu shēmu un datus.
4. Saglabā SQL redaktora melnrakstu; datubāzes tabulas paliek skolēna PostgreSQL shēmā.
5. Skolotājs redz SQL aktivitāti un saglabāto redaktora tekstu.

SQL dzinējs ir PostgreSQL serverī; Vercel neglabā skolēnu PostgreSQL tabulas.

## API / faili

```
api/index.js           Konti, sesijas, PostgreSQL SQL izpilde, shēmu inicializēšana, skolotāja panelis
public/index.html      Autorizācija un darba vides interfeiss
public/app.js          PostgreSQL redaktors, rezultāti, izpilde, saglabāšana
public/workbench.js    Tabulu shēma, kolonnas, priekšskatījumi
public/style.css       Pamatdizains
public/workbench.css   Trīs paneļu gaišais interfeiss
db/schema.sql          Lietotnes metadatu sākotnējā struktūra
scripts/build.mjs      Kopē UI uz dist/
```

Sākuma SQL paraugs:
```sql
CREATE TABLE members (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT UNIQUE
);
INSERT INTO members(name,email) VALUES ('Anna','anna@example.test');
SELECT * FROM members;
```

### Ierobežojumi

- SQL vaicājumi tiek veikti ar izolētām skolēna lomām, bet tas **neizslēdz** pieprasījumu slodzes, izdevumu un resursu iztērēšanas riskus. Lieto atsevišķu ierobežota budžeta laboratorijas projektu un seko izmaksām.
- Ierobežots vaicājuma izpildes laiks, atgriezto rindu skaits un izpildes biežums; tas neaizstāj infrastruktūras resursu kvotas.
- Mācību datos neliec reālus sensitīvus personas datus; jauniešiem jābūt informētiem, ka skolotājs redz SQL aktivitātes.
