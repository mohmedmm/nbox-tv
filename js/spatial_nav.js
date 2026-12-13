/**
 * NBox IPTV Pro - Universal Smart TV Spatial Navigation Engine
 * Supports Samsung Tizen (10009 Back, 10182 Exit), LG webOS (461 Back, Magic Remote),
 * Android TV, Desktop Keyboards, and Touch.
 * Fixes KeyCode 19 (Pause vs D-Pad Up) collision & eliminates back-handler stack leaks.
 */
class SpatialNavigator {
  constructor() {
    this.currentFocused = null;
    this.colorKeyHandlers = { red: null, green: null, yellow: null, blue: null };
    this.init();
  }

  init() {
    window.addEventListener('keydown', (e) => this.handleKeyDown(e));

    document.addEventListener('mouseover', (e) => {
      const target = e.target.closest('.nav-item');
      if (target && this.isElementVisible(target)) {
        this.setFocus(target, false);
      }
    });

    document.addEventListener('cursorStateChange', (e) => {
      if (e.detail && !e.detail.visibility && this.currentFocused) {
        this.setFocus(this.currentFocused, false);
      }
    });
  }

  isElementVisible(el) {
    if (!el || el.offsetParent === null) return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  }

  getFocusableElements() {
    const activeModal = document.querySelector('.modal-overlay.active');
    if (activeModal) {
      return Array.from(activeModal.querySelectorAll('.nav-item')).filter((el) => this.isElementVisible(el));
    }

    const activeDrawer = document.querySelector('.player-channel-drawer.open');
    if (activeDrawer) {
      return Array.from(activeDrawer.querySelectorAll('.nav-item')).filter((el) => this.isElementVisible(el));
    }

    const playerScreen = document.querySelector('.player-screen.active');
    if (playerScreen) {
      const osd = document.getElementById('player-osd');
      if (osd && !osd.classList.contains('hidden')) {
        return Array.from(osd.querySelectorAll('.nav-item')).filter((el) => this.isElementVisible(el));
      }
      return [];
    }

    let elements = [];
    const installBanner = document.getElementById('pwa-install-banner');
    if (installBanner && this.isElementVisible(installBanner)) {
      elements = elements.concat(Array.from(installBanner.querySelectorAll('.nav-item')));
    }
    const header = document.querySelector('.app-header');
    if (header) elements = elements.concat(Array.from(header.querySelectorAll('.nav-item')));
    const activeScreen = document.querySelector('.screen.active');
    if (activeScreen) elements = elements.concat(Array.from(activeScreen.querySelectorAll('.nav-item')));

    return elements.filter((el) => this.isElementVisible(el));
  }

  setFocus(el, shouldScroll = true) {
    if (!el) return;
    if (this.currentFocused && this.currentFocused !== el) {
      this.currentFocused.classList.remove('focused');
      this.currentFocused.blur();
    }
    this.currentFocused = el;
    el.classList.add('focused');
    try {
      el.focus({ preventScroll: !shouldScroll });
    } catch {
      el.focus();
    }

    if (shouldScroll) {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    }
  }

