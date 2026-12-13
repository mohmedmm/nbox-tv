/**
 * NBox IPTV Pro - Client-Side Error Diagnostics & Troubleshooting Screen (v4.1)
 * - Records full multi-step fallback traces so primary errors are never masked by final fallbacks.
 * - Clearly distinguishes: Open HTTPS streams, Mixed-Content 302->HTTP IPTV sources, Missing Web-Relay on VPS,
 *   External CORS blocks, Max Connections, and Codec errors.
 */
window.DiagnosticsEngine = {
  logs: [],
  MAX_LOGS: 25,

  recordEvent(entry) {
    const item = {
      time: new Date().toLocaleTimeString('en-US', { hour12: false }),
      ...entry
    };
    this.logs.unshift(item);
    if (this.logs.length > this.MAX_LOGS) this.logs.length = this.MAX_LOGS;
  },

  /**
   * Classifies any playback/network error into a structured diagnosis + actionable solution.
   */
  diagnoseFailure({ url = '', finalUrl = '', engine = '', httpStatus = 0, errorMsg = '', mediaType = 'live', trace = [] }) {
    const isPageHttps = window.location.protocol === 'https:';
    const target = finalUrl || url || '';
    const isTargetHttp = /^http:\/\//i.test(target);
    const redirectedToHttp = isPageHttps && /^https:\/\//i.test(url) && /^http:\/\//i.test(finalUrl);
    const triedRelay = Array.isArray(trace) && trace.some((s) => s && s.isRelay);
    const allZeroStatus = Array.isArray(trace) && trace.length > 0 && trace.every((s) => !s.httpStatus || s.httpStatus === 0);
    const relay502 = Array.isArray(trace) && trace.some((s) => s && s.isRelay && (s.httpStatus === 502 || s.httpStatus === 504));

    // 1. Max Connections Reached on Xtream Account
    const ui = window.XtreamClient && XtreamClient.userInfo;
    if (ui && ui.max_connections && ui.active_cons) {
      const active = parseInt(ui.active_cons, 10);
      const max = parseInt(ui.max_connections, 10);
      if (!isNaN(active) && !isNaN(max) && max > 0 && active >= max) {
        return {
          code: 'MAX_CONNECTIONS_REACHED',
          title: `تم استهلاك الحد الأقصى للأجهزة المسموحة (${active}/${max})`,
          cause: `حسابك يسمح بـ ${max} جهاز فقط في نفس الوقت، ويوجد حالياً ${active} اتصال نشط على السيرفر، لذلك يرفض السيرفر فتح قناة أو فيلم جديد.`,
          action: 'أغلق البث على الجهاز الآخر أو انتظر 30 ثانية حتى يُغلق السيرفر الجلسة السابقة، أو اطلب ترقية عدد الأجهزة المسموحة.'
        };
      }
    }

    // 2. Wiz / HTTP-only origin blocked from VPS relay or blocked by HTTPS Mixed Content
    if (mediaType === 'live' && isPageHttps && (relay502 || redirectedToHttp || isTargetHttp || (triedRelay && allZeroStatus))) {
      return {
        code: relay502 ? 'WIZ_VPS_UNREACHABLE' : 'UPSTREAM_HTTP_REDIRECT_BLOCKED',
        title: 'قناة من مصدر HTTP (Wiz) محجوبة في وضع HTTPS بالمتصفح',
        cause: relay502
          ? 'المصدر الأصلي لهذه القناة (Wiz) يعمل بـ HTTP فقط ويحجب السيرفر الوسيط (?web_relay=1)، لذلك لا يمكن تمريرها عبر صفحة HTTPS.'
          : 'سيرفر القنوات يُعيد تحويل هذه القناة إلى مصدر HTTP بدون شهادة SSL، لذلك يمنع متصفح الويب تشغيلها عبر صفحة HTTPS (Mixed Content).',
        action: '1) لتشغيل قنوات beIN Sports وأفلام Wiz مباشرة في المتصفح: افتح المشغل عبر رابط HTTP (http://play.nbox.ly) بالسيرفر http://iptv.nbox.ly.\n2) أو على وضع HTTPS الحالي اختر الباقات السحابية (MBC HD / ليبيا / أطفال وكرتون / الأخبار / TopCinema / QFilm).'
      };
    }

    // 3. HTTP Specific Errors
    if (httpStatus === 401 || httpStatus === 403) {
      return {
        code: `HTTP_${httpStatus}`,
        title: `رفض الوصول من السيرفر (خطأ ${httpStatus})`,
        cause: 'انتهت صلاحية التوكن المؤقت للرابط أو أن السيرفر يحجب عنوان IP / User-Agent المتصفح.',
        action: 'اضغط زر "🔄 تحديث" في الأعلى لتجديد الجلسة والروابط، أو تأكد من تفعيل الاشتراك.'
      };
    }

    if (httpStatus === 404) {
      return {
        code: 'HTTP_404',
        title: 'الرابط غير موجود على المصدر (404 Not Found)',
        cause: mediaType === 'live'
          ? 'القناة متوقفة مؤقتاً من المصدر أو رقم البث (Stream ID) تغيّر.'
          : 'مصدر CloudStream لم يعثر على ملف الفيديو لهذا الفيلم/الحلقة حالياً.',
        action: 'جرّب قناة/سيرفر بديل لنفس المحتوى أو أعد المحاولة لاحقاً.'
      };
    }

    if (httpStatus === 502 || httpStatus === 503 || httpStatus === 504) {
      if (mediaType === 'live') {
        return {
          code: 'WIZ_HTTP_LIVE_BLOCKED',
          title: 'قناة من مصدر HTTP محجوبة في متصفح HTTPS',
          cause: 'مصدر القناة يبث عبر HTTP بدون شهادة SSL، بينما يحظر المتصفح تشغيل HTTP داخل صفحة HTTPS.',
          action: 'لتشغيل جميع القنوات بما فيها الرياضية افتح المشغل عبر رابط HTTP (http://play.nbox.ly) بالسيرفر http://iptv.nbox.ly، أو استخدم الباقات السحابية.'
        };
      }
      return {
        code: `HTTP_${httpStatus}`,
        title: `بطء أو تعطل مؤقت في استخراج الرابط من المصدر (${httpStatus})`,
        cause: 'سيرفر المصدر (أو إضافة CloudStream) استغرق وقتاً طويلاً لجلب رابط الفيديو أو توقف مؤقتاً.',
        action: 'انتظر 5 ثوانٍ واضغط "إعادة المحاولة"؛ تم رفع مهلة الانتظار إلى 25 ثانية لتتحمل بطء الاستخراج.'
      };
    }

    if (mediaType !== 'live' && isPageHttps && (httpStatus === 0 || /failed to fetch|cors|network|src_not_supported|format error/i.test(errorMsg))) {
      return {
        code: 'WIZ_MIXED_CONTENT_VOD',
        title: 'محتوى قديم (HTTP) محجوب في متصفح HTTPS أو غير مدعوم',
        cause: 'هذا الفيلم/المسلسل قد يكون من أرشيف Wiz القديم الذي يعمل عبر HTTP بدون شهادة SSL (Mixed Content)، أو بصيغة MKV/HEVC لا يدعمها المتصفح.',
        action: 'اختر من باقات TopCinema أو QFilm أو المدبلج في أعلى القائمة لأنها تعمل مباشرة عبر HTTPS في المتصفح.'
      };
    }

    // 4. CORS Block on Redirected External Origin
    if (httpStatus === 0 || /network|cors|failed to fetch|load/i.test(errorMsg)) {
      return {
        code: 'CORS_OR_NETWORK_BLOCK',
        title: 'حجب CORS أو تعذر الوصول للمصدر الخارجي من المتصفح',
        cause: 'السيرفر الخارجي المستضيف للفيديو لا يرسل ترويسة (Access-Control-Allow-Origin: *) أو حوّل البث إلى رابط HTTP غير مشفّر.',
        action: '1) فعّل دعم ?web_relay=1 في server.js على سيرفرك iptv.nbox.ly لتمرير قنوات المتصفح بـ HTTPS+CORS.\n2) أو جرّب تبديل صيغة البث (HLS / MPEG-TS) من أزرار المشغل.\n3) تطبيق الأندرويد والشاشات الأصلية يشغّل هذه الروابط مباشرة بدون قيود CORS.'
      };
    }

    // 5. Codec / Media Decode Error
    if (/media|codec|decode|format|not supported|src_not_supported/i.test(errorMsg)) {
      return {
        code: 'CODEC_NOT_SUPPORTED',
        title: 'ترميز الفيديو أو الصوت غير مدعوم في هذا المتصفح',
        cause: 'الفيديو قد يكون بترميز H.265 (HEVC) أو صوت AC-3 / DTS الذي لا تدعمه بعض متصفحات الكمبيوتر.',
        action: 'جرّب تشغيله على شاشة Smart TV حديثة أو تطبيق الأندرويد، أو اختر جودة 1080p/720p H.264 إن توفرت.'
      };
    }

    return {
      code: 'STREAM_UNAVAILABLE',
      title: 'تعذر تشغيل هذا الرابط حالياً',
      cause: errorMsg || 'لم يستجب مصدر البث خلال المهلة المحددة.',
      action: 'اضغط "🔄 إعادة المحاولة" أو بدّل صيغة البث (HLS / MPEG-TS) من أزرار المشغل بالأسفل.'
    };
  },

  addCard(container, { title, badge, status, detail, actionText = '' }) {
    const card = document.createElement('div');
    card.className = 'diag-card';
    const colorMap = {
      PASS: '#10b981',
      WARN: '#f59e0b',
      FAIL: '#ef4444',
      INFO: '#00f0ff'
    };
    const bg = colorMap[status] || '#00f0ff';

    card.innerHTML = `
      <div class="diag-card-top">
        <div class="diag-card-title"></div>
        <span class="diag-badge" style="background:${bg};color:#050811;">${badge || status}</span>
      </div>
      <div class="diag-card-detail"></div>
      ${actionText ? '<div class="diag-card-action"></div>' : ''}
    `;
    card.querySelector('.diag-card-title').textContent = title;
    card.querySelector('.diag-card-detail').textContent = detail;
    if (actionText) {
      card.querySelector('.diag-card-action').textContent = '💡 ماذا تفعل: ' + actionText;
    }
    container.appendChild(card);
  },

  renderEnvironmentAndAccount() {
    const envBox = document.getElementById('diag-env-list');
    if (!envBox) return;
    envBox.innerHTML = '';

    const isHttps = window.location.protocol === 'https:';
    const hasHls = !!(window.Hls && Hls.isSupported());
    const hasMpegts = !!(window.mpegts && mpegts.isSupported());
    const v = document.createElement('video');
    const nativeHls = !!v.canPlayType('application/vnd.apple.mpegurl');
    const hevc = !!v.canPlayType('video/mp4; codecs="hvc1.1.6.L93.B0"');

    this.addCard(envBox, {
      title: '1. بيئة التشغيل ومحركات الفيديو على جهاز العميل (v4.2.4)',
      badge: hasHls || nativeHls ? 'جاهز 100%' : 'محدود',
      status: hasHls || nativeHls ? 'PASS' : 'WARN',
      detail: `النطاق: ${window.location.origin} | Hls.js=${hasHls ? 'نعم' : 'لا'} | Native HLS=${nativeHls ? 'نعم' : 'لا'} | mpegts.js=${hasMpegts ? 'نعم' : 'لا'} | H.265/HEVC=${hevc ? 'مدعوم' : 'غير مدعوم'}`,
      actionText: isHttps
        ? 'الموقع يعمل عبر HTTPS؛ القنوات المفتوحة والأفلام تعمل مباشرة على جهاز العميل (0% حمل على السيرفر)، وقنوات IPTV المحوّلة لـ HTTP تستخدم جسر ?web_relay=1 تلقائياً عند تفعيله.'
        : 'الموقع يعمل عبر HTTP؛ جميع التحويلات المباشرة تعمل بدون قيود Mixed Content.'
    });

    if (!XtreamClient.isLoggedIn) {
      this.addCard(envBox, {
        title: '2. حالة الحساب والاشتراك',
        badge: 'غير مسجل',
        status: 'WARN',
        detail: 'لم يتم تسجيل الدخول بأي حساب بعد.',
        actionText: 'اضغط زر "👤 الحساب" في الأعلى وأدخل بيانات السيرفر واسم المستخدم وكلمة المرور.'
      });
      return;
    }

    const ui = XtreamClient.userInfo || {};
    const activeCons = parseInt(ui.active_cons || '0', 10);
    const maxCons = parseInt(ui.max_connections || '1', 10);
    const overLimit = !isNaN(activeCons) && !isNaN(maxCons) && maxCons > 0 && activeCons >= maxCons;
    const vip = window.AdEngine ? AdEngine.isVipHost(XtreamClient.getActiveServerUrl()) : false;

    this.addCard(envBox, {
      title: `2. حالة الاشتراك (${XtreamClient.username})`,
      badge: overLimit ? `تحذير أجهزة (${activeCons}/${maxCons})` : 'نشط ✅',
      status: overLimit ? 'WARN' : 'PASS',
      detail: `السيرفر: ${XtreamClient.serverUrl} | الأجهزة المتصلة حالياً: ${activeCons} من ${maxCons} | الانتهاء: ${XtreamClient.formatExpiryDate(ui.exp_date)} | وضع VIP: ${vip ? 'مفعّل (بدون إعلانات)' : 'خارجي'}`,
      actionText: overLimit
        ? 'تنبيه: الحد الأقصى للأجهزة ممتلئ حالياً! إذا فشل تشغيل قناة جديدة، أغلق التشغيل من الجهاز الآخر أولاً.'
        : 'بيانات الحساب سليمة وجاهزة للتشغيل المباشر على جهاز العميل.'
    });

    // Render recent playback logs with step trace
    if (this.logs.length > 0) {
      const latest = this.logs[0];
      if (latest.diagnosis) {
        const traceSummary = Array.isArray(latest.trace) && latest.trace.length > 0
          ? '\n--- تسلسل المحاولات ---\n' + latest.trace.map((t, i) => `${i + 1}) [${t.engine}] ${t.url} => HTTP ${t.httpStatus || 0} (${t.errorMsg || 'blocked'})`).join('\n')
          : '';
        this.addCard(envBox, {
          title: `3. آخر خطأ تشغيل مسجّل (${latest.time}): ${latest.mediaName || ''}`,
          badge: latest.diagnosis.code,
          status: 'FAIL',
          detail: `السبب: ${latest.diagnosis.cause}${traceSummary}`,
          actionText: latest.diagnosis.action
        });
      }
    }
  },

  async probeStreamUrl(url, mediaType = 'live') {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    const t0 = performance.now();

    try {
      const resp = await fetch(url, {
        method: 'GET',
        headers: { Range: 'bytes=0-1023' },
        redirect: 'follow',
        signal: controller.signal
      });
      clearTimeout(timer);
      const ms = Math.round(performance.now() - t0);
      const finalUrl = resp.url || url;
      const ct = resp.headers.get('content-type') || 'غير محدد';
      let headSnippet = '';
      if (resp.body && resp.body.getReader) {
        const reader = resp.body.getReader();
        const { value } = await reader.read();
        if (value) {
          headSnippet = new TextDecoder('utf-8', { fatal: false }).decode(value.subarray(0, 64)).replace(/\s+/g, ' ').trim();
        }
        try { await reader.cancel(); } catch {}
      }
      try { controller.abort(); } catch {}

      if (resp.ok || resp.status === 206) {
        return {
          ok: true,
          status: resp.status,
          finalUrl,
          ct,
          ms,
          headSnippet,
          diagnosis: null
        };
      }

      return {
        ok: false,
        status: resp.status,
        finalUrl,
        ct,
        ms,
        headSnippet,
        diagnosis: this.diagnoseFailure({ url, finalUrl, httpStatus: resp.status, mediaType })
      };
    } catch (err) {
      clearTimeout(timer);
      const ms = Math.round(performance.now() - t0);
      return {
        ok: false,
        status: 0,
        finalUrl: '',
        ct: 'محجوب (CORS / Mixed Content)',
        ms,
        headSnippet: '',
        diagnosis: this.diagnoseFailure({
          url,
          finalUrl: '',
          engine: 'hls',
          httpStatus: 0,
          errorMsg: err && err.message ? err.message : 'Network/CORS blocked',
          mediaType
        })
      };
    }
  },

  async runFullAudit() {
    this.renderEnvironmentAndAccount();
    const resultsBox = document.getElementById('diag-probe-results');
    if (!resultsBox) return;

    if (!XtreamClient.isLoggedIn) {
      resultsBox.innerHTML = '<div class="diag-card"><div class="diag-card-title">⚠️ يرجى تسجيل الدخول أولاً لتشغيل فحص القنوات والأفلام والمسلسلات.</div></div>';
      return;
    }

    resultsBox.innerHTML = '<div class="diag-card"><div class="diag-card-title" style="color:var(--cyan-neon);">⏳ جاري فحص البث المباشر (مباشر + Web Relay)، والأفلام، والمسلسلات...</div></div>';

    const frag = document.createDocumentFragment();

    // 1. Test Live Channel (Direct + Web Relay check)
    const sampleChannel = (window.App && App.allChannels && App.allChannels[0]) || null;
    if (sampleChannel) {
      const liveUrl = XtreamClient.getLiveStreamUrl(sampleChannel);
      const res = await this.probeStreamUrl(liveUrl, 'live');
      let relayNote = '';
      let finalStatus = res.ok ? 'PASS' : 'FAIL';
      let finalBadge = res.ok ? `مباشر يعمل (${res.ms}ms)` : 'محجوب بالمباشر';

      if (!res.ok && XtreamClient.serverUrl.startsWith('https://')) {
        const relayUrl = `${XtreamClient.serverUrl}/live/${encodeURIComponent(XtreamClient.username)}/${encodeURIComponent(XtreamClient.password)}/${sampleChannel.stream_id}.ts?web_relay=1`;
        const relayRes = await this.probeStreamUrl(relayUrl, 'live');
        if (relayRes.ok) {
          finalStatus = 'PASS';
          finalBadge = `يعمل عبر Web Relay (${relayRes.ms}ms)`;
          relayNote = `\n✅ جسر المتصفح (?web_relay=1) مفعّل ويعمل بنجاح (HTTP ${relayRes.status} | ${relayRes.ct}).`;
        } else {
          relayNote = '\n❌ جسر المتصفح (?web_relay=1) غير مفعّل بعد على سيرفرك iptv.nbox.ly.';
        }
      }

      this.addCard(frag, {
        title: `📺 فحص قناة بث مباشر: ${sampleChannel.name}`,
        badge: finalBadge,
        status: finalStatus,
        detail: (res.ok
          ? `HTTP ${res.status} | النوع: ${res.ct} | الرابط النهائي: ${res.finalUrl}`
          : res.diagnosis.cause) + relayNote,
        actionText: finalStatus === 'PASS'
          ? 'القناة جاهزة وتعمل بنجاح على متصفح الويب والشاشة.'
          : res.diagnosis.action
      });
    } else {
      this.addCard(frag, {
        title: '📺 فحص قناة بث مباشر',
        badge: 'لا توجد قنوات',
        status: 'WARN',
        detail: 'قائمة القنوات فارغة في هذا الحساب.'
      });
    }

    // 2. Test Movie (VOD + CloudStream direct_source)
    const sampleMovie = (window.App && App.allMovies && App.allMovies[0]) || null;
    if (sampleMovie) {
      const mCopy = { ...sampleMovie };
      try {
        const info = await XtreamClient.getVodInfo(mCopy.stream_id);
        if (info && info.movie_data && info.movie_data.direct_source) {
          mCopy.direct_source = info.movie_data.direct_source;
        }
      } catch {}
      const candidates = XtreamClient.getMovieStreamCandidates(mCopy);
      const movieUrl = candidates[0] || '';
      const res = await this.probeStreamUrl(movieUrl, 'movie');
      this.addCard(frag, {
        title: `🎬 فحص فيلم (VOD / CloudStream): ${mCopy.name}`,
        badge: res.ok ? `يعمل (${res.ms}ms)` : 'تحذير / فشل',
        status: res.ok ? 'PASS' : 'WARN',
        detail: res.ok
          ? `HTTP ${res.status} | النوع: ${res.ct} | التوقيع: ${res.headSnippet || 'Binary Media'} | الرابط: ${res.finalUrl}`
          : `${res.diagnosis.title}: ${res.diagnosis.cause}`,
        actionText: res.ok
          ? 'الفيلم جاهز ويعمل مباشرة على شاشة العميل بدون استهلاك الاستضافة.'
          : res.diagnosis.action
      });
    }

    // 3. Test Series Episode
    const sampleSeries = (window.App && App.allSeries && App.allSeries[0]) || null;
    if (sampleSeries) {
      try {
        const sInfo = await XtreamClient.getSeriesInfo(sampleSeries.series_id);
        const epsObj = (sInfo && sInfo.episodes) || {};
        const firstSeason = Object.keys(epsObj)[0];
        const firstEp = firstSeason && epsObj[firstSeason] && epsObj[firstSeason][0];
        if (firstEp) {
          const epCandidates = XtreamClient.getEpisodeStreamCandidates(firstEp);
          const epUrl = epCandidates[0] || '';
          const res = await this.probeStreamUrl(epUrl, 'series');
          this.addCard(frag, {
            title: `🍿 فحص حلقة مسلسل: ${sampleSeries.name} (ح${firstEp.episode_num || 1})`,
            badge: res.ok ? `يعمل (${res.ms}ms)` : 'تحذير / فشل',
            status: res.ok ? 'PASS' : 'WARN',
            detail: res.ok
              ? `HTTP ${res.status} | النوع: ${res.ct} | الرابط: ${res.finalUrl}`
              : `${res.diagnosis.title}: ${res.diagnosis.cause}`,
            actionText: res.ok
              ? 'الحلقة تستجيب بنجاح وجاهزة للتشغيل.'
              : res.diagnosis.action
          });
        }
      } catch (e) {
        this.addCard(frag, {
          title: `🍿 فحص مسلسل: ${sampleSeries.name}`,
          badge: 'فشل جلب الحلقات',
          status: 'FAIL',
          detail: e.message,
          actionText: 'تأكد من استجابة get_series_info على السيرفر.'
        });
      }
    }

    resultsBox.innerHTML = '';
    resultsBox.appendChild(frag);
  },

  async inspectCustomUrl() {
    const inp = document.getElementById('diag-custom-url');
    const out = document.getElementById('diag-custom-result');
    if (!inp || !out) return;
    const raw = inp.value.trim();
    if (!raw) {
      if (window.PlayerApp) PlayerApp.showToast('يرجى لصق رابط البث أو الفيديو أولاً.');
      return;
    }

    out.innerHTML = '<div class="diag-card"><div class="diag-card-title" style="color:var(--cyan-neon);">⏳ جاري فحص الرابط المخصص...</div></div>';
    const res = await this.probeStreamUrl(raw, 'custom');
    out.innerHTML = '';
    this.addCard(out, {
      title: 'نتيجة فحص الرابط المخصص',
      badge: res.ok ? `صالح (${res.ms}ms)` : res.diagnosis.code,
      status: res.ok ? 'PASS' : 'FAIL',
      detail: res.ok
        ? `HTTP ${res.status} | النوع: ${res.ct} | البداية: ${res.headSnippet || 'Binary'} | النهائي: ${res.finalUrl}`
        : `${res.diagnosis.title}\n${res.diagnosis.cause}`,
      actionText: res.ok
        ? 'الرابط يعمل بشكل سليم؛ اضغط "▶️ تشغيل" لتجربته في المشغل.'
        : res.diagnosis.action
    });
  },

  playCustomUrl() {
    const inp = document.getElementById('diag-custom-url');
    const raw = inp ? inp.value.trim() : '';
    if (!raw) {
      if (window.PlayerApp) PlayerApp.showToast('يرجى إدخال رابط البث أو الفيديو أولاً.');
      return;
    }
    if (window.PlayerApp) {
      PlayerApp.playStream({
        stream_id: 'custom_' + Date.now(),
        name: 'اختبار رابط مخصص',
        category_name: 'فحص وتشغيل مباشر',
        direct_url: raw
      }, [], true);
    }
  },

  copyDiagnosticReport() {
    const plat = (window.PWAManager && PWAManager.platform) || 'web';
    const refMeta = document.querySelector('meta[name="referrer"]')?.getAttribute('content') || 'default';
    const hlsVer = (window.Hls && Hls.version) ? Hls.version : 'N/A';
    const lines = [
      '=== NBox IPTV Pro v4.2.4 — تقرير كشف الأخطاء المفصّل ===',
      `التاريخ: ${new Date().toISOString()}`,
      `الواجهة: ${window.location.href} | المنصة: ${plat} (${window.innerWidth}x${window.innerHeight})`,
      `المتصفح: ${navigator.userAgent}`,
      `السيرفر: ${XtreamClient.serverUrl || 'غير مسجل'} | Hls.js: ${hlsVer} | ReferrerMeta: ${refMeta}`,
      `المستخدم: ${XtreamClient.username || 'غير مسجل'} | الأجهزة: ${XtreamClient.userInfo ? `${XtreamClient.userInfo.active_cons}/${XtreamClient.userInfo.max_connections}` : 'N/A'}`,
      `صيغة البث المختارة: ${XtreamClient.streamFormat}`,
      '--- آخر سجلات التشغيل ---'
    ];
    this.logs.slice(0, 10).forEach((l, idx) => {
      lines.push(`[${idx + 1}] ${l.time} | ${l.mediaName || ''} (${l.mediaType || ''}) | ${l.status} | ${l.url} | ${l.diagnosis ? `${l.diagnosis.code}: ${l.diagnosis.title}` : l.detail || ''}`);
      if (Array.isArray(l.trace) && l.trace.length > 0 && l.status === 'FAIL') {
        l.trace.forEach((t, ti) => {
          const extra = [
            t.finalUrl && t.finalUrl !== t.url ? `final=${t.finalUrl}` : '',
            t.detailUrl ? `sub=${t.detailUrl}` : '',
            t.ms ? `${t.ms}ms` : ''
          ].filter(Boolean).join(' | ');
          lines.push(`    -> محاولة ${ti + 1} [${t.engine}${t.isRelay ? '/relay' : ''}]: ${t.url} | HTTP ${t.httpStatus || 0} | ${t.errorMsg || ''}${extra ? ' | ' + extra : ''}`);
        });
      }
    });
    const text = lines.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text)
        .then(() => PlayerApp && PlayerApp.showToast('✅ تم نسخ تقرير كشف الأخطاء إلى الحافظة'))
        .catch(() => PlayerApp && PlayerApp.showToast('تعذر النسخ التلقائي — يمكنك تحديد النص يدوياً'));
    }
  }
};
