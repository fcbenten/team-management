# -*- coding: utf-8 -*-
"""
render_flow_diagram.py
ユーザー要望に基づき「実装に完全忠実化」したアーキテクチャ＆システム相関図:
1. Google大箱内の配置を左右反転:
   - 左側: GAS (Google Apps Script) を配置（WebアプリからのAPI受け口）
   - 右側: Google カレンダー API (v3) ＆ 認証 (Google OAuth 2.0)
   - 「特権代行」の文言を撤廃し「バックエンドAPI ＆ 外部連携」に純化
2. 通信経路（矢印）を実装実態に合わせて完全忠実化:
   - WEB アプリ ➔ GAS: GasApi (HTTPS POST / Google連携専用) によるAPI呼び出し（水平直線）
   - GAS ➔ Google カレンダー API: 予定作成/更新/削除・取得（水平直線）
   - GAS ➔ 認証 (Google OAuth 2.0): 認可コード交換・トークン発行（水平直線）
   - GAS ⇄ supabase (DB): OAuthトークン保存・名簿照合・エラー設定参照（垂直双方向直線）
   - GASエラー通知: GAS ➔ LINE Messaging API: システムエラー代表アラート（垂直直線）
   - 統合通知/定時リマインド: supabase ➔ LINE Messaging API: Edge Functions + pg_cron 経由（右外側C字カーブ）
   - LINE Messaging API ➔ LINE アプリ: プッシュ通知着信（水平直線）
   - GitHub Pages ➔ WEB アプリ: PWA配信（点線カーブ）
   - WEB アプリ ⇄ supabase: Direct CRUD通信（太い水平双方向直線）
"""
import os
import base64
from playwright.sync_api import sync_playwright

def get_base64_image(path):
    with open(path, "rb") as f:
        return base64.b64encode(f.read()).decode("utf-8")