  handleKeyDown(e) {
    const keyCode = e.keyCode || e.which;
    const key = e.key || '';
    const isInput = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');

    // Samsung Tizen Exit Key (10182)
    if (keyCode === 10182) {
      e.preventDefault();
      if (window.App) App.openModal('modal-exit');
      return;
    }

    // Back Keys: Samsung Tizen (10009), LG webOS (461), Android (4), Escape (27), Backspace
    if (
      keyCode === 10009 || keyCode === 461 || keyCode === 4 || keyCode === 27 ||
      key === 'Escape' || key === 'GoBack' || key === 'XF86Back' ||
      (keyCode === 8 && !isInput)
    ) {
      e.preventDefault();
      this.triggerBack();
      return;
    }

    // Fullscreen Video Player Remote Controls
    if (window.PlayerApp && PlayerApp.isActive) {
      if (keyCode === 427 || keyCode === 166 || keyCode === 33 || key === 'ChannelUp') {
        e.preventDefault();
        PlayerApp.prevChannel();
        return;
      }
      if (keyCode === 428 || keyCode === 167 || keyCode === 34 || key === 'ChannelDown') {
        e.preventDefault();
        PlayerApp.nextChannel();
        return;
      }

      if (keyCode === 10252 || keyCode === 179 || keyCode === 85 || key === 'MediaPlayPause') {
        e.preventDefault();
        PlayerApp.togglePlayPause();
        return;
      }
      if (keyCode === 415 || key === 'MediaPlay') {
        e.preventDefault();
        if (PlayerApp.videoEl && PlayerApp.videoEl.paused) PlayerApp.togglePlayPause();
        return;
      }
      if (keyCode === 19 || key === 'MediaPause') {
        e.preventDefault();
        if (PlayerApp.videoEl && !PlayerApp.videoEl.paused) PlayerApp.togglePlayPause();
        return;
      }
      if (keyCode === 413 || keyCode === 86 || key === 'MediaStop') {
        e.preventDefault();
        PlayerApp.stopAndClose();
        return;
      }
      if (keyCode === 417 || key === 'MediaFastForward') {
        e.preventDefault();
        PlayerApp.seekRelative(15);
        return;
      }
      if (keyCode === 412 || key === 'MediaRewind') {
        e.preventDefault();
        PlayerApp.seekRelative(-15);
        return;
      }
      if (keyCode === 457 || key === 'Info') {
        e.preventDefault();
        PlayerApp.showOSD();
        return;
      }

      if (PlayerApp.mediaType === 'live' && ((keyCode >= 48 && keyCode <= 57) || (keyCode >= 96 && keyCode <= 105))) {
        e.preventDefault();
        const digit = keyCode >= 96 ? keyCode - 96 : keyCode - 48;
        PlayerApp.jumpToChannelDigit(digit);
        return;
      }

      if (!PlayerApp.isDrawerOpen() && !PlayerApp.isOsdVisible()) {
        if (key === 'ArrowUp' || keyCode === 38) {
          e.preventDefault();
          PlayerApp.prevChannel();
          return;
        }
        if (key === 'ArrowDown' || keyCode === 40) {
          e.preventDefault();
          PlayerApp.nextChannel();
          return;
        }
        if (key === 'ArrowLeft' || keyCode === 37) {
          e.preventDefault();
          if (PlayerApp.mediaType !== 'live') PlayerApp.seekRelative(-10);
          else PlayerApp.showOSD();
          return;
        }
        if (key === 'ArrowRight' || keyCode === 39) {
          e.preventDefault();
          if (PlayerApp.mediaType !== 'live') PlayerApp.seekRelative(10);
          else PlayerApp.showOSD();
          return;
        }
        if (key === 'Enter' || keyCode === 13 || keyCode === 23) {
          e.preventDefault();
          PlayerApp.showOSD();
          const playBtn = document.getElementById('osd-btn-playpause');
          if (playBtn) this.setFocus(playBtn, false);
          return;
        }
      } else if (PlayerApp.isOsdVisible()) {
        PlayerApp.showOSD();
      }
    }

    // Smart TV Color Keys
    if (keyCode === 403 && this.colorKeyHandlers.red) { e.preventDefault(); this.colorKeyHandlers.red(); return; }
    if (keyCode === 404 && this.colorKeyHandlers.green) { e.preventDefault(); this.colorKeyHandlers.green(); return; }
    if (keyCode === 405 && this.colorKeyHandlers.yellow) { e.preventDefault(); this.colorKeyHandlers.yellow(); return; }
    if (keyCode === 406 && this.colorKeyHandlers.blue) { e.preventDefault(); this.colorKeyHandlers.blue(); return; }

    // Enter / OK
    if (key === 'Enter' || keyCode === 13 || keyCode === 23 || keyCode === 66) {
      if (this.currentFocused && this.isElementVisible(this.currentFocused) && !isInput) {
        e.preventDefault();
        this.currentFocused.click();
      }
      return;
    }

    // Standard Arrow D-Pad Navigation
    let direction = null;
    if (key === 'ArrowLeft' || keyCode === 37) direction = 'left';
    else if (key === 'ArrowUp' || keyCode === 38) direction = 'up';
    else if (key === 'ArrowRight' || keyCode === 39) direction = 'right';
    else if (key === 'ArrowDown' || keyCode === 40) direction = 'down';

    if (direction) {
      if (isInput && (direction === 'left' || direction === 'right')) return;
      e.preventDefault();
      this.navigate(direction);
    }
  }

  triggerBack() {
    const activeModal = document.querySelector('.modal-overlay.active');
    if (activeModal) {
      if (activeModal.id === 'modal-disclaimer') return;
      if (window.App) App.closeModal(activeModal.id);
      return;
    }

    if (window.PlayerApp && PlayerApp.isActive) {
      PlayerApp.handleBack();
      return;
    }

    if (window.App && typeof App.handleBack === 'function') {
      App.handleBack();
    }
  }

  navigate(direction) {
    const candidates = this.getFocusableElements();
    if (candidates.length === 0) return;

    if (!this.currentFocused || !candidates.includes(this.currentFocused)) {
      this.setFocus(candidates[0]);
      return;
    }

    const currentRect = this.currentFocused.getBoundingClientRect();
    let bestCandidate = null;
    let minDistance = Infinity;

    for (const el of candidates) {
      if (el === this.currentFocused) continue;
      const rect = el.getBoundingClientRect();

      let isEligible = false;
      let primaryDiff = 0;
      let secondaryDiff = 0;

      switch (direction) {
        case 'left':
          if (rect.right <= currentRect.left + 8) {
            isEligible = true;
            primaryDiff = currentRect.left - rect.right;
            secondaryDiff = Math.abs((rect.top + rect.bottom) / 2 - (currentRect.top + currentRect.bottom) / 2);
          }
          break;
        case 'right':
          if (rect.left >= currentRect.right - 8) {
            isEligible = true;
            primaryDiff = rect.left - currentRect.right;
            secondaryDiff = Math.abs((rect.top + rect.bottom) / 2 - (currentRect.top + currentRect.bottom) / 2);
          }
          break;
        case 'up':
          if (rect.bottom <= currentRect.top + 8) {
            isEligible = true;
            primaryDiff = currentRect.top - rect.bottom;
            secondaryDiff = Math.abs((rect.left + rect.right) / 2 - (currentRect.left + currentRect.right) / 2);
          }
          break;
        case 'down':
          if (rect.top >= currentRect.bottom - 8) {
            isEligible = true;
            primaryDiff = rect.top - currentRect.bottom;
            secondaryDiff = Math.abs((rect.left + rect.right) / 2 - (currentRect.left + currentRect.right) / 2);
          }
          break;
      }

      if (isEligible) {
        const distance = primaryDiff + secondaryDiff * 2.2;
        if (distance < minDistance) {
          minDistance = distance;
          bestCandidate = el;
        }
      }
    }

    if (bestCandidate) this.setFocus(bestCandidate);
  }
}

window.SpatialNav = new SpatialNavigator();
