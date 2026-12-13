class IPTVApp {
  constructor() {
    this.currentScreen = 'dashboard';
    this.loginTab = 'xtream';
    this.syncToken = 0;

    this.categories = [];
    this.allChannels = [];
    this.favorites = [];
    this.activeCategoryId = 'all';
    this.activeFilteredChannels = [];
    this.renderedChannelsCount = 0;
    this.CHANNELS_CHUNK_SIZE = 32;

    this.vodCategories = [];
    this.allMovies = [];
    this.activeVodCatId = 'all';
    this.activeFilteredMovies = [];
    this.renderedMoviesCount = 0;
    this.MOVIES_CHUNK_SIZE = 24;

    this.seriesCategories = [];
    this.allSeries = [];
    this.activeSeriesCatId = 'all';
    this.activeFilteredSeries = [];
    this.renderedSeriesCount = 0;
    this.SERIES_CHUNK_SIZE = 24;

    this.currentSeriesDetails = null;
  }

  init() {
    this.updateClock();
    setInterval(() => this.updateClock(), 1000);

    if (window.PWAManager) PWAManager.init();
    PlayerApp.init();
    if (window.AdEngine) AdEngine.init();

    this.bindScrollLoader('channels-grid', () => this.appendChannelsChunk(document.getElementById('channels-grid'), this.activeFilteredChannels));
    this.bindScrollLoader('movies-grid', () => this.appendMoviesChunk(document.getElementById('movies-grid'), this.activeFilteredMovies));
    this.bindScrollLoader('series-grid', () => this.appendSeriesChunk(document.getElementById('series-grid'), this.activeFilteredSeries));

    SpatialNav.colorKeyHandlers.yellow = () => this.toggleFocusedFavorite();
    SpatialNav.colorKeyHandlers.red = () => this.focusSearch();
    SpatialNav.colorKeyHandlers.blue = () => this.refreshData();

    // Smooth native-app splash dismiss
    setTimeout(() => {
      const splash = document.getElementById('app-splash');
      if (splash) {
        splash.classList.add('fade-out');
        setTimeout(() => { splash.style.display = 'none'; }, 350);
      }
    }, 550);

    const defaultServer = window.location.protocol === 'http:' ? 'http://iptv.nbox.ly' : 'https://iptv.nbox.ly';
    const serverInpInit = document.getElementById('input-server');
    if (serverInpInit) {
      serverInpInit.value = defaultServer;
      serverInpInit.placeholder = defaultServer;
    }

    if (!localStorage.getItem('nbox_disclaimer_accepted')) {
      this.openModal('modal-disclaimer');
      return;
    }

    this.restoreSession();

    if (window.DiagnosticsEngine) DiagnosticsEngine.renderEnvironmentAndAccount();
    if (window.location.search.includes('qa=1')) {
      setTimeout(() => {
        this.navigateTo('diagnostics');
        if (window.DiagnosticsEngine) DiagnosticsEngine.runFullAudit();
      }, 900);
    }
  }

  bindScrollLoader(gridId, callback) {
    const el = document.getElementById(gridId);
    if (!el) return;
    el.addEventListener('scroll', () => {
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 250) {
        callback();
      }
    }, { passive: true });
  }

  loadAccountScopedData() {
    try {
      const favKey = XtreamClient.getScopedStorageKey('favorites');
      const rawFavs = localStorage.getItem(favKey);
      this.favorites = rawFavs ? JSON.parse(rawFavs) : [];
      if (!Array.isArray(this.favorites)) this.favorites = [];
    } catch {
      this.favorites = [];
    }

    try {
      const countsRaw = localStorage.getItem(XtreamClient.getScopedStorageKey('counts'));
      if (countsRaw) {
        const c = JSON.parse(countsRaw);
        if (typeof c.live === 'number') document.getElementById('dash-live-count').textContent = `${c.live} قناة`;
        if (typeof c.vod === 'number') document.getElementById('dash-vod-count').textContent = `${c.vod} فيلم`;
        if (typeof c.series === 'number') document.getElementById('dash-series-count').textContent = `${c.series} مسلسل`;
      }
    } catch {}

    this.renderContinueWatching();
  }

  saveAccountCounts() {
    try {
      localStorage.setItem(XtreamClient.getScopedStorageKey('counts'), JSON.stringify({
        live: this.allChannels.length,
        vod: this.allMovies.length,
        series: this.allSeries.length
      }));
    } catch {}
  }

  renderContinueWatching() {
    const section = document.getElementById('continue-watching-section');
    const row = document.getElementById('continue-watching-row');
    if (!section || !row) return;

    const history = XtreamClient.isLoggedIn ? XtreamClient.getWatchHistory() : [];
    if (!history.length) {
      section.style.display = 'none';
      row.innerHTML = '';
      return;
    }

    section.style.display = 'flex';
    row.innerHTML = '';

    history.slice(0, 8).forEach((item) => {
      const card = document.createElement('div');
      card.className = 'nav-item cw-card';
      card.setAttribute('tabindex', '0');

      const pct = item.duration > 0 ? Math.min(100, Math.round((item.position / item.duration) * 100)) : 0;
      const posterUrl = XtreamClient.upgradeMediaUrl(item.poster || '');
      const imgHtml = posterUrl
        ? `<img class="cw-poster" loading="lazy" src="${posterUrl}" onerror="this.style.display='none';" alt="">`
        : `<div class="cw-poster cw-poster-fallback">${item.type === 'series' ? '🍿' : '🎬'}</div>`;

      card.innerHTML = `
        ${imgHtml}
        <div class="cw-info">
          <div class="cw-title"></div>
          <div class="cw-sub">⏯️ استكمال من ${PlayerApp.formatSeconds(item.position)} (${pct}%)</div>
          <div class="cw-bar"><div class="cw-bar-fill" style="width:${pct}%"></div></div>
        </div>
      `;
      card.querySelector('.cw-title').textContent = item.title || 'محتوى';
      card.onclick = () => {
        if (item.type === 'movie' && item.media) {
          PlayerApp.playMovie(item.media, item.position);
        } else if (item.type === 'series' && item.media) {
          PlayerApp.playEpisode(item.media, item.seriesTitle || '', [item.media], 0, item.position);
        }
      };
      row.appendChild(card);
    });
  }

  updateAccountUIState() {
    const isLogged = !!XtreamClient.isLoggedIn;
    const logoutHeaderBtn = document.getElementById('btn-header-logout');
    const logoutModalBtn = document.getElementById('btn-modal-logout');
    if (logoutHeaderBtn) logoutHeaderBtn.style.display = isLogged ? 'flex' : 'none';
    if (logoutModalBtn) logoutModalBtn.style.display = isLogged ? 'inline-flex' : 'none';
  }

  clearInMemoryAndUI() {
    this.syncToken++;
    this.categories = [];
    this.allChannels = [];
    this.favorites = [];
    this.activeCategoryId = 'all';
    this.activeFilteredChannels = [];
    this.renderedChannelsCount = 0;

    this.vodCategories = [];
    this.allMovies = [];
    this.activeVodCatId = 'all';
    this.activeFilteredMovies = [];
    this.renderedMoviesCount = 0;

    this.seriesCategories = [];
    this.allSeries = [];
    this.activeSeriesCatId = 'all';
    this.activeFilteredSeries = [];
    this.renderedSeriesCount = 0;
    this.currentSeriesDetails = null;

    ['categories-list', 'channels-grid', 'movies-categories-list', 'movies-grid', 'series-categories-list', 'series-grid', 'drawer-channels-list', 'continue-watching-row'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = '';
    });
    const cwSec = document.getElementById('continue-watching-section');
    if (cwSec) cwSec.style.display = 'none';

    ['search-input', 'search-movies-input', 'search-series-input'].forEach((id) => {
      const inp = document.getElementById(id);
      if (inp) inp.value = '';
    });

    const userEl = document.getElementById('account-username');
    const expEl = document.getElementById('account-expiry');
    if (userEl) userEl.textContent = 'غير مسجل';
    if (expEl) expEl.textContent = 'صالح حتى: --/--/----';

    const lc = document.getElementById('dash-live-count');
    const vc = document.getElementById('dash-vod-count');
    const sc = document.getElementById('dash-series-count');
    if (lc) lc.textContent = 'سجّل الدخول للعرض';
    if (vc) vc.textContent = 'سجّل الدخول للعرض';
    if (sc) sc.textContent = 'سجّل الدخول للعرض';
  }

  restoreSession() {
    const saved = XtreamClient.getSavedSession();
    this.updateAccountUIState();

    if (!saved) {
      this.clearInMemoryAndUI();
      this.openModal('modal-login');
      return;
    }

    const proxyInput = document.getElementById('input-proxy');
    if (proxyInput) proxyInput.value = saved.proxyBase || '';
    const rememberBox = document.getElementById('input-remember');
    if (rememberBox) rememberBox.checked = saved.remember !== false;

    if (saved.mode === 'm3u' && saved.m3uUrl) {
      this.switchLoginTab('m3u');
      document.getElementById('input-m3u').value = saved.m3uUrl;
      XtreamClient.setM3uUrl(saved.m3uUrl, saved.proxyBase || '', saved.remember !== false);
      this.loadAccountScopedData();
      this.doLogin(false);
    } else if (saved.serverUrl && saved.username && saved.password) {
      this.switchLoginTab('xtream');
      const normalizedSavedServer = XtreamClient.normalizeServerUrl(saved.serverUrl);
      document.getElementById('input-server').value = normalizedSavedServer;
      document.getElementById('input-user').value = saved.username;
      document.getElementById('input-pass').value = saved.password;
      XtreamClient.setCredentials(normalizedSavedServer, saved.username, saved.password, saved.proxyBase || '', saved.remember !== false);
      this.loadAccountScopedData();
      this.doLogin(false);
    } else {
      this.openModal('modal-login');
    }
  }

  openLogoutConfirm() {
    this.openModal('modal-logout');
  }

  confirmLogout() {
    if (window.PlayerApp && PlayerApp.isActive) {
      PlayerApp.stopAndClose();
    }
    XtreamClient.logout();
    this.clearInMemoryAndUI();
    if (window.AdEngine) AdEngine.hideAllAds();

    const serverInp = document.getElementById('input-server');
    const userInp = document.getElementById('input-user');
    const passInp = document.getElementById('input-pass');
    const m3uInp = document.getElementById('input-m3u');
    const proxyInp = document.getElementById('input-proxy');
    if (serverInp) serverInp.value = window.location.protocol === 'http:' ? 'http://iptv.nbox.ly' : 'https://iptv.nbox.ly';
    if (userInp) userInp.value = '';
    if (passInp) passInp.value = '';
    if (m3uInp) m3uInp.value = '';
    if (proxyInp) proxyInp.value = '';
    this.showLoginError('');

    this.closeModal('modal-logout');
    this.closeModal('modal-login');
    this.updateAccountUIState();
    this.navigateTo('dashboard');
    PlayerApp.showToast('✅ تم تسجيل الخروج وحذف بيانات الجلسة الحالية بنجاح');
    this.openModal('modal-login');
  }

  switchLoginTab(tab) {
    this.loginTab = tab;
    const tx = document.getElementById('tab-xtream');
    const tm = document.getElementById('tab-m3u');
    if (tx) tx.classList.toggle('active', tab === 'xtream');
    if (tm) tm.classList.toggle('active', tab === 'm3u');
    document.getElementById('login-fields-xtream').style.display = tab === 'xtream' ? 'flex' : 'none';
    document.getElementById('login-fields-m3u').style.display = tab === 'm3u' ? 'flex' : 'none';
  }

  showLoginError(msg) {
    const el = document.getElementById('login-error-box');
    if (!el) return;
    if (!msg) {
      el.style.display = 'none';
      el.textContent = '';
    } else {
      el.textContent = '⚠️ ' + msg;
      el.style.display = 'block';
    }
  }

  updateClock() {
    const clockEl = document.getElementById('header-clock');
    if (!clockEl) return;
    const now = new Date();
    const timeStr = now.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' });
    const dateStr = now.toLocaleDateString('ar-LY', { weekday: 'short', month: 'short', day: 'numeric' });
    clockEl.textContent = `${timeStr} • ${dateStr}`;
  }

  handleBack() {
    if (this.currentScreen !== 'dashboard') {
      this.navigateTo('dashboard');
      return true;
    }
    this.openModal('modal-exit');
    return true;
  }

  exitApplication() {
    if (window.PlayerApp) PlayerApp.stopAndClose();
    if (window.webOS && window.webOS.platformBack) { window.webOS.platformBack(); return; }
    if (window.tizen && window.tizen.application) {
      try { window.tizen.application.getCurrentApplication().exit(); return; } catch {}
    }
    window.close();
    this.closeModal('modal-exit');
    PlayerApp.showToast('يمكنك إغلاق التبويب أو الضغط على زر Home في الريموت.');
  }

  navigateTo(screenId) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
    const target = document.getElementById(`screen-${screenId}`);
    if (target) {
      target.classList.add('active');
      this.currentScreen = screenId;
    }

    if (screenId === 'dashboard') {
      this.renderContinueWatching();
      if (window.AdEngine) AdEngine.renderDashboardAd();
    } else if (screenId === 'livetv' && window.AdEngine) {
      AdEngine.renderLiveTvAd();
    } else if (screenId === 'diagnostics' && window.DiagnosticsEngine) {
      DiagnosticsEngine.renderEnvironmentAndAccount();
    }

    setTimeout(() => {
      const firstItem = target ? target.querySelector('.nav-item') : null;
      if (firstItem) SpatialNav.setFocus(firstItem);
    }, 80);
  }

  openModal(modalId) {
    if (modalId === 'modal-login') this.updateAccountUIState();
    const modal = document.getElementById(modalId);
    if (!modal) return;
    modal.classList.add('active');
    setTimeout(() => {
      const first = modal.querySelector('.btn-danger') || modal.querySelector('.nav-item') || modal.querySelector('input');
      if (first) SpatialNav.setFocus(first);
    }, 80);
  }

  closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.remove('active');
    const activeScreen = document.querySelector('.screen.active');
    const first = activeScreen ? activeScreen.querySelector('.nav-item') : null;
    if (first) SpatialNav.setFocus(first);
  }

  acceptDisclaimer() {
    localStorage.setItem('nbox_disclaimer_accepted', 'true');
    this.closeModal('modal-disclaimer');
    this.restoreSession();
  }

  async doLogin(showErrors = true) {
    this.showLoginError('');
    const proxyInput = document.getElementById('input-proxy');
    const proxyVal = (proxyInput ? proxyInput.value : '').trim();
    const rememberBox = document.getElementById('input-remember');
    const remember = rememberBox ? rememberBox.checked : true;
    const loginBtn = document.getElementById('btn-login-submit');
    const originalText = loginBtn ? loginBtn.textContent : '';
    if (loginBtn) loginBtn.textContent = 'جاري الاتصال والمزامنة...';

    if (window.PlayerApp && PlayerApp.isActive) PlayerApp.stopAndClose();
    const prevKey = XtreamClient.getAccountKey();

    try {
      if (this.loginTab === 'm3u') {
        const m3uUrl = document.getElementById('input-m3u').value.trim();
        if (!m3uUrl) throw new Error('يرجى إدخال رابط قائمة M3U / M3U8.');
        XtreamClient.setM3uUrl(m3uUrl, proxyVal, remember);
        if (XtreamClient.getAccountKey() !== prevKey) this.clearInMemoryAndUI();
        this.loadAccountScopedData();

        const { categories, channels } = await XtreamClient.loadM3uPlaylist();
        this.categories = categories;
        this.allChannels = channels;
        this.allMovies = [];
        this.allSeries = [];
        this.saveAccountCounts();
        this.closeModal('modal-login');

        document.getElementById('account-username').textContent = 'قائمة M3U';
        document.getElementById('account-expiry').textContent = `${channels.length} قناة`;
        document.getElementById('dash-live-count').textContent = `${channels.length} قناة`;
        document.getElementById('dash-vod-count').textContent = '0 فيلم';
        document.getElementById('dash-series-count').textContent = '0 مسلسل';

        this.updateAccountUIState();
        this.renderContinueWatching();
        if (window.AdEngine) AdEngine.init();
        this.renderCategories();
        this.selectCategory('all');
        PlayerApp.showToast(`✅ تم تحميل ${channels.length} قناة بنجاح`);
      } else {
        const server = document.getElementById('input-server').value.trim();
        const user = document.getElementById('input-user').value.trim();
        const pass = document.getElementById('input-pass').value.trim();
        if (!server || !user || !pass) throw new Error('يرجى ملء السيرفر واسم المستخدم وكلمة المرور.');

        XtreamClient.setCredentials(server, user, pass, proxyVal, remember);
        if (XtreamClient.getAccountKey() !== prevKey) this.clearInMemoryAndUI();
        this.loadAccountScopedData();

        await XtreamClient.authenticate();
        this.closeModal('modal-login');

        document.getElementById('account-username').textContent = XtreamClient.username;
        document.getElementById('account-expiry').textContent = `صالح حتى: ${XtreamClient.formatExpiryDate(XtreamClient.userInfo.exp_date)}`;

        this.updateAccountUIState();
        this.renderContinueWatching();
        if (window.AdEngine) AdEngine.init();
        await this.refreshData();
      }
    } catch (err) {
      if (showErrors) {
        this.showLoginError(err.message || 'تعذر الاتصال بالسيرفر — تأكد من البيانات أو رابط HTTPS.');
      } else {
        this.openModal('modal-login');
        this.showLoginError(err.message || 'تعذر تسجيل الدخول التلقائي، يرجى التحقق من بيانات الحساب.');
      }
    } finally {
      if (loginBtn) loginBtn.textContent = originalText;
    }
  }

  async refreshData() {
    if (!XtreamClient.isLoggedIn) {
      this.openModal('modal-login');
      return;
    }
    if (XtreamClient.mode === 'm3u') { this.doLogin(true); return; }

    const currentToken = ++this.syncToken;
    try {
      const liveCats = (await XtreamClient.getLiveCategories()) || [];
      const liveStreams = (await XtreamClient.getLiveStreams()) || [];
      if (currentToken !== this.syncToken) return;

      this.categories = liveCats;
      this.allChannels = liveStreams;
      document.getElementById('dash-live-count').textContent = `${this.allChannels.length} قناة`;
      this.saveAccountCounts();
      this.renderCategories();
      this.selectCategory('all');

      setTimeout(async () => {
        if (currentToken !== this.syncToken) return;
        try {
          const vodCats = (await XtreamClient.getVodCategories()) || [];
          const vodStreams = (await XtreamClient.getVodStreams()) || [];
          if (currentToken !== this.syncToken) return;
          this.vodCategories = vodCats;
          this.allMovies = vodStreams;
          document.getElementById('dash-vod-count').textContent = `${this.allMovies.length} فيلم`;
          this.saveAccountCounts();
          this.renderMoviesCategories();
          this.selectMovieCategory('all');
        } catch {}
      }, 300);

      setTimeout(async () => {
        if (currentToken !== this.syncToken) return;
        try {
          const serCats = (await XtreamClient.getSeriesCategories()) || [];
          const serList = (await XtreamClient.getSeries()) || [];
          if (currentToken !== this.syncToken) return;
          this.seriesCategories = serCats;
          this.allSeries = serList;
          document.getElementById('dash-series-count').textContent = `${this.allSeries.length} مسلسل`;
          this.saveAccountCounts();
          this.renderSeriesCategories();
          this.selectSeriesCategory('all');
        } catch {}
      }, 650);
    } catch {
      if (currentToken === this.syncToken) {
        PlayerApp.showToast('تعذر تحديث القوائم، تحقق من اتصال السيرفر.');
      }
    }
  }

  renderCategories() {
    const listEl = document.getElementById('categories-list');
    if (!listEl) return;
    listEl.innerHTML = '';

    const makeItem = (id, label, count) => {
      const item = document.createElement('div');
      item.className = 'nav-item category-item' + (String(this.activeCategoryId) === String(id) ? ' active' : '');
      item.dataset.catId = String(id);
      item.innerHTML = `<span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:210px;"></span><span class="category-badge">${count}</span>`;
      item.firstChild.textContent = label;
      item.onclick = () => this.selectCategory(id);
      return item;
    };

    listEl.appendChild(makeItem('all', '📺 جميع القنوات', this.allChannels.length));
    listEl.appendChild(makeItem('fav', '⭐ المفضلة', this.favorites.length));
    this.categories.forEach((cat) => {
      const count = this.allChannels.filter((c) => String(c.category_id) === String(cat.category_id)).length;
      if (count > 0) listEl.appendChild(makeItem(cat.category_id, cat.category_name, count));
    });
  }

  selectCategory(catId) {
    this.activeCategoryId = catId;
    document.querySelectorAll('#categories-list .category-item').forEach((el) => {
      el.classList.toggle('active', el.dataset.catId === String(catId));
    });

    if (catId === 'all') this.activeFilteredChannels = this.allChannels;
    else if (catId === 'fav') this.activeFilteredChannels = this.allChannels.filter((c) => this.favorites.includes(c.stream_id));
    else this.activeFilteredChannels = this.allChannels.filter((c) => String(c.category_id) === String(catId));

    this.renderChannels(this.activeFilteredChannels);
  }

  renderChannels(channels) {
    const gridEl = document.getElementById('channels-grid');
    if (!gridEl) return;
    gridEl.innerHTML = '';
    gridEl.scrollTop = 0;
    this.renderedChannelsCount = 0;

    if (channels.length === 0) {
      gridEl.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:60px;color:var(--text-dim);font-size:20px;">لا توجد قنوات متاحة في هذه الفئة</div>`;
      return;
    }
    this.appendChannelsChunk(gridEl, channels);
    if (window.AdEngine && !AdEngine.isVIP) AdEngine.renderLiveTvAd();
  }

  appendChannelsChunk(gridEl, channels) {
    const start = this.renderedChannelsCount;
    const end = Math.min(channels.length, start + this.CHANNELS_CHUNK_SIZE);
    if (start >= end) return;

    const frag = document.createDocumentFragment();
    for (let idx = start; idx < end; idx++) {
      const ch = channels[idx];
      const isFav = this.favorites.includes(ch.stream_id);
      const card = document.createElement('div');
      card.className = 'nav-item channel-card';
      card.setAttribute('tabindex', '0');
      card.dataset.streamId = String(ch.stream_id);

      const iconUrl = XtreamClient.upgradeMediaUrl(ch.stream_icon || '');
      const logoHtml = iconUrl
        ? `<img class="channel-logo" loading="lazy" decoding="async" src="${iconUrl}" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" /><div class="channel-logo-placeholder" style="display:none;">📺</div>`
        : `<div class="channel-logo-placeholder">📺</div>`;

      card.innerHTML = `<span class="channel-number">#${idx + 1}</span><span class="channel-fav-btn ${isFav ? 'is-fav' : ''}">★</span>${logoHtml}<div class="channel-name"></div>`;
      card.querySelector('.channel-name').textContent = ch.name;
      card.onclick = () => PlayerApp.playStream(ch, channels);

      if (idx === end - 5 && end < channels.length) {
        card.addEventListener('focus', () => this.appendChannelsChunk(gridEl, channels));
      }
      frag.appendChild(card);
    }
    gridEl.appendChild(frag);
    this.renderedChannelsCount = end;
  }

  filterChannels(query) {
    const q = (query || '').toLowerCase().trim();
    if (!q) { this.selectCategory(this.activeCategoryId); return; }
    this.activeFilteredChannels = this.allChannels.filter((c) => (c.name || '').toLowerCase().includes(q));
    this.renderChannels(this.activeFilteredChannels);
  }

  renderMoviesCategories() {
    const listEl = document.getElementById('movies-categories-list');
    if (!listEl) return;
    listEl.innerHTML = '';

    const makeItem = (id, label, count) => {
      const item = document.createElement('div');
      item.className = 'nav-item category-item' + (String(this.activeVodCatId) === String(id) ? ' active' : '');
      item.dataset.catId = String(id);
      item.innerHTML = `<span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:210px;"></span><span class="category-badge">${count}</span>`;
      item.firstChild.textContent = label;
      item.onclick = () => this.selectMovieCategory(id);
      return item;
    };

    listEl.appendChild(makeItem('all', '🎬 جميع الأفلام', this.allMovies.length));
    this.vodCategories.forEach((cat) => {
      const count = this.allMovies.filter((m) => String(m.category_id) === String(cat.category_id)).length;
      if (count > 0) listEl.appendChild(makeItem(cat.category_id, cat.category_name, count));
    });
  }

  selectMovieCategory(catId) {
    this.activeVodCatId = catId;
    document.querySelectorAll('#movies-categories-list .category-item').forEach((el) => {
      el.classList.toggle('active', el.dataset.catId === String(catId));
    });
    this.activeFilteredMovies = catId === 'all' ? this.allMovies : this.allMovies.filter((m) => String(m.category_id) === String(catId));
    this.renderMovies(this.activeFilteredMovies);
  }

  renderMovies(movies) {
    const gridEl = document.getElementById('movies-grid');
    if (!gridEl) return;
    gridEl.innerHTML = '';
    gridEl.scrollTop = 0;
    this.renderedMoviesCount = 0;

    if (movies.length === 0) {
      gridEl.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:60px;color:var(--text-dim);font-size:20px;">لا توجد أفلام متاحة</div>`;
      return;
    }
    this.appendMoviesChunk(gridEl, movies);
    if (window.AdEngine && !AdEngine.isVIP) AdEngine.serveAds();
  }

  appendMoviesChunk(gridEl, movies) {
    const start = this.renderedMoviesCount;
    const end = Math.min(movies.length, start + this.MOVIES_CHUNK_SIZE);
    if (start >= end) return;

    const frag = document.createDocumentFragment();
    for (let idx = start; idx < end; idx++) {
      const m = movies[idx];
      if ((idx + 1) % 8 === 0 && window.AdEngine && !AdEngine.isVIP) {
        const adCard = AdEngine.createNativeAdCard();
        if (adCard) frag.appendChild(adCard);
      }

      const card = document.createElement('div');
      card.className = 'nav-item poster-card';
      card.setAttribute('tabindex', '0');

      const posterUrl = XtreamClient.upgradeMediaUrl(m.stream_icon || '');
      const imgHtml = posterUrl
        ? `<img class="poster-img" loading="lazy" decoding="async" src="${posterUrl}" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" /><div class="poster-placeholder" style="display:none;">🎬</div>`
        : `<div class="poster-placeholder">🎬</div>`;

      card.innerHTML = `<span class="poster-rating">★ ${m.rating_5based || m.rating || '8.0'}</span>${imgHtml}<div class="poster-meta"><div class="poster-title"></div><div class="poster-sub">${(m.container_extension || 'HD').toUpperCase()}</div></div>`;
      card.querySelector('.poster-title').textContent = m.name;
      card.onclick = () => this.openMovieDetails(m);

      if (idx === end - 4 && end < movies.length) {
        card.addEventListener('focus', () => this.appendMoviesChunk(gridEl, movies));
      }
      frag.appendChild(card);
    }
    gridEl.appendChild(frag);
    this.renderedMoviesCount = end;
  }

  async openMovieDetails(movie) {
    const enrichedMovie = { ...movie };
    const posterUrl = XtreamClient.upgradeMediaUrl(movie.stream_icon || '') || 'icon.png';

    document.getElementById('modal-movie-title').textContent = movie.name;
    document.getElementById('modal-movie-poster').src = posterUrl;
    document.getElementById('modal-movie-rating').textContent = `★ ${movie.rating_5based || movie.rating || '8.2'}`;
    document.getElementById('modal-movie-year').textContent = movie.year || '';
    document.getElementById('modal-movie-duration').textContent = movie.duration || 'FHD';
    document.getElementById('modal-movie-genre').textContent = movie.genre || '';
    document.getElementById('modal-movie-plot').textContent = movie.plot || 'جاري تحميل تفاصيل الفيلم...';

    const resumeSec = XtreamClient.getResumePosition(`movie_${movie.stream_id}`);
    const playBtn = document.getElementById('btn-play-movie');
    if (playBtn) {
      playBtn.innerHTML = resumeSec > 10
        ? `<span>⏯️</span> استكمال المشاهدة (${PlayerApp.formatSeconds(resumeSec)})`
        : `<span>▶️</span> مشاهدة الفيلم الآن`;
      playBtn.onclick = () => {
        this.closeModal('modal-movie');
        PlayerApp.playMovie(enrichedMovie, resumeSec);
      };
    }

    const restartBtn = document.getElementById('btn-restart-movie');
    if (restartBtn) {
      restartBtn.style.display = resumeSec > 10 ? 'inline-flex' : 'none';
      restartBtn.onclick = () => {
        this.closeModal('modal-movie');
        PlayerApp.playMovie(enrichedMovie, 0);
      };
    }

    this.openModal('modal-movie');

    try {
      const info = await XtreamClient.getVodInfo(movie.stream_id);
      if (info) {
        if (info.movie_data) {
          if (info.movie_data.direct_source) enrichedMovie.direct_source = info.movie_data.direct_source;
          if (info.movie_data.container_extension) enrichedMovie.container_extension = info.movie_data.container_extension;
        }
        if (info.info) {
          if (info.info.plot) document.getElementById('modal-movie-plot').textContent = info.info.plot;
          if (info.info.releasedate) document.getElementById('modal-movie-year').textContent = String(info.info.releasedate).slice(0, 4);
          if (info.info.duration) document.getElementById('modal-movie-duration').textContent = info.info.duration;
          if (info.info.genre) document.getElementById('modal-movie-genre').textContent = info.info.genre;
          if (info.info.movie_image) document.getElementById('modal-movie-poster').src = XtreamClient.upgradeMediaUrl(info.info.movie_image);
        } else if (!movie.plot) {
          document.getElementById('modal-movie-plot').textContent = 'استمتع بمشاهدة هذا الفيلم بأعلى دقة متوفرة على شاشتك الذكية.';
        }
      }
    } catch {
      if (!movie.plot) document.getElementById('modal-movie-plot').textContent = 'استمتع بمشاهدة هذا الفيلم بأعلى دقة متوفرة على شاشتك الذكية.';
    }
  }

  filterMovies(query) {
    const q = (query || '').toLowerCase().trim();
    if (!q) { this.selectMovieCategory(this.activeVodCatId); return; }
    this.activeFilteredMovies = this.allMovies.filter((m) => (m.name || '').toLowerCase().includes(q));
    this.renderMovies(this.activeFilteredMovies);
  }

  renderSeriesCategories() {
    const listEl = document.getElementById('series-categories-list');
    if (!listEl) return;
    listEl.innerHTML = '';

    const makeItem = (id, label, count) => {
      const item = document.createElement('div');
      item.className = 'nav-item category-item' + (String(this.activeSeriesCatId) === String(id) ? ' active' : '');
      item.dataset.catId = String(id);
      item.innerHTML = `<span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:210px;"></span><span class="category-badge">${count}</span>`;
      item.firstChild.textContent = label;
      item.onclick = () => this.selectSeriesCategory(id);
      return item;
    };

    listEl.appendChild(makeItem('all', '🍿 جميع المسلسلات', this.allSeries.length));
    this.seriesCategories.forEach((cat) => {
      const count = this.allSeries.filter((s) => String(s.category_id) === String(cat.category_id)).length;
      if (count > 0) listEl.appendChild(makeItem(cat.category_id, cat.category_name, count));
    });
  }

  selectSeriesCategory(catId) {
    this.activeSeriesCatId = catId;
    document.querySelectorAll('#series-categories-list .category-item').forEach((el) => {
      el.classList.toggle('active', el.dataset.catId === String(catId));
    });
    this.activeFilteredSeries = catId === 'all' ? this.allSeries : this.allSeries.filter((s) => String(s.category_id) === String(catId));
    this.renderSeries(this.activeFilteredSeries);
  }

  renderSeries(seriesList) {
    const gridEl = document.getElementById('series-grid');
    if (!gridEl) return;
    gridEl.innerHTML = '';
    gridEl.scrollTop = 0;
    this.renderedSeriesCount = 0;

    if (seriesList.length === 0) {
      gridEl.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:60px;color:var(--text-dim);font-size:20px;">لا توجد مسلسلات متاحة</div>`;
      return;
    }
    this.appendSeriesChunk(gridEl, seriesList);
    if (window.AdEngine && !AdEngine.isVIP) AdEngine.serveAds();
  }

  appendSeriesChunk(gridEl, seriesList) {
    const start = this.renderedSeriesCount;
    const end = Math.min(seriesList.length, start + this.SERIES_CHUNK_SIZE);
    if (start >= end) return;

    const frag = document.createDocumentFragment();
    for (let idx = start; idx < end; idx++) {
      const s = seriesList[idx];
      if ((idx + 1) % 8 === 0 && window.AdEngine && !AdEngine.isVIP) {
        const adCard = AdEngine.createNativeAdCard();
        if (adCard) frag.appendChild(adCard);
      }

      const card = document.createElement('div');
      card.className = 'nav-item poster-card';
      card.setAttribute('tabindex', '0');

      const coverUrl = XtreamClient.upgradeMediaUrl(s.cover || '');
      const imgHtml = coverUrl
        ? `<img class="poster-img" loading="lazy" decoding="async" src="${coverUrl}" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" /><div class="poster-placeholder" style="display:none;">🍿</div>`
        : `<div class="poster-placeholder">🍿</div>`;

      card.innerHTML = `<span class="poster-rating">★ ${s.rating_5based || s.rating || '8.5'}</span>${imgHtml}<div class="poster-meta"><div class="poster-title"></div><div class="poster-sub"></div></div>`;
      card.querySelector('.poster-title').textContent = s.name;
      card.querySelector('.poster-sub').textContent = s.genre || 'مسلسل';
      card.onclick = () => this.openSeriesDetails(s);

      if (idx === end - 4 && end < seriesList.length) {
        card.addEventListener('focus', () => this.appendSeriesChunk(gridEl, seriesList));
      }
      frag.appendChild(card);
    }
    gridEl.appendChild(frag);
    this.renderedSeriesCount = end;
  }

  async openSeriesDetails(series) {
    this.openModal('modal-series');
    document.getElementById('modal-series-title').textContent = `${series.name} - جاري التحميل...`;
    document.getElementById('series-season-tabs').innerHTML = '';
    document.getElementById('series-episodes-list').innerHTML = `<div style="grid-column:1/-1;color:var(--text-muted);padding:16px;">جاري جلب المواسم والحلقات...</div>`;

    try {
      const info = await XtreamClient.getSeriesInfo(series.series_id);
      this.currentSeriesDetails = { series, info };
      document.getElementById('modal-series-title').textContent = series.name;
      this.renderSeasonsTabs((info && info.episodes) || {});
    } catch {
      document.getElementById('modal-series-title').textContent = `${series.name} (تعذر جلب الحلقات)`;
    }
  }

  renderSeasonsTabs(episodesObj) {
    const tabsContainer = document.getElementById('series-season-tabs');
    tabsContainer.innerHTML = '';
    const seasons = Object.keys(episodesObj).sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
    if (seasons.length === 0) {
      document.getElementById('series-episodes-list').innerHTML = `<div style="grid-column:1/-1;color:var(--text-muted);">لا توجد حلقات مضافة بعد.</div>`;
      return;
    }
    seasons.forEach((seasonNum, idx) => {
      const tab = document.createElement('button');
      tab.className = 'nav-item season-tab' + (idx === 0 ? ' active' : '');
      tab.textContent = `الموسم ${seasonNum}`;
      tab.onclick = () => {
        document.querySelectorAll('.season-tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        this.renderEpisodes(episodesObj[seasonNum] || []);
      };
      tabsContainer.appendChild(tab);
    });
    this.renderEpisodes(episodesObj[seasons[0]] || []);
  }

  renderEpisodes(episodes) {
    const listContainer = document.getElementById('series-episodes-list');
    listContainer.innerHTML = '';
    const seriesCover = (this.currentSeriesDetails && this.currentSeriesDetails.series && this.currentSeriesDetails.series.cover) || '';

    episodes.forEach((ep, epIdx) => {
      const enrichedEp = { ...ep, cover: ep.cover || (ep.info && ep.info.movie_image) || seriesCover };
      const resumeSec = XtreamClient.getResumePosition(`ep_${ep.id}`);
      const item = document.createElement('div');
      item.className = 'nav-item episode-item';

      const title = document.createElement('span');
      title.style.fontWeight = '700';
      title.textContent = `الحلقة ${ep.episode_num}: ${ep.title || ''}`;

      const play = document.createElement('span');
      play.style.cssText = 'color: var(--cyan-neon); font-size: 14px; white-space: nowrap;';
      play.textContent = resumeSec > 10 ? `⏯️ ${PlayerApp.formatSeconds(resumeSec)}` : '▶ تشغيل';

      item.appendChild(title);
      item.appendChild(play);
      item.onclick = () => {
        this.closeModal('modal-series');
        PlayerApp.playEpisode(enrichedEp, this.currentSeriesDetails.series.name, episodes, epIdx, resumeSec);
      };
      listContainer.appendChild(item);
    });
  }

  filterSeries(query) {
    const q = (query || '').toLowerCase().trim();
    if (!q) { this.selectSeriesCategory(this.activeSeriesCatId); return; }
    this.activeFilteredSeries = this.allSeries.filter((s) => (s.name || '').toLowerCase().includes(q));
    this.renderSeries(this.activeFilteredSeries);
  }

  toggleFocusedFavorite() {
    const focusedCard = document.querySelector('.channel-card.focused');
    if (!focusedCard || !focusedCard.dataset.streamId) return;
    const rawId = focusedCard.dataset.streamId;
    const channel = this.allChannels.find((c) => String(c.stream_id) === rawId);
    if (!channel) return;

    const id = channel.stream_id;
    if (this.favorites.includes(id)) this.favorites = this.favorites.filter((x) => x !== id);
    else this.favorites.push(id);

    try {
      localStorage.setItem(XtreamClient.getScopedStorageKey('favorites'), JSON.stringify(this.favorites));
    } catch {}
    const star = focusedCard.querySelector('.channel-fav-btn');
    if (star) star.classList.toggle('is-fav', this.favorites.includes(id));
    this.renderCategories();
  }

  focusSearch() {
    const active = document.querySelector('.screen.active input[type="text"]');
    if (active) SpatialNav.setFocus(active);
  }
}

window.App = new IPTVApp();
document.addEventListener('DOMContentLoaded', () => App.init());
