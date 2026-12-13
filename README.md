# NBox IPTV Pro

Client-side web and Smart TV IPTV player supporting Xtream Codes API and M3U/M3U8 playlists with HLS (`hls.js`), MPEG-TS (`mpegts.js`), native HTML5 fallback, spatial remote navigation (0-9 channel zapping and D-pad focus), and built-in stream diagnostics.

## Features

- Direct client-side playback for Live TV, Movies, and Series via Xtream Codes API or M3U links
- Automatic protocol alignment: uses `http://` server origins when served over HTTP (allowing legacy HTTP IPTV origins without browser mixed-content blocks) and `https://` when served over HTTPS
- Keyboard / Smart TV remote navigation (`Arrow` keys, `Enter`, `Back`, numeric channel zap)
- Per-account isolated favorites, watch history, and resume timestamps stored in browser storage
- Built-in playback diagnostics and error classification

## Running Locally

Serve the repository root with any static HTTP server:

```bash
python -m http.server 8765
```

Open `http://localhost:8765/` in your browser.

## Configuration

- Default server URL can be adjusted in `js/app.js` and `index.html`.
- Optional monetization zones (`js/ad_engine.js`) are disabled automatically for domains listed in `isVipHost()`.

## Contributing

1. Fork the repository and create a branch from `main`.
2. Verify all JavaScript files pass syntax validation (`node --check js/*.js`).
3. Open a concise pull request describing the root cause and change.

## License

Released under the [MIT License](LICENSE).
