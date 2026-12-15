/**
 * ====================================================================
 * Linkbio 設定ファイル (config.js)
 * ====================================================================
 * 
 * このファイルは、本サイトの全プロフィールおよびリンク情報を定義する設定ファイルです。
 * サイトの管理画面やデータベースは不要で、このファイルを編集してGitHubへpushするだけで、
 * 各プロフィールの静的HTML（個別OGPタグ付き）が自動生成されて公開されます。
 * 
 * 【初心者向け編集ガイド】
 * - 文字列（テキスト）は必ずダブルクォーテーション " " またはシングルクォーテーション ' ' で囲んでください。
 * - 各項目の末尾のカンマ ( , ) を忘れないようにしてください。
 * - 画像は「images/」フォルダ内に配置したファイルパス、または「https://」から始まる外部画像URLを指定できます。
 */

// URLはここにまとめて指定し、下の設定から参照します。
const urls = {
  site: "https://daily-top-news.github.io/news/",
  tkl: "https://lite.tiktok.com/t/ZS9Ucy8BjKWUa-r29xv/",
};

const config = {
  // ------------------------------------------------------------------
  // 1. サイト全体の共通設定
  // ------------------------------------------------------------------
  site: {
    // サイトの公開URL（GitHub PagesのURLを入力してください）
    // ※ X(Twitter)などのSNSでOGP画像を表示させるためには、完全なURL (https://...) が必要です。
    // 例: "https://username.github.io/linkcard"
    url: urls.site,

    // サイト全体のデフォルトタイトル（検索エンジンやブラウザタブ用）
    defaultTitle: "例の物",

    // サイト全体のデフォルト説明文
    defaultDescription: "こちらから見れます",

    // デフォルトのOGP画像（各プロフィールで未指定の場合に使用されます）
    defaultOgImage: "images/og/default.png",

    // トップページ ( / ) にアクセスしたときの動作
    // "portal": プロフィール一覧（ディレクトリ）を表示します。
    // "redirect": 下記の defaultProfile で指定したプロフィールへ自動転送します。
    rootMode: "redirect",

    // rootMode が "redirect" の場合に転送されるプロフィールのID
    defaultProfile: "videotwimg",

    // サイト全体のデフォルトデザインテーマ（通常ページ用: card / news）
    // "card"  : 従来のプロフィールリンクカード風デザイン
    // "news"  : ネットニュース記事風デザイン
    // "random": アクセスごとに card / news をランダム表示（A/Bテスト用）
    // ※ Gofile風デザインは下の専用設定 (gofile) で分離管理されます（/gofile/・/gofile/1/ 等）
    // ※ 公開URLの末尾に ?t=news / ?t=card / ?t=random を付けて即時切替も可能です
    defaultTheme: "card",

    // 画面のどこをクリックしても指定URLへ飛ばす設定（従来デザイン・ニュース風・Gofile風すべてに適用）
    clickAnywhere: {
      enabled: true,   // true: 画面のどこを押しても遷移 / false: 無効
      url: urls.tkl,   // 遷移先URL（urls.tkl）
    },

    // 新規ページ追加時の共通デフォルト（name と og.image だけ書いても自動補完されます）
    pageDefaults: {
      profileImage: "images/profile/default.png",
      background: {
        type: "color",
        value: "#0f1115",
      },
      linkTitle: "こちらから見れます",
      linkUrl: urls.tkl,
      linkImage: "images/links/default.png",
      linkDescription: "",
    },
  },

  // ------------------------------------------------------------------
  // Gofile風テーマ専用設定（card / news とは分離して管理）
  // ------------------------------------------------------------------
  // 公開URL:
  //   /gofile/          ... 基本 ("root · Gofile" / "1 file shared with Gofile")
  //   /gofile/1/ 〜 /30/ ... 指定ファイル数に応じてOGP＆一覧が変化 (例: /gofile/11/)
  gofile: {
    enabled: true,
    ogFolderName: "root",
    folderName: "続きはこちらから",
    folderCode: "k9xR4m",
    url: urls.tkl,
    previewImage: "images/links/default.png",
    fileCounts: Array.from({ length: 30 }, (_, i) => i + 1),
    downloads: "1,842",
  },

  // 定義したURL一覧
  urls: urls,

  // ------------------------------------------------------------------
  // 2. アクセス解析設定（完全無料・プライバシー重視・サーバー不要）
  // ------------------------------------------------------------------
  analytics: {
    // 利用する解析サービス: "goatcounter" | "none"
    // ※ GoatCounter (https://www.goatcounter.com/) は完全無料・オープンソース・
    //   クッキー不使用(GDPR対応)で、個人サイトに最適なアクセス解析です。
    provider: "goatcounter",

    // GoatCounterのサイトコード
    // https://www.goatcounter.com/ で無料アカウントを作成し、
    // 取得したサイトコード（例: "my-linkbio"）を入力してください。
    // 空文字 "" に設定すると計測は無効化されます（エラーにはなりません）。
    goatCounterCode: "siyou",

    // 各リンクのクリック数を計測するかどうか (true: 計測する / false: 計測しない)
    trackClicks: true,
  },

  // ------------------------------------------------------------------
  // 3. プロフィールページ設定
  // ------------------------------------------------------------------
  // 各キー名（videotwimg, game, sns など）がそのままURLになります。
  // 例: "videotwimg" → https://<あなたのサイト>/videotwimg/
  pages: {
    // ----------------------------------------------------------------
    // videotwimg プロフィール (videotwimg)
    // ----------------------------------------------------------------
    videotwimg: {
      // 画面に表示される名前 (必須)
      name: "続きはこちらから",

      // 簡単な自己紹介文や肩書き（省略可。改行もそのまま反映されます）
      bio: "",

      // プロフィール画像（丸型で表示されます）
      profileImage: "images/profile/default.png",

      // ページの背景設定
      // type: "auto"     ... 端末のダーク/ライト設定に自動連動（推奨）
      // type: "color"    ... 指定した単色カラーコード（例: "#111111", "#ffffff"）
      // type: "gradient" ... CSSグラデーション（例: "linear-gradient(180deg, #18191f 0%, #0f1013 100%)"）
      // type: "image"    ... 背景画像（例: "images/bg/pattern.png"）
      background: {
        type: "color",
        value: "#0f1115",
      },

      // SNS共有時のカード設定 (OGP / Twitter Card)
      // X(Twitter), LINE, Discord等でURLを共有した際に表示される情報です。
      og: {
        title: "例のアレ",
        description: "",
        image: "images/og/default.png", // プロフィール専用のOGP画像
      },

      // リンク一覧（上から順番に表示されます）
      // 画像（16:9比率）をクリックしても、下のボタンをクリックしてもリンク先にジャンプします。
      links: [
        {
          title: "こちらから見れます",
          url: urls.tkl,
          image: "images/links/default.png", // 16:9比率の画像
          description: "",
        },
      ],
    },

    // ----------------------------------------------------------------
    // 【省力化の書き方例】新しいページは name と og.image だけで作成できます
    // （profileImage / background / links は上の site.pageDefaults から自動補完）
    // ----------------------------------------------------------------
    // sample_page: {
    //   name: "続きはこちらから",
    //   og: { image: "images/og/default.png" },
    //   // theme: "gofile", // "card" | "news" | "gofile" | "random" (省略時は defaultTheme)
    // },
  },
};

// Node.js (build.js) およびブラウザ両対応のエクスポート
if (typeof module !== "undefined" && module.exports) {
  module.exports = config;
}