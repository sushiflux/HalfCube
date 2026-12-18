# Report relay

[Deutsch](#deutsch) · [English](#english)

## Deutsch

Dieser kleine Dienst nimmt Fehlerberichte aus dem Programm an und legt sie als Beiträge in ein Discord-Forum. Er läuft
als Cloudflare Worker im kostenlosen Tarif. Die geheime Adresse des Forums (der Webhook) steht nur bei Cloudflare, nie
im Programm und nie im Repository.

### Einrichten

Du brauchst ein Discord-Konto, ein kostenloses Cloudflare-Konto und Node.js auf deinem Computer. Alle Befehle laufen
im Ordner `services/report-relay`.

1. **Discord-Server anlegen.** In Discord links auf das Plus, dann „Eigenen erstellen“. Hast du schon einen, nimm den.
2. **Forum anlegen.** Im Server auf das Plus neben „Textkanäle“, Kanaltyp „Forum“, Name zum Beispiel
   `fehlerberichte`. Wird „Forum“ nicht angeboten, schalte in den Servereinstellungen zuerst „Community“ ein.
3. **Entscheiden, wer mitliest.** In einem Bericht kann unter „Antwort an“ eine E-Mail-Adresse stehen. Am sichersten
   ist ein privater Kanal, den nur du siehst (Kanaleinstellungen, „Berechtigungen“, „Privater Kanal“).
4. **Webhook anlegen.** Kanaleinstellungen, „Integrationen“, „Webhooks“, „Neuer Webhook“, dann „Webhook-URL kopieren“.
   Wer diese Adresse kennt, kann in dein Forum schreiben. Gib sie nie weiter, auch nicht in einem Bildschirmfoto.
5. **Cloudflare-Konto anlegen.** Auf <https://dash.cloudflare.com/sign-up>. Der kostenlose Tarif genügt, eine
   Zahlungsart ist nicht nötig.
6. **Anmelden.** `npx wrangler@4 login` öffnet den Browser. Wrangler ist das Werkzeug von Cloudflare; `npx` lädt es
   beim ersten Aufruf herunter. Nötig ist Version 4.36 oder neuer.
7. **Dienst hochladen.** `npx wrangler@4 deploy`. Beim ersten Mal fragt Cloudflare nach einem Namen für deine Adresse
   (`<name>.workers.dev`). Am Ende steht die Adresse, zum Beispiel `https://bug-report-relay.<name>.workers.dev`.
   Solange das Geheimnis fehlt, nimmt der Dienst nichts an.
8. **Geheimnis eintragen.** `npx wrangler@4 secret put DISCORD_WEBHOOK_URL`, dann die Webhook-Adresse aus Schritt 4
    einfügen. Es gilt sofort.
9. **Testbericht schicken** (Adresse aus Schritt 7, hinten `/report`):

    ```sh
    node -e "fetch(process.argv[1],{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({v:1,kind:'general',subject:'Testbericht',text:'Nur ein Test der Einrichtung.'})}).then(async r=>console.log(r.status,await r.text()))" "https://bug-report-relay.<name>.workers.dev/report"
    ```

    Richtig ist `200 {"ok":true,"number":"R-…"}` und ein neuer Beitrag im Forum mit derselben Nummer.
10. **Adresse ins Programm eintragen.** In `config/report-relay.json` bei `endpoint` die Adresse mit `/report` am Ende
    eintragen und das Programm neu bauen. Erst dann gibt es den Knopf „Senden“. Der nächste Bau der Website beschreibt
    das Senden dann von selbst auf der Datenschutzseite. Lies den Text dort einmal durch, bevor du ihn veröffentlichst.

### Tags (freiwillig)

Ohne Tags funktioniert alles; die erste Zeile jedes Beitrags sagt ohnehin, ob der Bericht allgemein ist, zu einer
Fehlermeldung gehört oder von der Absturzseite kommt. Willst du danach filtern, leg im Forum drei Tags an und trag ihre
Nummern (Ids) in `wrangler.toml` bei `TAG_GENERAL`, `TAG_ERROR` und `TAG_CRASH` ein, danach Schritt 7 wiederholen. Die
Nummern stehen laut Discord in den Daten des Kanals (`available_tags`); lesen kann sie ein eigener Discord-Bot mit
`GET /channels/<Kanal-ID>`. Lass „Tag beim Posten erforderlich“ aus.

### Abschalten

**In einem Schritt: den Webhook in Discord löschen** (Kanaleinstellungen, „Integrationen“, „Webhooks“). Danach kann
niemand mehr in das Forum schreiben, auch nicht, wer die Webhook-Adresse kennt. Das Programm sagt dann, dass der Dienst
gerade keine Berichte annimmt, und bietet Kopieren und Speichern an. Zum Einschalten einen neuen Webhook anlegen und
Schritt 8 wiederholen.

Ohne Discord geht es auch: `npx wrangler@4 secret delete DISCORD_WEBHOOK_URL`. Mit `npx wrangler@4 delete`
verschwindet der ganze Dienst.

### Was ein Fremder anstellen kann

Die Adresse des Dienstes und der Quelltext des Programms sind öffentlich. Ein Schlüssel im Programm wäre also kein
Geheimnis, deshalb gibt es keinen. Wer die Adresse kennt, kann mit einem eigenen Skript Berichte schicken. Der Dienst
kann nicht erkennen, ob sie aus dem Programm kommen.

- **Möglich bleibt:** erfundene oder beleidigende Texte im Forum, bis zu 3 in der Minute von einer Adresse und 100 am
  Tag insgesamt (`DAILY_LIMIT`). Schon eine einzige Adresse kann das Tageslimit in gut einer halben Stunde verbrauchen;
  echte Berichte werden dann bis Mitternacht (UTC) abgewiesen. Sehr viele Anfragen können auch das freie Kontingent von Cloudflare aufbrauchen. Das
  kostet im kostenlosen Tarif nichts, der Dienst steht dann bis zum nächsten Tag.
- **Nicht möglich:** jemanden im Forum anpingen, den Text formatieren, Vorschaubilder einbetten, andere Dateien als den
  Bericht anhängen, frühere Berichte lesen oder die Webhook-Adresse erfahren.
- **Für dich:** Behandle Links und Anweisungen in einem Bericht wie eine Mail von Unbekannten.

### Was gespeichert wird

Der Dienst speichert nur das Datum und wie viele Berichte es heute waren. Die IP-Adresse dient als Schlüssel für das
Minutenlimit und wird weder weitergegeben noch in ein Protokoll geschrieben. Die gespeicherten Protokolle von
Cloudflare sind in `wrangler.toml` ausgeschaltet. Was Cloudflare für den Betrieb seines Netzes erfasst, steht in dessen
Datenschutzerklärung.

### Nicht geprüft

- Das Hochladen zu Cloudflare und das Zusammenspiel mit einem echten Discord-Forum. Die Tests im Repository laufen
  gegen ein nachgebautes Discord (`tests/unit/report/relay.test.ts`).
- Ob Discord einen Beitrag ohne Tag annimmt, wenn das Forum Tags verlangt. Deshalb: nicht verlangen.
- Die genauen Namen der Menüpunkte in Discord und Cloudflare, sie ändern sich öfter.
- Das Minutenlimit zählt bei Cloudflare je Standort und ungefähr, so steht es in deren Dokumentation.

## English

This small service takes bug reports from the program and puts them into a Discord forum as posts. It runs as a
Cloudflare Worker on the free plan. The secret address of the forum (the webhook) is only stored at Cloudflare, never in
the program and never in the repository.

### Setting it up

You need a Discord account, a free Cloudflare account and Node.js on your computer. Run all commands in the folder
`services/report-relay`.

1. **Create a Discord server.** In Discord, the plus on the left, then “Create My Own”. If you have one already, use it.
2. **Create a forum.** In the server, the plus beside “Text Channels”, channel type “Forum”, name for example
   `bug-reports`. If “Forum” is not offered, turn on “Community” in the server settings first.
3. **Decide who can read it.** A report can hold an e-mail address under “Reply to”. A private channel that only you can
   see is the safest choice (channel settings, “Permissions”, “Private Channel”).
4. **Create a webhook.** Channel settings, “Integrations”, “Webhooks”, “New Webhook”, then “Copy Webhook URL”. Whoever
   knows this address can write into your forum. Never pass it on, not even in a screenshot.
5. **Create a Cloudflare account.** At <https://dash.cloudflare.com/sign-up>. The free plan is enough, no payment
   method is needed.
6. **Sign in.** `npx wrangler@4 login` opens the browser. Wrangler is Cloudflare's tool; `npx` downloads it on the first
   call. Version 4.36 or newer is needed.
7. **Upload the service.** `npx wrangler@4 deploy`. The first time, Cloudflare asks for a name for your address
   (`<name>.workers.dev`). The address is shown at the end, for example `https://bug-report-relay.<name>.workers.dev`.
   As long as the secret is missing, the service accepts nothing.
8. **Enter the secret.** `npx wrangler@4 secret put DISCORD_WEBHOOK_URL`, then paste the webhook address of step 4. It
    takes effect at once.
9. **Send a test report** (the address of step 7 with `/report` at the end):

    ```sh
    node -e "fetch(process.argv[1],{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({v:1,kind:'general',subject:'Test report',text:'Only a test of the setup.'})}).then(async r=>console.log(r.status,await r.text()))" "https://bug-report-relay.<name>.workers.dev/report"
    ```

    Right is `200 {"ok":true,"number":"R-…"}` and a new post in the forum with the same number.
10. **Enter the address in the program.** Put the address with `/report` at the end into `config/report-relay.json` at
    `endpoint` and build the program again. Only then is there a “Send” button. The next build of the website describes
    the sending on its privacy page by itself. Read that text once before you publish it.

### Tags (optional)

Everything works without tags; the first line of every post says anyway whether the report is a general one, belongs to
an error message or comes from the crash page. To filter by that, create three tags in the forum and enter their numbers
(ids) in `wrangler.toml` at `TAG_GENERAL`, `TAG_ERROR` and `TAG_CRASH`, then repeat step 7. According to Discord the
numbers are in the channel's data (`available_tags`); a Discord bot of your own can read them with
`GET /channels/<channel id>`. Leave “Require people to select tags when posting” off.

### Switching it off

**In one step: delete the webhook in Discord** (channel settings, “Integrations”, “Webhooks”). After that nobody can
write into the forum any more, not even someone who knows the webhook address. The program then says that the service
takes no reports at the moment and offers copying and saving. To switch it on again, create a new webhook and repeat
step 8.

Without Discord: `npx wrangler@4 secret delete DISCORD_WEBHOOK_URL`. `npx wrangler@4 delete` removes the whole service.

### What a stranger can do

The address of the service and the source code of the program are public. A key inside the program would be no secret, so
there is none. Whoever knows the address can send reports with a script of their own. The service cannot tell whether
they come from the program.

- **Still possible:** made-up or offensive texts in the forum, up to 3 a minute from one address and 100 a day in total
  (`DAILY_LIMIT`). A single address can use up the daily limit in a good half hour; real reports are then refused until
  midnight (UTC). A very large number of requests can also use up Cloudflare's free allowance. On the free plan that costs
  nothing, the service is then down until the next day.
- **Not possible:** mentioning anyone in the forum, formatting the text, embedding previews, attaching files other than
  the report, reading earlier reports or learning the webhook address.
- **For you:** treat links and instructions in a report like an e-mail from a stranger.

### What is stored

The service stores only the date and how many reports there were today. The IP address is the key for the limit per
minute and is neither passed on nor written to a log. Cloudflare's stored logs are switched off in `wrangler.toml`. What
Cloudflare records to run its network is in its privacy policy.

### Not verified

- Uploading to Cloudflare and working with a real Discord forum. The tests in the repository run against a fake Discord
  (`tests/unit/report/relay.test.ts`).
- Whether Discord accepts a post without a tag when the forum requires tags. Hence: do not require them.
- The exact names of the menu entries in Discord and Cloudflare, they change often.
- Cloudflare counts the limit per minute per location and approximately, according to its documentation.
