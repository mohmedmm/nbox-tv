/**
 * NBox IPTV Pro - Universal Client-Side Xtream Codes & M3U Engine (v4.1)
 * - Runs 100% on the client device (zero Netlify video relay).
 * - Hybrid Live TV plan: Direct client playback FIRST (0 VPS relay for open/HTTPS streams),
 *   then selective HTTPS+CORS Web Relay (?web_relay=1) on origin server for HTTP-only IPTV sources.
 * - Strict Per-Account Data Isolation (favorites, watch history, resume points, preferences).
 */
class XtreamAPI {
  constructor() {
    this.SESSION_KEY = 'nbox_active_session_v2';
    this.mode = 'xtream';
    this.serverUrl = '';
    this.rawInputServerUrl = '';
    this.username = '';
    this.password = '';
    this.m3uUrl = '';
    this.proxyBase = '';
    this.rememberSession = true;
    this.useProxyForApi = false;
    this.userInfo = null;
    this.serverInfo = null;
    this.isLoggedIn = false;
    this.streamFormat = 'm3u8';
  }

  hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  getAccountKey() {
    if (this.mode === 'm3u' && this.m3uUrl) {
      return 'm3u_' + this.hashString(this.m3uUrl.toLowerCase());
    }
    if (this.serverUrl && this.username) {
      return 'xt_' + this.hashString(`${this.serverUrl.toLowerCase()}|${this.username.toLowerCase()}`);
    }
    return 'guest';
  }

  getScopedStorageKey(suffix) {
    return `nbox_acc_${this.getAccountKey()}_${suffix}`;
  }

  getActiveServerUrl() {
    if (this.mode === 'm3u' && this.m3uUrl) return this.m3uUrl;
    if (this.serverUrl) return this.serverUrl;
    const saved = this.getSavedSession();
    if (!saved) return '';
    return saved.mode === 'm3u' ? (saved.m3uUrl || '') : (saved.serverUrl || '');
  }

  getSavedSession() {
    const readFrom = (store) => {
      try {
        const raw = store.getItem(this.SESSION_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && (parsed.serverUrl || parsed.m3uUrl)) return parsed;
        }
      } catch {}
      return null;
    };

    const current = readFrom(localStorage) || readFrom(sessionStorage);
    if (current) return current;

