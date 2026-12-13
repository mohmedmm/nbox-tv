/**
 * ExoClick Smart Conditional Ad Engine for NBox IPTV Pro (v2.1)
 * - VIP Mode: Strict hostname verification (iptv.nbox.ly or *.nbox.ly) -> 100% Ad-Free.
 * - External Server Mode: Renders visible, policy-compliant ExoClick zones
 *   (Banner 6102618 & Native Recommendations 6102616) using safe DOM APIs (Zero XSS).
 */
window.AdEngine = {
  isVIP: true,
  initialized: false,
  nativeZoneId: '6102616',
  bannerZoneId: '6102618',
  cachedNativeAds: [],
  adIndex: 0,

  isVipHost(serverUrl) {
    if (!serverUrl) return false;
    try {
      let normalized = serverUrl.trim();
      if (!/^https?:\/\//i.test(normalized)) normalized = 'http://' + normalized;
      const host = new URL(normalized).hostname.toLowerCase();
      return host === 'nbox.ly' || host === 'iptv.nbox.ly' || host.endsWith('.nbox.ly');
    } catch {
      return false;
    }
  },

  checkVIP() {
    const activeUrl = window.XtreamClient ? XtreamClient.getActiveServerUrl() : '';

    // Keep clean before login or after logout
    if (!activeUrl) {
      this.isVIP = true;
      return true;
    }

    this.isVIP = this.isVipHost(activeUrl);
    console.log(`[AdEngine] Host Check: VIP=${this.isVIP}`);
    return this.isVIP;
  },

  init() {
    this.checkVIP();

    if (this.isVIP) {
      this.hideAllAds();
      return;
    }

    this.initialized = true;
    this.ensureScriptLoaded();
    this.prefetchNativeAds();
    this.renderDashboardAd();
    this.renderLiveTvAd();
  },

  ensureScriptLoaded() {
    if (!document.getElementById('exoclick-provider-script')) {
      const script = document.createElement('script');
      script.id = 'exoclick-provider-script';
      script.async = true;
      script.type = 'application/javascript';
      script.src = 'https://a.magsrv.com/ad-provider.js';
      document.head.appendChild(script);
    }
  },

  hideAllAds() {
    this.isVIP = true;
    ['dash-ad-container', 'livetv-ad-container', 'channel-list-ad-container'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.style.display = 'none';
        if (id !== 'dash-ad-container') el.innerHTML = '';
      }
    });
    const dashBody = document.getElementById('dash-ad-body');
    if (dashBody) dashBody.innerHTML = '';
    document.querySelectorAll('.ad-poster-card').forEach((el) => el.remove());
  },

  async prefetchNativeAds() {
    if (this.checkVIP()) return;
    try {
      const res = await fetch(`https://syndication.exoclick.com/splash.php?idzone=${this.nativeZoneId}`);
      if (!res.ok) return;
      const json = await res.json();
      if (json && Array.isArray(json.data) && json.data.length > 0) {
        this.cachedNativeAds = json.data;
        this.renderDashboardAd();
        this.renderLiveTvAd();
      }
    } catch {
      // Standard browsers may block direct JSON fetch via CORS; visible <ins> slots serve ads reliably.
    }
  },

  serveAds() {
    if (this.checkVIP()) return;
    try {
      window.AdProvider = window.AdProvider || [];
      window.AdProvider.push({ serve: {} });
    } catch (e) {
      console.warn('[AdEngine] serve error:', e);
    }
  },

  createExoIns(className, zoneId, keywords) {
    const ins = document.createElement('ins');
    ins.className = className;
    ins.setAttribute('data-zoneid', zoneId);
    ins.setAttribute('data-keywords', keywords);
    ins.setAttribute('data-sub', '123450000');
    ins.setAttribute('data-block-ad-types', '0');
    return ins;
  },

  openAdSafely(url) {
    if (!url || !/^https?:\/\//i.test(url)) return;
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  },

  renderDashboardAd() {
    if (this.checkVIP()) {
      this.hideAllAds();
      return;
    }

    const container = document.getElementById('dash-ad-container');
    const body = document.getElementById('dash-ad-body');
    if (!container || !body) return;

    container.style.display = 'flex';
    body.innerHTML = '';

    if (this.cachedNativeAds.length > 0) {
      const item = this.cachedNativeAds[0];
      const card = document.createElement('div');
      card.className = 'nav-item dash-ad-native-card';
      card.setAttribute('tabindex', '0');
      card.addEventListener('click', () => this.openAdSafely(item.url));

      if (item.optimum_image || item.image) {
        const img = document.createElement('img');
        img.className = 'dash-ad-native-img';
        img.src = item.optimum_image || item.image;
        img.alt = 'Sponsored';
        card.appendChild(img);
      }

      const info = document.createElement('div');
      info.className = 'dash-ad-native-info';
      const title = document.createElement('div');
      title.className = 'dash-ad-native-title';
      title.textContent = item.title || 'عرض حصري ومميز';
      const sub = document.createElement('div');
      sub.className = 'dash-ad-native-sub';
      sub.textContent = item.description || 'انقر للمشاهدة والتفاصيل';
      info.appendChild(title);
      info.appendChild(sub);

      const btn = document.createElement('button');
      btn.className = 'dash-ad-native-btn';
      btn.type = 'button';
      btn.textContent = 'مشاهدة العرض 👈';

      card.appendChild(info);
      card.appendChild(btn);
      body.appendChild(card);
    }

    const insWrap = document.createElement('div');
    insWrap.className = 'dash-ad-ins-wrapper';
    insWrap.style.cssText = 'margin-top: 8px; width: 100%; min-height: 60px; display: flex; justify-content: center; align-items: center;';
    insWrap.appendChild(this.createExoIns('eas6a97888e10', this.bannerZoneId, 'iptv,live,tv,sports,movies'));
    body.appendChild(insWrap);

    this.serveAds();
  },

  renderLiveTvAd() {
    const container = document.getElementById('livetv-ad-container');
    if (!container) return;

    if (this.checkVIP()) {
      container.style.display = 'none';
      container.innerHTML = '';
      return;
    }

    container.style.display = 'flex';
    container.innerHTML = '';

    const insWrap = document.createElement('div');
    insWrap.className = 'livetv-ad-ins';
    insWrap.style.cssText = 'width: 100%; min-height: 55px; display: flex; justify-content: center; align-items: center;';
    insWrap.appendChild(this.createExoIns('eas6a97888e10', this.bannerZoneId, 'iptv,live,tv,sports'));
    container.appendChild(insWrap);

    this.serveAds();
  },

  createNativeAdCard() {
    if (this.checkVIP()) return null;

    const card = document.createElement('div');
    card.className = 'nav-item poster-card ad-poster-card';
    card.setAttribute('tabindex', '0');

    const badge = document.createElement('div');
    badge.className = 'ad-badge-tag';
    badge.textContent = 'إعلان مميز';
    card.appendChild(badge);

    if (this.cachedNativeAds.length > 0) {
      const item = this.cachedNativeAds[this.adIndex % this.cachedNativeAds.length];
      this.adIndex++;

      const wrap = document.createElement('div');
      wrap.className = 'ad-native-content';
      wrap.style.cssText = 'width:100%; height:100%; display:flex; flex-direction:column;';

      const img = document.createElement('img');
      img.className = 'poster-img';
      img.src = item.optimum_image || item.image || 'icon.png';
      img.alt = 'Sponsored';
      img.style.cssText = 'height: 190px; object-fit: cover;';

      const meta = document.createElement('div');
      meta.className = 'poster-meta';

      const title = document.createElement('div');
      title.className = 'poster-title';
      title.textContent = item.title || 'عرض خاص ومميز';

      const sub = document.createElement('div');
      sub.className = 'poster-sub';
      sub.textContent = '★ اضغط للمشاهدة';

      meta.appendChild(title);
      meta.appendChild(sub);
      wrap.appendChild(img);
      wrap.appendChild(meta);
      card.appendChild(wrap);
      card.addEventListener('click', () => this.openAdSafely(item.url));
    } else {
      const wrap = document.createElement('div');
      wrap.className = 'ad-native-content';
      wrap.style.cssText = 'width:100%; padding:14px; display:flex; flex-direction:column; align-items:center; justify-content:center; flex:1;';
      wrap.appendChild(this.createExoIns('eas6a97888e20', this.nativeZoneId, 'iptv,movies,cinema,stream'));
      card.appendChild(wrap);
    }

    return card;
  }
};
