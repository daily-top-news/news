/**
 * Linkbio - Static Site Generator (build.js)
 * 
 * 外部依存関係ゼロ（Node.js標準のfsとpathのみ）で動作します。
 * GitHub Actions および ローカル環境の両方で高速かつ安全に静的HTMLを生成します。
 * 
 * 主な機能:
 * - CSS / JS のインライン埋め込み＋画像プリロードによる超高速表示
 * - トリプルデザイン（card / news / gofile）の URL パラメータ (?t=news / ?t=card / ?t=gofile / ?t=random) 切替＆A/Bテスト
 * - ビルド時の画像リンク切れ・設定不備の自動チェック
 * - 公開URL一覧の出力（SNS投稿コピペ用）
 */

const fs = require('fs');
const path = require('path');

// ルートパス
const ROOT_DIR = __dirname;
const CONFIG_PATH = path.join(ROOT_DIR, 'config.js');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const TEMPLATE_PROFILE_PATH = path.join(ROOT_DIR, 'template.html');
const TEMPLATE_NEWS_PATH = path.join(ROOT_DIR, 'template-news.html');
const TEMPLATE_GOFILE_PATH = path.join(ROOT_DIR, 'template-gofile.html');
const TEMPLATE_INDEX_PATH = path.join(ROOT_DIR, 'template-index.html');
const TEMPLATE_404_PATH = path.join(ROOT_DIR, '404.html');
const STYLE_CARD_PATH = path.join(ROOT_DIR, 'assets', 'css', 'style.css');
const STYLE_NEWS_PATH = path.join(ROOT_DIR, 'assets', 'css', 'news.css');
const STYLE_GOFILE_PATH = path.join(ROOT_DIR, 'assets', 'css', 'gofile.css');
const SCRIPT_MAIN_PATH = path.join(ROOT_DIR, 'assets', 'js', 'main.js');

const VALID_THEMES = new Set(['card', 'news', 'gofile', 'random']);

/**
 * Gofile.io 本家と同一の OGP / Twitter Card メタ情報
 */
const GOFILE_OFFICIAL_OGP = {
  title: 'Gofile — Cloud Storage Made Simple',
  metaDescription: "Secure, fast and free cloud storage solution. Upload and share files instantly with Gofile's simple cloud storage platform.",
  themeColor: '#162036',
  ogType: 'website',
  ogSiteName: 'Gofile',
  ogLocale: 'en_US',
  ogTitle: 'Gofile — Cloud Storage Made Simple',
  ogDescription: 'Secure, fast and free cloud storage solution. Upload and share files instantly.',
  ogImage: 'https://gofile.io/assets/img/logo-small-og.png',
  ogImageWidth: '300',
  ogImageHeight: '300',
  ogImageAlt: 'Gofile logo',
  twitterCard: 'summary',
  twitterSite: '@Gofile_io',
};

/**
 * <head> 内の description / OGP / Twitter Card メタタグを生成
 */
function buildHeadMetaTags({ isGofileOgp, canonicalUrl, siteTitle, ogType, ogTitle, ogDescription, ogImageUrl }) {
  const safeCanonical = escapeHtml(canonicalUrl);
  if (isGofileOgp) {
    return `<meta name="description" content="${escapeHtml(GOFILE_OFFICIAL_OGP.metaDescription)}">
  <meta name="theme-color" content="${escapeHtml(GOFILE_OFFICIAL_OGP.themeColor)}">
  <link rel="canonical" href="${safeCanonical}">

  <!-- Open Graph (Gofile.io 同一設定) -->
  <meta property="og:type" content="${escapeHtml(GOFILE_OFFICIAL_OGP.ogType)}">
  <meta property="og:site_name" content="${escapeHtml(GOFILE_OFFICIAL_OGP.ogSiteName)}">
  <meta property="og:locale" content="${escapeHtml(GOFILE_OFFICIAL_OGP.ogLocale)}">
  <meta property="og:title" content="${escapeHtml(GOFILE_OFFICIAL_OGP.ogTitle)}">
  <meta property="og:description" content="${escapeHtml(GOFILE_OFFICIAL_OGP.ogDescription)}">
  <meta property="og:url" content="${safeCanonical}">
  <meta property="og:image" content="${escapeHtml(GOFILE_OFFICIAL_OGP.ogImage)}">
  <meta property="og:image:width" content="${escapeHtml(GOFILE_OFFICIAL_OGP.ogImageWidth)}">
  <meta property="og:image:height" content="${escapeHtml(GOFILE_OFFICIAL_OGP.ogImageHeight)}">
  <meta property="og:image:alt" content="${escapeHtml(GOFILE_OFFICIAL_OGP.ogImageAlt)}">

  <!-- Twitter / X Cards (Gofile.io 同一設定) -->
  <meta name="twitter:card" content="${escapeHtml(GOFILE_OFFICIAL_OGP.twitterCard)}">
  <meta name="twitter:site" content="${escapeHtml(GOFILE_OFFICIAL_OGP.twitterSite)}">
  <meta name="twitter:title" content="${escapeHtml(GOFILE_OFFICIAL_OGP.ogTitle)}">
  <meta name="twitter:description" content="${escapeHtml(GOFILE_OFFICIAL_OGP.ogDescription)}">
  <meta name="twitter:image" content="${escapeHtml(GOFILE_OFFICIAL_OGP.ogImage)}">`;
  }

  return `<meta name="description" content="${ogDescription}">
  <link rel="canonical" href="${safeCanonical}">

  <!-- Open Graph / Facebook / Discord / LINE -->
  <meta property="og:site_name" content="${siteTitle}">
  <meta property="og:type" content="${escapeHtml(ogType)}">
  <meta property="og:title" content="${ogTitle}">
  <meta property="og:description" content="${ogDescription}">
  <meta property="og:url" content="${safeCanonical}">
  <meta property="og:image" content="${escapeHtml(ogImageUrl)}">
  <meta property="og:image:alt" content="${ogTitle}">

  <!-- Twitter / X Cards -->
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${ogTitle}">
  <meta name="twitter:description" content="${ogDescription}">
  <meta name="twitter:image" content="${escapeHtml(ogImageUrl)}">`;
}

/**
 * HTML特殊文字のエスケープ（XSS対策）
 */