    try {
      const legacyMode = localStorage.getItem('nbox_login_mode') || 'xtream';
      const legacyProxy = localStorage.getItem('nbox_custom_proxy') || '';
      if (legacyMode === 'm3u') {
        const m3u = localStorage.getItem('nbox_last_m3u');
        if (m3u) return { mode: 'm3u', m3uUrl: m3u, proxyBase: legacyProxy, remember: true };
      } else {
        const s = localStorage.getItem('nbox_last_server');
        const u = localStorage.getItem('nbox_last_user');
        const p = localStorage.getItem('nbox_last_pass');
        if (s && u && p) return { mode: 'xtream', serverUrl: s, username: u, password: p, proxyBase: legacyProxy, remember: true };
      }
    } catch {}
    return null;
  }

  saveSession() {
    const payload = {
      mode: this.mode,
      serverUrl: this.serverUrl,
      rawInputServerUrl: this.rawInputServerUrl,
      username: this.username,
      password: this.password,
      m3uUrl: this.m3uUrl,
      proxyBase: this.proxyBase,
      remember: this.rememberSession,
      savedAt: Date.now()
    };

    this.clearSessionStorageOnly();

    const targetStore = this.rememberSession ? localStorage : sessionStorage;
    try {
      targetStore.setItem(this.SESSION_KEY, JSON.stringify(payload));
    } catch (e) {
      console.warn('[XtreamAPI] Failed to persist session:', e);
    }
  }

  clearSessionStorageOnly() {
    const legacyKeys = [
      this.SESSION_KEY,
      'nbox_login_mode',
      'nbox_last_server',
      'nbox_last_user',
      'nbox_last_pass',
      'nbox_last_m3u',
      'nbox_custom_proxy'
    ];
    legacyKeys.forEach((k) => {
      try { localStorage.removeItem(k); } catch {}
      try { sessionStorage.removeItem(k); } catch {}
    });
  }

  reset() {
    this.mode = 'xtream';
    this.serverUrl = '';
    this.rawInputServerUrl = '';
    this.username = '';
    this.password = '';
    this.m3uUrl = '';
    this.proxyBase = '';
    this.useProxyForApi = false;
    this.userInfo = null;
    this.serverInfo = null;
    this.isLoggedIn = false;
    this.streamFormat = 'm3u8';
  }

  logout() {
    this.clearSessionStorageOnly();
    this.reset();
  }

  normalizeServerUrl(rawUrl) {
    let clean = (rawUrl || '').trim();
    if (!clean) return '';
    if (!/^https?:\/\//i.test(clean)) {
      clean = (window.location.protocol === 'https:' ? 'https://' : 'http://') + clean;
    }
    clean = clean.replace(/\/+$/, '');

    try {
      const u = new URL(clean);
      const h = u.hostname.toLowerCase();
      if (h === 'iptv.nbox.ly' || h.endsWith('.nbox.ly')) {
        if (window.location.protocol === 'https:') {
          u.protocol = 'https:';
          if (u.port === '80') u.port = '';
        } else {
          u.protocol = 'http:';
          if (u.port === '443') u.port = '';
        }
        clean = u.toString().replace(/\/+$/, '');
      }
    } catch {}
    return clean;
  }

  upgradeMediaUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed) return '';
    if (window.location.protocol !== 'https:') return trimmed;
    try {
      const u = new URL(trimmed);
      const h = u.hostname.toLowerCase();
      if (u.protocol === 'http:' && (h === 'iptv.nbox.ly' || h.endsWith('.nbox.ly'))) {
        u.protocol = 'https:';
        if (u.port === '80') u.port = '';
        return u.toString();
      }
    } catch {}
    return trimmed;
  }

  isNboxOrigin(url) {
    if (!url) return false;
    try {
      const h = new URL(url).hostname.toLowerCase();
      return h === 'iptv.nbox.ly' || h.endsWith('.nbox.ly');
    } catch {
      return false;
    }
  }

  loadAccountPreferences() {
    try {
      const savedFmt = localStorage.getItem(this.getScopedStorageKey('stream_format'));
      this.streamFormat = savedFmt === 'ts' ? 'ts' : 'm3u8';
    } catch {
      this.streamFormat = 'm3u8';
    }
  }

  setCredentials(serverUrl, username, password, customProxy = '', remember = true) {
    this.mode = 'xtream';
    this.rawInputServerUrl = (serverUrl || '').trim();
    this.serverUrl = this.normalizeServerUrl(serverUrl);
    this.username = (username || '').trim();
    this.password = (password || '').trim();
    this.m3uUrl = '';
    this.proxyBase = (customProxy || '').trim();
    this.rememberSession = !!remember;
    this.useProxyForApi = false;
    this.loadAccountPreferences();
  }

  setM3uUrl(m3uUrl, customProxy = '', remember = true) {
    this.mode = 'm3u';
    this.rawInputServerUrl = (m3uUrl || '').trim();
    this.m3uUrl = this.normalizeServerUrl(m3uUrl);
    this.serverUrl = '';
    this.username = '';
    this.password = '';
    this.proxyBase = (customProxy || '').trim();
    this.rememberSession = !!remember;
    this.useProxyForApi = false;
    this.loadAccountPreferences();
  }

  toggleStreamFormat() {
    this.streamFormat = this.streamFormat === 'ts' ? 'm3u8' : 'ts';
    try {
      localStorage.setItem(this.getScopedStorageKey('stream_format'), this.streamFormat);
    } catch {}
    return this.streamFormat;
  }

  buildProxiedUrl(targetUrl) {
    if (this.proxyBase) {
      const sep = this.proxyBase.includes('?') ? '&' : '?';
      return `${this.proxyBase}${sep}url=${encodeURIComponent(targetUrl)}`;
    }
    return `/.netlify/functions/xtream-proxy?url=${encodeURIComponent(targetUrl)}`;
  }

  async smartFetch(url, expectJson = true) {
    const tryFetch = async (fetchUrl) => {
      const res = await fetch(fetchUrl, {
        method: 'GET',
        headers: { Accept: expectJson ? 'application/json' : 'text/plain, */*' },
        cache: 'no-store'
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return expectJson ? await res.json() : await res.text();
    };

    if (this.useProxyForApi) {
      return await tryFetch(this.buildProxiedUrl(url));
    }

    try {
      return await tryFetch(url);
    } catch {
      if (window.location.protocol === 'https:' && url.startsWith('http://')) {
        try {
          const httpsUrl = url.replace(/^http:\/\//i, 'https://');
          const data = await tryFetch(httpsUrl);
          if (this.serverUrl.startsWith('http://')) {
            this.serverUrl = this.serverUrl.replace(/^http:\/\//i, 'https://');
          }
          return data;
        } catch {}
      }

      const data = await tryFetch(this.buildProxiedUrl(url));
      this.useProxyForApi = true;
      return data;
    }
  }

  async authenticate() {
    if (!this.serverUrl || !this.username || !this.password) {
      throw new Error('بيانات الدخول غير مكتملة.');
    }

    const endpoint = `${this.serverUrl}/player_api.php?username=${encodeURIComponent(this.username)}&password=${encodeURIComponent(this.password)}`;
    const data = await this.smartFetch(endpoint, true);

    if (!data.user_info || String(data.user_info.auth) !== '1') {
      const msg = (data.user_info && data.user_info.message) || 'بيانات الدخول غير صحيحة';
      throw new Error(msg);
    }

    this.userInfo = data.user_info;
    this.serverInfo = data.server_info;
    this.isLoggedIn = true;
    this.loadAccountPreferences();
    this.saveSession();

    return data;
  }

  async loadM3uPlaylist() {
    if (!this.m3uUrl) throw new Error('يرجى إدخال رابط M3U / M3U8 صحيح.');
    const raw = await this.smartFetch(this.m3uUrl, false);
    if (!raw || !raw.includes('#EXTM3U')) {
      throw new Error('الملف لا يحتوي على قائمة M3U صالحة.');
    }

    const lines = raw.split(/\r?\n/);
    const channels = [];
    const catMap = new Map();
    let current = null;
    let idx = 1;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      if (line.startsWith('#EXTINF:')) {
        const logoMatch = line.match(/tvg-logo="([^"]*)"/i);
        const groupMatch = line.match(/group-title="([^"]*)"/i);
        const namePart = line.split(',').slice(1).join(',').trim() || `قناة ${idx}`;
        const groupName = (groupMatch && groupMatch[1]) || 'عام';
        if (!catMap.has(groupName)) {
          catMap.set(groupName, { category_id: `m3u_${catMap.size + 1}`, category_name: groupName });
        }
        current = {
          stream_id: `m3u_ch_${idx++}`,
          name: namePart,
          stream_icon: (logoMatch && logoMatch[1]) || '',
          category_id: catMap.get(groupName).category_id,
          category_name: groupName
        };
      } else if (!line.startsWith('#') && current) {
        current.direct_url = line;
        channels.push(current);
        current = null;
      }
    }

    this.isLoggedIn = true;
    this.loadAccountPreferences();
    this.saveSession();

    return {
      categories: Array.from(catMap.values()),
      channels
    };
  }

  async fetchAction(action, params = {}) {
    let url = `${this.serverUrl}/player_api.php?username=${encodeURIComponent(this.username)}&password=${encodeURIComponent(this.password)}&action=${encodeURIComponent(action)}`;
    for (const [key, val] of Object.entries(params)) {
      url += `&${encodeURIComponent(key)}=${encodeURIComponent(val)}`;
    }
    return await this.smartFetch(url, true);
  }

  async getLiveCategories() { return await this.fetchAction('get_live_categories'); }
  async getLiveStreams(categoryId = null) {
    return await this.fetchAction('get_live_streams', categoryId && categoryId !== 'all' ? { category_id: categoryId } : {});
  }
  async getVodCategories() { return await this.fetchAction('get_vod_categories'); }
  async getVodStreams(categoryId = null) {
    return await this.fetchAction('get_vod_streams', categoryId && categoryId !== 'all' ? { category_id: categoryId } : {});
  }
  async getVodInfo(vodId) { return await this.fetchAction('get_vod_info', { vod_id: vodId }); }
  async getSeriesCategories() { return await this.fetchAction('get_series_categories'); }
  async getSeries(categoryId = null) {
    return await this.fetchAction('get_series', categoryId && categoryId !== 'all' ? { category_id: categoryId } : {});
  }
  async getSeriesInfo(seriesId) { return await this.fetchAction('get_series_info', { series_id: seriesId }); }

  getLiveStreamUrl(channelOrId) {
    if (typeof channelOrId === 'object' && channelOrId && channelOrId.direct_url) {
      return this.upgradeMediaUrl(channelOrId.direct_url);
    }
    const id = typeof channelOrId === 'object' ? channelOrId.stream_id : channelOrId;
    const ext = this.streamFormat === 'm3u8' ? 'm3u8' : 'ts';
    return `${this.serverUrl}/live/${this.username}/${this.password}/${id}.${ext}`;
  }

  /**
   * Builds a clean, ordered client-side playback plan for Live TV:
   * 1) Direct open/HTTPS sources play 100% directly from client (0 VPS bandwidth).
   * 2) Standard HTTPS Xtream endpoints (Hls.js / mpegts.js / Native HLS if Safari/TV).
   * 3) Selective HTTPS+CORS Web Relay (?web_relay=1) on iptv.nbox.ly for upstream HTTP-only IPTV sources
   *    (bypasses browser Mixed-Content HTTPS->HTTP redirect & missing upstream CORS without touching native apps).
   */
  getLiveStreamCandidates(channel) {
    const plan = [];
    const seen = new Set();
    const isPageHttps = window.location.protocol === 'https:';
    const isSmartTV = /Web0S|webOS|NetCast|LG Browser|Tizen|SMART-TV|SamsungBrowser.*TV/i.test(navigator.userAgent || '');
    const vTest = (() => {
      try {
        const v = document.createElement('video');
        return Boolean(v.canPlayType('application/vnd.apple.mpegurl') || v.canPlayType('application/x-mpegURL'));
      } catch {
        return false;
      }
    })();
    const supportsNativeHls = vTest;

    const addStep = (url, engine, label, isRelay = false) => {
      if (!url) return;
      const key = `${engine}|${url}`;
      if (seen.has(key)) return;
      seen.add(key);
      plan.push({ url, engine, label, isRelay });
    };

    // 1. Direct Source (Open HTTPS channels like Wowza/YouTube/CDN play straight on client with 0 VPS load)
    if (channel && channel.direct_source && /^https?:\/\//i.test(channel.direct_source)) {
      const ds = this.upgradeMediaUrl(channel.direct_source);
      const isTs = /\.ts(\?|$)/i.test(ds);
      const isDsHttp = /^http:\/\//i.test(ds);
      if (!isPageHttps || !isDsHttp) {
        addStep(ds, isTs ? 'mpegts' : 'hls', 'مصدر مفتوح مباشر (Client Direct)');
        if (!isTs && (supportsNativeHls || !isPageHttps)) {
          addStep(ds, 'native', 'مشغل الشاشة الأصلي (Direct HLS)');
        }
      }
    }

    // 2. Direct M3U URL
    if (channel && channel.direct_url && /^https?:\/\//i.test(channel.direct_url)) {
      const du = this.upgradeMediaUrl(channel.direct_url);
      const isTs = /\.ts(\?|$)/i.test(du);
      addStep(du, isTs ? 'mpegts' : 'hls', 'رابط M3U مباشر');
      if (!isTs && (supportsNativeHls || !isPageHttps)) {
        addStep(du, 'native', 'مشغل الشاشة الأصلي (M3U)');
      }
    }

    // 3. Xtream API Server Endpoints
    if (channel && channel.stream_id != null && this.serverUrl) {
      const id = channel.stream_id;
      const u = encodeURIComponent(this.username);
      const p = encodeURIComponent(this.password);

      const liveM3u8 = `${this.serverUrl}/live/${u}/${p}/${id}.m3u8`;
      const liveTs = `${this.serverUrl}/live/${u}/${p}/${id}.ts`;
      const rootM3u8 = `${this.serverUrl}/${u}/${p}/${id}.m3u8`;
      const rootTs = `${this.serverUrl}/${u}/${p}/${id}.ts`;

      // On HTTP browsers, <video src> plays HTTP streams natively without CORS!
      if (!isPageHttps) {
        if (isSmartTV && supportsNativeHls) {
          addStep(liveM3u8, 'native', 'مشغل التلفاز الأصلي (Smart TV HLS)');
        }
        if (this.streamFormat === 'ts') {
          addStep(liveTs, 'mpegts', 'MPEG-TS مباشر (mpegts.js)');
          addStep(liveM3u8, 'hls', 'HLS مباشر (Hls.js)');
        } else {
          addStep(liveM3u8, 'hls', 'HLS مباشر (Hls.js)');
          addStep(liveTs, 'mpegts', 'MPEG-TS مباشر (mpegts.js)');
        }
        addStep(liveM3u8, 'native', 'المشغل الأصلي للشاشة (Native HLS)');
        addStep(liveTs, 'native', 'المشغل الأصلي للشاشة (Native TS)');
        addStep(rootM3u8, 'hls', 'HLS مسار مختصر');
        addStep(rootTs, 'mpegts', 'MPEG-TS مسار مختصر');
      } else {
        // Direct / Redirect endpoints first (0 VPS relay when upstream supports HTTPS+CORS)
        if (this.streamFormat === 'ts') {
          addStep(liveTs, 'mpegts', 'MPEG-TS مباشر (mpegts.js)');
          addStep(liveM3u8, 'hls', 'HLS مباشر (Hls.js)');
        } else {
          addStep(liveM3u8, 'hls', 'HLS مباشر (Hls.js)');
          addStep(liveTs, 'mpegts', 'MPEG-TS مباشر (mpegts.js)');
        }

        if (supportsNativeHls) {
          addStep(liveM3u8, 'native', 'HLS الأصلي للشاشة (Native)');
        }

        // Selective HTTPS+CORS Web Relay on origin server ONLY if direct playback was blocked by Mixed Content / CORS
        if (this.serverUrl.startsWith('https://')) {
          addStep(`${liveM3u8}?web_relay=1`, 'hls', 'جسر HTTPS الآمن للمتصفح (HLS Relay)', true);
          addStep(`${liveTs}?web_relay=1`, 'mpegts', 'جسر HTTPS الآمن للمتصفح (TS Relay)', true);
        }
      }
    }

    return plan;
  }

  getMovieStreamCandidates(movie) {
    const candidates = [];
    const pushUnique = (u) => {
      const upgraded = this.upgradeMediaUrl(u);
      if (!upgraded) return;
      if (!candidates.includes(upgraded)) candidates.push(upgraded);
    };

    if (movie && movie.direct_source && /^https?:\/\//i.test(movie.direct_source)) {
      pushUnique(movie.direct_source);
      if (!candidates.includes(movie.direct_source)) candidates.push(movie.direct_source);
    }
    const ext = (movie && movie.container_extension) || 'mp4';
    if (movie && movie.stream_id != null && this.serverUrl) {
      const u = encodeURIComponent(this.username);
      const p = encodeURIComponent(this.password);
      pushUnique(`${this.serverUrl}/movie/${u}/${p}/${movie.stream_id}.${ext}`);
      if (ext.toLowerCase() !== 'm3u8') {
        pushUnique(`${this.serverUrl}/movie/${u}/${p}/${movie.stream_id}.m3u8`);
      }
      if (ext.toLowerCase() !== 'mp4') {
        pushUnique(`${this.serverUrl}/movie/${u}/${p}/${movie.stream_id}.mp4`);
      }
    }
    return candidates;
  }

  getEpisodeStreamCandidates(episode) {
    const candidates = [];
    const pushUnique = (u) => {
      const upgraded = this.upgradeMediaUrl(u);
      if (!upgraded) return;
      if (!candidates.includes(upgraded)) candidates.push(upgraded);
    };

    if (episode && episode.direct_source && /^https?:\/\//i.test(episode.direct_source)) {
      pushUnique(episode.direct_source);
      if (!candidates.includes(episode.direct_source)) candidates.push(episode.direct_source);
    }
    const ext = (episode && episode.container_extension) || 'mp4';
    if (episode && episode.id != null && this.serverUrl) {
      const u = encodeURIComponent(this.username);
      const p = encodeURIComponent(this.password);
      pushUnique(`${this.serverUrl}/series/${u}/${p}/${episode.id}.${ext}`);
      if (ext.toLowerCase() !== 'm3u8') {
        pushUnique(`${this.serverUrl}/series/${u}/${p}/${episode.id}.m3u8`);
      }
      if (ext.toLowerCase() !== 'mp4') {
        pushUnique(`${this.serverUrl}/series/${u}/${p}/${episode.id}.mp4`);
      }
    }
    return candidates;
  }

  getMovieStreamUrl(streamId, containerExt = 'mp4') {
    return `${this.serverUrl}/movie/${this.username}/${this.password}/${streamId}.${containerExt || 'mp4'}`;
  }

  getEpisodeStreamUrl(streamId, containerExt = 'mp4') {
    return `${this.serverUrl}/series/${this.username}/${this.password}/${streamId}.${containerExt || 'mp4'}`;
  }

  getWatchHistory() {
    try {
      const raw = localStorage.getItem(this.getScopedStorageKey('watch_history'));
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  getResumePosition(mediaKey) {
    const item = this.getWatchHistory().find((h) => h.key === mediaKey);
    return item && item.position > 10 ? item.position : 0;
  }

  saveWatchProgress(entry) {
    if (!this.isLoggedIn || !entry || !entry.key) return;
    try {
      const list = this.getWatchHistory().filter((h) => h.key !== entry.key);
      const pct = entry.duration > 0 ? entry.position / entry.duration : 0;
      if (pct < 0.94 && entry.position >= 10) {
        list.unshift({ ...entry, updatedAt: Date.now() });
      }
      localStorage.setItem(this.getScopedStorageKey('watch_history'), JSON.stringify(list.slice(0, 12)));
    } catch {}
  }

  formatExpiryDate(timestamp) {
    if (!timestamp) return 'غير محدد';
    const num = parseInt(timestamp, 10);
    if (isNaN(num) || num <= 0) return 'غير محدود';
    return new Date(num * 1000).toLocaleDateString('ar-LY', { year: 'numeric', month: 'short', day: 'numeric' });
  }
}

window.XtreamClient = new XtreamAPI();
