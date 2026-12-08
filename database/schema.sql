-- ==============================================================================
-- FC Benten チーム管理システム Supabase Database Schema
-- Generated: 2026-11-10
-- Target: PostgreSQL 15+ (Supabase)
-- ==============================================================================

-- 1. メンバー名簿 (members)
CREATE TABLE IF NOT EXISTS public.members (
    member_id VARCHAR(50) PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    number VARCHAR(10),
    role VARCHAR(50) DEFAULT '選手',
    position VARCHAR(20) DEFAULT 'FP',
    birthday VARCHAR(20),
    email VARCHAR(255),
    phone VARCHAR(50),
    password_hash TEXT,
    token TEXT,
    linked_at TIMESTAMPTZ,
    avatar_url TEXT,
    notification_type VARCHAR(50),
    line_user_id VARCHAR(100),
    push_subscription TEXT,
    notify_settings TEXT,
    is_past BOOLEAN DEFAULT FALSE,
    member_type VARCHAR(20) DEFAULT 'REGULAR', -- 'REGULAR': 通常選手, 'SPECIAL': 助っ人・OG等のシステム予約枠
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. 試合記録 (matches)
CREATE TABLE IF NOT EXISTS public.matches (
    match_id VARCHAR(50) PRIMARY KEY,
    match_date VARCHAR(20) NOT NULL,
    category VARCHAR(50),
    opponent VARCHAR(100),
    my_score INTEGER DEFAULT 0,
    opp_score INTEGER DEFAULT 0,
    result VARCHAR(20),
    attended_players TEXT,
    location TEXT,
    mom_member_id VARCHAR(50) REFERENCES public.members(member_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. 得点・カード詳細ログ (score_logs)
CREATE TABLE IF NOT EXISTS public.score_logs (
    log_id VARCHAR(50) PRIMARY KEY,
    match_id VARCHAR(50) NOT NULL REFERENCES public.matches(match_id) ON DELETE CASCADE,
    period VARCHAR(20),
    minute INTEGER DEFAULT 0,
    log_type VARCHAR(50) NOT NULL,
    member_id VARCHAR(50) REFERENCES public.members(member_id) ON DELETE SET NULL,
    assist_member_id VARCHAR(50) REFERENCES public.members(member_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. 予定出欠 (attendance)
CREATE TABLE IF NOT EXISTS public.attendance (
    event_id VARCHAR(255) NOT NULL,
    member_id VARCHAR(50) NOT NULL REFERENCES public.members(member_id) ON DELETE CASCADE,
    event_date VARCHAR(20),
    event_title VARCHAR(255),
    status VARCHAR(20) NOT NULL, -- 'yes', 'no', 'maybe'
    comment TEXT,
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (event_id, member_id)
);

-- 5. 備品マスタ (equipment_master)
CREATE TABLE IF NOT EXISTS public.equipment_master (
    equipment_code VARCHAR(50) PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    rule_type VARCHAR(20) DEFAULT 'ROTATION',
    req_tr VARCHAR(20) DEFAULT 'NONE',
    req_trm VARCHAR(20) DEFAULT 'NONE',
    req_official VARCHAR(20) DEFAULT 'NONE',
    notes TEXT,
    sort_order INTEGER DEFAULT 999,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. 備品現物アイテム管理 (equipment_items)
CREATE TABLE IF NOT EXISTS public.equipment_items (
    item_id VARCHAR(50) PRIMARY KEY,
    equipment_code VARCHAR(50) NOT NULL REFERENCES public.equipment_master(equipment_code) ON DELETE CASCADE,
    item_name VARCHAR(100) NOT NULL,
    member_id VARCHAR(50) REFERENCES public.members(member_id) ON DELETE SET NULL,
    status VARCHAR(50) DEFAULT '保管中',
    notes TEXT,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 7. 備品当番割当 (equipment_event_logs)
CREATE TABLE IF NOT EXISTS public.equipment_event_logs (
    log_id VARCHAR(50) PRIMARY KEY,
    event_id VARCHAR(255) NOT NULL,
    event_date VARCHAR(20) NOT NULL,
    item_id VARCHAR(50) REFERENCES public.equipment_items(item_id) ON DELETE SET NULL,
    assigned_member_id VARCHAR(50) REFERENCES public.members(member_id) ON DELETE SET NULL,
    status VARCHAR(50) DEFAULT '割当済',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 8. 活動記録・掲示板 (bulletin_posts)
CREATE TABLE IF NOT EXISTS public.bulletin_posts (
    post_id VARCHAR(50) PRIMARY KEY,
    category VARCHAR(50) DEFAULT '連絡',
    title VARCHAR(255) NOT NULL,
    content TEXT,
    event_id VARCHAR(255),
    event_title VARCHAR(255),
    event_date VARCHAR(20),
    is_pinned BOOLEAN DEFAULT FALSE,
    author_member_id VARCHAR(50) REFERENCES public.members(member_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_by_member_id VARCHAR(50) REFERENCES public.members(member_id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    is_deleted BOOLEAN DEFAULT FALSE
);

-- 9. 掲示板既読 (bulletin_reads)
CREATE TABLE IF NOT EXISTS public.bulletin_reads (
    read_id VARCHAR(50) PRIMARY KEY,
    post_id VARCHAR(50) NOT NULL REFERENCES public.bulletin_posts(post_id) ON DELETE CASCADE,
    member_id VARCHAR(50) NOT NULL REFERENCES public.members(member_id) ON DELETE CASCADE,
    read_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT uq_post_member_read UNIQUE (post_id, member_id)
);

-- 10. 掲示板コメント (bulletin_comments)
CREATE TABLE IF NOT EXISTS public.bulletin_comments (
    comment_id VARCHAR(50) PRIMARY KEY,
    post_id VARCHAR(50) NOT NULL REFERENCES public.bulletin_posts(post_id) ON DELETE CASCADE,
    author_member_id VARCHAR(50) REFERENCES public.members(member_id) ON DELETE SET NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    is_deleted BOOLEAN DEFAULT FALSE
);

-- 11. システムエラーログ (system_error_logs)
CREATE TABLE IF NOT EXISTS public.system_error_logs (
    log_id VARCHAR(50) PRIMARY KEY,
    source VARCHAR(20) NOT NULL,            -- 'FRONTEND' | 'GAS'
    screen VARCHAR(100),                    -- 発生画面・機能名
    action_name VARCHAR(100),               -- 処理名・API名
    error_message TEXT NOT NULL,            -- 生エラーメッセージ
    stack_trace TEXT,                       -- スタックトレース・詳細
    member_id VARCHAR(50) REFERENCES public.members(member_id) ON DELETE SET NULL,
    member_name VARCHAR(100),               -- 発生時操作ユーザー名
    user_agent VARCHAR(255),                -- OS/ブラウザ情報
    line_notified BOOLEAN DEFAULT FALSE,    -- 代表へのLINE通知送信有無
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 12. 通知ルール設定 (notification_rules) ※代表専用「通知管理」画面で管理
CREATE TABLE IF NOT EXISTS public.notification_rules (
    rule_key VARCHAR(60) PRIMARY KEY,
    category VARCHAR(30) NOT NULL,          -- 'schedule' | 'bulletin' | 'bulletin_comment' | 'results' | 'equipment' | 'reminder' | 'system'
    action_label VARCHAR(100) NOT NULL,
    description TEXT,
    supports_announcement BOOLEAN NOT NULL DEFAULT TRUE,
    announcement_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    external_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    days_before INTEGER DEFAULT NULL,
    notify_hour INTEGER DEFAULT NULL,       -- 0〜23 (JST)
    sort_order INTEGER DEFAULT 0,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 13. アプリ内お知らせ (announcements)
CREATE TABLE IF NOT EXISTS public.announcements (
    announcement_id VARCHAR(60) PRIMARY KEY,
    rule_key VARCHAR(60) NOT NULL,
    title VARCHAR(200) NOT NULL,
    body TEXT,
    target_tab VARCHAR(30) DEFAULT 'home',
    target_id VARCHAR(255) DEFAULT NULL,
    target_member_id VARCHAR(50) REFERENCES public.members(member_id) ON DELETE CASCADE, -- NULL = 現役全員宛て
    actor_member_id VARCHAR(50) REFERENCES public.members(member_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 14. お知らせ既読状態 (announcement_reads) ※本人の未読/既読背景切り替え用
CREATE TABLE IF NOT EXISTS public.announcement_reads (
    read_id VARCHAR(120) PRIMARY KEY,
    announcement_id VARCHAR(60) NOT NULL REFERENCES public.announcements(announcement_id) ON DELETE CASCADE,
    member_id VARCHAR(50) NOT NULL REFERENCES public.members(member_id) ON DELETE CASCADE,
    read_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT uq_announcement_member_read UNIQUE (announcement_id, member_id)
);

-- 15. リマインド送信履歴 (reminder_dispatch_logs) ※定時バッチ二重送信防止
CREATE TABLE IF NOT EXISTS public.reminder_dispatch_logs (
    dispatch_id VARCHAR(160) PRIMARY KEY,
    rule_key VARCHAR(60) NOT NULL,
    event_id VARCHAR(255) NOT NULL,
    member_id VARCHAR(50) NOT NULL REFERENCES public.members(member_id) ON DELETE CASCADE,
    target_date VARCHAR(20) NOT NULL,
    sent_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT uq_reminder_once UNIQUE (rule_key, event_id, member_id, target_date)
);

-- ==============================================================================
-- インデックス作成（高速検索・0.3秒レスポンス保証）
-- ==============================================================================
CREATE INDEX IF NOT EXISTS idx_members_email ON public.members(email);
CREATE INDEX IF NOT EXISTS idx_members_is_past ON public.members(is_past);
CREATE INDEX IF NOT EXISTS idx_matches_date ON public.matches(match_date DESC);
CREATE INDEX IF NOT EXISTS idx_score_logs_match ON public.score_logs(match_id);
CREATE INDEX IF NOT EXISTS idx_score_logs_member ON public.score_logs(member_id);
CREATE INDEX IF NOT EXISTS idx_attendance_event ON public.attendance(event_id);
CREATE INDEX IF NOT EXISTS idx_equipment_items_code ON public.equipment_items(equipment_code);
CREATE INDEX IF NOT EXISTS idx_equipment_logs_event ON public.equipment_event_logs(event_id);
CREATE INDEX IF NOT EXISTS idx_bulletin_posts_list ON public.bulletin_posts(is_pinned DESC, created_at DESC) WHERE is_deleted = FALSE;
CREATE INDEX IF NOT EXISTS idx_bulletin_reads_post ON public.bulletin_reads(post_id);
CREATE INDEX IF NOT EXISTS idx_bulletin_comments_post ON public.bulletin_comments(post_id) WHERE is_deleted = FALSE;
CREATE INDEX IF NOT EXISTS idx_system_error_logs_created ON public.system_error_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_announcements_created ON public.announcements(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_announcements_target ON public.announcements(target_member_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_announcement_reads_member ON public.announcement_reads(member_id);

-- ==============================================================================
-- Row Level Security (RLS) 設定
-- Webアプリ（PWA）およびGAS移行バッチからの直接読み書きを許可
-- ==============================================================================
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.score_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.equipment_master ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.equipment_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.equipment_event_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bulletin_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bulletin_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bulletin_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_error_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcement_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reminder_dispatch_logs ENABLE ROW LEVEL SECURITY;

-- 初期通知ルールシード
INSERT INTO public.notification_rules
    (rule_key, category, action_label, description, supports_announcement, announcement_enabled, external_enabled, days_before, notify_hour, sort_order)
VALUES
    ('schedule_create', 'schedule', '新規作成', 'アプリから新しい予定が作成された時（現役全員）', TRUE, TRUE, FALSE, NULL, NULL, 10),
    ('schedule_update', 'schedule', '変更・更新', '既存の予定が編集・更新された時（現役全員）', TRUE, TRUE, FALSE, NULL, NULL, 20),
    ('schedule_delete', 'schedule', '削除', '既存の予定が削除された時（現役全員）', TRUE, TRUE, FALSE, NULL, NULL, 30),
    ('bulletin_create', 'bulletin', '新規投稿', '活動記録・お知らせが新規投稿された時（現役全員）', TRUE, TRUE, FALSE, NULL, NULL, 40),
    ('bulletin_update', 'bulletin', '編集・更新', '活動記録・お知らせが更新された時（現役全員）', TRUE, TRUE, FALSE, NULL, NULL, 50),
    ('bulletin_delete', 'bulletin', '削除', '活動記録・お知らせが削除された時（現役全員）', TRUE, TRUE, FALSE, NULL, NULL, 60),
    ('bulletin_comment_create', 'bulletin_comment', '新規コメント', '活動記録にコメントが追加された時（現役全員）', TRUE, TRUE, FALSE, NULL, NULL, 70),
    ('bulletin_comment_delete', 'bulletin_comment', 'コメント削除', '活動記録のコメントが削除された時（現役全員）', TRUE, TRUE, FALSE, NULL, NULL, 80),
    ('match_create', 'results', '新規登録', '試合結果が新しく登録された時（現役全員）', TRUE, TRUE, FALSE, NULL, NULL, 90),
    ('match_update', 'results', '編集・更新', '既存の試合結果が編集・更新された時（現役全員）', TRUE, TRUE, FALSE, NULL, NULL, 100),
    ('equipment_create', 'equipment', '備品追加', '新しい備品が台帳に追加された時（現役全員）', TRUE, TRUE, FALSE, NULL, NULL, 110),
    ('equipment_assign', 'equipment', '保管担当アサイン', '備品の保管担当者に割り当てられた時（担当本人）', TRUE, TRUE, FALSE, NULL, NULL, 120),
    ('equipment_delete', 'equipment', '備品削除', '備品が台帳から削除された時（現役全員）', TRUE, TRUE, FALSE, NULL, NULL, 130),
    ('accounting_request_create', 'accounting', '新規支払い依頼', '臨時集金・物販などの新しい支払い依頼が登録された時（対象メンバー）', TRUE, TRUE, FALSE, NULL, NULL, 135),
    ('reminder_attendance', 'reminder', '出欠未回答リマインド', '開催前の指定タイミングに出欠未入力のメンバーへ通知', TRUE, TRUE, TRUE, 1, 9, 140),
    ('reminder_equipment_duty', 'reminder', '備品当番リマインド', '開催前日の指定時刻に当番メンバーへ持参通知', TRUE, TRUE, TRUE, 1, 9, 150),
    ('reminder_fee_unpaid', 'reminder', '未払いリマインド（活動費・臨時集金）', '活動費（毎月1日・1月末の1週間前）・臨時集金（期限前日）・滞納分（毎週月曜）のリマインド', TRUE, TRUE, TRUE, NULL, 9, 155),
    ('system_error_alert', 'system', 'システムエラー通知', '想定外システムエラー検知時に代表へ通知', TRUE, TRUE, TRUE, NULL, NULL, 160)
ON CONFLICT (rule_key) DO NOTHING;

-- 全テーブルに対して anon / authenticated ロールへの全権限ポリシーを設定
DO $$
DECLARE
    tbl text;
BEGIN
    FOR tbl IN
        SELECT tablename FROM pg_tables WHERE schemaname = 'public'
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS "Allow anon full access" ON public.%I', tbl);
        EXECUTE format('CREATE POLICY "Allow anon full access" ON public.%I FOR ALL USING (true) WITH CHECK (true)', tbl);
    END LOOP;
END $$;

-- ==============================================================================
-- プロフィール画像用ストレージバケット作成 (member-avatars)
-- ==============================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('member-avatars', 'member-avatars', true)
ON CONFLICT (id) DO UPDATE SET public = true;

-- ストレージバケットへのパブリックアクセス許可ポリシー
DROP POLICY IF EXISTS "Allow public avatar access" ON storage.objects;
CREATE POLICY "Allow public avatar access" ON storage.objects FOR ALL USING (bucket_id = 'member-avatars') WITH CHECK (bucket_id = 'member-avatars');


-- ==============================================================================
-- データベース最適化トリガー & ビュー
-- ==============================================================================

-- 1. 試合スコア・勝敗の完全自動計算トリガー (score_logs -> matches)
CREATE OR REPLACE FUNCTION public.sync_match_scores()
RETURNS TRIGGER AS $$
DECLARE
    target_match_id VARCHAR(50);
    new_my_score INTEGER := 0;
    new_opp_score INTEGER := 0;
    new_result VARCHAR(20) := '引き分け';
BEGIN
    IF TG_OP = 'DELETE' THEN
        target_match_id := OLD.match_id;
    ELSE
        target_match_id := NEW.match_id;
    END IF;

    SELECT 
        COALESCE(COUNT(CASE WHEN log_type = '得点' THEN 1 END), 0),
        COALESCE(COUNT(CASE WHEN log_type = '相手得点' THEN 1 END), 0)
    INTO new_my_score, new_opp_score
    FROM public.score_logs
    WHERE match_id = target_match_id;

    IF new_my_score > new_opp_score THEN
        new_result := '勝利';
    ELSIF new_my_score < new_opp_score THEN
        new_result := '敗北';
    ELSE
        new_result := '引き分け';
    END IF;

    UPDATE public.matches
    SET 
        my_score = new_my_score,
        opp_score = new_opp_score,
        result = new_result,
        updated_at = NOW()
    WHERE match_id = target_match_id;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_match_scores ON public.score_logs;
CREATE TRIGGER trg_sync_match_scores
AFTER INSERT OR UPDATE OR DELETE ON public.score_logs
FOR EACH ROW EXECUTE FUNCTION public.sync_match_scores();

-- 2. 全更新系テーブルの updated_at 自動更新トリガー
CREATE OR REPLACE FUNCTION public.update_timestamp()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_members_updated_at ON public.members;
CREATE TRIGGER trg_members_updated_at BEFORE UPDATE ON public.members FOR EACH ROW EXECUTE FUNCTION public.update_timestamp();

DROP TRIGGER IF EXISTS trg_matches_updated_at ON public.matches;
CREATE TRIGGER trg_matches_updated_at BEFORE UPDATE ON public.matches FOR EACH ROW EXECUTE FUNCTION public.update_timestamp();

DROP TRIGGER IF EXISTS trg_equipment_items_updated_at ON public.equipment_items;
CREATE TRIGGER trg_equipment_items_updated_at BEFORE UPDATE ON public.equipment_items FOR EACH ROW EXECUTE FUNCTION public.update_timestamp();

DROP TRIGGER IF EXISTS trg_bulletin_posts_updated_at ON public.bulletin_posts;
CREATE TRIGGER trg_bulletin_posts_updated_at BEFORE UPDATE ON public.bulletin_posts FOR EACH ROW EXECUTE FUNCTION public.update_timestamp();

-- 3. 出欠・出席率のリアルタイム自動集計ビュー (深夜バッチ完全不要化)
CREATE OR REPLACE VIEW public.view_player_attendance_stats AS
SELECT 
    m.member_id,
    m.name AS member_name,
    m.number AS member_number,
    m.role,
    m.position,
    m.avatar_url,
    COUNT(a.event_id) AS total_events,
    COUNT(CASE WHEN a.status = 'yes' THEN 1 END) AS attended_events,
    COUNT(CASE WHEN a.status = 'no' THEN 1 END) AS absent_events,
    COUNT(CASE WHEN a.status = 'maybe' THEN 1 END) AS tentative_events,
    CASE 
        WHEN COUNT(a.event_id) > 0 THEN 
            ROUND((COUNT(CASE WHEN a.status = 'yes' THEN 1 END)::numeric / COUNT(a.event_id)::numeric) * 100, 1)
        ELSE 0.0
    END AS attendance_rate
FROM public.members m
LEFT JOIN public.attendance a ON m.member_id = a.member_id
WHERE m.is_past = FALSE AND m.member_type = 'REGULAR'
GROUP BY m.member_id, m.name, m.number, m.role, m.position, m.avatar_url;

-- 4. 掲示板既読数・コメント数の自動集計ビュー (members と動的JOIN)
CREATE OR REPLACE VIEW public.view_bulletin_summary AS
SELECT 
    p.post_id,
    p.category,
    p.title,
    p.content,
    p.event_id,
    p.event_title,
    p.event_date,
    p.is_pinned,
    p.author_member_id,
    m.name AS author_member_name,
    m.avatar_url AS author_avatar_url,
    p.created_at,
    p.updated_by_member_id,
    p.updated_at,
    p.is_deleted,
    COUNT(DISTINCT r.read_id) AS read_count,
    COUNT(DISTINCT c.comment_id) AS comment_count
FROM public.bulletin_posts p
LEFT JOIN public.members m ON p.author_member_id = m.member_id
LEFT JOIN public.bulletin_reads r ON p.post_id = r.post_id
LEFT JOIN public.bulletin_comments c ON p.post_id = c.post_id AND c.is_deleted = FALSE
WHERE p.is_deleted = FALSE
GROUP BY p.post_id, m.name, m.avatar_url;

-- ==============================================================================
-- Google Places API 利用回数制限テーブル＆アトミック更新RPC（無料枠超過防止）
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.places_api_usage (
    period_key VARCHAR(32) PRIMARY KEY,
    request_count INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.places_api_usage ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow anon full access" ON public.places_api_usage;
REVOKE ALL ON TABLE public.places_api_usage FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.places_api_usage TO service_role;

CREATE OR REPLACE FUNCTION public.consume_places_api_quota(
    p_day_key TEXT,
    p_month_key TEXT,
    p_daily_limit INTEGER DEFAULT 250,
    p_monthly_limit INTEGER DEFAULT 8000
)
RETURNS TABLE (
    allowed BOOLEAN,
    day_count INTEGER,
    month_count INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_day INTEGER := 0;
    v_month INTEGER := 0;
BEGIN
    INSERT INTO public.places_api_usage (period_key, request_count)
    VALUES (p_day_key, 0), (p_month_key, 0)
    ON CONFLICT (period_key) DO NOTHING;

    PERFORM 1
    FROM public.places_api_usage
    WHERE period_key IN (p_day_key, p_month_key)
    ORDER BY period_key
    FOR UPDATE;

    SELECT request_count INTO v_day FROM public.places_api_usage WHERE period_key = p_day_key;
    SELECT request_count INTO v_month FROM public.places_api_usage WHERE period_key = p_month_key;

    IF v_day >= p_daily_limit OR v_month >= p_monthly_limit THEN
        RETURN QUERY SELECT FALSE, v_day, v_month;
        RETURN;
    END IF;

    UPDATE public.places_api_usage
    SET request_count = request_count + 1,
        updated_at = NOW()
    WHERE period_key IN (p_day_key, p_month_key);

    RETURN QUERY SELECT TRUE, v_day + 1, v_month + 1;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_places_api_quota(TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_places_api_quota(TEXT, TEXT, INTEGER, INTEGER) TO service_role;

-- ==============================================================================
-- 16〜19. 会計・集金管理テーブル群（年度料金・年間費/リーグ参加費・臨時集金/物販）
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.annual_fee_settings (
    fiscal_year INTEGER PRIMARY KEY,
    monthly_amount INTEGER NOT NULL DEFAULT 0,
    annual_lump_amount INTEGER NOT NULL DEFAULT 0,
    league_fee_amount INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    updated_by_member_id VARCHAR(50) REFERENCES public.members(member_id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.team_fee_payments (
    payment_id VARCHAR(80) PRIMARY KEY,
    fiscal_year INTEGER NOT NULL,
    member_id VARCHAR(50) NOT NULL REFERENCES public.members(member_id) ON DELETE CASCADE,
    fee_type VARCHAR(20) NOT NULL, -- 'MONTHLY' | 'LEAGUE'
    fee_month INTEGER NOT NULL DEFAULT 0, -- 1..12 ('MONTHLY') / 0 ('LEAGUE')
    status VARCHAR(20) NOT NULL DEFAULT 'UNPAID', -- 'PAID' | 'UNPAID' | 'EXEMPT' | 'NA'
    is_lump_sum BOOLEAN NOT NULL DEFAULT FALSE,
    paid_date VARCHAR(20),
    notes TEXT,
    updated_by_member_id VARCHAR(50) REFERENCES public.members(member_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT uq_team_fee_member_period UNIQUE (fiscal_year, member_id, fee_type, fee_month)
);

CREATE TABLE IF NOT EXISTS public.merchandise_orders (
    order_id VARCHAR(60) PRIMARY KEY,
    title VARCHAR(200) NOT NULL,
    category VARCHAR(40) NOT NULL DEFAULT '物販',
    default_amount INTEGER NOT NULL DEFAULT 0,
    due_date VARCHAR(20),
    track_delivery BOOLEAN NOT NULL DEFAULT FALSE,
    notes TEXT,
    is_closed BOOLEAN NOT NULL DEFAULT FALSE,
    created_by_member_id VARCHAR(50) REFERENCES public.members(member_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.merchandise_order_items (
    item_id VARCHAR(80) PRIMARY KEY,
    order_id VARCHAR(60) NOT NULL REFERENCES public.merchandise_orders(order_id) ON DELETE CASCADE,
    member_id VARCHAR(50) NOT NULL REFERENCES public.members(member_id) ON DELETE CASCADE,
    item_detail VARCHAR(200),
    amount INTEGER NOT NULL DEFAULT 0,
    payment_status VARCHAR(20) NOT NULL DEFAULT 'UNPAID', -- 'PAID' | 'UNPAID' | 'EXEMPT'
    paid_date VARCHAR(20),
    delivery_status VARCHAR(20) NOT NULL DEFAULT 'PENDING', -- 'PENDING' | 'DELIVERED' | 'NA'
    delivered_date VARCHAR(20),
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT uq_merch_order_member UNIQUE (order_id, member_id)
);

CREATE INDEX IF NOT EXISTS idx_team_fee_payments_year ON public.team_fee_payments(fiscal_year, member_id);
CREATE INDEX IF NOT EXISTS idx_merch_order_items_order ON public.merchandise_order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_merch_order_items_member ON public.merchandise_order_items(member_id);

ALTER TABLE public.annual_fee_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_fee_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchandise_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchandise_order_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow anon full access" ON public.annual_fee_settings;
CREATE POLICY "Allow anon full access" ON public.annual_fee_settings FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow anon full access" ON public.team_fee_payments;
CREATE POLICY "Allow anon full access" ON public.team_fee_payments FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow anon full access" ON public.merchandise_orders;
CREATE POLICY "Allow anon full access" ON public.merchandise_orders FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow anon full access" ON public.merchandise_order_items;
CREATE POLICY "Allow anon full access" ON public.merchandise_order_items FOR ALL USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_annual_fee_settings_updated_at ON public.annual_fee_settings;
CREATE TRIGGER trg_annual_fee_settings_updated_at BEFORE UPDATE ON public.annual_fee_settings FOR EACH ROW EXECUTE FUNCTION public.update_timestamp();

DROP TRIGGER IF EXISTS trg_team_fee_payments_updated_at ON public.team_fee_payments;
CREATE TRIGGER trg_team_fee_payments_updated_at BEFORE UPDATE ON public.team_fee_payments FOR EACH ROW EXECUTE FUNCTION public.update_timestamp();

DROP TRIGGER IF EXISTS trg_merchandise_orders_updated_at ON public.merchandise_orders;
CREATE TRIGGER trg_merchandise_orders_updated_at BEFORE UPDATE ON public.merchandise_orders FOR EACH ROW EXECUTE FUNCTION public.update_timestamp();

DROP TRIGGER IF EXISTS trg_merchandise_order_items_updated_at ON public.merchandise_order_items;
CREATE TRIGGER trg_merchandise_order_items_updated_at BEFORE UPDATE ON public.merchandise_order_items FOR EACH ROW EXECUTE FUNCTION public.update_timestamp();

-- 初期年度料金レコード（現在年度プレースホルダー）
INSERT INTO public.annual_fee_settings (fiscal_year, monthly_amount, annual_lump_amount, league_fee_amount, notes)
VALUES (2026, 0, 0, 25000, '')
ON CONFLICT (fiscal_year) DO NOTHING;
