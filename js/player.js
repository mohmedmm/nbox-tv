/**
 * NBox IPTV Pro - Universal Smart TV Multi-Engine Video Player (v4.1)
 * - 100% Client-Side Playback (Zero Netlify Media Relay).
 * - Multi-Engine Direct-First Plan + Selective Origin Web-Relay (?web_relay=1) for HTTP-only IPTV sources.
 * - Single-fire step error guard (prevents double error events from skipping fallback steps).
 * - Full step-by-step attemptTrace passed to DiagnosticsEngine.
 */
class VideoPlayerController {
  constructor() {
    this.videoEl = null;
    this.hls = null;
    this.mpegtsPlayer = null;
    this.activeBlobUrl = null;
    this.probeAbortController = null;
    this.playbackSessionId = 0;
    this.activeStepToken = 0;

    this.currentMedia = null;
    this.mediaType = 'live';
    this.channelList = [];
    this.currentIndex = -1;

    this.livePlan = [];
    this.livePlanIndex = 0;
    this.streamCandidates = [];
    this.candidateIndex = 0;
    this.attemptTrace = [];

    this.episodesList = [];
    this.currentEpisodeIdx = -1;
    this.currentSeriesTitle = '';
    this.pendingResumeTime = 0;
    this.lastSavedProgressAt = 0;
    this.lastAttemptMeta = { url: '', finalUrl: '', detailUrl: '', engine: '', httpStatus: 0, errorMsg: '', isRelay: false, startedAt: 0, ms: 0 };

    this.osdTimer = null;
    this.zapTimer = null;
    this.toastTimer = null;
    this.stallTimer = null;
    this.digitBuffer = '';
    this.digitTimer = null;
    this.hlsNetworkErrors = 0;
    this.hlsMediaErrors = 0;
    this.previousFocused = null;
    this.aspectRatios = ['contain', 'fill', 'cover'];
    this.currentAspectIndex = 0;
    this.isActive = false;

    this.subtitlesList = [];
    this.audioTracksList = [];
    this.qualityLevels = [];
    this.currentSubtitleIndex = -1;
    this.currentAudioIndex = 0;
    this.currentQualityLevel = -1;

    this.bufferProfiles = {
      stable: {
        id: 'stable',
        label: 'مستقر (ليبيا) 🛡️',
        liveSyncDurationCount: 3,
        liveMaxLatencyDurationCount: 6,
        maxBufferLength: 14,
        maxMaxBufferLength: 28,
        maxBufferSize: 12 * 1024 * 1024
      },
      lowLatency: {
        id: 'lowLatency',
        label: 'فائق السرعة ⚡',
        liveSyncDurationCount: 1,
        liveMaxLatencyDurationCount: 3,
        maxBufferLength: 6,
        maxMaxBufferLength: 12,
        maxBufferSize: 6 * 1024 * 1024
      },
      maxBuffer: {
        id: 'maxBuffer',
        label: 'أقصى ثبات 🏰',
        liveSyncDurationCount: 5,
        liveMaxLatencyDurationCount: 10,
        maxBufferLength: 25,
        maxMaxBufferLength: 50,
        maxBufferSize: 20 * 1024 * 1024
      }
    };
    this.currentBufferProfileKey = localStorage.getItem('nbox_buffer_profile') || 'stable';
  }

  init() {
    this.videoEl = document.getElementById('main-video');
    this.playerScreen = document.getElementById('player-screen');
    this.osdOverlay = document.getElementById('player-osd');
    this.loadingSpinner = document.getElementById('player-loading');
    this.loadingTextEl = document.getElementById('player-loading-text');
    this.errorOverlay = document.getElementById('player-error-overlay');
    this.channelDrawer = document.getElementById('player-drawer');
    this.progressBar = document.getElementById('osd-progress-bar');
    this.currentTimeEl = document.getElementById('osd-current-time');
    this.durationTimeEl = document.getElementById('osd-duration-time');

    this.videoEl.addEventListener('loadedmetadata', () => {
      this.applyPendingResume();
    });

    this.videoEl.addEventListener('playing', () => {
      this.hideSpinner();
      this.hideErrorCard();
      clearTimeout(this.stallTimer);
      this.hlsNetworkErrors = 0;
      this.hlsMediaErrors = 0;
      this.updatePlayPauseIcon(true);
      this.detectTracks();
      this.updateQualityBadge();
      this.applyPendingResume();

      if (window.DiagnosticsEngine && this.currentMedia) {
        DiagnosticsEngine.recordEvent({
          mediaName: this.currentMedia.name || this.currentMedia.title || '',
          mediaType: this.mediaType,
          status: 'OK',
          url: this.lastAttemptMeta.url,
          detail: `يعمل بنجاح (${this.lastAttemptMeta.engine}${this.lastAttemptMeta.isRelay ? ' / web_relay' : ''})`,
          diagnosis: null,
          trace: []
        });
      }
    });

    this.videoEl.addEventListener('pause', () => {
      this.updatePlayPauseIcon(false);
      this.persistVodProgress(true);
    });

    this.videoEl.addEventListener('waiting', () => {
      if (this.isActive && (!this.errorOverlay || this.errorOverlay.style.display === 'none')) {
        this.showSpinner('جاري التحميل...');
        clearTimeout(this.stallTimer);
        if (this.mediaType === 'live') {
          const snapToken = this.activeStepToken;
          this.stallTimer = setTimeout(() => {
            if (this.isActive && snapToken === this.activeStepToken && this.videoEl && this.videoEl.readyState < 3) {
              if (this.hls) {
                try { this.hls.startLoad(); } catch {}
              } else {
                this.handlePlaybackError(snapToken);
              }
            }
          }, 12000);
        }
      }
    });

    this.videoEl.addEventListener('timeupdate', () => {
      this.updateProgress();
      this.persistVodProgress(false);
    });

    this.videoEl.addEventListener('ended', () => {
      this.persistVodProgress(true);
      if (this.mediaType === 'series' && this.hasNextEpisode()) {
        this.showToast('⏭️ انتهت الحلقة — جاري الانتقال للحلقة التالية...');
        setTimeout(() => {
          if (this.isActive && this.mediaType === 'series') this.playNextEpisode();
        }, 2000);
      }
    });

    this.videoEl.addEventListener('error', () => {
      if (!this.isActive) return;
      if (!this.videoEl.getAttribute('src') && !this.hls && !this.mpegtsPlayer) return;
      const stepToken = this.activeStepToken;
      const mediaErr = this.videoEl.error;
      const codeMap = { 1: 'MEDIA_ERR_ABORTED', 2: 'MEDIA_ERR_NETWORK', 3: 'MEDIA_ERR_DECODE', 4: 'MEDIA_ERR_SRC_NOT_SUPPORTED' };
      this.lastAttemptMeta.errorMsg = mediaErr ? `${codeMap[mediaErr.code] || 'MEDIA_ERR'} (${mediaErr.message || mediaErr.code})` : 'Video element error';
      this.handlePlaybackError(stepToken);
    });

    const seekTrack = document.querySelector('.seekbar-track');
    if (seekTrack) {
      seekTrack.addEventListener('click', (e) => {
        if (!this.videoEl || isNaN(this.videoEl.duration) || this.mediaType === 'live') return;
        const rect = seekTrack.getBoundingClientRect();
        const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        this.videoEl.currentTime = pct * this.videoEl.duration;
        this.showOSD();
      });
    }

    window.addEventListener('mousemove', () => { if (this.isActive) this.showOSD(); });
    window.addEventListener('touchstart', () => { if (this.isActive) this.showOSD(); }, { passive: true });
  }