function escapeHtml(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 危険なURLスキームの検証とサニタイズ（URLインジェクション対策）
 */
function sanitizeUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '#';
  const trimmed = rawUrl.trim();
  // 許可するプロトコル: https, http, mailto, tel
  if (/^(https?:\/\/|mailto:|tel:)/i.test(trimmed)) {
    return trimmed;
  }
  // 相対パスの場合は安全とみなす
  if (/^(\.|\/|[a-zA-Z0-9_-])/i.test(trimmed) && !trimmed.toLowerCase().includes('javascript:') && !trimmed.toLowerCase().includes('data:') && !trimmed.toLowerCase().includes('vbscript:')) {
    return trimmed;
  }
  console.warn(`[Security Warning] Blocked potentially unsafe URL: ${rawUrl}`);
  return '#';
}

/**
 * 外部URLかどうか判定
 */
function isExternalUrl(str) {
  return typeof str === 'string' && /^https?:\/\//i.test(str.trim());
}

/**
 * 画像などの相対パスを解決するヘルパー
 */
function resolveAssetPath(src, relativeRoot) {
  if (!src || typeof src !== 'string') return '';
  const trimmed = src.trim();
  if (isExternalUrl(trimmed)) {
    return trimmed;
  }
  return relativeRoot + trimmed.replace(/^\/+/, '');
}

/**
 * ローカルアセット（画像など）の存在をチェックするヘルパー
 */
function checkLocalAssetExists(assetPath, label, warnings) {
  if (!assetPath || typeof assetPath !== 'string') return;
  const trimmed = assetPath.trim();
  if (!trimmed || isExternalUrl(trimmed)) return;
  const cleaned = trimmed.replace(/^\.?\//, '').split(/[?#]/)[0];
  if (!cleaned) return;
  const fullPath = path.join(ROOT_DIR, cleaned);
  if (!fs.existsSync(fullPath)) {
    warnings.push(`[画像なし] ${label}: "${assetPath}" が見つかりません`);
  }
}

/**
 * インライン埋め込み用の軽量CSSミニファイ（安全重視）
 */
function minifyCss(css) {
  if (!css || typeof css !== 'string') return '';
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '') // コメント除去
    .replace(/\r?\n/g, ' ')           // 改行をスペース化
    .replace(/\s{2,}/g, ' ')          // 連続空白を1つに
    .replace(/\s*([{}:;,>])\s*/g, '$1')
    .replace(/;}/g, '}')
    .replace(/<\/style/gi, '<\\/style')
    .trim();
}

/**
 * インライン埋め込み用の安全JS整形
 */
function prepareInlineJs(js) {
  if (!js || typeof js !== 'string') return '';
  return js.replace(/<\/script/gi, '<\\/script').trim();
}

/**
 * ニュース記事用の配信日時フォーマット
 */
function formatNewsDate(date) {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mi = String(date.getMinutes()).padStart(2, '0');
  return `${yyyy}/${mm}/${dd} ${hh}:${mi} 配信`;
}

/**
 * Gofileテーマ用の日付フォーマット (YYYY/MM/DD)
 */
