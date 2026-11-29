# NEXUS 9

[NEXUS Display](https://michaelemington-commits.github.io/nexus-display/?v=9) is a parked-use web app for the portrait Tesla browser. The same address works on a phone. The existing weather radar, news feeds, and browser-local notes remain available from the dock.

## Phone Link

1. On the parked display, open **Phone Link** and select **Show pairing code**.
2. Scan the QR code with the iPhone camera, open the link, and select **Connect this phone**.
3. Send a note, destination, or app shortcut. A handoff appears on the other open screen. You can reply, open a destination in Google Maps, or save a received note to that browser's Notes.

**Waiting to send** means the sender has saved the item locally. **Queued** means the relay accepted it. **Received** means the other browser saved it. **Opened** means someone acted on it or marked it read. The browser retries queued local writes on reopening. The relay caches accepted messages temporarily; a sleeping car only receives while its browser is open and the relay still has the message. Each browser keeps recent handoffs locally.

The display generates a random pairing key. The QR is rendered locally and carries the key in a URL fragment. Both browsers use Web Crypto AES-GCM with a fresh IV per envelope, and distinct directional topics derived from the key. The ntfy.sh relay handles encrypted messages and receipts and can see connection and timing metadata. Anyone holding the pairing link can join. Use **Forget link** on the display, then generate a fresh code to replace the link. Browser storage holds the key and handoff history. Existing notes are never automatically uploaded.

## Audio

Open **Apps → Audio** and press **Play** for the original 19-second track *Night Signal*. Use **Add audio files** to play supported local files on the device that selected them. Playback continues while switching NEXUS views in that tab. NEXUS has no connection to Tesla's native audio source, navigation, or vehicle controls.

## Development

Serve the repository root via HTTPS or localhost. No build step or server credentials are needed. Run the browser checks with `npm ci`, `npx playwright install chromium`, and `npm test`. The regression suite tests the relay protocol with isolated browser sessions and an in-memory transport.

`message.json` still publishes public display announcements. The [v7 page](v7/) is available for older tools. The locally bundled [QR Code Generator](https://github.com/kazuhikoarase/qrcode-generator) v2.0.4 is distributed with its [MIT license](js/vendor/qrcode-LICENSE.txt).