  isOsdVisible() { return this.isActive && this.osdOverlay && !this.osdOverlay.classList.contains('hidden'); }
  isDrawerOpen() { return this.isActive && this.channelDrawer && this.channelDrawer.classList.contains('open'); }

  showErrorCard() {
    this.hideSpinner();
    const primaryAttempt = this.attemptTrace[0] || this.lastAttemptMeta;
    const diag = window.DiagnosticsEngine
      ? DiagnosticsEngine.diagnoseFailure({
          url: primaryAttempt.url || this.lastAttemptMeta.url,
          finalUrl: primaryAttempt.finalUrl || this.lastAttemptMeta.finalUrl,
          engine: primaryAttempt.engine || this.lastAttemptMeta.engine,
          httpStatus: primaryAttempt.httpStatus || this.lastAttemptMeta.httpStatus,
          errorMsg: primaryAttempt.errorMsg || this.lastAttemptMeta.errorMsg,
          mediaType: this.mediaType,
          trace: this.attemptTrace
        })
      : {
          code: 'PLAYBACK_ERROR',
          title: 'تعذر تشغيل هذا البث حالياً',
          cause: 'لم يستجب مصدر البث أو تم حجبه من المتصفح.',
          action: 'اضغط إعادة المحاولة أو افتح صفحة كشف الأخطاء.'
        };

    if (window.DiagnosticsEngine && this.currentMedia) {
      DiagnosticsEngine.recordEvent({
        mediaName: this.currentMedia.name || this.currentMedia.title || '',
        mediaType: this.mediaType,
        status: 'FAIL',
        url: primaryAttempt.url || this.lastAttemptMeta.url,
        detail: diag.title,
        diagnosis: diag,
        trace: this.attemptTrace.slice()
      });
    }

    if (!this.errorOverlay) return;
    document.getElementById('player-err-title').textContent = `⚠️ ${diag.title}`;
    document.getElementById('player-err-cause').textContent = diag.cause;
    document.getElementById('player-err-action').textContent = `💡 الحل المقترح: ${diag.action}`;
    this.errorOverlay.style.display = 'flex';
    this.showOSD();

    const diagBtn = document.getElementById('btn-player-open-diag');
    if (diagBtn && window.SpatialNav) SpatialNav.setFocus(diagBtn, false);
  }

  jumpToChannelDigit(digit) {
    if (!this.isActive || this.mediaType !== 'live' || !this.channelList.length) return;
    this.digitBuffer = (this.digitBuffer + String(digit)).slice(0, 4);
    this.showToast(`📺 قناة رقم: ${this.digitBuffer}`);
    clearTimeout(this.digitTimer);
    this.digitTimer = setTimeout(() => {
      const num = parseInt(this.digitBuffer, 10);
      this.digitBuffer = '';
      if (!isNaN(num) && num >= 1 && num <= this.channelList.length) {
        this.currentIndex = num - 1;
        this.scheduleZapping(this.channelList[this.currentIndex]);
      } else {
        this.showToast(`رقم القناة غير موجود (1–${this.channelList.length})`);
      }
    }, 1400);
  }

  hideErrorCard() {
    if (this.errorOverlay) this.errorOverlay.style.display = 'none';
  }

  openDiagnosticsFromError() {
    this.stopAndClose();
    if (window.App) {
      App.navigateTo('diagnostics');
      if (window.DiagnosticsEngine) DiagnosticsEngine.renderEnvironmentAndAccount();
    }
  }

  retryCurrentMedia() {
    if (!this.currentMedia) return;
    this.hideErrorCard();
    if (this.mediaType === 'live') {
      this.playStream(this.currentMedia, this.channelList, true);
    } else if (this.mediaType === 'movie') {
      this.playMovie(this.currentMedia, this.pendingResumeTime);
    } else if (this.mediaType === 'series') {
      this.playEpisode(this.currentMedia, this.currentSeriesTitle, this.episodesList, this.currentEpisodeIdx, this.pendingResumeTime);
    }
  }

  applyPendingResume() {
    if (this.pendingResumeTime > 10 && this.videoEl && this.mediaType !== 'live') {
      const dur = this.videoEl.duration;
      if (!isNaN(dur) && dur > 30 && this.pendingResumeTime < dur - 15) {
        const target = this.pendingResumeTime;
        this.pendingResumeTime = 0;
        try {
          this.videoEl.currentTime = target;
          this.showToast(`⏯️ استكمال المشاهدة من ${this.formatSeconds(target)}`);
        } catch {}
      }
    }
  }

