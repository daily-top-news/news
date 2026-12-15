/**
 * Linkbio - Static Site Generator (build.js)
 * 
 * 外部依存関係ゼロ（Node.js標準のfsとpathのみ）で動作します。
 * GitHub Actions および ローカル環境の両方で高速かつ安全に静的HTMLを生成します。
 * 
 * 主な機能:
 * - テーマ完全分離:
 *     - 通常テーマ (card / news): template.html + style.css + news.css（?t=card / ?t=news / ?t=random 切替）
 *     - Gofile風テーマ (gofile) : スタンドアロン template-gofile.html + gofile.css（/gofile/ 及び /gofile/<N>/）
 * - ファイル数別 動的OGP (/gofile/1/ 〜 /gofile/10/ 等でファイル数・容量に応じてOGPが変化)
 * - CSS / JS のインライン埋め込み＋画像プリロードによる超高速表示
 * - ビルド時の画像リンク切れ・設定不備の自動チェック＆公開URL一覧出力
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

const VALID_CARD_NEWS_THEMES = new Set(['card', 'news', 'random']);
const VALID_PAGE_THEMES = new Set(['card', 'news', 'gofile', 'random']);
const DEFAULT_GOFILE_COUNTS = Array.from({ length: 30 }, (_, i) => i + 1);
const GOFILE_SAMPLE_SIZES_MB = [48.6, 36.2, 61.4, 29.8, 54.1, 42.7, 38.5, 67.3, 31.9, 45.0];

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
  if (/^(https?:\/\/|mailto:|tel:)/i.test(trimmed)) {
    return trimmed;
  }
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
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\r?\n/g, ' ')
    .replace(/\s{2,}/g, ' ')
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
 * Gofile 本家UI風の日本語日時フォーマット (YYYY年MM月DD日 HH:MM)
 */
function formatGofileJaDateTime(date) {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mi = String(date.getMinutes()).padStart(2, '0');
  return `${yyyy}年${mm}月${dd}日 ${hh}:${mi}`;
}

/**
 * MB単位のサイズを見やすい表記 (MB / GB) にフォーマット
 */
function formatFileSizeMb(totalMb) {
  if (totalMb >= 1024) {
    return `${(totalMb / 1024).toFixed(2)} GB`;
  }
  return `${totalMb.toFixed(1)} MB`;
}

/**
 * SVG文字列を軽量な Data-URI ファビコンへ変換
 */
function buildFaviconDataUri(svg) {
  return 'data:image/svg+xml,' + encodeURIComponent(svg.replace(/\s+/g, ' ').trim());
}

/**
 * 通常テーマ (card / news) 用のインラインSVGファビコン
 */
const CARD_NEWS_FAVICONS = {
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
};

/**
 * scriptタグ内で安全にJSON文字列を埋め込むヘルパー
 */
function safeJsonForScript(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c');
}

/**
 * 通常ページ用 描画前テーマ決定スクリプト生成 (card / news / random 切替)
 */
function createCardNewsThemeInitScript(defaultPageTheme, themeTitles, themeFavicons) {
  const safeDefault = VALID_CARD_NEWS_THEMES.has(defaultPageTheme) ? defaultPageTheme : 'card';
  return `<script>(function(){var d=${safeJsonForScript(safeDefault)},titles=${safeJsonForScript(themeTitles || {})},icons=${safeJsonForScript(themeFavicons || {})},q="";try{var s=location.search||"";if(typeof URLSearchParams==="function"){var p=new URLSearchParams(s);q=(p.get("t")||p.get("theme")||"").toLowerCase();}if(!q){var m1=s.match(/[?&](?:t|theme)=([^&#]+)/i);if(m1)q=decodeURIComponent(m1[1]).toLowerCase();}if(!q&&location.hash){var h=location.hash.replace(/^#/,"").toLowerCase();var m2=h.match(/^(?:(?:t|theme)=)?(news|card|random)$/);if(m2)q=m2[1];}}catch(e){}var mode=(q==="news"||q==="card"||q==="random")?q:d;var t=(mode==="random")?(Math.random()<0.5?"news":"card"):mode;document.documentElement.setAttribute("data-active-theme",t);if(titles[t]){document.title=titles[t];}if(icons[t]){var el=document.getElementById("dynamic-favicon");if(el){el.setAttribute("href",icons[t]);}}})();</script>`;
}

/**
 * 通常テーマ (card / news) 用 <head> メタタグ生成
 */
