/**
 * Linkbio - Client-side Script
 * 
 * 主な機能:
 * 1. 全画面クリック＆スクロール操作で即座に指定URLへ遷移 (body[data-click-anywhere-url] 指定時)
 * 2. リンククリックイベントの計測 (GoatCounter等と連携、表示中テーマも記録)
 * 3. 画像読み込みエラー時の自動フォールバック処理
 */

(function () {
  'use strict';

  function getActiveTheme() {
    return document.documentElement.getAttribute('data-active-theme') || 'card';
  }

  function init() {
    initClickAnywhere();
    initLinkTracking();
    initImageFallbacks();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  /**
   * 画面のどこをクリックしても・スクロールしようとしても即座に指定URLへ遷移させる処理
   */
  function initClickAnywhere() {
    if (!document.body) return;
    var targetUrl = document.body.getAttribute('data-click-anywhere-url');
    if (!targetUrl || targetUrl === '#') return;

    document.documentElement.classList.add('is-click-anywhere');
    document.body.classList.add('is-click-anywhere');
    var profileId = document.body.getAttribute('data-profile-id') || 'unknown';
    var isNavigating = false;

    function triggerRedirect(reason, e) {
      if (e && e.cancelable) e.preventDefault();
      if (e) e.stopPropagation();
      if (isNavigating) return;

      isNavigating = true;
      trackClickEvent(profileId, reason, targetUrl, 0);
      window.location.href = targetUrl;
    }

    var overlay = document.querySelector('.click-anywhere-overlay');
    if (overlay) {
      overlay.addEventListener('click', function (e) {
        if (typeof e.button === 'number' && e.button !== 0) return;
        if (isNavigating) {
          e.preventDefault();
          return;
        }
        isNavigating = true;
        trackClickEvent(profileId, 'click-anywhere', targetUrl, 0);
      });
    }

    document.addEventListener(
      'click',
      function (e) {
        // オーバーレイのネイティブ <a> 遷移は邪魔せずブラウザに任せる
        if (e.target && e.target.closest && e.target.closest('.click-anywhere-overlay')) {
          return;
        }
        // 右クリック・中クリック等は除外
        if (typeof e.button === 'number' && e.button !== 0) return;
        triggerRedirect('click-anywhere', e);
      },
      true
    );

    // PCのホイール／トラックパッドでのスクロール操作で即遷移
    window.addEventListener(
      'wheel',
      function (e) {
        triggerRedirect('scroll-wheel', e);
      },
      { passive: false, capture: true }
    );

    // スマホのスワイプ／スクロール操作を禁止しつつ指が動いたら即遷移
    var touchStartX = null;
    var touchStartY = null;

    document.addEventListener(
      'touchstart',
      function (e) {
        if (e.touches && e.touches.length > 0) {
          touchStartX = e.touches[0].clientX;
          touchStartY = e.touches[0].clientY;
        }
      },
      { passive: true, capture: true }
    );

    document.addEventListener(
      'touchmove',
      function (e) {
        if (e.cancelable) e.preventDefault();
        if (touchStartX === null || touchStartY === null || !e.touches || !e.touches.length) {
          triggerRedirect('scroll-touch', e);
          return;
        }
        var dx = Math.abs(e.touches[0].clientX - touchStartX);
        var dy = Math.abs(e.touches[0].clientY - touchStartY);
        if (dx >= 6 || dy >= 6) {
          triggerRedirect('scroll-touch', e);
        }
      },
      { passive: false, capture: true }
    );

    // 万が一スクロールイベントが発生した場合も即遷移
    window.addEventListener(
      'scroll',
      function (e) {
        if (window.scrollX !== 0 || window.scrollY !== 0) {
          window.scrollTo(0, 0);
        }
        triggerRedirect('scroll-event', e);
      },
      { passive: false, capture: true }
    );

    // キーボードの矢印キー・Space・PageUp/PageDownでのスクロール操作でも即遷移
    var scrollKeys = {
      ArrowDown: true,
      ArrowUp: true,
      PageDown: true,
      PageUp: true,
      Space: true,
      ' ': true,
      Home: true,
      End: true
    };
    window.addEventListener(
      'keydown',
      function (e) {
        if (scrollKeys[e.key] || scrollKeys[e.code]) {
          triggerRedirect('scroll-key', e);
        }
      },
      true
    );
  }

  /**
   * リンククリック計測
   * 各リンク（16:9画像および下部のボタン）のクリックを検知してイベントを送信
   */
  function initLinkTracking() {
    var linkCards = document.querySelectorAll('.link-card');
    if (!linkCards.length) return;

    var profileId = document.body.getAttribute('data-profile-id') || 'unknown';

    linkCards.forEach(function (card, index) {
      var linkTitle = card.getAttribute('data-link-title') || ('Link ' + (index + 1));
      var linkUrl = card.getAttribute('data-link-url') || '';
      var anchors = card.querySelectorAll('a[href]');

      anchors.forEach(function (anchor) {
        anchor.addEventListener('click', function () {
          trackClickEvent(profileId, linkTitle, linkUrl, index + 1);
        });
      });
    });
  }

  /**
   * クリックイベントの送信処理（A/Bテスト用に表示中のテーマ名も含めて記録）
   */
  function trackClickEvent(profileId, linkTitle, linkUrl, linkOrder) {
    var activeTheme = getActiveTheme();

    // 1. GoatCounter 連携
    if (window.goatcounter && typeof window.goatcounter.count === 'function') {
      var eventPath = 'click/' + profileId + '/' + activeTheme + '/' + slugify(linkTitle);
      window.goatcounter.count({
        path: eventPath,
        title: 'Click [' + activeTheme + ']: ' + linkTitle + ' (' + profileId + ')',
        event: true
      });
    }

    // 2. Google Analytics (gtag) が導入されている場合の自動フォールバック
    if (typeof window.gtag === 'function') {
      window.gtag('event', 'link_click', {
        event_category: 'Linkbio',
        event_label: linkTitle,
        profile_id: profileId,
        theme: activeTheme,
        destination_url: linkUrl,
        link_order: linkOrder
      });
    }

    // 3. 開発環境やコンソール確認用デバッグログ（ローカル時のみ）
    if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
      console.log('[Linkbio Analytics] Click tracked:', {
        profileId: profileId,
        theme: activeTheme,
        title: linkTitle,
        url: linkUrl,
        order: linkOrder
      });
    }
  }

  /**
   * 画像読み込み失敗時のフォールバック処理
   */
  function initImageFallbacks() {
    var images = document.querySelectorAll('.link-image, .profile-avatar, .news-hero-image, .gf-preview-image');
    images.forEach(function (img) {
      if (img.complete && img.naturalWidth === 0) {
        handleImageError(img);
      } else {
        img.addEventListener('error', function () {
          handleImageError(img);
        });
      }
    });
  }

  function handleImageError(img) {
    var wrapper = img.closest('.link-image-wrapper, .news-hero-image-wrap, .gf-preview-media') || img.parentElement;
    if (wrapper) {
      wrapper.classList.add('is-fallback');
    }
  }

  /**
   * 文字列をイベントパス用の安全なスラッグに変換
   */
  function slugify(text) {
    if (!text) return 'link';
    return encodeURIComponent(
      text.trim().toLowerCase().replace(/[\s\t\n]+/g, '-').replace(/[^\w\-\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/g, '')
    ).substring(0, 40);
  }

})();