  persistVodProgress(force = false) {
    if (!this.isActive || this.mediaType === 'live' || !this.currentMedia || !this.videoEl) return;
    const now = Date.now();
    if (!force && now - this.lastSavedProgressAt < 5000) return;
    const pos = this.videoEl.currentTime;
    const dur = this.videoEl.duration;
    if (isNaN(pos) || isNaN(dur) || dur < 30 || pos < 10) return;

    this.lastSavedProgressAt = now;
    const key = this.mediaType === 'movie'
      ? `movie_${this.currentMedia.stream_id}`
      : `ep_${this.currentMedia.id}`;

    XtreamClient.saveWatchProgress({
      key,
      type: this.mediaType,
      title: this.currentMedia.name || this.currentMedia.title || '',
      poster: this.currentMedia.stream_icon || this.currentMedia.cover || '',
      position: Math.floor(pos),
      duration: Math.floor(dur),
      media: this.currentMedia,
      seriesTitle: this.currentSeriesTitle || '',
      episodeIndex: this.currentEpisodeIdx
    });
  }

  playStream(channel, channelList = [], immediate = true) {
    if (!this.isActive) this.previousFocused = SpatialNav.currentFocused;
    this.mediaType = 'live';
    this.isActive = true;
    this.currentMedia = channel;
    this.channelList = channelList.length > 0 ? channelList : [channel];
    this.currentIndex = this.channelList.findIndex((c) => String(c.stream_id) === String(channel.stream_id));
    this.episodesList = [];
    this.currentEpisodeIdx = -1;
    this.pendingResumeTime = 0;
    this.attemptTrace = [];

    this.livePlan = XtreamClient.getLiveStreamCandidates(channel);
    this.livePlanIndex = 0;

    this.setupPlayerUI();
    if (immediate) {
      clearTimeout(this.zapTimer);
      this.executeLivePlanStep(0);
    } else {
      this.scheduleZapping(channel);
    }
  }

  executeLivePlanStep(idx) {
    if (!this.isActive || this.mediaType !== 'live') return;
    if (!this.livePlan || idx >= this.livePlan.length) {
      this.showErrorCard();
      return;
    }

    this.livePlanIndex = idx;
    const step = this.livePlan[idx];
    this.destroyHls();
    const sessionId = ++this.playbackSessionId;
    const stepToken = ++this.activeStepToken;
    this.lastAttemptMeta = { url: step.url, finalUrl: '', detailUrl: '', engine: step.engine, httpStatus: 0, errorMsg: '', isRelay: !!step.isRelay, startedAt: Date.now(), ms: 0 };

    this.showSpinner(idx === 0 ? 'جاري تشغيل القناة...' : `محاولة مسار بديل (${step.label})...`);

    setTimeout(() => {
      if (!this.isActive || sessionId !== this.playbackSessionId || stepToken !== this.activeStepToken) return;
      if (step.engine === 'hls') {
        this.playWithHls(step.url, false, null, stepToken);
      } else if (step.engine === 'mpegts') {
        this.playWithMpegts(step.url, step.url.toLowerCase().includes('.flv'), stepToken);
      } else {
        this.fallbackNativeVideo(step.url, stepToken);
      }
    }, 30);
  }

  async playMovie(movie, startTime = 0) {
    if (!this.isActive) this.previousFocused = SpatialNav.currentFocused;
    this.mediaType = 'movie';
    this.isActive = true;
    const enriched = { ...movie };
    this.currentMedia = enriched;
    this.channelList = [enriched];
    this.currentIndex = 0;
    this.episodesList = [];
    this.currentEpisodeIdx = -1;
    this.currentSeriesTitle = '';
    this.pendingResumeTime = startTime || XtreamClient.getResumePosition(`movie_${movie.stream_id}`);
    this.attemptTrace = [];

    this.setupPlayerUI();

    if (!enriched.direct_source && enriched.stream_id != null && XtreamClient.mode === 'xtream') {
      try {
        const info = await Promise.race([
          XtreamClient.getVodInfo(enriched.stream_id),
          new Promise((resolve) => setTimeout(() => resolve(null), 5000))
        ]);
        if (!this.isActive) return;
        if (info && info.movie_data) {
          if (info.movie_data.direct_source) enriched.direct_source = info.movie_data.direct_source;
          if (info.movie_data.container_extension) enriched.container_extension = info.movie_data.container_extension;
        }
      } catch {}
    }

    this.streamCandidates = XtreamClient.getMovieStreamCandidates(enriched);
    this.candidateIndex = 0;

    if (this.streamCandidates.length > 0) {
      this.loadVodSmart(this.streamCandidates[0]);
    } else {
      this.lastAttemptMeta = { url: '', finalUrl: '', engine: 'none', httpStatus: 404, errorMsg: 'لا يوجد رابط لهذا الفيلم', isRelay: false };
      this.showErrorCard();
    }
  }

  playEpisode(episode, seriesTitle, episodesList = [], episodeIndex = -1, startTime = 0) {
    if (!this.isActive) this.previousFocused = SpatialNav.currentFocused;
    this.mediaType = 'series';
    this.isActive = true;
    this.currentSeriesTitle = seriesTitle || '';
    this.episodesList = Array.isArray(episodesList) ? episodesList : [];
    this.currentEpisodeIdx = episodeIndex >= 0
      ? episodeIndex
      : this.episodesList.findIndex((e) => String(e.id) === String(episode.id));

    const seasonLabel = episode.season ? `S${episode.season} ` : '';
    const epLabel = episode.episode_num ? `E${episode.episode_num}` : '';
    const prefix = (seasonLabel || epLabel) ? ` - ${seasonLabel}${epLabel}` : '';
    this.currentMedia = {
      ...episode,
      name: `${seriesTitle || 'مسلسل'}${prefix}${episode.title ? ': ' + episode.title : ''}`
    };
    this.channelList = [this.currentMedia];
    this.currentIndex = 0;
    this.pendingResumeTime = startTime || XtreamClient.getResumePosition(`ep_${episode.id}`);
    this.attemptTrace = [];

    this.streamCandidates = XtreamClient.getEpisodeStreamCandidates(episode);
    this.candidateIndex = 0;

    this.setupPlayerUI();
    if (this.streamCandidates.length > 0) {
      this.loadVodSmart(this.streamCandidates[0]);
    } else {
      this.lastAttemptMeta = { url: '', finalUrl: '', engine: 'none', httpStatus: 404, errorMsg: 'لا يوجد رابط لهذه الحلقة', isRelay: false };
      this.showErrorCard();
    }
  }

  hasNextEpisode() {
    return this.mediaType === 'series' && this.episodesList.length > 0 && this.currentEpisodeIdx >= 0 && this.currentEpisodeIdx + 1 < this.episodesList.length;
  }