def build_html():
    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    assets_dir = os.path.join(base_dir, "docs", "assets")
    
    line_app_b64 = get_base64_image(os.path.join(assets_dir, "logo_line_app.png"))
    gas_b64 = get_base64_image(os.path.join(assets_dir, "logo_gas.png"))

    return f"""<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8">
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  body {{
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif;
    background: #FFFFFF;
    color: #1F2937;
    padding: 16px 24px;
    width: 1560px;
    height: 760px;
    overflow: hidden;
  }}

  /* ヘッダー */
  .header-group {{
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    margin-bottom: 12px;
    padding-bottom: 6px;
    border-bottom: 2px solid #F1F5F9;
  }}
  .title {{
    font-size: 24px;
    font-weight: 800;
    color: #0F172A;
    letter-spacing: -0.02em;
  }}
  .sub-title {{
    font-size: 13px;
    color: #64748B;
    font-weight: 600;
  }}

  /* キャンバス（絶対配置領域） */
  .canvas {{
    position: relative;
    width: 100%;
    height: 685px;
  }}

  /* 大箱（親カード） */
  .big-box {{
    background: #FFFFFF;
    border-radius: 16px;
    position: absolute;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.04);
  }}

  /* バッジ */
  .badge {{
    font-size: 10px;
    font-weight: 800;
    padding: 3px 9px;
    border-radius: 6px;
    display: inline-block;
    white-space: nowrap;
  }}

  /* 小箱（子アイテム） */
  .small-box {{
    background: #FFFFFF;
    border-radius: 12px;
    padding: 10px 14px;
    display: flex;
    align-items: center;
    gap: 12px;
  }}
  .icon-box {{
    width: 42px;
    height: 42px;
    border-radius: 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }}

  /* 矢印注記ラベル */
  .arrow-label {{
    position: absolute;
    font-size: 9.5px;
    font-weight: 700;
    background: #FFF7ED;
    color: #C2410C;
    border: 1px solid #FDBA74;
    border-radius: 4px;
    padding: 2px 6px;
    white-space: nowrap;
    z-index: 10;
  }}
  .arrow-label-vertical {{
    position: absolute;
    font-size: 9.5px;
    font-weight: 700;
    background: #FFF7ED;
    color: #C2410C;
    border: 1px solid #FDBA74;
    border-radius: 4px;
    padding: 6px 3px;
    writing-mode: vertical-rl;
    text-orientation: mixed;
    white-space: nowrap;
    letter-spacing: 1px;
    z-index: 10;
  }}
</style>
</head>
<body>

<div class="header-group">
  <div class="title">アーキテクチャ ＆ システム相関図</div>
  <div class="sub-title">FC Benten チーム管理システム（クライアント・Supabase・Google・LINEの実装通信相関）</div>
</div>

<div class="canvas">

  <!-- ========================================================
       SVG レイヤー（シャープで美しいオレンジ矢印・実装忠実配線）
       ======================================================== -->
  <svg style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; z-index: 5;" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <!-- オレンジ矢印 (終点) -->
      <marker id="arr-orange" markerWidth="9" markerHeight="9" refX="7.5" refY="4.5" orient="auto" markerUnits="userSpaceOnUse">
        <path d="M 1 1 L 8 4.5 L 1 8 Z" fill="#EA580C"/>
      </marker>
      <!-- オレンジ矢印 (始点逆向き) -->
      <marker id="arr-orange-rev" markerWidth="9" markerHeight="9" refX="1.5" refY="4.5" orient="auto" markerUnits="userSpaceOnUse">
        <path d="M 8 1 L 1 4.5 L 8 8 Z" fill="#EA580C"/>
      </marker>
    </defs>

    <!-- 1. GitHub Pages (小箱) ➔ WEB アプリ (小箱) [オレンジ点線] -->
    <path d="M 246 78 C 280 78, 290 85, 323 85" stroke="#EA580C" stroke-width="2.5" stroke-dasharray="4 3" fill="none" marker-end="url(#arr-orange)"/>

    <!-- 2. WEB アプリ (小箱) ⇄ supabase (【大箱】の左外枠に直結！) [太い双方向矢印] -->
    <path d="M 652 85 H 718" stroke="#EA580C" stroke-width="3" fill="none" marker-start="url(#arr-orange-rev)" marker-end="url(#arr-orange)"/>

    <!-- 3. WEB アプリ (小箱) ➔ GAS (Google Apps Script) [水平直線！] -->
    <path d="M 652 340 H 740" stroke="#EA580C" stroke-width="3" fill="none" marker-end="url(#arr-orange)"/>

    <!-- 4. GAS (小箱) ➔ Google カレンダー API (小箱) [水平直線！] -->
    <path d="M 1116 363 H 1134" stroke="#EA580C" stroke-width="2.5" fill="none" marker-end="url(#arr-orange)"/>

    <!-- 5. GAS (小箱) ➔ 認証 (Google OAuth 2.0) [水平直線！] -->
    <path d="M 1116 432 H 1134" stroke="#EA580C" stroke-width="2.5" fill="none" marker-end="url(#arr-orange)"/>

    <!-- 6. GAS (小箱) ⇄ supabase DB (小箱) [大箱跨ぎの垂直双方向矢印！] -->
    <path d="M 1010 262 V 155" stroke="#EA580C" stroke-width="2.5" fill="none" marker-start="url(#arr-orange-rev)" marker-end="url(#arr-orange)"/>

    <!-- 6b. supabase Edge Functions ➔ Google Places API (New) [大箱跨ぎの垂直矢印！] -->
    <path d="M 1370 155 V 262" stroke="#EA580C" stroke-width="2.5" fill="none" marker-end="url(#arr-orange)"/>

    <!-- 7. GAS (小箱) ➔ LINE Messaging API (小箱) [垂直下向き矢印！] -->
    <path d="M 880 468 V 566" stroke="#EA580C" stroke-width="2.5" fill="none" marker-end="url(#arr-orange)"/>

    <!-- 8. 手動通知: supabase (大箱) ➔ LINE Messaging API (小箱) [右外側C字カーブ！] -->
    <path d="M 1470 85 C 1540 85, 1540 618, 1204 618" stroke="#EA580C" stroke-width="2.5" fill="none" marker-end="url(#arr-orange)"/>

    <!-- 9. LINE Messaging API (小箱) ➔ LINE アプリ (小箱) [水平直線！] -->
    <path d="M 740 618 H 652" stroke="#EA580C" stroke-width="3" fill="none" marker-end="url(#arr-orange)"/>
  </svg>

  <!-- 矢印注記バッジ -->
  <!-- GAS ⇄ DB 間の注記 -->
  <div class="arrow-label" style="top: 181px; left: 1018px;">OAuthトークン保存 / 名簿照合</div>

  <!-- Edge Functions ➔ Google Places API 間の注記 -->
  <div class="arrow-label" style="top: 181px; left: 1222px;">場所候補検索 (上限ガード)</div>

  <!-- GAS ➔ 通知API間の注記 -->
  <div class="arrow-label" style="top: 493px; left: 888px;">システムエラー通知 (代表)</div>

  <!-- 統合通知・定時リマインド (Edge Functions) の注記 -->
  <div class="arrow-label-vertical" style="top: 295px; left: 1496px;">定期・イベント通知 (Functions)</div>


  <!-- ========================================================
       1. GitHub (大箱・左上)
       ======================================================== -->
  <div class="big-box" style="top: 0; left: 16px; width: 245px; height: 130px; padding: 12px 14px; background: #0F172A; border: 1.5px solid #334155; color: #FFFFFF;">
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; border-bottom: 1px solid #334155; padding-bottom: 4px;">
      <div style="display: flex; align-items: center; gap: 6px;">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="#FFFFFF">
          <path fill-rule="evenodd" clip-rule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017C2 16.446 4.87 20.198 8.84 21.52C9.34 21.61 9.52 21.3 9.52 21.03C9.52 20.79 9.51 20.01 9.51 19.17C6.73 19.77 6.14 18.6 5.92 18.01C5.8 17.7 5.29 16.77 4.84 16.52C4.47 16.32 3.94 15.83 4.83 15.82C5.66 15.81 6.26 16.58 6.46 16.9C7.4 18.52 8.93 18.07 9.54 17.79C9.63 17.11 9.9 16.65 10.2 16.39C7.97 16.14 5.64 15.28 5.64 11.45C5.64 10.36 6.03 9.46 6.67 8.76C6.57 8.51 6.22 7.48 6.77 6.1C6.77 6.1 7.61 5.84 9.52 7.13C10.32 6.91 11.17 6.8 12.02 6.8C12.87 6.8 13.72 6.91 14.52 7.13C16.43 5.83 17.27 6.1 17.27 6.1C17.82 7.48 17.47 8.51 17.37 8.76C18.01 9.46 18.4 10.35 18.4 11.45C18.4 15.29 16.06 16.14 13.83 16.39C14.2 16.71 14.52 17.32 14.52 18.28C14.52 19.65 14.51 20.76 14.51 21.03C14.51 21.3 14.69 21.62 15.2 21.52C19.16 20.19 22.03 16.44 22.03 12.017C22.03 6.484 17.553 2 12 2Z"/>
        </svg>
        <span style="font-size: 14.5px; font-weight: 800;">GitHub</span>
      </div>
      <span class="badge" style="background: #334155; color: #94A3B8; font-size: 8.5px;">Webホスティング</span>
    </div>

    <!-- 小箱: github pages -->
    <div style="background: #1E293B; border: 1.5px solid #475569; border-radius: 10px; padding: 8px 12px; height: 64px;">
      <div style="font-size: 13px; font-weight: 800; color: #FFFFFF;">github pages</div>
      <div style="font-size: 10.5px; color: #38BDF8; font-weight: 700; margin-top: 1px;">fcbenten.github.io</div>
      <div style="font-size: 9px; color: #94A3B8; margin-top: 1px;">PWAバンドル資産の配信元</div>
    </div>
  </div>


  <!-- ========================================================
       2. PC スマートフォン (大箱・中列)
       ======================================================== -->
  <div class="big-box" style="top: 0; left: 305px; width: 365px; height: 680px; padding: 16px 18px; border: 2px solid #CBD5E1; background: #F8FAFC; display: flex; flex-direction: column; justify-content: space-between;">
    <div>
      <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1.5px solid #E2E8F0; padding-bottom: 6px; margin-bottom: 12px;">
        <div style="display: flex; align-items: center; gap: 6px;">
          <span style="font-size: 16px;">💻📱</span>
          <span style="font-size: 15.5px; font-weight: 800; color: #0F172A;">PC スマートフォン</span>
        </div>
        <span class="badge" style="background: #475569; color: #FFFFFF; font-size: 9.5px;">クライアント環境</span>
      </div>

      <!-- 小箱1: WEB アプリ -->
      <div style="background: #FFFFFF; border: 2.5px solid #0284C7; border-radius: 14px; padding: 16px; box-shadow: 0 4px 12px rgba(2, 132, 199, 0.08); height: 305px; display: flex; flex-direction: column; justify-content: space-between;">
        <div>
          <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 12px;">
            <div class="icon-box" style="background: #E0F2FE;">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                <rect width="24" height="24" rx="6" fill="#0284C7"/>
                <path d="M4 11 L12 5 L20 11 M6 10 V18 C6 18.5 6.5 19 7 19 H17 C17.5 19 18 18.5 18 18 V10" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M10 19 V13 H14 V19" stroke="#FFFFFF" stroke-width="2" stroke-linejoin="round"/>
              </svg>
            </div>
            <div>
              <div style="font-size: 17px; font-weight: 800; color: #0284C7;">WEB アプリ</div>
              <div style="font-size: 11.5px; color: #475569; font-weight: 700;">Vanilla JS (SPA / PWA)</div>
            </div>
          </div>
          <div style="font-size: 11px; color: #64748B; line-height: 1.65; border-top: 1px solid #F1F5F9; padding-top: 10px;">
            <div>・ブラウザ実行 / ホーム画面起動</div>
            <div>・出欠、スコア入力、掲示板、名簿</div>
            <div>・Supabase Direct CRUD ＆ Edge Functions</div>
            <div>・GasApi 呼び出し (カレンダー / OAuth)</div>
            <div>・Google マップ検索連携 (外部遷移)</div>
          </div>
        </div>
        <div style="background: #F0F9FF; border: 1px solid #BAE6FD; border-radius: 8px; padding: 6px 10px; text-align: center; font-size: 10px; color: #0369A1; font-weight: 700;">
          各クラウド基盤と直接セキュア通信
        </div>
      </div>
    </div>

    <!-- 小箱2: LINE アプリ (ユーザー提供の公式ロゴ logo_line_app.png) -->
    <div style="background: #FFFFFF; border: 2.5px solid #06C755; border-radius: 14px; padding: 14px 16px; box-shadow: 0 4px 12px rgba(6, 199, 85, 0.08); display: flex; align-items: center; gap: 14px; height: 95px;">
      <img src="data:image/png;base64,{line_app_b64}" style="width: 46px; height: 46px; border-radius: 10px; object-fit: contain;" alt="LINE"/>
      <div>
        <div style="font-size: 16px; font-weight: 800; color: #06C755;">LINE アプリ</div>
        <div style="font-size: 11px; color: #475569; font-weight: 700; margin-top: 2px;">部員個人のスマホアプリ</div>
        <div style="font-size: 10px; color: #64748B; margin-top: 2px;">定時リマインド・ルール連動通知を受信</div>
      </div>
    </div>
  </div>


  <!-- ========================================================
       3. supabase (大箱・右上)
       ======================================================== -->
  <div class="big-box" style="top: 0; left: 720px; width: 750px; height: 175px; padding: 16px 20px; border: 2px solid #10B981;">
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; border-bottom: 1.5px solid #E2E8F0; padding-bottom: 6px;">
      <div style="display: flex; align-items: center; gap: 10px;">
        <svg width="24" height="24" viewBox="0 0 109 113" fill="none">
          <path d="M63.7076 110.284C60.8481 113.885 55.0502 111.912 54.9624 107.314L53.9738 55.5768H99.1026C106.597 55.5768 110.745 64.1956 106.012 70.157L63.7076 110.284Z" fill="#3ECF8E"/>
          <path d="M45.297 2.71607C48.1565 -0.884784 53.9544 1.08779 54.0422 5.68607L54.4093 57.4232H10.268C2.77333 57.4232 -1.37464 48.8044 3.35808 42.843L45.297 2.71607Z" fill="#3ECF8E"/>
        </svg>
        <span style="font-size: 19px; font-weight: 800; color: #111827;">supabase</span>
        <span class="badge" style="background: #10B981; color: #FFFFFF;">クラウドデータベース (BaaS)</span>
      </div>
      <span style="font-size: 11px; color: #64748B; font-weight: 700;">東京リージョン (ap-northeast-1)</span>
    </div>

    <!-- 小箱4つ: 認証 / DB / ストレージ / Edge Functions -->
    <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; height: 90px;">
      <!-- 認証 -->
      <div class="small-box" style="border: 1.5px solid #D1FAE5; background: #F0FDF4; padding: 8px 10px; gap: 8px;">
        <div class="icon-box" style="background: #ECFDF5; width: 34px; height: 34px;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
            <rect x="5" y="11" width="14" height="10" rx="3" stroke="#10B981" stroke-width="2"/>
            <path d="M8 11 V7 C8 4.79 9.79 3 12 3 C14.21 3 16 4.79 16 7 V11" stroke="#10B981" stroke-width="2"/>
          </svg>
        </div>
        <div>
          <div style="font-size: 13px; font-weight: 800; color: #065F46;">認証</div>
          <div style="font-size: 9.5px; color: #047857; font-weight: 700; margin-top: 1px;">パスワード認証・JWT</div>
          <div style="font-size: 8.5px; color: #64748B; margin-top: 1px;">行単位セキュリティ (RLS)</div>
        </div>
      </div>

      <!-- DB -->
      <div class="small-box" style="border: 2px solid #10B981; background: #ECFDF5; box-shadow: 0 4px 12px rgba(16, 185, 129, 0.08); padding: 8px 10px; gap: 8px;">
        <div class="icon-box" style="background: #D1FAE5; width: 34px; height: 34px;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
            <ellipse cx="12" cy="6" rx="8" ry="3" stroke="#047857" stroke-width="2"/>
            <path d="M4 6 V12 C4 13.66 7.58 15 12 15 C16.42 15 20 13.66 20 12 V6" stroke="#047857" stroke-width="2"/>
            <path d="M4 12 V18 C4 19.66 7.58 21 12 21 C16.42 21 20 19.66 20 18 V12" stroke="#047857" stroke-width="2"/>
          </svg>
        </div>
        <div>
          <div style="font-size: 13px; font-weight: 800; color: #065F46;">DB</div>
          <div style="font-size: 9.5px; color: #047857; font-weight: 800; margin-top: 1px;">PostgreSQL 17</div>
          <div style="font-size: 8.5px; color: #64748B; margin-top: 1px;">業務データ / API上限管理</div>
        </div>
      </div>

      <!-- ストレージ -->
      <div class="small-box" style="border: 1.5px solid #D1FAE5; background: #F0FDF4; padding: 8px 10px; gap: 8px;">
        <div class="icon-box" style="background: #ECFDF5; width: 34px; height: 34px;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
            <path d="M14 2 H6 C4.9 2 4 2.9 4 4 V20 C4 21.1 4.9 22 6 22 H18 C19.1 22 20 21.1 20 20 V8 L14 2 Z" stroke="#10B981" stroke-width="2"/>
            <circle cx="10" cy="14" r="2" fill="#10B981"/>
          </svg>
        </div>
        <div>
          <div style="font-size: 13px; font-weight: 800; color: #065F46;">ストレージ</div>
          <div style="font-size: 9.5px; color: #047857; font-weight: 700; margin-top: 1px;">member-avatars</div>
          <div style="font-size: 8.5px; color: #64748B; margin-top: 1px;">写真保存 (CDN配信)</div>
        </div>
      </div>

      <!-- Edge Functions -->
      <div class="small-box" style="border: 1.5px solid #34D399; background: #F0FDF4; padding: 8px 10px; gap: 8px;">
        <div class="icon-box" style="background: #D1FAE5; width: 34px; height: 34px;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
            <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" stroke="#047857" stroke-width="2" stroke-linejoin="round"/>
          </svg>
        </div>
        <div>
          <div style="font-size: 12.5px; font-weight: 800; color: #065F46;">Functions</div>
          <div style="font-size: 9.5px; color: #047857; font-weight: 700; margin-top: 1px;">Edge Functions</div>
          <div style="font-size: 8.5px; color: #64748B; margin-top: 1px;">場所検索・Push配信</div>
        </div>
      </div>
    </div>
  </div>


  <!-- ========================================================
       4. Google (大箱・右中央)
       ※左右反転: 左側に GAS (APIサーバー)、右側にカレンダーAPI ＆ 認証
       ======================================================== -->
  <div class="big-box" style="top: 208px; left: 720px; width: 750px; height: 278px; padding: 14px 20px; border: 2px solid #3B82F6;">
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; border-bottom: 1.5px solid #E2E8F0; padding-bottom: 5px;">
      <div style="display: flex; align-items: center; gap: 8px;">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
          <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
          <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" fill="#FBBC05"/>
          <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" fill="#EA4335"/>
        </svg>
        <span style="font-size: 17px; font-weight: 800; color: #111827;">Google</span>
      </div>
      <span class="badge" style="background: #2563EB; color: #FFFFFF; font-size: 9.5px;">バックエンドAPI ＆ 外部連携</span>
    </div>

    <!-- 2列レイアウト: 左列(GAS: 幅375px) + 右列(Places / カレンダー / 認証) -->
    <div style="display: flex; gap: 18px; height: 202px;">
      <!-- 左列 (幅 375px): GAS (Webアプリからの受け口 ＆ サーバーAPI) -->
      <div style="width: 375px; display: flex; align-items: center;">
        <div class="small-box" style="width: 100%; height: 202px; border: 2px solid #34A853; background: #F0FDF4; box-shadow: 0 4px 12px rgba(52, 168, 83, 0.08); padding: 14px 16px; align-items: flex-start; gap: 14px;">
          <img src="data:image/png;base64,{gas_b64}" style="width: 50px; height: 50px; object-fit: contain; flex-shrink: 0; margin-top: 4px;" alt="GAS"/>
          <div style="flex: 1;">
            <div style="display: flex; justify-content: space-between; align-items: baseline;">
              <span style="font-size: 17px; font-weight: 800; color: #15803D;">GAS</span>
              <span style="font-size: 10px; color: #166534; font-weight: 700;">Google Apps Script</span>
            </div>
            <div style="font-size: 9.5px; color: #475569; margin-top: 8px; line-height: 1.68; border-top: 1px solid #DCFCE7; padding-top: 8px;">
              <div>・Google OAuth 認証 / トークン交換</div>
              <div>・カレンダー同期 ＆ 出欠更新 API</div>
              <div>・Supabase と直接連携 (トークン・名簿)</div>
              <div>・システムエラー検知時の代表LINE通知</div>
            </div>
          </div>
        </div>
      </div>

      <!-- 右列: Places API (New) / カレンダー API / 認証 (OAuth 2.0) -->
      <div style="flex: 1; display: flex; flex-direction: column; justify-content: space-between; gap: 6px; height: 202px;">
        <!-- Google Places API (New) -->
        <div class="small-box" style="border: 1.5px solid #A7F3D0; background: #ECFDF5; height: 63px; padding: 6px 12px; gap: 10px;">
          <div class="icon-box" style="background: #FFFFFF; border: 1.5px solid #A7F3D0; width: 34px; height: 34px;">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z" fill="#EA4335"/>
              <circle cx="12" cy="9" r="2.6" fill="#FFFFFF"/>
            </svg>
          </div>
          <div>
            <div style="font-size: 13px; font-weight: 800; color: #065F46;">Google Places API (New)</div>
            <div style="font-size: 9.5px; color: #047857; font-weight: 700; margin-top: 1px;">places.googleapis.com (Google Maps)</div>
            <div style="font-size: 8.5px; color: #64748B; margin-top: 1px;">予定場所候補検索 (日250 / 月8,000回上限ガード)</div>
          </div>
        </div>

        <!-- Google カレンダー API -->
        <div class="small-box" style="border: 1.5px solid #FCA5A5; background: #FEF2F2; height: 63px; padding: 6px 12px; gap: 10px;">
          <div class="icon-box" style="background: #FFFFFF; border: 1.5px solid #E2E8F0; width: 34px; height: 34px;">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
              <rect width="24" height="24" rx="5" fill="#FFFFFF"/>
              <path d="M5 3H19C20.1 3 21 3.9 21 5V8H3V5C3 3.9 3.9 3 5 3Z" fill="#4285F4"/>
              <path d="M21 8V19C21 20.1 20.1 21 19 21H17V8H21Z" fill="#34A853"/>
              <path d="M19 21H5C3.9 21 3 20.1 3 19V17H19V21Z" fill="#EA4335"/>
              <path d="M3 19V8H7V21H5C3.9 21 3 20.1 3 19Z" fill="#FBBC05"/>
              <rect x="6" y="8" width="12" height="10" fill="#FFFFFF"/>
              <text x="12" y="16" fill="#1A73E8" font-size="8.5" font-weight="900" font-family="-apple-system, sans-serif" text-anchor="middle">31</text>
            </svg>
          </div>
          <div>
            <div style="font-size: 13px; font-weight: 800; color: #991B1B;">Google カレンダー API</div>
            <div style="font-size: 9.5px; color: #DC2626; font-weight: 700; margin-top: 1px;">Google Calendar API v3</div>
            <div style="font-size: 8.5px; color: #64748B; margin-top: 1px;">チーム公式予定の原本データ / マスター</div>
          </div>
        </div>

        <!-- 認証 -->
        <div class="small-box" style="border: 1.5px solid #BFDBFE; background: #EFF6FF; height: 63px; padding: 6px 12px; gap: 10px;">
          <div class="icon-box" style="background: #DBEAFE; width: 34px; height: 34px;">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="10" stroke="#2563EB" stroke-width="2"/>
              <path d="M12 8 V12 L15 15" stroke="#2563EB" stroke-width="2" stroke-linecap="round"/>
            </svg>
          </div>
          <div>
            <div style="font-size: 13px; font-weight: 800; color: #1E40AF;">認証</div>
            <div style="font-size: 9.5px; color: #2563EB; font-weight: 700; margin-top: 1px;">Google OAuth 2.0</div>
            <div style="font-size: 8.5px; color: #64748B; margin-top: 1px;">アカウント連携・認可 (全部員必須)</div>
          </div>
        </div>
      </div>
    </div>
  </div>


  <!-- ========================================================
       5. LINE (大箱・右下)
       ======================================================== -->
  <div class="big-box" style="top: 514px; left: 720px; width: 750px; height: 164px; padding: 14px 20px; border: 2px solid #06C755; background: #F0FDF4;">
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; border-bottom: 1.5px solid #BBF7D0; padding-bottom: 5px;">
      <div style="display: flex; align-items: center; gap: 8px;">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="#06C755">
          <path d="M12 3C6.48 3 2 6.58 2 11c0 2.87 1.9 5.39 4.75 6.78-.21.78-.77 2.83-.88 3.27-.14.54.2.53.42.39.29-.19 3.96-2.7 4.54-3.11.39.05.78.08 1.17.08 5.52 0 10-3.58 10-8s-4.48-8-10-8z"/>
        </svg>
        <span style="font-size: 17px; font-weight: 800; color: #065F46;">LINE</span>
      </div>
      <span class="badge" style="background: #06C755; color: #FFFFFF; font-size: 9.5px;">公式アカウント通知基盤</span>
    </div>

    <!-- 小箱: API (Messaging API) -->
    <div class="small-box" style="border: 1.5px solid #BBF7D0; background: #FFFFFF; height: 95px; width: 460px; padding: 14px 18px; box-shadow: 0 4px 12px rgba(6, 199, 85, 0.06);">
      <div class="icon-box" style="background: #06C755;">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="#FFFFFF">
          <path d="M12 3C6.48 3 2 6.58 2 11c0 2.87 1.9 5.39 4.75 6.78-.21.78-.77 2.83-.88 3.27-.14.54.2.53.42.39.29-.19 3.96-2.7 4.54-3.11.39.05.78.08 1.17.08 5.52 0 10-3.58 10-8s-4.48-8-10-8z"/>
        </svg>
      </div>
      <div>
        <div style="font-size: 16px; font-weight: 800; color: #065F46;">API</div>
        <div style="font-size: 11px; color: #059669; font-weight: 700; margin-top: 1px;">LINE Messaging API</div>
        <div style="font-size: 9.5px; color: #64748B; margin-top: 2px;">雨天中止・出欠リマインドの公式通知配信</div>
      </div>
    </div>
  </div>

</div>

</body>
</html>
"""

def generate_diagram_image():
    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    docs_dir = os.path.join(base_dir, "docs")
    os.makedirs(docs_dir, exist_ok=True)

    html_path = os.path.join(docs_dir, "flow_diagram_fitted.html")
    png_path = os.path.join(docs_dir, "flow_diagram_fitted.png")

    html_content = build_html()
    with open(html_path, "w", encoding="utf-8") as f:
        f.write(html_content)

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            page = browser.new_page(viewport={"width": 1560, "height": 760})
            page.goto(f"file:///{html_path.replace(os.sep, '/')}")
            page.wait_for_timeout(300)
            page.screenshot(path=png_path, full_page=False)
            browser.close()
        print(f"Successfully generated {png_path} via Playwright (1560x760).")
        return png_path
    except Exception as e:
        print(f"Error generating diagram with Playwright: {e}")
        return None

if __name__ == "__main__":
    generate_diagram_image()
