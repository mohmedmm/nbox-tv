/**
 * NBox IPTV Pro - Smart TV & PWA Installation Manager
 * - Handles native beforeinstallprompt on Chrome/Edge/Android/Samsung Internet.
 * - Detects Samsung Tizen & LG webOS Smart TV browsers and offers 1-click Fullscreen
 *   plus tailored Add-to-Home instructions.
 */
window.PWAManager = {
  deferredPrompt: null,
  platform: 'web',

  detectPlatform() {
    const ua = navigator.userAgent || '';
    if (/Tizen|SMART-TV|SamsungBrowser.*TV/i.test(ua)) return 'samsung_tv';
    if (/Web0S|webOS|NetCast|LG Browser/i.test(ua)) return 'lg_tv';
    if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
    if (/Android/i.test(ua)) return 'android';
    return 'desktop';
  },

  isStandalone() {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      window.navigator.standalone === true
    );
  },

  init() {
    this.platform = this.detectPlatform();
    const badge = document.getElementById('brand-platform-badge');
    if (badge) {
      const labels = {
        samsung_tv: 'Samsung Smart TV',
        lg_tv: 'LG webOS Smart TV',
        android: 'Android & Smart TV',
        ios: 'iOS Web App',
        desktop: 'Smart TV & Web PWA'
      };
      badge.textContent = labels[this.platform] || 'Smart TV PWA';
    }

    if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost')) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js', { scope: './' })
          .then(() => console.log('[PWA] Service Worker active.'))
          .catch((err) => console.warn('[PWA] SW registration skipped:', err));
      });
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredPrompt = e;
      this.showInstallBanner(true);
    });

    window.addEventListener('appinstalled', () => {
      this.deferredPrompt = null;
      this.hideInstallBanner();
      if (window.PlayerApp) PlayerApp.showToast('✅ تم تثبيت NBox IPTV Pro كتطبيق على جهازك بنجاح!');
    });

    if (!this.isStandalone() && sessionStorage.getItem('nbox_install_bar_closed') !== '1') {
      if (this.platform === 'samsung_tv' || this.platform === 'lg_tv' || this.platform === 'ios') {
        this.showInstallBanner(false);
      }
    }
  },

  showInstallBanner(hasNativePrompt) {
    const banner = document.getElementById('pwa-install-banner');
    const titleEl = document.getElementById('pwa-banner-title');
    const installBtn = document.getElementById('pwa-btn-install');
    const fsBtn = document.getElementById('pwa-btn-fullscreen');
    if (!banner) return;

    if (hasNativePrompt) {
      titleEl.textContent = '📲 ثبّت NBox IPTV Pro كتطبيق رسمي على شاشتك للوصول السريع والأداء الكامل';
      installBtn.textContent = '⬇️ تثبيت التطبيق الآن';
    } else if (this.platform === 'samsung_tv') {
      titleEl.textContent = '📺 شاشة سامسونج: فعّل وضع ملء الشاشة أو ثبّت التطبيق على الشاشة الرئيسية';
      installBtn.textContent = '📌 تثبيت على سامسونج';
    } else if (this.platform === 'lg_tv') {
      titleEl.textContent = '📺 شاشة LG: فعّل وضع ملء الشاشة أو أضف التطبيق للشاشة الرئيسية';
      installBtn.textContent = '📌 تثبيت على LG';
    } else if (this.platform === 'ios') {
      titleEl.textContent = '📱 أضف NBox IPTV Pro للشاشة الرئيسية ليعمل كتطبيق كامل';
      installBtn.textContent = '📌 طريقة التثبيت';
    }

    if (fsBtn) {
      fsBtn.style.display = this.platform === 'ios' ? 'none' : 'inline-flex';
    }
    banner.style.display = 'flex';
  },

  hideInstallBanner() {
    const banner = document.getElementById('pwa-install-banner');
    if (banner) banner.style.display = 'none';
    sessionStorage.setItem('nbox_install_bar_closed', '1');
  },

  async triggerInstall() {
    if (this.deferredPrompt) {
      this.deferredPrompt.prompt();
      const choice = await this.deferredPrompt.userChoice;
      if (choice && choice.outcome === 'accepted') {
        this.hideInstallBanner();
      }
      this.deferredPrompt = null;
      return;
    }
    this.openInstallGuide();
  },

  openInstallGuide() {
    const guideEl = document.getElementById('pwa-guide-body');
    if (guideEl) {
      if (this.platform === 'samsung_tv') {
        guideEl.innerHTML = `
          <p><strong style="color:#fff;">تثبيت وتشغيل NBox IPTV Pro v4.2 على شاشات Samsung (Tizen):</strong></p>
          <p>1. افتح متصفح الشاشة (Internet) وافتح رابط الموقع: <strong dir="ltr" style="color:#00f0ff;">https://tv.nbox.ly</strong>.</p>
          <p>2. اضغط على أيقونة <strong>النجمة (★)</strong> أو <strong>القائمة (☰)</strong> في أعلى المتصفح واختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong> أو المفضلة السريعة.</p>
          <p>3. اضغط زر <strong>ملء الشاشة (⛶)</strong> لإخفاء أشرطة المتصفح، واستخدم أرقام الريموت (0–9) أو CH+/CH- للتبديل الفوري.</p>
        `;
      } else if (this.platform === 'lg_tv') {
        guideEl.innerHTML = `
          <p><strong style="color:#fff;">تثبيت وتشغيل NBox IPTV Pro v4.2 على شاشات LG (webOS):</strong></p>
          <p>1. افتح تطبيق <strong>Web Browser</strong> في شاشة LG وافتح رابط الموقع: <strong dir="ltr" style="color:#00f0ff;">https://tv.nbox.ly</strong>.</p>
          <p>2. اضغط أيقونة <strong>القائمة (⋮)</strong> أو <strong>النجمة (★)</strong> أعلى المتصفح ثم اختر <strong>إضافة إلى الصفحة الرئيسية / الإشارات المرجعية</strong>.</p>
          <p>3. اضغط زر <strong>ملء الشاشة (⛶)</strong> واستخدم الريموت السحري (Magic Remote) أو الأسهم والأرقام (0–9).</p>
        `;
      } else if (this.platform === 'ios') {
        guideEl.innerHTML = `
          <p><strong style="color:#fff;">تثبيت التطبيق على iPhone / iPad:</strong></p>
          <p>1. اضغط على زر <strong>المشاركة (Share ⬆)</strong> أسفل متصفح Safari.</p>
          <p>2. اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.</p>
        `;
      } else {
        guideEl.innerHTML = `
          <p><strong style="color:#fff;">تثبيت التطبيق كتطبيق مستقل (PWA):</strong></p>
          <p>1. اضغط على أيقونة التثبيت <strong>(⬇️ / ⊕)</strong> في شريط عنوان المتصفح بالأعلى.</p>
          <p>2. أو افتح قائمة المتصفح (⋮) واختر <strong>تثبيت التطبيق (Install App)</strong>.</p>
          <p>3. لشاشات Samsung وLG أضف الرابط إلى الشاشة الرئيسية وفعّل زر <strong>ملء الشاشة (⛶)</strong>.</p>
        `;
      }
    }
    if (window.App) App.openModal('modal-install-guide');
  },

  toggleFullscreen() {
    const docEl = document.documentElement;
    if (!document.fullscreenElement && !document.webkitFullscreenElement) {
      const req = docEl.requestFullscreen || docEl.webkitRequestFullscreen || docEl.msRequestFullscreen;
      if (req) {
        const res = req.call(docEl);
        if (res && res.catch) res.catch(() => {});
      }
    } else {
      const exit = document.exitFullscreen || document.webkitExitFullscreen || document.msExitFullscreen;
      if (exit) {
        const res = exit.call(document);
        if (res && res.catch) res.catch(() => {});
      }
    }
  }
};