  playNextEpisode() {
    if (!this.hasNextEpisode()) {
      this.showToast('هذه آخر حلقة في هذا الموسم.');
      return;
    }
    this.persistVodProgress(true);
    const nextIdx = this.currentEpisodeIdx + 1;
    const nextEp = this.episodesList[nextIdx];
    this.playEpisode(nextEp, this.currentSeriesTitle, this.episodesList, nextIdx, 0);
  }

  setupPlayerUI() {
    this.hideErrorCard();
    this.playerScreen.classList.add('active');
    this.showSpinner(this.mediaType === 'live' ? 'جاري تحميل البث...' : 'جاري استخراج وتجهيز رابط المشاهدة...');
    this.updateOSDInfo();
    this.showOSD();

    const seekbarContainer = document.getElementById('osd-seekbar-container');
    if (seekbarContainer) seekbarContainer.style.display = this.mediaType === 'live' ? 'none' : 'flex';

    const drawerBtn = document.getElementById('osd-btn-drawer');
    if (drawerBtn) drawerBtn.style.display = this.mediaType === 'live' ? 'flex' : 'none';

    const formatBtn = document.getElementById('osd-btn-format');
    if (formatBtn) formatBtn.style.display = this.mediaType === 'live' ? 'flex' : 'none';

    const bufferBtn = document.getElementById('osd-btn-buffer');
    if (bufferBtn) bufferBtn.style.display = this.mediaType === 'live' ? 'flex' : 'none';

    const nextEpBtn = document.getElementById('osd-btn-next-ep');
    if (nextEpBtn) nextEpBtn.style.display = this.hasNextEpisode() ? 'flex' : 'none';

    const qualityBtn = document.getElementById('osd-btn-quality');
    if (qualityBtn) qualityBtn.style.display = 'none';

    const formatText = document.getElementById('osd-format-text');
    if (formatText) formatText.textContent = XtreamClient.streamFormat === 'ts' ? 'MPEG-TS' : 'HLS (M3U8)';

    const bufferText = document.getElementById('osd-buffer-text');
    if (bufferText) {
      const prof = this.bufferProfiles[this.currentBufferProfileKey] || this.bufferProfiles.stable;
      bufferText.textContent = prof.label;
    }

    const playBtn = document.getElementById('osd-btn-playpause');
    if (playBtn) SpatialNav.setFocus(playBtn, false);
  }

  scheduleZapping(channel) {
    clearTimeout(this.zapTimer);
    this.currentMedia = channel;
    this.attemptTrace = [];
    this.livePlan = XtreamClient.getLiveStreamCandidates(channel);
    this.livePlanIndex = 0;
    this.updateOSDInfo();
    this.showOSD();
    this.showSpinner('جاري تحميل القناة...');

    this.zapTimer = setTimeout(() => {
      if (this.isActive && this.currentMedia) {
        this.executeLivePlanStep(0);
      }
    }, 300);
  }

  nextChannel() {
    if (this.mediaType !== 'live' || this.channelList.length <= 1) return;
    this.currentIndex = (this.currentIndex + 1) % this.channelList.length;
    this.scheduleZapping(this.channelList[this.currentIndex]);
  }

  prevChannel() {
    if (this.mediaType !== 'live' || this.channelList.length <= 1) return;
    this.currentIndex = (this.currentIndex - 1 + this.channelList.length) % this.channelList.length;
    this.scheduleZapping(this.channelList[this.currentIndex]);
  }

  toggleStreamFormat() {
    if (this.mediaType !== 'live' || !this.currentMedia) return;
    const newFmt = XtreamClient.toggleStreamFormat();
    const formatBtn = document.getElementById('osd-format-text');
    if (formatBtn) formatBtn.textContent = newFmt === 'ts' ? 'MPEG-TS' : 'HLS (M3U8)';
    this.showToast(`تم تبديل صيغة البث إلى: ${newFmt.toUpperCase()}`);
    this.hideErrorCard();
    this.attemptTrace = [];
    this.livePlan = XtreamClient.getLiveStreamCandidates(this.currentMedia);
    this.executeLivePlanStep(0);
  }

  toggleBufferProfile() {
    const keys = ['stable', 'lowLatency', 'maxBuffer'];
    this.currentBufferProfileKey = keys[(keys.indexOf(this.currentBufferProfileKey) + 1) % keys.length];
    localStorage.setItem('nbox_buffer_profile', this.currentBufferProfileKey);
    const prof = this.bufferProfiles[this.currentBufferProfileKey];
    const bufferBtn = document.getElementById('osd-buffer-text');
    if (bufferBtn) bufferBtn.textContent = prof.label;
    this.showToast(`وضع الثبات: ${prof.label}`);
    if (this.isActive && this.mediaType === 'live' && this.currentMedia) {
      this.executeLivePlanStep(this.livePlanIndex);
    }
  }

