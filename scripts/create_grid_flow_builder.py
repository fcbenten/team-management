# -*- coding: utf-8 -*-
"""
create_grid_flow_builder.py
FC Benten チーム管理システム 方眼紙グリッド (列幅2.0固定) システム相関図シート生成ビルダー
（GitHub Pages PWA + Supabase PostgreSQL 17 Tokyo + Google Apps Script アーキテクチャ Ver 2.0.0 対応版）
"""
import os
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.drawing.image import Image
from create_grid_spec_builder import (
    GRID_TOTAL_COLS, GRID_COL_WIDTH, set_grid_columns, merge_and_style,
    f_title, f_sec_h1, f_sec_h2, f_th, f_td, f_td_bold, f_td_code,
    fill_navy, fill_blue_med, fill_green_med, fill_bg_light, fill_even, fill_odd, fill_area,
    border_box, border_th, al_center, al_left, al_top_left, al_top_center
)
from render_flow_diagram import generate_diagram_image

def build_grid_flow_sheet(wb):
    """
    システム相関図（システム構成・通信相関図）シートを生成する。
    """
    ws = wb.create_sheet(title="【システム相関図】", index=1)
    ws.views.sheetView[0].showGridLines = True
    set_grid_columns(ws, GRID_TOTAL_COLS, GRID_COL_WIDTH)

    # 1. タイトルバー
    merge_and_style(ws, 1, 1, 1, GRID_TOTAL_COLS,
                    value="FC Benten チーム管理システム システム構成・通信相関図 (System Architecture & Interactions)",
                    font=f_title, fill=fill_navy, alignment=Alignment(horizontal="left", vertical="center", indent=1))
    ws.row_dimensions[1].height = 30

    merge_and_style(ws, 2, 1, 2, GRID_TOTAL_COLS,
                    value="GitHub Pages (PWA静的ホスティング) ＋ Supabase (PostgreSQL 17 Tokyo) ＋ Google Apps Script 特権代行ハイブリッド基盤",
                    font=Font(name="Meiryo UI", size=9.5, color="EFF6FF"), fill=fill_navy,
                    alignment=Alignment(horizontal="left", vertical="center", indent=1))
    ws.row_dimensions[2].height = 20

    curr_r = 4

    # =========================================================================
    # 1. システム全体相関図（ビジュアルダイアグラム画像）
    # =========================================================================
    merge_and_style(ws, curr_r, 1, curr_r, GRID_TOTAL_COLS,
                    value="1. システム全体相関図（ユーザー端末 ⇄ GitHub Pages ⇄ Supabase Tokyo ⇄ Google APIs / GAS ⇄ LINE）",
                    font=f_sec_h1, fill=fill_blue_med, alignment=Alignment(horizontal="left", vertical="center", indent=1))
    ws.row_dimensions[curr_r].height = 24
    curr_r += 1

    # ダイアグラム画像を生成してシートに挿入
    png_path = generate_diagram_image()
    if os.path.exists(png_path):
        img = Image(png_path)
        img.width = 1560
        img.height = 760
        ws.add_image(img, f"A{curr_r}")

    # 画像の高さに合わせて行の高さを確保 (760px = 20px * 38行)
    image_rows = 38
    for r in range(curr_r, curr_r + image_rows):
        ws.row_dimensions[r].height = 20
    curr_r += image_rows

    curr_r += 1  # 空白行

    # =========================================================================
    # 2. サーバー・ホスティング配置一覧表
    # =========================================================================
    merge_and_style(ws, curr_r, 1, curr_r, GRID_TOTAL_COLS,
                    value="2. サーバー・ホスティング配置一覧（各サーバーの所在・稼働資産・役割定義）",
                    font=f_sec_h1, fill=fill_blue_med, alignment=Alignment(horizontal="left", vertical="center", indent=1))
    ws.row_dimensions[curr_r].height = 24
    curr_r += 1

    headers_server = [
        ("No", 1, 3, al_center),
        ("サーバー / サービス名", 4, 15, al_center),
        ("ホスティング環境 / リージョン", 16, 28, al_center),
        ("稼働資産 / エンドポイントURL", 29, 45, al_center),
        ("役割・担当機能", 46, 64, al_center),
        ("特徴・技術仕様", 65, 80, al_center)
    ]
    for h, sc, ec, al in headers_server:
        merge_and_style(ws, curr_r, sc, curr_r, ec, value=h, font=f_th, fill=fill_navy, alignment=al, border=border_th)
    ws.row_dimensions[curr_r].height = 24
    curr_r += 1

    servers_data = [
        ("1", "ユーザー端末\n(Client)", "スマートフォン (iOS / Android)\nPC ブラウザ", "・Webアプリ (PWA / SPA)\n・LINEアプリ (部員のスマホ)",
         "・PWA画面の即時レンダリング・楽観的UI更新\n・Supabase JWTセッション管理\n・LINEアプリでの雨天中止/リマインド通知受信",
         "・GitHub Pages から配信され端末上で実行\n・WebアプリからSupabaseへ直接CRUD通信\n・部員個人のスマホへLINEプッシュ着信"),
        ("2", "Webホスティング\n(GitHub Pages)", "GitHub Pages Global CDN\n(gh-pages ブランチ)", "https://fcbenten.github.io/team-management/\n・index.html (HTML/CSS/JSバンドル)\n・sw.js / manifest.json",
         "・★Webアプリ本体のホスティング・配信元★\n・ブラウザ初回アクセス時のPWA配信\n・Service Worker キャッシュによるロード",
         "・ソースコード(main)とPWA配信(gh-pages)を完全分離\n・SupabaseではなくGitHub Pagesにアプリが載っている\n・HTTPS GET による静的コンテンツ配信"),
        ("3", "クラウドデータベース\n(Supabase)", "Supabase Cloud\n東京リージョン (ap-northeast-1)", "PostgreSQL 17.11 データベース\nPostgREST API (/rest/v1/*)\nSupabase Storage (/storage/v1/*)\nEdge Functions / pg_cron",
         "・★全業務データの保管・永続化 (90%以上)★\n・全16リレーショナルテーブルのCRUD\n・アバター写真のCDN配信・アップロード\n・毎時定時リマインド・LINE/Web Push配信\n・Google Places API (New) 仲介 ＆ 日次/月次上限管理",
         "・アプリが載る場所ではなく『データ保管庫・通知/API中継基盤』\n・端末のWebアプリから直接REST通信 (SupabaseService)\n・Row Level Security (RLS) によるDB層認可保護\n・pg_cron + send-daily-reminders で定時実行\n・search-places で Places APIキーを隔離し無料枠超過を防止"),
        ("4", "バックエンドAPI ＆ 外部連携\n(Google サービス)", "Google Cloud / GAS\n東京 / グローバル サーバーレス", "GAS Web App\n・Google カレンダー API v3\n・Google OAuth 2.0\n・Google Places API (New)\n・Google Maps 検索URL連携",
         "・カレンダー原本データの作成・更新・削除 ＆ 予定取得\n・Google OAuth 2.0 認可コード交換とトークン発行\n・GASエラー検知時の代表LINE通知 (notification_rules連動)\n・予定場所オートコンプリート候補取得 (Places API New / search-places 経由)\n・予定詳細からの Google マップ外部ブラウザ連携",
         "・カレンダー/OAuthは端末から GasApi 経由（許可済み4関数のみ POST）\n・Google Places API (New) は Supabase Edge Function (search-places) 経由で APIキー隔離\n・places_api_usage (日250/月8,000回上限) で Google 無料枠超過を物理防止"),
        ("5", "通知配信プラットフォーム\n(LINE Platform)", "LINE Corporation\nGlobal Cloud", "LINE Messaging API\n(FC Benten 公式アカウント)",
         "・通知ルールに応じたお知らせ連動外部通知（LINE / Web Push統一配信）\n・出欠未回答・備品当番の定時リマインド配信\n・システムエラー発生時の代表向けLINEアラート",
         "・Supabase Edge Functions（send-line-push / send-daily-reminders）および GAS エラー通知から発信\n・部員のスマートフォン（LINEアプリ）へ直接プッシュ着信\n・通知管理画面（SCR12）からルールごとに送信制御")
    ]

    for s_idx, s in enumerate(servers_data):
        fill_curr = fill_even if s_idx % 2 == 0 else fill_odd
        line_cnt = max(len(s[1].split('\n')), len(s[3].split('\n')), len(s[4].split('\n')), len(s[5].split('\n')))
        ws.row_dimensions[curr_r].height = max(26, line_cnt * 16 + 6)
        cols = [
            (1, 3, s[0], f_td_bold, al_top_center),
            (4, 15, s[1], f_td_bold, al_top_left),
            (16, 28, s[2], f_td, al_top_left),
            (29, 45, s[3], f_td_code, al_top_left),
            (46, 64, s[4], f_td, al_top_left),
            (65, 80, s[5], f_td, al_top_left)
        ]
        for sc, ec, val, fnt, al in cols:
            merge_and_style(ws, curr_r, sc, curr_r, ec, value=val, font=fnt, fill=fill_curr, alignment=al)
        curr_r += 1

    curr_r += 1  # 空白行

    # =========================================================================
    # 3. サーバー間・クライアント間 通信プロトコル相関表
    # =========================================================================
    merge_and_style(ws, curr_r, 1, curr_r, GRID_TOTAL_COLS,
                    value="3. サーバー間・クライアント間 通信プロトコル相関表（通信経路・プロトコル・認証・送受信データ定義）",
                    font=f_sec_h1, fill=fill_navy, alignment=Alignment(horizontal="left", vertical="center", indent=1))
    ws.row_dimensions[curr_r].height = 24
    curr_r += 1

    headers_comm = [
        ("通信ID", 1, 5, al_center),
        ("送信元 (From) ➔ 送信先 (To)", 6, 23, al_center),
        ("プロトコル / 方式", 24, 35, al_center),
        ("認証・認可方式", 36, 48, al_center),
        ("主な送受信データ", 49, 66, al_center),
        ("対象画面・機能", 67, 80, al_center)
    ]
    for h, sc, ec, al in headers_comm:
        merge_and_style(ws, curr_r, sc, curr_r, ec, value=h, font=f_th, fill=fill_navy, alignment=al, border=border_th)
    ws.row_dimensions[curr_r].height = 24
    curr_r += 1

    comms_data = [
        ("COMM-01", "GitHub Pages ➔ ユーザー端末", "HTTPS GET\n(Static CDN)", "認証なし (公開静的配信)",
         "PWAバンドル資産 (index.html, manifest.json, sw.js, アイコン画像)", "初回アクセス・画面リロード\n(Webアプリの配信)"),
        ("COMM-02\n★主通信★", "ユーザー端末 [Webアプリ] ⇄ Supabase", "HTTPS Direct REST\n(GET/POST/PATCH/DELETE)", "Supabase JWT (Bearer Token)\n＋ Row Level Security (RLS)",
         "全業務データのJSONペイロード (members, matches, score_logs, attendance, equipment, bulletin 等)", "全業務画面 (出欠、試合、掲示板、備品、名簿等 全通信の90%以上)"),
        ("COMM-03", "ユーザー端末 [Webアプリ] ⇄ Supabase Storage", "HTTPS GET (CDN閲覧)\nHTTPS POST (Upload)", "Supabase JWT (アップロード時)\n公開バケット (閲覧時)",
         "アバター画像バイナリ (256x256 クロップド JPEG/PNG 画像データ)", "SCR11: プロフィール画像アップロード\n各画面の顔写真アイコン表示"),
        ("COMM-04", "ユーザー端末 [Webアプリ] ➔ Google (GAS)", "GasApi (HTTPS POST)\n※許可済みGoogle連携4関数のみ", "Google セッション / OAuth 2.0",
         "Google OAuth URL取得/認可コード交換、カレンダー予定作成・更新・削除リクエスト", "初回部員登録 (OAuth連携)\nSCR07: チーム予定の作成・更新・削除"),
        ("COMM-05\n★重要連携★", "Google (GAS) ⇄ Supabase (DB)", "HTTPS Direct REST\n(PostgREST API)", "Supabase Service Role / API Key",
         "Google OAuth リフレッシュトークン保存、カレンダー同期用部員名簿照合、エラー通知設定参照", "部員初回登録時のトークン保管\n予定同期時の名簿照合・GASエラーログ記録"),
        ("COMM-06", "Google (GAS) ⇄ Google カレンダー API", "Google API v3\n(OAuth 2.0)", "OAuth 2.0 Bearer Token\n(カレンダー編集スコープ)",
         "Google カレンダー予定イベント原本取得、attendees.responseStatus パッチ更新", "SCR07: チーム公式予定の原本同期・出欠反映"),
        ("COMM-07", "Google (GAS) ➔ LINE Platform", "HTTPS POST\n(Messaging API / Edge Function)", "notification_rules連動\n(system_error_alert)",
         "GASバックエンド想定外エラー検知時の代表（role='代表'）向けシステムエラーアラート", "システム監視 / エラー通知"),
        ("COMM-08\n★統合通知★", "Supabase ➔ LINE / Web Push", "pg_cron (毎時) ＋\nEdge Functions (HTTPS POST)", "LINE Channel Token / VAPID\n(notification_rules 連動)",
         "定時リマインド（send-daily-reminders）およびイベント連動通知（send-line-push / send-web-push）", "SCR02: ベルお知らせ＆統一外部通知\nSCR12: 代表専用通知管理ルール連動"),
        ("COMM-09", "LINE / Web Push ➔ ユーザー端末", "LINE Push / Web Push\n(APNs / FCM)", "LINEアカウント / Push購読紐付け",
         "部員個人のスマートフォン・ブラウザへの通知着信（個人受信設定およびルール設定に従う）", "部員のスマホ・ブラウザ通知"),
        ("COMM-10\n★場所検索★", "ユーザー端末 ➔ Supabase Edge Function\n➔ Google Places API (New)", "HTTPS POST (Edge Function)\nplaces.googleapis.com/v1", "Supabase Anon/JWT ＋\nX-Goog-Api-Key (Env隔離)\n＋ places_api_usage 上限管理",
         "予定場所の入力文字列・セッショントークン ⇄ 日本国内の施設名・住所候補JSON", "SCR07: 予定作成/編集の場所オートコンプリート\n(日次250 / 月次8,000回上限超過時は履歴フォールバック)"),
        ("COMM-11", "ユーザー端末 ➔ Google マップ", "HTTPS GET\n(外部URL / 地図アプリ起動)", "認証なし (公開地図検索URL)",
         "開催場所（施設名＋住所）クエリ付き地図検索リンクの別タブ/外部アプリ起動", "SCR07: 予定詳細の開催場所マップ起動")
    ]

    for c_idx, c in enumerate(comms_data):
        fill_curr = fill_even if c_idx % 2 == 0 else fill_odd
        line_cnt = max(len(c[1].split('\n')), len(c[2].split('\n')), len(c[3].split('\n')), len(c[4].split('\n')), len(c[5].split('\n')))
        ws.row_dimensions[curr_r].height = max(26, line_cnt * 16 + 6)
        cols = [
            (1, 5, c[0], f_td_bold, al_top_center),
            (6, 23, c[1], f_td_bold, al_top_left),
            (24, 35, c[2], f_td_code, al_top_left),
            (36, 48, c[3], f_td, al_top_left),
            (49, 66, c[4], f_td, al_top_left),
            (67, 80, c[5], f_td, al_top_left)
        ]
        for sc, ec, val, fnt, al in cols:
            merge_and_style(ws, curr_r, sc, curr_r, ec, value=val, font=fnt, fill=fill_curr, alignment=al)
        curr_r += 1

    curr_r += 1  # 空白行

    # =========================================================================
    # 4. 新アーキテクチャの設計思想とセキュリティ設計
    # =========================================================================
    merge_and_style(ws, curr_r, 1, curr_r, GRID_TOTAL_COLS,
                    value="4. 新アーキテクチャの設計思想・高レスポンスおよびセキュリティ設計",
                    font=f_sec_h1, fill=fill_green_med, alignment=Alignment(horizontal="left", vertical="center", indent=1))
    ws.row_dimensions[curr_r].height = 24
    curr_r += 1

    design_blocks = [
        (
            "① 直接REST通信アーキテクチャ (Supabase Direct 通信)",
            "【旧GAS・スプレッドシート構成】\n"
            "ブラウザ ➔ GASサーバー ➔ Google Drive API ➔ スプレッドシート3ファイル直列読込 という多段中継により、処理遅延が発生していた。\n\n"
            "【新アーキテクチャ (Ver 2.0.0)】\n"
            "東京リージョン (ap-northeast-1) に配置された Supabase PostgREST へ、端末ブラウザから直接 HTTPS 通信を実行。\n"
            "多段中継を完全排除したことで、全CRUD操作（出欠、試合、掲示板、備品、名簿）において高レスポンスな通信を実現。"
        ),
        (
            "② Row Level Security (RLS) によるデータベース層での認可保護",
            "【クライアント直接通信に伴うセキュリティ担保】\n"
            "ブラウザからDBへ直接接続する構成をとるため、認可制御はアプリ層ではなく PostgreSQL の Row Level Security (RLS) で物理強制。\n\n"
            "【厳格なポリシー定義】\n"
            "・members: 代表・副代表のみ編集・追加可能。一般部員は自身のプロフィール情報のみ更新可能。\n"
            "・attendance: ログインユーザー本人の member_id のみ出欠の登録・変更が可能。\n"
            "・bulletin_posts / bulletin_comments: 全部員が自由に投稿・閲覧可能。既存投稿やコメントの編集・削除・ピン留め変更は投稿者本人（当事者）または代表のみ可能。\n"
            "※ 万が一フロントエンドのコードが改ざんされても、不正な通信は PostgreSQL エンジンが拒否。"
        ),
        (
            "③ シークレット完全隔離とバックエンドAPI仲介 (GAS ＆ Functions)",
            "【最小特権アーキテクチャ】\n"
            "Google カレンダーの更新や Google OAuth 認可コード交換など、「秘密鍵 (Client Secret) を要する処理」を Google Apps Script に集約。\n\n"
            "【機密情報の保護】\n"
            "Google OAuth Client Secret や LINE Channel Access Token などの秘密鍵は、フロントエンド（ブラウザ）に一切露出させず、GAS Script Properties や Supabase 環境変数に永続隔離。\n"
            "クライアント端末には一切秘密鍵を露出させず、安全な API 仲介を実現。"
        ),
        (
            "④ PWA ＆ Service Worker によるオフライン耐性と自動更新管理",
            "【グラウンド・遠征先での安定稼働】\n"
            "GitHub Pages CDN から配信される静的PWAアセットは、Service Worker (sw.js) により端末内にローカルキャッシュ。\n"
            "電波の届きにくいグラウンドや体育館でも端末キャッシュから起動でき、通信復帰後にバックグラウンドで自動同期します。\n\n"
            "【デプロイ後の最新版自動検知（PC・iPhone/スマホ両対応）】\n"
            "・sw.js はHTML取得時に { cache: 'no-store' } でHTTPキャッシュをバイパスし、version.json はSWを通さず直接照会します。\n"
            "・前面表示中は1分毎（サイレント）、アプリ復帰時は visibilitychange / pageshow / focus で最新バージョンを確認。\n"
            "・PC環境および入力中・モーダル表示中は突然のリロードを行わず共通更新通知バナー（#appUpdateBanner）を表示し、スマホで非入力状態のまま裏から15秒以上経過して復帰した場合のみ自動リロードで最新版へ更新します。"
        ),
        (
            "⑤ WEBアプリの所在と各サービスの明確な役割分担（GitHub Pages・Supabase・Google・LINE）",
            "【Webアプリはどこにあるか？】\n"
            "Webアプリ本体（HTML / CSS / JavaScript / PWAバンドル）がホスティングされているのは『GitHub Pages』です。\n"
            "ユーザーがスマホやPCでアクセスすると、GitHub Pages からアプリが端末へ配信・キャッシュされ、端末のブラウザ上でアプリが実行されます。\n\n"
            "【Supabase の役割（クラウドデータベース）】\n"
            "Supabase はアプリの置き場ではなく、端末で動くWebアプリから直接接続する『クラウドデータベース（PostgreSQL 17 / Auth / Storage）』です。\n"
            "出欠、試合記録、掲示板、名簿、備品などの全データを直接REST通信でセキュアに読み書きします。\n\n"
            "【Google サービスとの通信（Webアプリ ➔ GasApi / Edge Functions ➔ Google APIs）】\n"
            "端末の『Webアプリ』からは Google カレンダー作成/更新/削除および Google OAuth 認証の4処理のみ『GasApi』経由で GAS を呼び出します（DB/Storage 処理は SupabaseService を直接呼び出します）。\n"
            "GAS は Google カレンダー API (v3) を操作して予定同期を行い、Google 認証サーバーと通信して OAuth トークンを発行します。\n"
            "さらに GAS は Supabase REST API と直接通信し、OAuthトークンの保管や部員名簿の照合を行います。\n"
            "また予定登録時の場所オートコンプリートは、Webアプリから Supabase Edge Function（search-places）経由で Google Places API (New) を呼び出し、APIキーを隔離したうえで places_api_usage により日次250回・月次8,000回の無料枠超過防止ガードを行っています（予定詳細からは Google マップ検索URLで外部地図を開きます）。\n\n"
            "【お知らせ ＆ 統一通知アーキテクチャ（お知らせ ⊃ 外部通知）】\n"
            "・定時リマインド: pg_cron（毎時0分起動）から Supabase Edge Function（send-daily-reminders）を実行し、SCR12 の通知タイミング設定に従いお知らせ記録＋LINE/Web Push配信を行います。\n"
            "・イベント連動通知: 各操作時に SupabaseNotificationService.emitAppEvent が notification_rules を判定し、「お知らせ」ON 時はベル一覧へ記録、「外部通知」も ON 時は LINE＋Web Push を統一配信します。"
        )
    ]

    for title, desc in design_blocks:
        merge_and_style(ws, curr_r, 1, curr_r, GRID_TOTAL_COLS, value=title,
                        font=f_sec_h2, fill=fill_bg_light, alignment=Alignment(horizontal="left", vertical="center", indent=1))
        ws.row_dimensions[curr_r].height = 22
        curr_r += 1

        line_cnt = len(desc.split('\n'))
        ws.row_dimensions[curr_r].height = max(24, line_cnt * 16 + 8)
        merge_and_style(ws, curr_r, 1, curr_r, GRID_TOTAL_COLS, value=desc,
                        font=f_td, fill=fill_odd, alignment=al_top_left)
        curr_r += 1
        curr_r += 1  # 余白行

    print("System Architecture & Interaction Sheet successfully built.")
    return ws