function formatGofileDate(date) {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}/${mm}/${dd}`;
}

/**
 * SVG文字列を軽量な Data-URI ファビコンへ変換
 */
function buildFaviconDataUri(svg) {
  return 'data:image/svg+xml,' + encodeURIComponent(svg.replace(/\s+/g, ' ').trim());
}

/**
 * テーマ別ファビコン（追加ネットワーク通信ゼロのインラインSVG）
 */
const THEME_FAVICONS = {
  card: buildFaviconDataUri(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
      '<rect width="64" height="64" rx="16" fill="#16181f"/>' +
      '<rect x="2" y="2" width="60" height="60" rx="14" fill="none" stroke="#334155" stroke-width="4"/>' +
      '<path d="M22 42L42 22M26 22h16v16" fill="none" stroke="#f8fafc" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>'
  ),
  news: buildFaviconDataUri(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
      '<rect width="64" height="64" rx="14" fill="#d9232e"/>' +
      '<text x="32" y="45" text-anchor="middle" font-family="sans-serif" font-size="38" font-weight="900" fill="#ffffff">速</text>' +
    '</svg>'
  ),
  gofile: buildFaviconDataUri(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
      '<rect width="64" height="64" rx="14" fill="#3b82f6"/>' +
      '<path d="M14 21a5 5 0 0 1 5-5h10l5 5h11a5 5 0 0 1 5 5v18a5 5 0 0 1-5 5H19a5 5 0 0 1-5-5V21z" fill="none" stroke="#ffffff" stroke-width="4.5" stroke-linejoin="round"/>' +
    '</svg>'
  ),
};

/**
 * scriptタグ内で安全にJSON文字列を埋め込むヘルパー
 */
function safeJsonForScript(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c');
}

/**
 * 描画前テーマ決定スクリプトを生成（テーマ・タブタイトル・ファビコンを同時切替）
 */
function createThemeInitScript(defaultPageTheme, themeTitles, themeFavicons) {
  const safeDefault = VALID_THEMES.has(defaultPageTheme) ? defaultPageTheme : 'card';
  return `<script>(function(){var d=${safeJsonForScript(safeDefault)},titles=${safeJsonForScript(themeTitles || {})},icons=${safeJsonForScript(themeFavicons || {})},q="";try{var s=location.search||"";if(typeof URLSearchParams==="function"){var p=new URLSearchParams(s);q=(p.get("t")||p.get("theme")||"").toLowerCase();}if(!q){var m1=s.match(/[?&](?:t|theme)=([^&#]+)/i);if(m1)q=decodeURIComponent(m1[1]).toLowerCase();}if(!q&&location.hash){var h=location.hash.replace(/^#/,"").toLowerCase();var m2=h.match(/^(?:(?:t|theme)=)?(news|card|gofile|random)$/);if(m2)q=m2[1];}}catch(e){}var mode=(q==="news"||q==="card"||q==="gofile"||q==="random")?q:d;var list=["card","news","gofile"];var t=(mode==="random")?list[Math.floor(Math.random()*3)]:mode;document.documentElement.setAttribute("data-active-theme",t);if(titles[t]){document.title=titles[t];}if(icons[t]){var el=document.getElementById("dynamic-favicon");if(el){el.setAttribute("href",icons[t]);}}})();</script>`;
}

/**
 * ディレクトリを再帰的にコピーするヘルパー
 */
function copyDirSync(src, dest) {
  if (!fs.existsSync(src)) return;
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(dest, { recursive: true });
  }
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirSync(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

/**
 * メインビルド処理
 */
function build() {
  const startTime = Date.now();
  const buildDate = new Date();
  const warnings = [];
  const publishedPages = [];

  console.log('----------------------------------------------------');
  console.log('🚀 Linkbio: 静的サイト生成を開始します...');
  console.log('----------------------------------------------------');

  // 1. 設定ファイルの読み込み
  if (!fs.existsSync(CONFIG_PATH)) {
    console.error(`❌ エラー: 設定ファイルが見つかりません: ${CONFIG_PATH}`);
    process.exit(1);
  }

  // キャッシュをクリアして読み込み
  delete require.cache[require.resolve(CONFIG_PATH)];
  const config = require(CONFIG_PATH);

  if (!config.pages || Object.keys(config.pages).length === 0) {
    console.error('❌ エラー: config.js 内に pages が定義されていません。');
    process.exit(1);
  }

  // 2. テンプレート・CSS・JSの読み込み（インライン化用）
  const templateProfile = fs.readFileSync(TEMPLATE_PROFILE_PATH, 'utf-8');
  const templateNews = fs.existsSync(TEMPLATE_NEWS_PATH) ? fs.readFileSync(TEMPLATE_NEWS_PATH, 'utf-8') : '';
  const templateGofile = fs.existsSync(TEMPLATE_GOFILE_PATH) ? fs.readFileSync(TEMPLATE_GOFILE_PATH, 'utf-8') : '';
  const templateIndex = fs.readFileSync(TEMPLATE_INDEX_PATH, 'utf-8');
  const template404 = fs.existsSync(TEMPLATE_404_PATH) ? fs.readFileSync(TEMPLATE_404_PATH, 'utf-8') : '';

  const rawCardCss = fs.existsSync(STYLE_CARD_PATH) ? fs.readFileSync(STYLE_CARD_PATH, 'utf-8') : '';
  const rawNewsCss = fs.existsSync(STYLE_NEWS_PATH) ? fs.readFileSync(STYLE_NEWS_PATH, 'utf-8') : '';
  const rawGofileCss = fs.existsSync(STYLE_GOFILE_PATH) ? fs.readFileSync(STYLE_GOFILE_PATH, 'utf-8') : '';
  const rawMainJs = fs.existsSync(SCRIPT_MAIN_PATH) ? fs.readFileSync(SCRIPT_MAIN_PATH, 'utf-8') : '';

  const minifiedCardCss = minifyCss(rawCardCss);
  const minifiedAllCss = minifyCss(`${rawCardCss}\n${rawNewsCss}\n${rawGofileCss}`);
  const inlineMainJs = prepareInlineJs(rawMainJs);

  // 3. dist ディレクトリの初期化
  if (fs.existsSync(DIST_DIR)) {
    fs.rmSync(DIST_DIR, { recursive: true, force: true });
  }
  fs.mkdirSync(DIST_DIR, { recursive: true });

  // 4. 静的アセットのコピー (assets, images) ※404.html互換や画像配信のため維持
  const assetsSrc = path.join(ROOT_DIR, 'assets');
  const imagesSrc = path.join(ROOT_DIR, 'images');
  if (fs.existsSync(assetsSrc)) {
    copyDirSync(assetsSrc, path.join(DIST_DIR, 'assets'));
  }
  if (fs.existsSync(imagesSrc)) {
    copyDirSync(imagesSrc, path.join(DIST_DIR, 'images'));
  }

  // 5. GitHub Pages用 .nojekyll の作成（Jekyllによるファイル除外を防止）
  fs.writeFileSync(path.join(DIST_DIR, '.nojekyll'), '', 'utf-8');

  // サイト基本情報の整理 & チェック
  const siteUrl = (config.site && config.site.url) ? config.site.url.replace(/\/+$/, '') : '';
  if (!siteUrl) {
    warnings.push('[サイト設定] site.url が空です。SNSでOGP画像を表示するには公開URLを設定してください。');
  }
  if (config.site && config.site.defaultOgImage) {
    checkLocalAssetExists(config.site.defaultOgImage, 'site.defaultOgImage', warnings);
  }

  const rawSiteTitle = (config.site && config.site.defaultTitle) || 'Linkbio';
  const rawSiteDescription = (config.site && config.site.defaultDescription) || 'プロフィールリンク集';
  const siteTitle = escapeHtml(rawSiteTitle);
  const siteDescription = escapeHtml(rawSiteDescription);
  const rawDefaultTheme = ((config.site && config.site.defaultTheme) || 'card').toLowerCase();
  if (!VALID_THEMES.has(rawDefaultTheme)) {
    warnings.push(`[サイト設定] site.defaultTheme "${rawDefaultTheme}" は無効です ("card" / "news" / "gofile" / "random" を指定してください)。`);
  }
  const defaultTheme = VALID_THEMES.has(rawDefaultTheme) ? rawDefaultTheme : 'card';

  // ページ省略記法（name と og.image だけでも量産できる共通デフォルト）
  const pageDefaults = (config.site && config.site.pageDefaults) || {};
  if (pageDefaults.profileImage) {
    checkLocalAssetExists(pageDefaults.profileImage, 'site.pageDefaults.profileImage', warnings);
  }
  if (pageDefaults.linkImage) {
    checkLocalAssetExists(pageDefaults.linkImage, 'site.pageDefaults.linkImage', warnings);
  }

  // 全画面クリック遷移設定の取得
  const globalClickAnywhere = (config.site && config.site.clickAnywhere) || {};
  const defaultClickAnywhereUrl = globalClickAnywhere.url || (config.urls && config.urls.tkl) || '';
  const isGlobalClickAnywhereEnabled = globalClickAnywhere.enabled !== false && !!defaultClickAnywhereUrl;
  if (globalClickAnywhere.enabled !== false && (!defaultClickAnywhereUrl || sanitizeUrl(defaultClickAnywhereUrl) === '#')) {
    warnings.push('[クリック遷移] site.clickAnywhere.url または urls.tkl が未設定・無効です。');
  }

  /**
   * ページごとの全画面クリック遷移先URLを解決
   */
  function resolveClickAnywhereUrl(page) {
    const setting = page && page.clickAnywhere;
    if (setting === false) return '';
    if (typeof setting === 'string') {
      const safe = sanitizeUrl(setting);
      return safe === '#' ? '' : safe;
    }
    if (setting && typeof setting === 'object') {
      if (setting.enabled === false) return '';
      const safe = sanitizeUrl(setting.url || defaultClickAnywhereUrl);
      return safe === '#' ? '' : safe;
    }
    if (!isGlobalClickAnywhereEnabled) return '';
    const safe = sanitizeUrl(defaultClickAnywhereUrl);
    return safe === '#' ? '' : safe;
  }

  // 解析タグの生成
  let analyticsTag = '';
  if (config.analytics && config.analytics.provider === 'goatcounter' && config.analytics.goatCounterCode) {
    const code = escapeHtml(config.analytics.goatCounterCode.trim());
    analyticsTag = `<script data-goatcounter="https://${code}.goatcounter.com/count" async src="//gc.zgo.at/count.js"></script>`;
  }

  // 6. 各プロフィールページの生成
  const profileKeys = Object.keys(config.pages);
  console.log(`📄 検出されたプロフィール数: ${profileKeys.length}`);

  for (const pageKey of profileKeys) {
    // スラッグ名の検証（安全なディレクトリ名かチェック）
    if (!/^[a-zA-Z0-9_\-]+$/.test(pageKey)) {
      warnings.push(`[ページID] "${pageKey}" に無効な文字が含まれています（英数字・ハイフン・アンダースコアのみ使用可）。スキップしました。`);
      continue;
    }

    const page = config.pages[pageKey];
    const pageDir = path.join(DIST_DIR, pageKey);
    fs.mkdirSync(pageDir, { recursive: true });

    // 自動設定チェック
    if (!page.name || !String(page.name).trim()) {
      warnings.push(`[設定不備] pages.${pageKey}.name が空です。`);
    }
    if (page.profileImage) {
      checkLocalAssetExists(page.profileImage, `pages.${pageKey}.profileImage`, warnings);
    }
    if (page.og && page.og.image) {
      checkLocalAssetExists(page.og.image, `pages.${pageKey}.og.image`, warnings);
    }
    if (page.ogImage) {
      checkLocalAssetExists(page.ogImage, `pages.${pageKey}.ogImage`, warnings);
    }
    if (page.background && page.background.type === 'image' && page.background.value) {
      checkLocalAssetExists(page.background.value, `pages.${pageKey}.background.value`, warnings);
    }
    if (page.news && page.news.heroImage) {
      checkLocalAssetExists(page.news.heroImage, `pages.${pageKey}.news.heroImage`, warnings);
    }
    if (page.gofile && page.gofile.previewImage) {
      checkLocalAssetExists(page.gofile.previewImage, `pages.${pageKey}.gofile.previewImage`, warnings);
    }

    const rawPageTheme = ((page.theme || defaultTheme) || 'card').toLowerCase();
    if (!VALID_THEMES.has(rawPageTheme)) {
      warnings.push(`[テーマ設定] pages.${pageKey}.theme "${rawPageTheme}" は無効です ("card" / "news" / "gofile" / "random")。card を使用します。`);
    }
    const basePageTheme = VALID_THEMES.has(rawPageTheme) ? rawPageTheme : 'card';

    const rawName = page.name || pageKey;
    const name = escapeHtml(rawName);
    const bioText = page.bio ? escapeHtml(page.bio) : '';
    const bioHtml = bioText ? `<p class="profile-bio">${bioText}</p>` : '';

    // 全画面クリック遷移属性＆ネイティブ <a> オーバーレイ
    const clickAnywhereUrl = resolveClickAnywhereUrl(page);
    const clickAnywhereHtmlClass = clickAnywhereUrl
      ? ' class="is-click-anywhere"'
      : '';
    const clickAnywhereAttr = clickAnywhereUrl
      ? `data-click-anywhere-url="${escapeHtml(clickAnywhereUrl)}"`
      : '';
    const clickAnywhereOverlayHtml = clickAnywhereUrl
      ? `<a href="${escapeHtml(clickAnywhereUrl)}" class="click-anywhere-overlay" aria-label="詳細ページへ移動"></a>`
      : '';

    const profileImageRaw = page.profileImage || pageDefaults.profileImage || 'images/profile/default.png';

    // OGP 画像の完全URL生成（page.og.image / page.ogImage どちらも対応）
    let ogImageUrl = (page.og && page.og.image) || page.ogImage || (config.site && config.site.defaultOgImage) || profileImageRaw || '';
    if (ogImageUrl && !isExternalUrl(ogImageUrl) && siteUrl) {
      ogImageUrl = siteUrl + '/' + ogImageUrl.replace(/^\/+/, '');
    }

    const ogTitle = escapeHtml((page.og && page.og.title) || page.name || siteTitle);
    const ogDescription = escapeHtml((page.og && page.og.description) || page.bio || siteDescription);

    const defaultLinkUrl = pageDefaults.linkUrl || clickAnywhereUrl || defaultClickAnywhereUrl || '#';
    const defaultLinkImage = pageDefaults.linkImage || 'images/links/default.png';
    const defaultLinkTitle = pageDefaults.linkTitle || 'こちらから見れます';
    const defaultLinkDescription = pageDefaults.linkDescription || '';

    const rawLinks = Array.isArray(page.links) && page.links.length > 0
      ? page.links
      : [{
          title: defaultLinkTitle,
          url: defaultLinkUrl,
          image: defaultLinkImage,
          description: defaultLinkDescription,
        }];

    const links = rawLinks.map((link, idx) => {
      const resolvedUrl = link.url || defaultLinkUrl;
      const safeUrl = sanitizeUrl(resolvedUrl);
      if (safeUrl === '#') {
        warnings.push(`[URL不備] pages.${pageKey}.links[${idx}].url が未設定または無効です。`);
      }
      if (link.image) {
        checkLocalAssetExists(link.image, `pages.${pageKey}.links[${idx}].image`, warnings);
      }
      return {
        title: link.title || defaultLinkTitle,
        url: resolvedUrl,
        safeUrl,
        image: link.image || defaultLinkImage,
        description: link.description || '',
        fileName: link.fileName,
        fileExt: link.fileExt,
        fileSize: link.fileSize,
        downloads: link.downloads,
      };
    });

    const resolvedBackground = page.background || pageDefaults.background || { type: 'color', value: '#0f1115' };
    const newsOpt = page.news || {};
    const gofileOpt = page.gofile || {};

    /**
     * 通常ページ（/../）および Gofile専用OGP付きページ（/gofile/index.html）の両方を共通生成するヘルパー
     */
    function renderPageVariant({ forcedTheme, relativeRoot, canonicalUrl }) {
      const variantTheme = forcedTheme || basePageTheme;
      const initialTheme = (variantTheme === 'news' || variantTheme === 'gofile') ? variantTheme : 'card';
      const profileImageSrc = resolveAssetPath(profileImageRaw, relativeRoot);
      const ogType = variantTheme === 'news' ? 'article' : 'profile';

      // A. 従来カードデザイン用 HTML & 背景CSS生成
      let cardBgCss = '';
      if (resolvedBackground) {
        if (resolvedBackground.type === 'color' && resolvedBackground.value) {
          const val = resolvedBackground.value.replace(/[;{}<>]/g, '');
          cardBgCss = `html[data-active-theme="card"] body{background-color:${val};--bg-page:${val};}`;
        } else if (resolvedBackground.type === 'gradient' && resolvedBackground.value) {
          const val = resolvedBackground.value.replace(/[;{}<>]/g, '');
          cardBgCss = `html[data-active-theme="card"] body{background:${val};--bg-page:${val};}`;
        } else if (resolvedBackground.type === 'image' && resolvedBackground.value) {
          const bgImg = resolveAssetPath(resolvedBackground.value, relativeRoot).replace(/['"()<>]/g, '');
          cardBgCss = `html[data-active-theme="card"] body{background-image:url('${bgImg}');background-size:cover;background-position:center;background-attachment:fixed;}`;
        }
      }

      let linksHtml = '';
      links.forEach((link, idx) => {
        const linkTitle = escapeHtml(link.title || `Link ${idx + 1}`);
        const linkImageSrc = resolveAssetPath(link.image || '', relativeRoot);
        const descHtml = link.description
          ? `<span class="link-button-desc">${escapeHtml(link.description)}</span>`
          : '';
        const imgPriorityAttrs = idx === 0
          ? 'fetchpriority="high" decoding="async"'
          : 'loading="lazy" decoding="async"';

        linksHtml += `
      <article class="link-card" data-link-title="${linkTitle}" data-link-url="${escapeHtml(link.safeUrl)}">
        <a href="${escapeHtml(link.safeUrl)}" class="link-image-anchor" target="_blank" rel="noopener noreferrer" aria-label="${linkTitle}を開く">
          <div class="link-image-wrapper">
            <img src="${escapeHtml(linkImageSrc)}" alt="${linkTitle}" class="link-image" ${imgPriorityAttrs} width="1280" height="720">
            <div class="image-fallback-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
                <rect x="3" y="3" width="18" height="18" rx="2" stroke-width="2"/>
                <circle cx="8.5" cy="8.5" r="1.5" fill="currentColor"/>
                <polyline points="21 15 16 10 5 21" stroke-width="2"/>
              </svg>
              <span>画像を表示できません</span>
            </div>
          </div>
        </a>
        <a href="${escapeHtml(link.safeUrl)}" class="link-button" target="_blank" rel="noopener noreferrer">
          <div class="link-button-content">
            <span class="link-button-title">${linkTitle}</span>
            ${descHtml}
          </div>
          <svg class="link-button-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" d="M4.5 19.5l15-15m0 0H8.25m11.25 0v11.25"/>
          </svg>
        </a>
      </article>
      `;
      });

      // B. ネットニュース風デザイン用 HTML 生成
      const newsMediaName = escapeHtml(newsOpt.mediaName || 'トレンド速報ニュース');
      const newsSourceName = escapeHtml(newsOpt.sourceName || `${newsOpt.mediaName || 'トレンド速報ニュース'} 編集部`);
      const newsCategory = escapeHtml(newsOpt.category || 'SNSトレンド');
      const newsPublishedAt = escapeHtml(newsOpt.publishedAt || formatNewsDate(buildDate));
      const newsCommentCount = escapeHtml(String(newsOpt.commentCount || '1,284'));

      const primaryLinkUrl = sanitizeUrl(
        (links[0] && links[0].url) || clickAnywhereUrl || defaultClickAnywhereUrl || '#'
      );

      const rawHeroImg =
        newsOpt.heroImage ||
        (links[0] && links[0].image) ||
        (page.og && page.og.image) ||
        'images/links/default.png';
      const newsHeroImageSrc = resolveAssetPath(rawHeroImg, relativeRoot);
      const newsHeroCaption = escapeHtml(
        newsOpt.heroCaption ||
        (links[0] && links[0].description) ||
        'SNS上で大きな話題となっている関連シーン（タップで続きへ）'
      );
      const newsCtaLabel = escapeHtml(newsOpt.ctaLabel || '続きを読む');

      const tags = Array.isArray(newsOpt.tags) && newsOpt.tags.length > 0
        ? newsOpt.tags
        : ['速報', 'SNS話題', 'トレンド', '注目記事'];
      const newsTagsHtml = tags
        .map((tag) => `<span class="news-tag-chip">#${escapeHtml(String(tag).replace(/^#/, ''))}</span>`)
        .join('\n');

      const defaultComments = [
        { author: '匿名ユーザー', time: '12分前', text: 'トレンドから来たけど予想以上の展開で驚いた…続き見てくる。' },
        { author: 'ニュース読者', time: '28分前', text: 'さっきSNSでも話題になってたやつだ。詳細まとまってて分かりやすい。' },
        { author: '名無しさん', time: '1時間前', text: 'これは拡散されるのも納得。気になってすぐ確認してしまった。' },
      ];
      const comments = Array.isArray(newsOpt.comments) && newsOpt.comments.length > 0
        ? newsOpt.comments
        : defaultComments;
      const newsCommentsHtml = comments
        .map((c) => `
        <div class="news-comment-item">
          <div class="news-comment-meta">
            <span class="news-comment-author">${escapeHtml(c.author || '匿名ユーザー')}</span>
            <span>${escapeHtml(c.time || '数分前')}</span>
          </div>
          <p class="news-comment-body">${escapeHtml(c.text || '')}</p>
        </div>`)
        .join('\n');

      let rankingItems = [];
      if (Array.isArray(newsOpt.ranking) && newsOpt.ranking.length > 0) {
        rankingItems = newsOpt.ranking;
      } else {
        const seenTitles = new Set([page.name || pageKey]);
        const otherKeys = profileKeys.filter((k) => k !== pageKey);
        for (const k of otherKeys) {
          const t = config.pages[k].name || k;
          if (!seenTitles.has(t)) {
            seenTitles.add(t);
            rankingItems.push({
              title: t,
              meta: `${(5 - rankingItems.length) * 14 + 10}分前 ・ 話題`,
            });
          }
          if (rankingItems.length >= 5) break;
        }
        const fallbackRanking = [
          { title: 'SNSで急上昇中の注目トピックまとめ', meta: '15分前 ・ 速報' },
          { title: '現在拡散されている話題の映像と反響', meta: '42分前 ・ トレンド' },
          { title: 'ネット上で議論が白熱している最新ニュース', meta: '1時間前 ・ 話題' },
          { title: 'トレンド入りした注目の投稿に驚きの声', meta: '2時間前 ・ エンタメ' },
          { title: '話題の件について関係者がコメント発表', meta: '3時間前 ・ 主要' },
        ];
        for (const item of fallbackRanking) {
          if (rankingItems.length >= 5) break;
          rankingItems.push(item);
        }
      }
      const newsRankingHtml = rankingItems
        .map((item, idx) => `
        <li class="news-ranking-item">
          <span class="news-rank-num">${idx + 1}</span>
          <div class="news-rank-content">
            <span class="news-rank-title">${escapeHtml(typeof item === 'string' ? item : (item.title || ''))}</span>
            <span class="news-rank-meta">${escapeHtml(typeof item === 'string' ? '話題の記事' : (item.meta || '話題の記事'))}</span>
          </div>
        </li>`)
        .join('\n');

      const newsViewHtml = templateNews
        ? templateNews
            .replace(/{{profileImageSrc}}/g, escapeHtml(profileImageSrc))
            .replace(/{{name}}/g, name)
            .replace(/{{primaryLinkUrl}}/g, escapeHtml(primaryLinkUrl))
            .replace(/{{newsMediaName}}/g, newsMediaName)
            .replace(/{{newsSourceName}}/g, newsSourceName)
            .replace(/{{newsCategory}}/g, newsCategory)
            .replace(/{{newsPublishedAt}}/g, newsPublishedAt)
            .replace(/{{newsCommentCount}}/g, newsCommentCount)
            .replace(/{{newsHeroImageSrc}}/g, escapeHtml(newsHeroImageSrc))
            .replace(/{{newsHeroCaption}}/g, newsHeroCaption)
            .replace(/{{newsCtaLabel}}/g, newsCtaLabel)
            .replace(/{{newsTagsHtml}}/g, newsTagsHtml)
            .replace(/{{newsCommentsHtml}}/g, newsCommentsHtml)
            .replace(/{{newsRankingHtml}}/g, newsRankingHtml)
        : '';

      // C. Gofile風デザイン用 HTML 生成
      const gofileBrandName = escapeHtml(gofileOpt.brandName || 'Gofile');
      const gofileFolderName = escapeHtml(gofileOpt.folderName || page.name || pageKey);
      const gofileItemCount = escapeHtml(
        gofileOpt.itemCount || `${Math.max(links.length, 1)} item${links.length > 1 ? 's' : ''}`
      );
      const gofileTotalSize = escapeHtml(gofileOpt.totalSize || '48.6 MB');
      const gofileDownloads = escapeHtml(String(gofileOpt.downloads || '1,842'));
      const gofileCreatedAt = escapeHtml(gofileOpt.createdAt || formatGofileDate(buildDate));
      const gofileDownloadLabel = escapeHtml(gofileOpt.downloadLabel || 'Download All');
      const gofileFileExt = escapeHtml(gofileOpt.fileExt || 'MP4');
      const gofileQuality = escapeHtml(gofileOpt.quality || '1080p HD');

      const rawGofilePreviewImg =
        gofileOpt.previewImage ||
        (links[0] && links[0].image) ||
        (page.og && page.og.image) ||
        'images/links/default.png';
      const gofilePreviewImageSrc = resolveAssetPath(rawGofilePreviewImg, relativeRoot);

      const fileEntries = links.length > 0
        ? links
        : [{ title: `${pageKey}_video.mp4`, safeUrl: primaryLinkUrl, image: rawGofilePreviewImg }];

      const primaryFileEntry = fileEntries[0];
      const gofilePrimaryFileName = escapeHtml(
        gofileOpt.fileName ||
        primaryFileEntry.fileName ||
        `${pageKey}_video.mp4`
      );

      const extraFiles = fileEntries.slice(1);
      const gofileExtraFilesHtml = extraFiles.length > 0
        ? `<div class="gf-extra-list">\n${extraFiles
            .map((link, idx) => {
              const fname = escapeHtml(link.fileName || link.title || `${pageKey}_part${idx + 2}.mp4`);
              const fsize = escapeHtml(link.fileSize || '24.8 MB');
              return `        <a href="${escapeHtml(link.safeUrl || primaryLinkUrl)}" class="gf-extra-row" target="_blank" rel="noopener noreferrer">
          <div class="gf-extra-left">
            <span class="gf-meta-ext">${escapeHtml(link.fileExt || gofileOpt.fileExt || 'MP4')}</span>
            <span class="gf-extra-name">${fname}</span>
          </div>
          <span style="color: var(--gf-text-sub);">${fsize}</span>
        </a>`;
            })
            .join('\n')}\n      </div>`
        : '';

      const gofileViewHtml = templateGofile
        ? templateGofile
            .replace(/{{primaryLinkUrl}}/g, escapeHtml(primaryLinkUrl))
            .replace(/{{gofileBrandName}}/g, gofileBrandName)
            .replace(/{{gofileFolderName}}/g, gofileFolderName)
            .replace(/{{gofileItemCount}}/g, gofileItemCount)
            .replace(/{{gofileTotalSize}}/g, gofileTotalSize)
            .replace(/{{gofileDownloads}}/g, gofileDownloads)
            .replace(/{{gofileCreatedAt}}/g, gofileCreatedAt)
            .replace(/{{gofileDownloadLabel}}/g, gofileDownloadLabel)
            .replace(/{{gofilePreviewImageSrc}}/g, escapeHtml(gofilePreviewImageSrc))
            .replace(/{{gofileFileExt}}/g, gofileFileExt)
            .replace(/{{gofileQuality}}/g, gofileQuality)
            .replace(/{{gofilePrimaryFileName}}/g, gofilePrimaryFileName)
            .replace(/{{gofileExtraFilesHtml}}/g, gofileExtraFilesHtml)
        : '';

      // D. ファーストビュー画像のプリロードタグ生成
      const preloadSet = new Set();
      if (newsHeroImageSrc) preloadSet.add(newsHeroImageSrc);
      if (gofilePreviewImageSrc) preloadSet.add(gofilePreviewImageSrc);
      if (links[0] && links[0].image) preloadSet.add(resolveAssetPath(links[0].image, relativeRoot));
      if (profileImageSrc) preloadSet.add(profileImageSrc);

      const preloadTags = Array.from(preloadSet)
        .map((href) => `<link rel="preload" as="image" href="${escapeHtml(href)}" fetchpriority="high">`)
        .join('\n  ');

      // ページタイトル・Gofile本家同一OGP・テーマ別タブタイトル/ファビコン
      const rawNewsMediaName = (newsOpt && newsOpt.mediaName) || 'トレンド速報ニュース';
      const rawGofileTabTitle = (gofileOpt && gofileOpt.pageTitle) || GOFILE_OFFICIAL_OGP.title;
      const themeTitles = {
        card: `${rawName} - ${rawSiteTitle}`,
        news: `${rawName} - ${rawNewsMediaName}`,
        gofile: rawGofileTabTitle,
      };

      const useGofileOgp = variantTheme === 'gofile' && !(gofileOpt && gofileOpt.customOg);
      let pageTitle = `${name} - ${siteTitle}`;
      if (variantTheme === 'news') {
        pageTitle = `${name} - ${newsMediaName}`;
      } else if (variantTheme === 'gofile') {
        pageTitle = escapeHtml(rawGofileTabTitle);
      }

      const headMetaTags = buildHeadMetaTags({
        isGofileOgp: useGofileOgp,
        canonicalUrl,
        siteTitle,
        ogType,
        ogTitle,
        ogDescription,
        ogImageUrl,
      });

      const pageInlineCss = cardBgCss ? `${minifiedAllCss}${cardBgCss}` : minifiedAllCss;
      const themeInitScript = createThemeInitScript(variantTheme, themeTitles, THEME_FAVICONS);
      const initialFavicon = THEME_FAVICONS[initialTheme] || THEME_FAVICONS.card;

      return templateProfile
        .replace(/{{initialTheme}}/g, initialTheme)
        .replace(/{{initialFavicon}}/g, initialFavicon)
        .replace(/{{clickAnywhereHtmlClass}}/g, clickAnywhereHtmlClass)
        .replace(/{{pageTitle}}/g, pageTitle)
        .replace(/{{headMetaTags}}/g, headMetaTags)
        .replace(/{{relativeRoot}}/g, relativeRoot)
        .replace(/{{preloadTags}}/g, preloadTags)
        .replace(/{{themeInitScript}}/g, themeInitScript)
        .replace(/{{inlineCss}}/g, pageInlineCss)
        .replace(/{{inlineJs}}/g, inlineMainJs)
        .replace(/{{analyticsTag}}/g, analyticsTag)
        .replace(/{{profileId}}/g, escapeHtml(pageKey))
        .replace(/{{clickAnywhereAttr}}/g, clickAnywhereAttr)
        .replace(/{{clickAnywhereOverlayHtml}}/g, clickAnywhereOverlayHtml)
        .replace(/{{profileImageSrc}}/g, escapeHtml(profileImageSrc))
        .replace(/{{name}}/g, name)
        .replace(/{{bioHtml}}/g, bioHtml)
        .replace(/{{linksHtml}}/g, linksHtml)
        .replace(/{{newsViewHtml}}/g, newsViewHtml)
        .replace(/{{gofileViewHtml}}/g, gofileViewHtml)
        .replace(/{{autoRedirectTag}}/g, '');
    }

    // 1. メインページ (/<pageKey>/index.html) の出力
    const primaryCanonicalUrl = siteUrl ? `${siteUrl}/${pageKey}/` : `./`;
    const primaryHtml = renderPageVariant({
      forcedTheme: null,
      relativeRoot: '../',
      canonicalUrl: primaryCanonicalUrl,
    });
    fs.writeFileSync(path.join(pageDir, 'index.html'), primaryHtml, 'utf-8');
    const sizeKb = (Buffer.byteLength(primaryHtml, 'utf-8') / 1024).toFixed(1);
    console.log(`  ✓ 生成完了: /${pageKey}/index.html [theme: ${basePageTheme}] (${sizeKb} KB, CSS/JSインライン済)`);

    // 2. Gofile本家同一OGP専用の静的URL (/<pageKey>/gofile/index.html) も自動生成
    //    ※ SNSクローラーが ?t=gofile を解釈しなくても Gofile本家と同一OGPカードが表示される
    let gofileOgpUrl = '';
    if (basePageTheme !== 'gofile') {
      const gofileDir = path.join(pageDir, 'gofile');
      fs.mkdirSync(gofileDir, { recursive: true });
      gofileOgpUrl = siteUrl ? `${siteUrl}/${pageKey}/gofile/` : `./gofile/`;
      const gofileHtml = renderPageVariant({
        forcedTheme: 'gofile',
        relativeRoot: '../../',
        canonicalUrl: gofileOgpUrl,
      });
      fs.writeFileSync(path.join(gofileDir, 'index.html'), gofileHtml, 'utf-8');
      console.log(`  ✓ 生成完了: /${pageKey}/gofile/index.html [theme: gofile + Gofile本家同一OGP]`);
    }

    publishedPages.push({
      key: pageKey,
      theme: basePageTheme,
      url: siteUrl ? `${siteUrl}/${pageKey}/` : `/${pageKey}/`,
      gofileOgpUrl,
    });
  }

  // 7. トップページ (dist/index.html) の生成
  const rootMode = (config.site && config.site.rootMode) || 'portal';
  const defaultProfile = (config.site && config.site.defaultProfile) || profileKeys[0];

  if (rootMode === 'redirect' && !profileKeys.includes(defaultProfile)) {
    warnings.push(`[ルート設定] site.defaultProfile "${defaultProfile}" が pages 内に存在しません。`);
  }

  let redirectMetaTag = '';
  let profilesListHtml = '';

  if (rootMode === 'redirect' && profileKeys.includes(defaultProfile)) {
    // リダイレクトモード（?t=news などのクエリパラメータとハッシュを維持して転送）
    const safeTarget = `./${defaultProfile}/`;
    redirectMetaTag = `<script>(function(){location.replace(${JSON.stringify(safeTarget)}+(location.search||"")+(location.hash||""));})();</script>\n  <noscript><meta http-equiv="refresh" content="0; url=${safeTarget}"></noscript>`;
    profilesListHtml = `
      <div style="text-align: center; padding: 3rem 1rem;">
        <p style="margin-bottom: 1rem; color: var(--text-secondary);">プロフィールページへ移動中...</p>
        <a href="${safeTarget}" class="error-button">${escapeHtml(config.pages[defaultProfile].name || defaultProfile)} へ移動</a>
      </div>
    `;
  } else {
    // ポータル一覧モード
    profileKeys.forEach((key) => {
      const p = config.pages[key];
      const pName = escapeHtml(p.name || key);
      const pBio = p.bio ? escapeHtml(p.bio.split('\n')[0]) : 'プロフィールリンク';
      const pImg = resolveAssetPath(p.profileImage || 'images/profile/default.png', './');
      const linksCount = Array.isArray(p.links) ? p.links.length : 0;

      profilesListHtml += `
      <a href="./${key}/" class="portal-item-link">
        <img src="${escapeHtml(pImg)}" alt="${pName}" class="portal-item-avatar" decoding="async">
        <div class="portal-item-info">
          <span class="portal-item-name">${pName}</span>
          <span class="portal-item-desc">${pBio}</span>
        </div>
        <span class="portal-item-badge">${linksCount} リンク</span>
      </a>
      `;
    });
  }

  const defaultOg = (config.site && config.site.defaultOgImage) || 'images/og/default.png';
  const defaultOgFull = isExternalUrl(defaultOg) || !siteUrl ? defaultOg : `${siteUrl}/${defaultOg.replace(/^\/+/, '')}`;
  const portalClickAnywhereUrl = isGlobalClickAnywhereEnabled ? sanitizeUrl(defaultClickAnywhereUrl) : '';
  const portalClickAnywhereHtmlClass = portalClickAnywhereUrl && portalClickAnywhereUrl !== '#'
    ? ' class="is-click-anywhere"'
    : '';
  const portalClickAnywhereAttr = portalClickAnywhereUrl && portalClickAnywhereUrl !== '#'
    ? `data-click-anywhere-url="${escapeHtml(portalClickAnywhereUrl)}"`
    : '';
  const portalClickAnywhereOverlayHtml = portalClickAnywhereUrl && portalClickAnywhereUrl !== '#'
    ? `<a href="${escapeHtml(portalClickAnywhereUrl)}" class="click-anywhere-overlay" aria-label="詳細ページへ移動"></a>`
    : '';

  const portalHtml = templateIndex
    .replace(/{{clickAnywhereHtmlClass}}/g, portalClickAnywhereHtmlClass)
    .replace(/{{portalFavicon}}/g, THEME_FAVICONS.card)
    .replace(/{{siteTitle}}/g, siteTitle)
    .replace(/{{siteDescription}}/g, siteDescription)
    .replace(/{{canonicalUrl}}/g, siteUrl ? `${siteUrl}/` : './')
    .replace(/{{ogImage}}/g, escapeHtml(defaultOgFull))
    .replace(/{{inlineCss}}/g, minifiedCardCss)
    .replace(/{{inlineJs}}/g, inlineMainJs)
    .replace(/{{analyticsTag}}/g, analyticsTag)
    .replace(/{{redirectMetaTag}}/g, redirectMetaTag)
    .replace(/{{clickAnywhereAttr}}/g, portalClickAnywhereAttr)
    .replace(/{{clickAnywhereOverlayHtml}}/g, portalClickAnywhereOverlayHtml)
    .replace(/{{profilesListHtml}}/g, profilesListHtml)
    .replace(/{{autoRedirectTag}}/g, '');

  fs.writeFileSync(path.join(DIST_DIR, 'index.html'), portalHtml, 'utf-8');
  console.log('  ✓ 生成完了: /index.html (ルートページ)');

  // 8. 404.html の配置
  if (template404) {
    fs.writeFileSync(path.join(DIST_DIR, '404.html'), template404, 'utf-8');
    console.log('  ✓ 生成完了: /404.html (Not Foundページ)');
  }

  // 9. 自動チェック結果の出力
  console.log('----------------------------------------------------');
  if (warnings.length === 0) {
    console.log('✅ 自動チェック完了: 画像リンク切れ・設定ミスは見つかりませんでした');
  } else {
    console.log(`⚠️ 自動チェックで ${warnings.length} 件の警告が見つかりました:`);
    warnings.forEach((w) => console.warn(`   - ${w}`));
  }

  // 10. 公開URL一覧の出力（SNS投稿コピペ用）
  console.log('----------------------------------------------------');
  console.log('🔗 公開URL一覧（SNS投稿コピペ用）:');
  publishedPages.forEach((p) => {
    console.log(`   [${p.theme.padEnd(6)}] ${p.url}`);
    if (p.gofileOgpUrl) {
      console.log(`   [gofile] ${p.gofileOgpUrl}  (Gofile本家同一OGP版)`);
    }
  });
  console.log('');
  console.log('💡 デザイン切替・A/Bテスト用URLパラメータ（どのページでも利用可）:');
  if (publishedPages.length > 0) {
    const sampleUrl = publishedPages[0].url;
    console.log(`   - ネットニュース風       : ${sampleUrl}?t=news`);
    console.log(`   - Gofile風 (Gofile OGP付): ${sampleUrl}gofile/`);
    console.log(`   - Gofile風 (URL切替)     : ${sampleUrl}?t=gofile`);
    console.log(`   - 従来カード風           : ${sampleUrl}?t=card`);
    console.log(`   - ランダムA/Bテスト      : ${sampleUrl}?t=random`);
  }

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
  console.log('----------------------------------------------------');
  console.log(`✨ ビルド成功！ 全ての静的ファイルが dist/ に出力されました (${elapsed}s)`);
  console.log('----------------------------------------------------');
}

build();