  rewriteM3u8Manifest(manifestText, baseUrl) {
    const resolveUri = (uri) => {
      const trimmed = (uri || '').trim();
      if (!trimmed || /^https?:\/\//i.test(trimmed) || /^data:/i.test(trimmed)) {
        return XtreamClient.upgradeMediaUrl(trimmed);
      }
      try {
        return XtreamClient.upgradeMediaUrl(new URL(trimmed, baseUrl).href);
      } catch {
        return trimmed;
      }
    };

    return manifestText.split(/\r?\n/).map((rawLine) => {
      const line = rawLine.trim();
      if (!line) return rawLine;
      if (line.startsWith('#')) {
        return rawLine.replace(/URI="([^"]+)"/g, (_, u) => `URI="${resolveUri(u)}"`);
      }
      return resolveUri(line);
    }).join('\n');
  }

  async loadVodSmart(url) {
    this.destroyHls();
    const sessionId = ++this.playbackSessionId;
    const stepToken = ++this.activeStepToken;
    this.lastAttemptMeta = { url, finalUrl: '', detailUrl: '', engine: 'probe', httpStatus: 0, errorMsg: '', isRelay: false, startedAt: Date.now(), ms: 0 };
    this.showSpinner('جاري استخراج وتجهيز رابط المشاهدة...');

    const lower = (url || '').toLowerCase();
    if (lower.includes('.m3u8')) {
      this.playWithHls(url, true, null, stepToken);
      return;
    }

    const controller = new AbortController();
    this.probeAbortController = controller;
    const probeTimeout = setTimeout(() => controller.abort(), 16000);

    try {
      let resp = await fetch(url, {
        method: 'GET',
        headers: { Range: 'bytes=0-1023' },
        redirect: 'follow',
        signal: controller.signal
      });

      if (resp.status === 400 || resp.status === 405 || resp.status === 416) {
        resp = await fetch(url, {
          method: 'GET',
          redirect: 'follow',
          signal: controller.signal
        });
      }

      clearTimeout(probeTimeout);
      if (!this.isActive || sessionId !== this.playbackSessionId) {
        try { controller.abort(); } catch {}
        return;
      }

      this.lastAttemptMeta.httpStatus = resp.status;
      const finalUrl = XtreamClient.upgradeMediaUrl(resp.url || url);
      this.lastAttemptMeta.finalUrl = finalUrl;

      if (!resp.ok && resp.status !== 206) {
        throw new Error(`HTTP ${resp.status}`);
      }

      const ct = (resp.headers.get('content-type') || '').toLowerCase();

      if (ct.includes('mpegurl') || ct.includes('m3u') || finalUrl.toLowerCase().includes('.m3u8')) {
        if (resp.status === 200) {
          const text = await resp.text();
          if (!this.isActive || sessionId !== this.playbackSessionId) return;
          if (text && text.includes('#EXTM3U')) {
            const rewritten = this.rewriteM3u8Manifest(text, finalUrl);
            const blob = new Blob([rewritten], { type: 'application/vnd.apple.mpegurl' });
            this.activeBlobUrl = URL.createObjectURL(blob);
            this.playWithHls(this.activeBlobUrl, true, finalUrl, stepToken);
            return;
          }
        }
        try { controller.abort(); } catch {}
        this.playWithHls(finalUrl, true, null, stepToken);
        return;
      }

      if (ct.includes('mp2t') || ct.includes('x-flv')) {
        try { controller.abort(); } catch {}
        this.playWithMpegts(finalUrl, ct.includes('x-flv'), stepToken);
        return;
      }

      if (ct.includes('video/mp4') || ct.includes('video/webm') || ct.includes('matroska') || ct.includes('quicktime')) {
        try { controller.abort(); } catch {}
        this.fallbackNativeVideo(finalUrl, stepToken);
        return;
      }

      let sampleBytes = null;
      if (resp.body && resp.body.getReader) {
        const reader = resp.body.getReader();
        const { value } = await reader.read();
        sampleBytes = value ? value.subarray(0, 512) : null;
        try { await reader.cancel(); } catch {}
      }
      try { controller.abort(); } catch {}

      if (!this.isActive || sessionId !== this.playbackSessionId) return;

      if (sampleBytes && sampleBytes.length >= 7) {
        const headText = new TextDecoder('utf-8', { fatal: false }).decode(sampleBytes.subarray(0, 64));
        if (headText.trimStart().startsWith('#EXTM3U')) {
          this.playWithHls(finalUrl, true, null, stepToken);
          return;
        }
        if (sampleBytes[0] === 0x47 && (sampleBytes.length < 189 || sampleBytes[188] === 0x47)) {
          this.playWithMpegts(finalUrl, false, stepToken);
          return;
        }
        if (headText.startsWith('FLV')) {
          this.playWithMpegts(finalUrl, true, stepToken);
          return;
        }
      }

      this.fallbackNativeVideo(finalUrl, stepToken);
    } catch (err) {
      clearTimeout(probeTimeout);
      if (!this.isActive || sessionId !== this.playbackSessionId) return;
      this.lastAttemptMeta.errorMsg = err && err.message ? err.message : 'CORS/Probe error';
      this.fallbackNativeVideo(url, stepToken);
    } finally {
      if (this.probeAbortController === controller) {
        this.probeAbortController = null;
      }
    }
  }

  playWithHls(sourceUrl, isVod = false, fallbackNativeUrl = null, stepToken = this.activeStepToken) {
    this.hlsNetworkErrors = 0;
    this.hlsMediaErrors = 0;
    this.lastAttemptMeta.engine = 'hls';
    if (!sourceUrl.startsWith('blob:')) this.lastAttemptMeta.url = sourceUrl;
    this.showSpinner(isVod ? 'جاري تشغيل الفيديو بأعلى جودة...' : 'جاري تحميل البث...');

    if (window.Hls && Hls.isSupported()) {
      const prof = this.bufferProfiles[this.currentBufferProfileKey] || this.bufferProfiles.stable;
      const hlsConfig = isVod
        ? {
            enableWorker: true,
            lowLatencyMode: false,
            startLevel: -1,
            abrEwmaDefaultEstimate: 2800000,
            maxBufferLength: 30,
            maxMaxBufferLength: 60,
            maxBufferSize: 30 * 1024 * 1024,
            backBufferLength: 15,
            manifestLoadingTimeOut: 25000,
            levelLoadingTimeOut: 20000,
            fragLoadingTimeOut: 20000,
            manifestLoadingMaxRetry: 1,
            fragLoadingMaxRetry: 2
          }
        : {
            enableWorker: true,
            lowLatencyMode: true,
            liveSyncDurationCount: prof.liveSyncDurationCount,
            liveMaxLatencyDurationCount: prof.liveMaxLatencyDurationCount,
            maxBufferLength: prof.maxBufferLength,
            maxMaxBufferLength: prof.maxMaxBufferLength,
            maxBufferSize: prof.maxBufferSize,
            maxBufferHole: 0.5,
            backBufferLength: 0,
            highBufferWatchdogPeriod: 2,
            fragLoadingTimeOut: 9000,
            manifestLoadingTimeOut: 9000
          };

      this.hls = new Hls(hlsConfig);
      this.hls.loadSource(sourceUrl);
      this.hls.attachMedia(this.videoEl);

      this.hls.on(Hls.Events.MANIFEST_PARSED, () => {
        this.detectTracks();
        this.videoEl.play().catch(() => {});
      });

      this.hls.on(Hls.Events.LEVEL_SWITCHED, () => {
        this.updateQualityBadge();
      });

      this.hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => this.detectTracks());
      this.hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => this.detectTracks());

      this.hls.on(Hls.Events.ERROR, (event, data) => {
        if (!data.fatal || stepToken !== this.activeStepToken) return;
        const status = (data.response && data.response.code) || 0;
        const detUrl = (data.url || (data.context && data.context.url) || '');
        const reason = data.reason || (data.err && data.err.message) || '';
        this.lastAttemptMeta.httpStatus = status;
        if (detUrl && detUrl !== this.lastAttemptMeta.url) this.lastAttemptMeta.detailUrl = detUrl;
        this.lastAttemptMeta.errorMsg = `HLS ${data.type}: ${data.details}${status ? ' (HTTP ' + status + ')' : ''}${reason ? ' [' + reason + ']' : ''}`;
        if (data.url) this.lastAttemptMeta.finalUrl = data.url;

        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && status !== 0 && status < 400 && this.hlsNetworkErrors < 1) {
          this.hlsNetworkErrors++;
          this.hls.startLoad();
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && this.hlsMediaErrors < 1) {
          this.hlsNetworkErrors = 0;
          this.hlsMediaErrors++;
          this.hls.swapAudioCodec();
          this.hls.recoverMediaError();
        } else {
          this.destroyHls();
          const nativeTarget = fallbackNativeUrl || (sourceUrl.startsWith('blob:') ? null : sourceUrl);
          if (nativeTarget && this.videoEl.canPlayType('application/vnd.apple.mpegurl')) {
            this.lastAttemptMeta.ms = this.lastAttemptMeta.startedAt ? (Date.now() - this.lastAttemptMeta.startedAt) : 0;
            this.attemptTrace.push({ ...this.lastAttemptMeta });
            this.lastAttemptMeta = { url: nativeTarget, finalUrl: '', detailUrl: '', engine: 'native', httpStatus: 0, errorMsg: '', isRelay: this.lastAttemptMeta.isRelay, startedAt: Date.now(), ms: 0 };
            this.fallbackNativeVideo(nativeTarget, stepToken);
          } else {
            this.handlePlaybackError(stepToken);
          }
        }
      });
      return;
    }

    const target = fallbackNativeUrl || sourceUrl;
    this.fallbackNativeVideo(target, stepToken);
  }

  playWithMpegts(url, isFlv = false, stepToken = this.activeStepToken) {
    this.lastAttemptMeta.engine = 'mpegts';
    this.lastAttemptMeta.url = url;
    if (window.mpegts && mpegts.isSupported()) {
      try {
        this.mpegtsPlayer = mpegts.createPlayer({
          type: isFlv ? 'flv' : 'mpegts',
          isLive: this.mediaType === 'live',
          url,
          cors: true
        }, {
          enableWorker: true,
          lazyLoad: false,
          liveBufferLatencyChasing: this.mediaType === 'live',
          liveBufferLatencyMaxLatency: 3.5,
          liveBufferLatencyMinRemain: 1.0
        });

        this.mpegtsPlayer.attachMediaElement(this.videoEl);
        this.mpegtsPlayer.load();
        const p = this.mpegtsPlayer.play();
        if (p && p.catch) p.catch(() => {});

        this.mpegtsPlayer.on(mpegts.Events.ERROR, (errType, errDetail, errInfo) => {
          if (stepToken !== this.activeStepToken) return;
          this.lastAttemptMeta.httpStatus = (errInfo && errInfo.code) || 0;
          this.lastAttemptMeta.errorMsg = errDetail === 'FormatUnsupported'
            ? 'mpegts FormatUnsupported (القناة بصيغة HLS .m3u8 وليست MPEG-TS)'
            : `mpegts ${errType}: ${errDetail}${errInfo && errInfo.msg ? ' (' + errInfo.msg + ')' : ''}`;
          this.destroyHls();
          this.handlePlaybackError(stepToken);
        });
        return;
      } catch (e) {
        this.lastAttemptMeta.errorMsg = e.message;
      }
    }
    this.fallbackNativeVideo(url, stepToken);
  }

  fallbackNativeVideo(url, stepToken = this.activeStepToken) {
    this.lastAttemptMeta.engine = 'native';
    this.lastAttemptMeta.url = url;
    this.showSpinner('جاري التشغيل عبر مشغل الشاشة الأصلي...');
    this.videoEl.src = url;
    this.videoEl.load();
    this.videoEl.play().catch((err) => {
      if (stepToken !== this.activeStepToken) return;
      if (err && err.name === 'AbortError') return;
      this.lastAttemptMeta.errorMsg = (err && err.message) || 'Native video play failed';
      this.handlePlaybackError(stepToken);
    });
  }

  handlePlaybackError(stepToken) {
    if (!this.isActive || !this.currentMedia) return;
    if (stepToken !== undefined && stepToken !== this.activeStepToken) return;

    // Invalidate current step immediately so duplicate events (e.g. play().catch + video error) cannot double-advance
    this.activeStepToken++;
    this.lastAttemptMeta.ms = this.lastAttemptMeta.startedAt ? (Date.now() - this.lastAttemptMeta.startedAt) : 0;
    this.attemptTrace.push({ ...this.lastAttemptMeta });

    if (this.mediaType === 'live') {
      const st = this.lastAttemptMeta.httpStatus;
      // Fast-skip redundant ?web_relay=1 retries if VPS returned 502/504 (upstream Wiz blocks VPS IP)
      if (this.lastAttemptMeta.isRelay && (st === 502 || st === 504)) {
        let nextIdx = this.livePlanIndex + 1;
        while (nextIdx < this.livePlan.length && this.livePlan[nextIdx].isRelay) nextIdx++;
        if (nextIdx < this.livePlan.length) {
          this.executeLivePlanStep(nextIdx);
          return;
        }
        this.showErrorCard();
        return;
      }
      // On HTTP TV browsers, if hls.js/mpegts.js hit CORS (status 0), jump straight to native <video> step
      if (window.location.protocol === 'http:' && st === 0 && !this.lastAttemptMeta.engine.includes('native')) {
        const nativeIdx = this.livePlan.findIndex((s, i) => i > this.livePlanIndex && s.engine === 'native');
        if (nativeIdx !== -1) {
          this.executeLivePlanStep(nativeIdx);
          return;
        }
      }
      if (this.livePlanIndex + 1 < this.livePlan.length) {
        this.executeLivePlanStep(this.livePlanIndex + 1);
        return;
      }
      this.showErrorCard();
      return;
    }

    if (this.candidateIndex + 1 < this.streamCandidates.length) {
      this.candidateIndex++;
      this.showToast('جاري التبديل لمصدر تشغيل بديل...');
      this.loadVodSmart(this.streamCandidates[this.candidateIndex]);
      return;
    }

    this.showErrorCard();
  }

  updateQualityBadge() {
    const badge = document.getElementById('osd-quality-badge');
    if (!badge || !this.videoEl) return;
    const h = this.videoEl.videoHeight;
    if (!h) return;
    if (h >= 2160) badge.textContent = '4K UHD';
    else if (h >= 1080) badge.textContent = '1080p FHD';
    else if (h >= 720) badge.textContent = '720p HD';
    else badge.textContent = `${h}p SD`;
  }

  togglePlayPause() {
    if (!this.videoEl) return;
    if (this.videoEl.paused) this.videoEl.play().catch(() => {});
    else this.videoEl.pause();
  }

  updatePlayPauseIcon(isPlaying) {
    const iconEl = document.getElementById('osd-play-icon');
    const textEl = document.getElementById('osd-play-text');
    if (iconEl && textEl) {
      iconEl.textContent = isPlaying ? '⏸️' : '▶️';
      textEl.textContent = isPlaying ? 'إيقاف مؤقت' : 'تشغيل';
    }
  }

  seekRelative(seconds) {
    if (!this.videoEl || isNaN(this.videoEl.duration)) return;
    this.videoEl.currentTime = Math.max(0, Math.min(this.videoEl.currentTime + seconds, this.videoEl.duration));
    this.showToast(seconds > 0 ? `+${seconds} ثانية ▶▶` : `◀◀ ${seconds} ثانية`);
    this.showOSD();
  }

  updateProgress() {
    if (!this.videoEl || isNaN(this.videoEl.duration) || this.mediaType === 'live') return;
    const pct = (this.videoEl.currentTime / this.videoEl.duration) * 100;
    if (this.progressBar) this.progressBar.style.width = `${pct}%`;
    if (this.currentTimeEl) this.currentTimeEl.textContent = this.formatSeconds(this.videoEl.currentTime);
    if (this.durationTimeEl) this.durationTimeEl.textContent = this.formatSeconds(this.videoEl.duration);
  }

  formatSeconds(sec) {
    if (isNaN(sec) || sec < 0) return '00:00';
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    return h > 0
      ? `${h}:${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`
      : `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  detectTracks() {
    this.subtitlesList = [];
    this.audioTracksList = [];
    this.qualityLevels = [];

    if (this.hls) {
      if (this.hls.levels && this.hls.levels.length > 1) {
        this.qualityLevels = this.hls.levels.map((lvl, i) => ({
          id: i,
          label: lvl.height ? `${lvl.height}p` : `${Math.round((lvl.bitrate || 0) / 1000)}k`
        }));
      }
      if (this.hls.subtitleTracks) {
        this.subtitlesList = this.hls.subtitleTracks.map((t, i) => ({ id: i, label: t.name || t.lang || `ترجمة ${i + 1}` }));
      }
      if (this.hls.audioTracks) {
        this.audioTracksList = this.hls.audioTracks.map((t, i) => ({ id: i, label: t.name || t.lang || `صوت ${i + 1}` }));
      }
    }

    if (this.videoEl && this.videoEl.textTracks) {
      for (let i = 0; i < this.videoEl.textTracks.length; i++) {
        const tt = this.videoEl.textTracks[i];
        if (!this.subtitlesList.some((s) => s.label === tt.label)) {
          this.subtitlesList.push({ id: i, label: tt.label || tt.language || `ترجمة ${i + 1}`, native: true });
        }
      }
    }

    const subBtn = document.getElementById('osd-btn-subtitles');
    if (subBtn) subBtn.style.display = this.subtitlesList.length > 0 ? 'flex' : 'none';

    const qualBtn = document.getElementById('osd-btn-quality');
    const qualText = document.getElementById('osd-quality-text');
    if (qualBtn) {
      qualBtn.style.display = this.qualityLevels.length > 1 ? 'flex' : 'none';
      if (qualText) {
        const cur = this.qualityLevels.find((q) => q.id === this.currentQualityLevel);
        qualText.textContent = cur ? cur.label : 'تلقائي';
      }
    }
  }

  cycleQuality() {
    if (!this.hls || this.qualityLevels.length <= 1) {
      this.showToast('جودة واحدة متاحة لهذا البث');
      return;
    }
    const order = [-1, ...this.qualityLevels.map((q) => q.id)];
    const nextIdx = (order.indexOf(this.currentQualityLevel) + 1) % order.length;
    this.currentQualityLevel = order[nextIdx];
    this.hls.currentLevel = this.currentQualityLevel;

    const qualObj = this.qualityLevels.find((q) => q.id === this.currentQualityLevel);
    const label = qualObj ? qualObj.label : 'تلقائي (Auto)';
    const qualText = document.getElementById('osd-quality-text');
    if (qualText) qualText.textContent = qualObj ? qualObj.label : 'تلقائي';
    this.showToast(`🎚️ جودة الفيديو: ${label}`);
  }

  cycleSubtitles() {
    if (this.subtitlesList.length === 0) {
      this.showToast('لا توجد ملفات ترجمة مدمجة لهذا المحتوى');
      return;
    }
    this.currentSubtitleIndex++;
    if (this.currentSubtitleIndex >= this.subtitlesList.length) {
      this.currentSubtitleIndex = -1;
      if (this.hls) this.hls.subtitleTrack = -1;
      this.showToast('الترجمة: متوقفة (Off)');
      return;
    }
    const track = this.subtitlesList[this.currentSubtitleIndex];
    if (this.hls && !track.native) this.hls.subtitleTrack = track.id;
    this.showToast(`الترجمة: ${track.label}`);
  }

  cycleAudioTracks() {
    if (this.audioTracksList.length <= 1) {
      this.showToast('مسار الصوت الافتراضي');
      return;
    }
    this.currentAudioIndex = (this.currentAudioIndex + 1) % this.audioTracksList.length;
    const track = this.audioTracksList[this.currentAudioIndex];
    if (this.hls) this.hls.audioTrack = track.id;
    this.showToast(`مسار الصوت: ${track.label}`);
  }

  toggleAspectRatio() {
    this.currentAspectIndex = (this.currentAspectIndex + 1) % this.aspectRatios.length;
    const mode = this.aspectRatios[this.currentAspectIndex];
    this.videoEl.style.objectFit = mode;
    const names = { contain: 'الأبعاد الأصلية', fill: 'ملء الشاشة (16:9)', cover: 'تكبير ممتد (Zoom)' };
    this.showToast(`نسبة العرض: ${names[mode]}`);
  }

  toggleChannelDrawer() { this.isDrawerOpen() ? this.closeChannelDrawer() : this.openChannelDrawer(); }

  openChannelDrawer() {
    this.channelDrawer.classList.add('open');
    this.renderDrawerChannels();
    const first = this.channelDrawer.querySelector('.nav-item');
    if (first) SpatialNav.setFocus(first);
  }

  closeChannelDrawer() {
    this.channelDrawer.classList.remove('open');
    const playBtn = document.getElementById('osd-btn-playpause');
    if (playBtn) SpatialNav.setFocus(playBtn, false);
  }

  renderDrawerChannels() {
    const listContainer = document.getElementById('drawer-channels-list');
    listContainer.innerHTML = '';
    const start = Math.max(0, this.currentIndex - 15);
    const end = Math.min(this.channelList.length, start + 35);
    this.channelList.slice(start, end).forEach((ch, sIdx) => {
      const realIdx = start + sIdx;
      const item = document.createElement('div');
      item.className = 'nav-item category-item' + (ch.stream_id === this.currentMedia.stream_id ? ' active' : '');
      const span = document.createElement('span');
      span.style.fontWeight = '600';
      span.textContent = `#${realIdx + 1} - ${ch.name}`;
      item.appendChild(span);
      item.onclick = () => {
        this.closeChannelDrawer();
        this.currentIndex = realIdx;
        this.playStream(ch, this.channelList, true);
      };
      listContainer.appendChild(item);
    });
  }

  updateOSDInfo() {
    const titleEl = document.getElementById('osd-title');
    const catEl = document.getElementById('osd-category');
    const logoEl = document.getElementById('osd-logo');
    if (!this.currentMedia) return;

    titleEl.textContent = this.currentMedia.name || this.currentMedia.title || 'بث مباشر';
    if (this.mediaType === 'live') {
      const numStr = this.currentIndex >= 0 ? `[#${this.currentIndex + 1}] ` : '';
      catEl.textContent = `${numStr}${this.currentMedia.category_name || 'قناة تلفزيونية مباشرة'}`;
    } else if (this.mediaType === 'movie') {
      catEl.textContent = `فيلم سينمائي VOD • ★ ${this.currentMedia.rating_5based || this.currentMedia.rating || 'N/A'}`;
    } else {
      catEl.textContent = 'مسلسل تلفزيوني • حلقة';
    }

    const icon = XtreamClient.upgradeMediaUrl(this.currentMedia.stream_icon || this.currentMedia.cover || '');
    if (icon) {
      logoEl.src = icon;
      logoEl.style.display = 'block';
    } else {
      logoEl.style.display = 'none';
    }
  }

  showOSD() {
    this.osdOverlay.classList.remove('hidden');
    clearTimeout(this.osdTimer);
    this.osdTimer = setTimeout(() => {
      if (this.isActive && !this.isDrawerOpen() && (!this.errorOverlay || this.errorOverlay.style.display === 'none')) {
        this.osdOverlay.classList.add('hidden');
      }
    }, 4500);
  }

  hideOSD() { if (this.osdOverlay) this.osdOverlay.classList.add('hidden'); }

  showSpinner(text = 'جاري تحميل البث...') {
    if (this.loadingTextEl && text) this.loadingTextEl.textContent = text;
    if (this.loadingSpinner) this.loadingSpinner.style.display = 'flex';
  }

  hideSpinner() { if (this.loadingSpinner) this.loadingSpinner.style.display = 'none'; }

  showToast(msg) {
    const toast = document.getElementById('app-toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.style.display = 'block';
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => { toast.style.display = 'none'; }, 2800);
  }

  handleBack() {
    if (this.isDrawerOpen()) { this.closeChannelDrawer(); return true; }
    if (this.errorOverlay && this.errorOverlay.style.display !== 'none') {
      this.stopAndClose();
      return true;
    }
    if (this.isOsdVisible()) { this.hideOSD(); return true; }
    this.stopAndClose();
    return true;
  }

  stopAndClose() {
    this.persistVodProgress(true);
    this.isActive = false;
    this.playbackSessionId++;
    this.activeStepToken++;
    clearTimeout(this.osdTimer);
    clearTimeout(this.zapTimer);
    clearTimeout(this.stallTimer);
    clearTimeout(this.digitTimer);
    this.digitBuffer = '';
    this.destroyHls();
    this.hideErrorCard();
    this.playerScreen.classList.remove('active');
    this.channelDrawer.classList.remove('open');

    if (window.App && typeof App.renderContinueWatching === 'function') {
      App.renderContinueWatching();
    }

    const fallback = document.querySelector('.screen.active .nav-item.focused') || document.querySelector('.screen.active .nav-item');
    const target = (this.previousFocused && SpatialNav.isElementVisible(this.previousFocused)) ? this.previousFocused : fallback;
    this.previousFocused = null;
    if (target) SpatialNav.setFocus(target);
  }

  destroyHls() {
    if (this.probeAbortController) {
      try { this.probeAbortController.abort(); } catch {}
      this.probeAbortController = null;
    }
    if (this.activeBlobUrl) {
      try { URL.revokeObjectURL(this.activeBlobUrl); } catch {}
      this.activeBlobUrl = null;
    }
    if (this.mpegtsPlayer) {
      try {
        this.mpegtsPlayer.pause();
        this.mpegtsPlayer.unload();
        this.mpegtsPlayer.detachMediaElement();
        this.mpegtsPlayer.destroy();
      } catch {}
      this.mpegtsPlayer = null;
    }
    if (this.hls) {
      try {
        this.hls.stopLoad();
        this.hls.detachMedia();
        this.hls.destroy();
      } catch {}
      this.hls = null;
    }
    if (this.videoEl) {
      try {
        this.videoEl.pause();
        this.videoEl.removeAttribute('src');
        this.videoEl.load();
      } catch {}
    }
    this.currentQualityLevel = -1;
    this.qualityLevels = [];
  }
}

window.PlayerApp = new VideoPlayerController();
