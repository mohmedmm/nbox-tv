const assert = require('assert');
const fs = require('fs');
const path = require('path');

const xtreamSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'xtream_api.js'), 'utf8');

function runWithProtocol(protocol) {
  const vm = require('vm');
  const ctx = {
    window: { location: { protocol } },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    URL,
    console
  };
  vm.createContext(ctx);
  vm.runInContext(xtreamSrc + '\nthis.XtreamAPI = XtreamAPI;', ctx);
  return new ctx.XtreamAPI();
}

const httpClient = runWithProtocol('http:');
assert.strictEqual(httpClient.normalizeServerUrl('https://iptv.nbox.ly/'), 'http://iptv.nbox.ly');
assert.strictEqual(httpClient.normalizeServerUrl('iptv.nbox.ly'), 'http://iptv.nbox.ly');
assert.strictEqual(httpClient.upgradeMediaUrl('http://example.com/stream.m3u8'), 'http://example.com/stream.m3u8');

const httpsClient = runWithProtocol('https:');
assert.strictEqual(httpsClient.normalizeServerUrl('http://iptv.nbox.ly/'), 'https://iptv.nbox.ly');
assert.strictEqual(httpsClient.upgradeMediaUrl('http://iptv.nbox.ly/live/1.m3u8'), 'https://iptv.nbox.ly/live/1.m3u8');

console.log('All regression checks passed.');