function buildCardNewsHeadMetaTags({ canonicalUrl, siteTitle, ogType, ogTitle, ogDescription, ogImageUrl }) {
  const safeCanonical = escapeHtml(canonicalUrl);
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
 * Gofile本家同一 OGP / Twitter Card メタタグ生成（実Xカード準拠: "root · Gofile" / "N files shared with Gofile"）
 */
function buildGofileHeadMetaTags({ canonicalUrl, fileCount, ogFolderName }) {
  const safeCanonical = escapeHtml(canonicalUrl);
  const folderLabel = (ogFolderName && String(ogFolderName).trim()) || 'root';
  const effectiveCount = (typeof fileCount === 'number' && fileCount >= 1) ? fileCount : 1;
  const fileLabel = effectiveCount === 1 ? '1 file' : `${effectiveCount} files`;
  const title = `${folderLabel} · Gofile`;
  const description = `${fileLabel} shared with Gofile`;

  return {
    pageTitle: escapeHtml(title),
    headMetaTags: `<meta name="description" content="${escapeHtml(description)}">
  <meta name="robots" content="index, follow">
  <meta name="color-scheme" content="dark">
  <meta name="theme-color" content="${escapeHtml(GOFILE_OFFICIAL_OGP.themeColor)}">
  <link rel="canonical" href="${safeCanonical}">

  <!-- Open Graph (Gofile.io 同一フォーマット) -->
  <meta property="og:type" content="${escapeHtml(GOFILE_OFFICIAL_OGP.ogType)}">
  <meta property="og:site_name" content="${escapeHtml(GOFILE_OFFICIAL_OGP.ogSiteName)}">
  <meta property="og:locale" content="${escapeHtml(GOFILE_OFFICIAL_OGP.ogLocale)}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${safeCanonical}">
  <meta property="og:image" content="${escapeHtml(GOFILE_OFFICIAL_OGP.ogImage)}">
  <meta property="og:image:width" content="${escapeHtml(GOFILE_OFFICIAL_OGP.ogImageWidth)}">
  <meta property="og:image:height" content="${escapeHtml(GOFILE_OFFICIAL_OGP.ogImageHeight)}">
  <meta property="og:image:alt" content="${escapeHtml(GOFILE_OFFICIAL_OGP.ogImageAlt)}">

  <!-- Twitter / X Cards (Gofile.io 同一フォーマット) -->
  <meta name="twitter:card" content="${escapeHtml(GOFILE_OFFICIAL_OGP.twitterCard)}">
  <meta name="twitter:site" content="${escapeHtml(GOFILE_OFFICIAL_OGP.twitterSite)}">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${escapeHtml(GOFILE_OFFICIAL_OGP.ogImage)}">`,
  };
}

/**
 * Gofileテーマ用のファイル一覧データと合計容量を生成
 */
function generateGofileItems({ baseName, links, gofileCfg, primaryLinkUrl, countOverride, baseDate }) {
  const configuredLinks = Array.isArray(links) ? links : [];
  const defaultExt = gofileCfg.fileExt || 'MP4';
  const targetCount = (typeof countOverride === 'number' && countOverride >= 1)
    ? countOverride
    : Math.max(configuredLinks.length, 1);

  const anchorDate = baseDate instanceof Date ? baseDate : new Date();
  const items = [];
  let totalMb = 0;

  for (let i = 0; i < targetCount; i++) {
    const src = configuredLinks[i] || configuredLinks[0] || {};
    const sampleSizeMb = GOFILE_SAMPLE_SIZES_MB[i % GOFILE_SAMPLE_SIZES_MB.length];
    const parsedSize = (typeof src.fileSizeMb === 'number' && src.fileSizeMb > 0)
      ? src.fileSizeMb
      : sampleSizeMb;

    totalMb += parsedSize;

    let fileName = '';
    if (i === 0 && gofileCfg.fileName) {
      fileName = gofileCfg.fileName;
    } else if (configuredLinks[i] && configuredLinks[i].fileName) {
      fileName = configuredLinks[i].fileName;
    } else {
      fileName = `${i + 1}.mp4`;
    }

    const itemDate = new Date(anchorDate.getTime() + (i + 1) * 19 * 60000);
    const uploadedAt = (configuredLinks[i] && configuredLinks[i].uploadedAt) || formatGofileJaDateTime(itemDate);

    items.push({
      fileName,
      fileExt: src.fileExt || defaultExt,
      fileSize: (i === 0 && gofileCfg.fileSize) || (configuredLinks[i] && configuredLinks[i].fileSize) || formatFileSizeMb(parsedSize),
      uploadedAt,
      safeUrl: sanitizeUrl((configuredLinks[i] && configuredLinks[i].url) || primaryLinkUrl),
    });
  }

  const totalSizeStr = (typeof countOverride !== 'number' && gofileCfg.totalSize)
    ? gofileCfg.totalSize
    : formatFileSizeMb(totalMb);

  const itemCountStr = (typeof countOverride !== 'number' && gofileCfg.itemCount)
    ? gofileCfg.itemCount
    : (targetCount === 1 ? '1 item' : `${targetCount} items`);

  return {
    items,
    totalSizeStr,
    itemCountStr,
  };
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
 * Gofile fileCounts 配列の正規化
 */
function normalizeFileCounts(rawCounts) {
  if (!Array.isArray(rawCounts) || rawCounts.length === 0) {
    return DEFAULT_GOFILE_COUNTS;
  }
  const valid = rawCounts
    .map((n) => parseInt(n, 10))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 999);
  return valid.length > 0 ? Array.from(new Set(valid)) : DEFAULT_GOFILE_COUNTS;
}

/**
 * メインビルド処理
 */
function build() {
  const startTime = Date.now();
  const buildDate = new Date();
  const warnings = [];
  const publishedCardNewsPages = [];
  const publishedGofileRoutes = [];

  console.log('----------------------------------------------------');
  console.log('🚀 Linkbio: 静的サイト生成を開始します...');
  console.log('----------------------------------------------------');

  // 1. 設定ファイルの読み込み
  if (!fs.existsSync(CONFIG_PATH)) {
    console.error(`❌ エラー: 設定ファイルが見つかりません: ${CONFIG_PATH}`);
    process.exit(1);
  }

  delete require.cache[require.resolve(CONFIG_PATH)];
  const config = require(CONFIG_PATH);

  if (!config.pages || Object.keys(config.pages).length === 0) {
    console.error('❌ エラー: config.js 内に pages が定義されていません。');
    process.exit(1);
  }

  // 2. テンプレート・CSS・JSの読み込み（card/news と gofile を完全分離）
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
  const minifiedCardNewsCss = minifyCss(`${rawCardCss}\n${rawNewsCss}`);
  const minifiedGofileCss = minifyCss(rawGofileCss);
  const inlineMainJs = prepareInlineJs(rawMainJs);

  // 3. dist ディレクトリの初期化
  if (fs.existsSync(DIST_DIR)) {
    fs.rmSync(DIST_DIR, { recursive: true, force: true });
  }
  fs.mkdirSync(DIST_DIR, { recursive: true });

  // 4. 静的アセットのコピー (assets, images)
  const assetsSrc = path.join(ROOT_DIR, 'assets');
  const imagesSrc = path.join(ROOT_DIR, 'images');
  if (fs.existsSync(assetsSrc)) {
    copyDirSync(assetsSrc, path.join(DIST_DIR, 'assets'));
  }
  if (fs.existsSync(imagesSrc)) {
    copyDirSync(imagesSrc, path.join(DIST_DIR, 'images'));
  }

  // 5. GitHub Pages用 .nojekyll の作成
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
  if (!VALID_PAGE_THEMES.has(rawDefaultTheme)) {
    warnings.push(`[サイト設定] site.defaultTheme "${rawDefaultTheme}" は無効です ("card" / "news" / "gofile" / "random" を指定してください)。`);
  }
  const defaultTheme = VALID_PAGE_THEMES.has(rawDefaultTheme) ? rawDefaultTheme : 'card';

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

  // Gofile専用設定の取得＆チェック
  const globalGofileCfg = config.gofile || {};
  const isGofileEnabled = globalGofileCfg.enabled !== false && !!templateGofile;
  if (isGofileEnabled && globalGofileCfg.previewImage) {
    checkLocalAssetExists(globalGofileCfg.previewImage, 'gofile.previewImage', warnings);
  }
  if (isGofileEnabled && globalGofileCfg.url && sanitizeUrl(globalGofileCfg.url) === '#') {
    warnings.push('[Gofile設定] gofile.url が無効です。');
  }

  function resolveClickAnywhereUrl(page, fallbackUrl) {
    const setting = page && page.clickAnywhere;
    if (setting === false) return '';
    if (typeof setting === 'string') {
      const safe = sanitizeUrl(setting);
      return safe === '#' ? '' : safe;
    }
    if (setting && typeof setting === 'object') {
      if (setting.enabled === false) return '';
      const safe = sanitizeUrl(setting.url || fallbackUrl || defaultClickAnywhereUrl);
      return safe === '#' ? '' : safe;
    }
    const resolved = fallbackUrl || defaultClickAnywhereUrl;
    if (!isGlobalClickAnywhereEnabled && !fallbackUrl) return '';
    const safe = sanitizeUrl(resolved);
    return safe === '#' ? '' : safe;
  }

  // 解析タグの生成
  let analyticsTag = '';
  if (config.analytics && config.analytics.provider === 'goatcounter' && config.analytics.goatCounterCode) {
    const code = escapeHtml(config.analytics.goatCounterCode.trim());
    analyticsTag = `<script data-goatcounter="https://${code}.goatcounter.com/count" async src="//gc.zgo.at/count.js"></script>`;
  }

  /**
   * スタンドアロン Gofile ページHTML生成ヘルパー
   */
  function renderGofileHtml({ profileId, baseName, gofileCfg, links, relativeRoot, canonicalUrl, fileCountOverride, clickAnywhereUrl }) {
    const primaryLinkUrl = sanitizeUrl(
      gofileCfg.url || (links && links[0] && links[0].url) || clickAnywhereUrl || defaultClickAnywhereUrl || '#'
    );

    const resolvedClickUrl = clickAnywhereUrl || primaryLinkUrl;
    const clickAnywhereHtmlClass = (resolvedClickUrl && resolvedClickUrl !== '#')
      ? ' class="is-click-anywhere"'
      : '';
    const clickAnywhereAttr = (resolvedClickUrl && resolvedClickUrl !== '#')
      ? `data-click-anywhere-url="${escapeHtml(resolvedClickUrl)}"`
      : '';
    const clickAnywhereOverlayHtml = (resolvedClickUrl && resolvedClickUrl !== '#')
      ? `<a href="${escapeHtml(resolvedClickUrl)}" class="click-anywhere-overlay" aria-label="Download or Play"></a>`
      : '';

    const rawPreviewImg =
      gofileCfg.previewImage ||
      (links && links[0] && links[0].image) ||
      pageDefaults.linkImage ||
      'images/links/default.png';
    const previewImageSrc = resolveAssetPath(rawPreviewImg, relativeRoot);

    const { items, itemCountStr } = generateGofileItems({
      baseName,
      links,
      gofileCfg,
      primaryLinkUrl,
      countOverride: fileCountOverride,
      baseDate: buildDate,
    });

    const folderCreatedAt = gofileCfg.createdAt || formatGofileJaDateTime(buildDate);
    const gofileFileItemsHtml = items
      .map((item, idx) => {
        const previewBlock = idx < 3 && previewImageSrc
          ? `\n          <div class="gf-preview-media">
            <img src="${escapeHtml(previewImageSrc)}" alt="${escapeHtml(item.fileName)}" class="gf-preview-image" loading="${idx === 0 ? 'eager' : 'lazy'}" fetchpriority="${idx === 0 ? 'high' : 'auto'}" decoding="async">
            <span class="image-fallback-icon" aria-hidden="true">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
                <rect x="3" y="5" width="18" height="14" rx="2"/>
                <polygon points="10,9 16,12 10,15" fill="currentColor" stroke="none"/>
              </svg>
            </span>
          </div>`
          : '';

        return `      <article class="gf-file-entry">
        <div class="gf-file-row">
          <div class="gf-file-left">
            <span class="gf-checkbox" aria-hidden="true"></span>
            <span class="gf-file-icon" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                <rect x="4" y="4" width="16" height="16" rx="2.5"/>
                <polygon points="10,8.5 16,12 10,15.5" fill="currentColor" stroke="none"/>
              </svg>
            </span>
            <div class="gf-file-meta">
              <div class="gf-file-name">${escapeHtml(item.fileName)}</div>
              <div class="gf-file-sub">
                <span class="gf-file-date">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <rect x="3" y="4" width="18" height="18" rx="2"/>
                    <path d="M16 2v4M8 2v4M3 10h18"/>
                  </svg>
                  <span>${escapeHtml(item.uploadedAt)}</span>
                </span>
                <span>${escapeHtml(item.fileSize)}</span>
              </div>
            </div>
          </div>
          <div class="gf-file-actions">
            <a href="${escapeHtml(item.safeUrl)}" class="gf-pill-btn" target="_blank" rel="noopener noreferrer">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/>
                <circle cx="12" cy="12" r="2.5"/>
              </svg>
              <span>Preview</span>
            </a>
            <a href="${escapeHtml(item.safeUrl)}" class="gf-pill-btn" target="_blank" rel="noopener noreferrer">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <path d="M7 10l5 5 5-5"/>
                <path d="M12 15V3"/>
              </svg>
              <span>Download</span>
            </a>
            <span class="gf-dots-btn" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="12" cy="5" r="1.8"/>
                <circle cx="12" cy="12" r="1.8"/>
                <circle cx="12" cy="19" r="1.8"/>
              </svg>
            </span>
          </div>
        </div>${previewBlock}
      </article>`;
      })
      .join('\n');

    const { pageTitle, headMetaTags } = buildGofileHeadMetaTags({
      canonicalUrl,
      fileCount: fileCountOverride,
      ogFolderName: gofileCfg.ogFolderName || 'root',
    });

    const preloadTags = previewImageSrc
      ? `<link rel="preload" as="image" href="${escapeHtml(previewImageSrc)}" fetchpriority="high">`
      : '';

    return templateGofile
      .replace(/{{clickAnywhereHtmlClass}}/g, clickAnywhereHtmlClass)
      .replace(/{{pageTitle}}/g, pageTitle)
      .replace(/{{headMetaTags}}/g, headMetaTags)
      .replace(/{{preloadTags}}/g, preloadTags)
      .replace(/{{inlineCss}}/g, minifiedGofileCss)
      .replace(/{{inlineJs}}/g, inlineMainJs)
      .replace(/{{analyticsTag}}/g, analyticsTag)
      .replace(/{{profileId}}/g, escapeHtml(profileId))
      .replace(/{{clickAnywhereAttr}}/g, clickAnywhereAttr)
      .replace(/{{clickAnywhereOverlayHtml}}/g, clickAnywhereOverlayHtml)
      .replace(/{{gofilePrimaryUrl}}/g, escapeHtml(primaryLinkUrl))
      .replace(/{{gofileFolderName}}/g, escapeHtml(gofileCfg.folderName || baseName))
      .replace(/{{gofileCreatedAt}}/g, escapeHtml(folderCreatedAt))
      .replace(/{{gofileItemCount}}/g, escapeHtml(itemCountStr))
      .replace(/{{gofileFileItemsHtml}}/g, gofileFileItemsHtml);
  }

  const profileKeys = Object.keys(config.pages);

  /**
   * 通常テーマ (card / news) ページHTML生成ヘルパー
   */
  function renderCardNewsHtml(pageKey, page, links, resolvedBackground, clickAnywhereUrl, relativeRoot, canonicalUrl) {
    const rawPageTheme = ((page.theme || defaultTheme) || 'card').toLowerCase();
    const baseTheme = VALID_CARD_NEWS_THEMES.has(rawPageTheme) ? rawPageTheme : 'card';
    const initialTheme = baseTheme === 'news' ? 'news' : 'card';

    const rawName = page.name || pageKey;
    const name = escapeHtml(rawName);
    const bioText = page.bio ? escapeHtml(page.bio) : '';
    const bioHtml = bioText ? `<p class="profile-bio">${bioText}</p>` : '';

    const clickAnywhereHtmlClass = clickAnywhereUrl ? ' class="is-click-anywhere"' : '';
    const clickAnywhereAttr = clickAnywhereUrl ? `data-click-anywhere-url="${escapeHtml(clickAnywhereUrl)}"` : '';
    const clickAnywhereOverlayHtml = clickAnywhereUrl
      ? `<a href="${escapeHtml(clickAnywhereUrl)}" class="click-anywhere-overlay" aria-label="詳細ページへ移動"></a>`
      : '';

    const profileImageRaw = page.profileImage || pageDefaults.profileImage || 'images/profile/default.png';
    const profileImageSrc = resolveAssetPath(profileImageRaw, relativeRoot);

    let ogImageUrl = (page.og && page.og.image) || page.ogImage || (config.site && config.site.defaultOgImage) || profileImageRaw || '';
    if (ogImageUrl && !isExternalUrl(ogImageUrl) && siteUrl) {
      ogImageUrl = siteUrl + '/' + ogImageUrl.replace(/^\/+/, '');
    }

    const ogTitle = escapeHtml((page.og && page.og.title) || page.name || siteTitle);
    const ogDescription = escapeHtml((page.og && page.og.description) || page.bio || siteDescription);
    const ogType = baseTheme === 'news' ? 'article' : 'profile';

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
    const newsOpt = page.news || {};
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

    // ファーストビュー画像プリロード
    const preloadSet = new Set();
    if (newsHeroImageSrc) preloadSet.add(newsHeroImageSrc);
    if (links[0] && links[0].image) preloadSet.add(resolveAssetPath(links[0].image, relativeRoot));
    if (profileImageSrc) preloadSet.add(profileImageSrc);

    const preloadTags = Array.from(preloadSet)
      .map((href) => `<link rel="preload" as="image" href="${escapeHtml(href)}" fetchpriority="high">`)
      .join('\n  ');

    const rawNewsMediaName = (newsOpt && newsOpt.mediaName) || 'トレンド速報ニュース';
    const themeTitles = {
      card: `${rawName} - ${rawSiteTitle}`,
      news: `${rawName} - ${rawNewsMediaName}`,
    };

    const pageTitle = baseTheme === 'news' ? `${name} - ${newsMediaName}` : `${name} - ${siteTitle}`;
    const headMetaTags = buildCardNewsHeadMetaTags({
      canonicalUrl,
      siteTitle,
      ogType,
      ogTitle,
      ogDescription,
      ogImageUrl,
    });

    const pageInlineCss = cardBgCss ? `${minifiedCardNewsCss}${cardBgCss}` : minifiedCardNewsCss;
    const themeInitScript = createCardNewsThemeInitScript(baseTheme, themeTitles, CARD_NEWS_FAVICONS);
    const initialFavicon = CARD_NEWS_FAVICONS[initialTheme] || CARD_NEWS_FAVICONS.card;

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
      .replace(/{{autoRedirectTag}}/g, '');
  }

  // 6. 各ページの生成（card / news 系とスタンドアロン gofile 系を分離出力）
  console.log(`📄 検出されたプロフィール数: ${profileKeys.length}`);

  for (const pageKey of profileKeys) {
    if (!/^[a-zA-Z0-9_\-]+$/.test(pageKey)) {
      warnings.push(`[ページID] "${pageKey}" に無効な文字が含まれています（英数字・ハイフン・アンダースコアのみ使用可）。スキップしました。`);
      continue;
    }

    const page = config.pages[pageKey];
    const pageDir = path.join(DIST_DIR, pageKey);
    fs.mkdirSync(pageDir, { recursive: true });

    // 設定・アセット自動チェック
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
    if (!VALID_PAGE_THEMES.has(rawPageTheme)) {
      warnings.push(`[テーマ設定] pages.${pageKey}.theme "${rawPageTheme}" は無効です ("card" / "news" / "gofile" / "random")。card を使用します。`);
    }
    const basePageTheme = VALID_PAGE_THEMES.has(rawPageTheme) ? rawPageTheme : 'card';

    const defaultLinkUrl = pageDefaults.linkUrl || defaultClickAnywhereUrl || '#';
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
        fileSizeMb: link.fileSizeMb,
        downloads: link.downloads,
      };
    });

    const resolvedBackground = page.background || pageDefaults.background || { type: 'color', value: '#0f1115' };
    const clickAnywhereUrl = resolveClickAnywhereUrl(page);
    const primaryCanonicalUrl = siteUrl ? `${siteUrl}/${pageKey}/` : `./`;
    const mergedGofileCfg = Object.assign({}, globalGofileCfg, page.gofile || {}, {
      folderName: (page.gofile && page.gofile.folderName) || page.name || globalGofileCfg.folderName || pageKey,
      previewImage: (page.gofile && page.gofile.previewImage) || (links[0] && links[0].image) || globalGofileCfg.previewImage,
    });
    const pageFileCounts = normalizeFileCounts((page.gofile && page.gofile.fileCounts) || globalGofileCfg.fileCounts);

    if (basePageTheme === 'gofile' && templateGofile) {
      // ページ自体が theme: "gofile" の場合 -> スタンドアロンGofileで出力
      const primaryHtml = renderGofileHtml({
        profileId: pageKey,
        baseName: pageKey,
        gofileCfg: mergedGofileCfg,
        links,
        relativeRoot: '../',
        canonicalUrl: primaryCanonicalUrl,
        fileCountOverride: null,
        clickAnywhereUrl,
      });
      fs.writeFileSync(path.join(pageDir, 'index.html'), primaryHtml, 'utf-8');
      const sizeKb = (Buffer.byteLength(primaryHtml, 'utf-8') / 1024).toFixed(1);
      console.log(`  ✓ 生成完了: /${pageKey}/index.html [theme: gofile 単体] (${sizeKb} KB)`);

      publishedGofileRoutes.push({
        baseUrl: primaryCanonicalUrl,
        counts: pageFileCounts,
      });

      // /<pageKey>/gofile/<N>/ ファイル数別ページも出力
      for (const n of pageFileCounts) {
        const countDir = path.join(pageDir, 'gofile', String(n));
        fs.mkdirSync(countDir, { recursive: true });
        const countCanonical = siteUrl ? `${siteUrl}/${pageKey}/gofile/${n}/` : `./`;
        const countHtml = renderGofileHtml({
          profileId: `${pageKey}-gofile-${n}`,
          baseName: pageKey,
          gofileCfg: mergedGofileCfg,
          links,
          relativeRoot: '../../../',
          canonicalUrl: countCanonical,
          fileCountOverride: n,
          clickAnywhereUrl,
        });
        fs.writeFileSync(path.join(countDir, 'index.html'), countHtml, 'utf-8');
      }
      console.log(`  ✓ 生成完了: /${pageKey}/gofile/{${pageFileCounts.join(',')}}/index.html (ファイル数別OGP ${pageFileCounts.length}種)`);
    } else {
      // 通常テーマ (card / news) として出力
      const primaryHtml = renderCardNewsHtml(
        pageKey,
        page,
        links,
        resolvedBackground,
        clickAnywhereUrl,
        '../',
        primaryCanonicalUrl
      );
      fs.writeFileSync(path.join(pageDir, 'index.html'), primaryHtml, 'utf-8');
      const sizeKb = (Buffer.byteLength(primaryHtml, 'utf-8') / 1024).toFixed(1);
      console.log(`  ✓ 生成完了: /${pageKey}/index.html [theme: ${basePageTheme}] (${sizeKb} KB, card/news専用)`);

      publishedCardNewsPages.push({
        key: pageKey,
        theme: basePageTheme,
        url: primaryCanonicalUrl,
      });

      // Gofileが有効なら、同じページ向けに完全分離された /<pageKey>/gofile/ & /<pageKey>/gofile/<N>/ を生成
      if (isGofileEnabled) {
        const gofileDir = path.join(pageDir, 'gofile');
        fs.mkdirSync(gofileDir, { recursive: true });
        const gofileBaseCanonical = siteUrl ? `${siteUrl}/${pageKey}/gofile/` : `./`;
        const gofileBaseHtml = renderGofileHtml({
          profileId: `${pageKey}-gofile`,
          baseName: pageKey,
          gofileCfg: mergedGofileCfg,
          links,
          relativeRoot: '../../',
          canonicalUrl: gofileBaseCanonical,
          fileCountOverride: null,
          clickAnywhereUrl,
        });
        fs.writeFileSync(path.join(gofileDir, 'index.html'), gofileBaseHtml, 'utf-8');

        for (const n of pageFileCounts) {
          const countDir = path.join(gofileDir, String(n));
          fs.mkdirSync(countDir, { recursive: true });
          const countCanonical = siteUrl ? `${siteUrl}/${pageKey}/gofile/${n}/` : `./`;
          const countHtml = renderGofileHtml({
            profileId: `${pageKey}-gofile-${n}`,
            baseName: pageKey,
            gofileCfg: mergedGofileCfg,
            links,
            relativeRoot: '../../../',
            canonicalUrl: countCanonical,
            fileCountOverride: n,
            clickAnywhereUrl,
          });
          fs.writeFileSync(path.join(countDir, 'index.html'), countHtml, 'utf-8');
        }
        console.log(`  ✓ 生成完了: /${pageKey}/gofile/ + /${pageKey}/gofile/{${pageFileCounts[0]}..${pageFileCounts[pageFileCounts.length - 1]}}/ (Gofile専用・計${pageFileCounts.length + 1}ページ)`);

        publishedGofileRoutes.push({
          baseUrl: gofileBaseCanonical,
          counts: pageFileCounts,
        });
      }
    }
  }

  // 7. ルート直下の Gofile 専用ルート (/gofile/ および /gofile/<N>/) の生成
  const rootMode = (config.site && config.site.rootMode) || 'portal';
  const defaultProfile = (config.site && config.site.defaultProfile) || profileKeys[0];

  if (isGofileEnabled) {
    const rootGofileDir = path.join(DIST_DIR, 'gofile');
    fs.mkdirSync(rootGofileDir, { recursive: true });
    const rootFileCounts = normalizeFileCounts(globalGofileCfg.fileCounts);
    const defaultPage = config.pages[defaultProfile] || {};
    const rootGofileLinks = Array.isArray(defaultPage.links) && defaultPage.links.length > 0
      ? defaultPage.links
      : [{
          title: pageDefaults.linkTitle || 'こちらから見れます',
          url: globalGofileCfg.url || defaultClickAnywhereUrl || '#',
          image: globalGofileCfg.previewImage || pageDefaults.linkImage || 'images/links/default.png',
        }];
    const rootGofileClickUrl = resolveClickAnywhereUrl(null, globalGofileCfg.url);
    const rootGofileCanonical = siteUrl ? `${siteUrl}/gofile/` : `./gofile/`;

    const rootGofileHtml = renderGofileHtml({
      profileId: 'gofile-root',
      baseName: defaultProfile || 'shared',
      gofileCfg: globalGofileCfg,
      links: rootGofileLinks,
      relativeRoot: '../',
      canonicalUrl: rootGofileCanonical,
      fileCountOverride: null,
      clickAnywhereUrl: rootGofileClickUrl,
    });
    fs.writeFileSync(path.join(rootGofileDir, 'index.html'), rootGofileHtml, 'utf-8');

    for (const n of rootFileCounts) {
      const countDir = path.join(rootGofileDir, String(n));
      fs.mkdirSync(countDir, { recursive: true });
      const countCanonical = siteUrl ? `${siteUrl}/gofile/${n}/` : `./`;
      const countHtml = renderGofileHtml({
        profileId: `gofile-root-${n}`,
        baseName: defaultProfile || 'shared',
        gofileCfg: globalGofileCfg,
        links: rootGofileLinks,
        relativeRoot: '../../',
        canonicalUrl: countCanonical,
        fileCountOverride: n,
        clickAnywhereUrl: rootGofileClickUrl,
      });
      fs.writeFileSync(path.join(countDir, 'index.html'), countHtml, 'utf-8');
    }
    console.log(`  ✓ 生成完了: /gofile/ + /gofile/{${rootFileCounts[0]}..${rootFileCounts[rootFileCounts.length - 1]}}/ (ルート直下Gofile専用・計${rootFileCounts.length + 1}ページ)`);

    publishedGofileRoutes.unshift({
      baseUrl: rootGofileCanonical,
      counts: rootFileCounts,
    });
  }

  // 8. トップページ (dist/index.html) の生成
  if (rootMode === 'redirect' && !profileKeys.includes(defaultProfile)) {
    warnings.push(`[ルート設定] site.defaultProfile "${defaultProfile}" が pages 内に存在しません。`);
  }

  let redirectMetaTag = '';
  let profilesListHtml = '';

  if (rootMode === 'redirect' && profileKeys.includes(defaultProfile)) {
    const safeTarget = `./${defaultProfile}/`;
    redirectMetaTag = `<script>(function(){location.replace(${JSON.stringify(safeTarget)}+(location.search||"")+(location.hash||""));})();</script>\n  <noscript><meta http-equiv="refresh" content="0; url=${safeTarget}"></noscript>`;
    profilesListHtml = `
      <div style="text-align: center; padding: 3rem 1rem;">
        <p style="margin-bottom: 1rem; color: var(--text-secondary);">プロフィールページへ移動中...</p>
        <a href="${safeTarget}" class="error-button">${escapeHtml(config.pages[defaultProfile].name || defaultProfile)} へ移動</a>
      </div>
    `;
  } else {
    profileKeys.forEach((key) => {
      const p = config.pages[key];
      const pName = escapeHtml(p.name || key);
      const pBio = p.bio ? escapeHtml(p.bio.split('\n')[0]) : 'プロフィールリンク';
      const pImg = resolveAssetPath(p.profileImage || pageDefaults.profileImage || 'images/profile/default.png', './');
      const linksCount = Array.isArray(p.links) ? p.links.length : 1;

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
    .replace(/{{portalFavicon}}/g, CARD_NEWS_FAVICONS.card)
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

  // 9. 404.html の配置
  if (template404) {
    fs.writeFileSync(path.join(DIST_DIR, '404.html'), template404, 'utf-8');
    console.log('  ✓ 生成完了: /404.html (Not Foundページ)');
  }

  // 10. 自動チェック結果の出力
  console.log('----------------------------------------------------');
  if (warnings.length === 0) {
    console.log('✅ 自動チェック完了: 画像リンク切れ・設定ミスは見つかりませんでした');
  } else {
    console.log(`⚠️ 自動チェックで ${warnings.length} 件の警告が見つかりました:`);
    warnings.forEach((w) => console.warn(`   - ${w}`));
  }

  // 11. 公開URL一覧の出力（通常テーマとGofileテーマを分けて表示）
  console.log('----------------------------------------------------');
  if (publishedCardNewsPages.length > 0) {
    console.log('🔗 通常テーマ公開URL一覧 (card / news):');
    publishedCardNewsPages.forEach((p) => {
      console.log(`   [${p.theme.padEnd(6)}] ${p.url}`);
    });
    const sampleUrl = publishedCardNewsPages[0].url;
    console.log(`   💡 パラメータ切替: ${sampleUrl}?t=news | ?t=card | ?t=random`);
  }

  if (publishedGofileRoutes.length > 0) {
    console.log('');
    console.log('📁 Gofile風テーマ専用URL一覧 (ファイル数でOGPが自動変化):');
    publishedGofileRoutes.forEach((g) => {
      const minC = g.counts[0];
      const maxC = g.counts[g.counts.length - 1];
      console.log(`   - 基本 (本家同一OGP)      : ${g.baseUrl}`);
      console.log(`   - ファイル数別 (${minC}〜${maxC}個) : ${g.baseUrl}<file数>/  (例: ${g.baseUrl}3/)`);
    });
  }

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
  console.log('----------------------------------------------------');
  console.log(`✨ ビルド成功！ 全ての静的ファイルが dist/ に出力されました (${elapsed}s)`);
  console.log('----------------------------------------------------');
}

build();
