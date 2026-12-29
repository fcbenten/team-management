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

-- 16. Web Push 複数端末購読 (member_push_subscriptions) ※1メンバーにつきスマホ・PCなど複数端末保持
CREATE TABLE IF NOT EXISTS public.member_push_subscriptions (
    subscription_id VARCHAR(120) PRIMARY KEY,
    member_id VARCHAR(50) NOT NULL REFERENCES public.members(member_id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL,
    subscription_json TEXT NOT NULL,
    device_label VARCHAR(120),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT uq_member_push_endpoint UNIQUE (member_id, endpoint)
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
CREATE INDEX IF NOT EXISTS idx_member_push_subs_member ON public.member_push_subscriptions(member_id);

-- ==============================================================================
-- 認証・認可カラムおよび Row Level Security (RLS) / RPC 設定
-- Supabase Auth (auth.users) と連携し、現役メンバーのみに厳格な権限制御を適用
-- ==============================================================================
ALTER TABLE public.members
    ADD COLUMN IF NOT EXISTS auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS oauth_register_token TEXT,
    ADD COLUMN IF NOT EXISTS oauth_register_expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS has_calendar_link BOOLEAN GENERATED ALWAYS AS (COALESCE(token, '') <> '') STORED;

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

-- 認可ヘルパー関数（RLS・RPC共通）
CREATE OR REPLACE FUNCTION public.current_member_id()
RETURNS VARCHAR
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT member_id
    FROM public.members
    WHERE auth_user_id = auth.uid()
      AND COALESCE(is_past, FALSE) = FALSE
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_active_member()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.members
        WHERE auth_user_id = auth.uid()
          AND COALESCE(is_past, FALSE) = FALSE
    );
$$;

CREATE OR REPLACE FUNCTION public.current_member_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT CASE
        WHEN TRIM(COALESCE(role, '')) = '代表' THEN '代表'
        WHEN TRIM(COALESCE(role, '')) IN ('副代表', '管理者', 'admin', 'ADMIN') THEN '副代表'
        ELSE 'メンバー'
    END
    FROM public.members
    WHERE auth_user_id = auth.uid()
      AND COALESCE(is_past, FALSE) = FALSE
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_admin_member()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(public.current_member_role() IN ('代表', '副代表'), FALSE);
$$;

CREATE OR REPLACE FUNCTION public.is_representative()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(public.current_member_role() = '代表', FALSE);
$$;

REVOKE ALL ON FUNCTION public.current_member_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_active_member() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.current_member_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_admin_member() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_representative() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_member_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_active_member() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_member_role() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_admin_member() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_representative() TO authenticated, service_role;

-- 自分のプロフィール取得 RPC（機微カラム password_hash / token / 他人の連絡先は返却しない）
CREATE OR REPLACE FUNCTION public.get_my_member_profile()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    m public.members%ROWTYPE;
    v_push_endpoints JSONB := '[]'::jsonb;
    v_push_device_count INTEGER := 0;
BEGIN
    SELECT * INTO m
    FROM public.members
    WHERE auth_user_id = auth.uid()
      AND COALESCE(is_past, FALSE) = FALSE
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    SELECT
        COALESCE(jsonb_agg(sub.endpoint ORDER BY sub.updated_at DESC), '[]'::jsonb),
        COUNT(*)::INTEGER
    INTO v_push_endpoints, v_push_device_count
    FROM public.member_push_subscriptions sub
    WHERE sub.member_id = m.member_id
      AND COALESCE(TRIM(sub.endpoint), '') <> '';

    IF v_push_device_count = 0 AND COALESCE(TRIM(m.push_subscription), '') <> '' THEN
        BEGIN
            IF COALESCE(TRIM((m.push_subscription::jsonb ->> 'endpoint')), '') <> '' THEN
                v_push_endpoints := jsonb_build_array(m.push_subscription::jsonb ->> 'endpoint');
                v_push_device_count := 1;
            END IF;
        EXCEPTION WHEN OTHERS THEN
            v_push_device_count := 1;
        END;
    END IF;

    RETURN jsonb_build_object(
        'member_id', m.member_id,
        'name', m.name,
        'number', m.number,
        'role', m.role,
        'position', m.position,
        'email', COALESCE(m.email, ''),
        'phone', COALESCE(m.phone, ''),
        'birthday', COALESCE(m.birthday, ''),
        'avatar_url', COALESCE(m.avatar_url, ''),
        'notification_type', COALESCE(m.notification_type, 'none'),
        'notify_settings', m.notify_settings,
        'has_calendar_link', COALESCE(m.token, '') <> '',
        'line_linked', COALESCE(TRIM(m.line_user_id), '') <> '',
        'push_linked', (v_push_device_count > 0 OR COALESCE(TRIM(m.push_subscription), '') <> ''),
        'push_endpoints', v_push_endpoints,
        'push_device_count', v_push_device_count,
        'is_past', COALESCE(m.is_past, FALSE),
        'is_suspended', COALESCE(m.is_suspended, FALSE),
        'member_type', COALESCE(m.member_type, 'REGULAR')
    );
END;
$$;

-- 本人用のプロフィール・通知設定更新 RPC（role や is_past 等の権限改ざんを構造上防止）
DROP FUNCTION IF EXISTS public.update_my_profile_settings(TEXT, BOOLEAN, TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN);
CREATE OR REPLACE FUNCTION public.update_my_profile_settings(
    p_avatar_url TEXT DEFAULT NULL,
    p_clear_avatar BOOLEAN DEFAULT FALSE,
    p_notification_type TEXT DEFAULT NULL,
    p_notify_settings TEXT DEFAULT NULL,
    p_push_subscription TEXT DEFAULT NULL,
    p_clear_push BOOLEAN DEFAULT FALSE,
    p_unlink_line BOOLEAN DEFAULT FALSE,
    p_push_endpoint TEXT DEFAULT NULL,
    p_device_label TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_member_id VARCHAR(50);
    v_endpoint TEXT;
    v_remaining_sub TEXT;
    v_device_count INTEGER := 0;
BEGIN
    SELECT member_id INTO v_member_id
    FROM public.members
    WHERE auth_user_id = auth.uid()
      AND COALESCE(is_past, FALSE) = FALSE
    LIMIT 1;

    IF v_member_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: active member not found';
    END IF;

    IF p_clear_push THEN
        IF COALESCE(TRIM(p_push_endpoint), '') <> '' THEN
            DELETE FROM public.member_push_subscriptions
            WHERE member_id = v_member_id
              AND endpoint = TRIM(p_push_endpoint);
        ELSE
            DELETE FROM public.member_push_subscriptions
            WHERE member_id = v_member_id;
        END IF;

        SELECT subscription_json INTO v_remaining_sub
        FROM public.member_push_subscriptions
        WHERE member_id = v_member_id
        ORDER BY updated_at DESC
        LIMIT 1;

        UPDATE public.members
        SET push_subscription = v_remaining_sub,
            updated_at = NOW()
        WHERE member_id = v_member_id;
    ELSIF COALESCE(TRIM(p_push_subscription), '') <> '' THEN
        v_endpoint := NULLIF(TRIM(COALESCE(p_push_endpoint, '')), '');
        IF v_endpoint IS NULL THEN
            BEGIN
                v_endpoint := NULLIF(TRIM(COALESCE((p_push_subscription::jsonb ->> 'endpoint'), '')), '');
            EXCEPTION WHEN OTHERS THEN
                v_endpoint := NULL;
            END;
        END IF;

        IF v_endpoint IS NOT NULL THEN
            INSERT INTO public.member_push_subscriptions (
                subscription_id, member_id, endpoint, subscription_json, device_label, created_at, updated_at
            )
            VALUES (
                'PSUB-' || md5(v_member_id || '::' || v_endpoint),
                v_member_id,
                v_endpoint,
                p_push_subscription,
                NULLIF(LEFT(TRIM(COALESCE(p_device_label, '')), 120), ''),
                NOW(),
                NOW()
            )
            ON CONFLICT (member_id, endpoint)
            DO UPDATE SET
                subscription_json = EXCLUDED.subscription_json,
                device_label = COALESCE(EXCLUDED.device_label, public.member_push_subscriptions.device_label),
                updated_at = NOW();
        END IF;
    END IF;

    UPDATE public.members
    SET
        avatar_url = CASE
            WHEN p_clear_avatar THEN NULL
            WHEN p_avatar_url IS NOT NULL THEN p_avatar_url
            ELSE avatar_url
        END,
        notification_type = COALESCE(p_notification_type, notification_type),
        notify_settings = COALESCE(p_notify_settings, notify_settings),
        push_subscription = CASE
            WHEN p_clear_push THEN push_subscription
            WHEN p_push_subscription IS NOT NULL THEN p_push_subscription
            ELSE push_subscription
        END,
        line_user_id = CASE
            WHEN p_unlink_line THEN NULL
            ELSE line_user_id
        END,
        updated_at = NOW()
    WHERE member_id = v_member_id;

    SELECT COUNT(*)::INTEGER INTO v_device_count
    FROM public.member_push_subscriptions
    WHERE member_id = v_member_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'member_id', v_member_id,
        'push_device_count', v_device_count
    );
END;
$$;

-- 管理者用メンバー一覧取得 RPC（代表・副代表のみ実行可、token / password_hash は非公開）
CREATE OR REPLACE FUNCTION public.get_admin_member_list()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_rows JSONB;
BEGIN
    IF NOT public.is_admin_member() THEN
        RAISE EXCEPTION 'Forbidden: admin permission required';
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'member_id', m.member_id,
            'name', m.name,
            'number', m.number,
            'role', m.role,
            'position', m.position,
            'email', COALESCE(m.email, ''),
            'phone', COALESCE(m.phone, ''),
            'birthday', COALESCE(m.birthday, ''),
            'avatar_url', COALESCE(m.avatar_url, ''),
            'has_calendar_link', COALESCE(m.token, '') <> '',
            'notification_type', COALESCE(m.notification_type, 'none'),
            'is_past', COALESCE(m.is_past, FALSE),
            'is_suspended', COALESCE(m.is_suspended, FALSE),
            'member_type', COALESCE(m.member_type, 'REGULAR')
        ) ORDER BY m.member_id
    ), '[]'::jsonb)
    INTO v_rows
    FROM public.members m
    WHERE COALESCE(m.member_type, 'REGULAR') <> 'SPECIAL'
      AND m.member_id NOT IN ('MBR-SPECIAL-GUEST', 'MBR-SPECIAL-OG', 'MBR-SPECIAL-NONE')
      AND m.name NOT IN ('助っ人', 'OG', 'なし');

    RETURN v_rows;
END;
$$;

-- 予定招待（Googleカレンダーゲスト追加）用の現役・休部名簿（名前＋Googleメールのみ）
CREATE OR REPLACE FUNCTION public.get_schedule_guest_directory()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_rows JSONB;
BEGIN
    IF NOT public.is_active_member() THEN
        RAISE EXCEPTION '権限がありません。';
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'member_id', m.member_id,
            'name', m.name,
            'number', m.number,
            'role', m.role,
            'position', m.position,
            'email', COALESCE(m.email, ''),
            'avatar_url', COALESCE(m.avatar_url, ''),
            'has_calendar_link', COALESCE(m.token, '') <> '',
            'is_past', COALESCE(m.is_past, FALSE),
            'is_suspended', COALESCE(m.is_suspended, FALSE),
            'member_type', COALESCE(m.member_type, 'REGULAR')
        ) ORDER BY m.number ASC NULLS LAST, m.member_id ASC
    ), '[]'::jsonb)
    INTO v_rows
    FROM public.members m
    WHERE COALESCE(m.is_past, FALSE) = FALSE
      AND COALESCE(m.member_type, 'REGULAR') NOT IN ('PAST', 'SPECIAL')
      AND m.member_id NOT IN ('MBR-SPECIAL-GUEST', 'MBR-SPECIAL-OG', 'MBR-SPECIAL-NONE')
      AND m.name NOT IN ('助っ人', 'OG', 'なし');

    RETURN v_rows;
END;
$$;

-- 管理者用メンバー作成・更新 RPC（ロール階層をDB側でも強制）
CREATE OR REPLACE FUNCTION public.admin_save_member(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_actor_role TEXT;
    v_actor_level INTEGER;
    v_is_new BOOLEAN;
    v_member_id VARCHAR(50);
    v_orig_name TEXT;
    v_name TEXT;
    v_number TEXT;
    v_role TEXT;
    v_target_role_level INTEGER;
    v_existing_role TEXT;
    v_existing_level INTEGER;
    v_position TEXT;
    v_birthday TEXT;
    v_phone TEXT;
    v_email TEXT;
    v_is_past BOOLEAN;
    v_is_suspended BOOLEAN;
    v_member_type VARCHAR(20);
    v_max_num INTEGER := 0;
    v_prev_is_past BOOLEAN := FALSE;
    v_prev_is_suspended BOOLEAN := FALSE;
BEGIN
    IF NOT public.is_admin_member() THEN
        RAISE EXCEPTION 'Forbidden: admin permission required';
    END IF;

    v_actor_role := public.current_member_role();
    v_actor_level := CASE WHEN v_actor_role = '代表' THEN 2 WHEN v_actor_role = '副代表' THEN 1 ELSE 0 END;

    v_is_new := COALESCE((p_payload->>'isNew')::boolean, FALSE);
    v_member_id := NULLIF(TRIM(COALESCE(p_payload->>'memberId', '')), '');
    v_orig_name := NULLIF(TRIM(COALESCE(p_payload->>'originalName', '')), '');
    v_name := NULLIF(TRIM(COALESCE(p_payload->>'name', '')), '');
    IF v_name IS NULL THEN
        RAISE EXCEPTION '名前を入力してください。';
    END IF;

    v_number := NULLIF(TRIM(COALESCE(p_payload->>'number', '')), '');
    v_role := NULLIF(TRIM(COALESCE(p_payload->>'role', '')), '');
    IF v_role = '部員' THEN
        v_role := 'メンバー';
    END IF;
    v_target_role_level := CASE
        WHEN v_role = '代表' THEN 2
        WHEN v_role IN ('副代表', '管理者', 'admin', 'ADMIN') THEN 1
        ELSE 0
    END;

    IF v_target_role_level > v_actor_level THEN
        RAISE EXCEPTION 'Forbidden: cannot assign role higher than your own';
    END IF;

    v_position := NULLIF(TRIM(COALESCE(p_payload->>'position', '')), '');
    v_birthday := NULLIF(TRIM(COALESCE(p_payload->>'birthday', '')), '');
    v_phone := NULLIF(TRIM(COALESCE(p_payload->>'phone', '')), '');
    v_email := NULLIF(LOWER(TRIM(COALESCE(p_payload->>'email', ''))), '');
    v_is_past := COALESCE((p_payload->>'isPast')::boolean, FALSE);
    v_is_suspended := (NOT v_is_past) AND COALESCE((p_payload->>'isSuspended')::boolean, FALSE);
    v_member_type := CASE WHEN v_is_past THEN 'PAST' ELSE 'REGULAR' END;

    IF v_is_new THEN
        SELECT COALESCE(MAX((substring(member_id from '^MBR-(\d+)$'))::integer), 0)
        INTO v_max_num
        FROM public.members
        WHERE member_id ~ '^MBR-(\d+)$'
          AND (substring(member_id from '^MBR-(\d+)$'))::integer < 900;

        v_member_id := 'MBR-' || LPAD((v_max_num + 1)::text, 3, '0');

        INSERT INTO public.members (
            member_id, name, number, role, position, birthday, phone, email,
            member_type, is_past, is_suspended, created_at, updated_at
        ) VALUES (
            v_member_id, v_name, v_number, v_role, v_position, v_birthday, v_phone, v_email,
            v_member_type, v_is_past, v_is_suspended, NOW(), NOW()
        );
    ELSE
        IF v_member_id IS NULL THEN
            SELECT member_id INTO v_member_id
            FROM public.members
            WHERE name = COALESCE(v_orig_name, v_name)
            LIMIT 1;
        END IF;

        IF v_member_id IS NULL THEN
            RAISE EXCEPTION '対象メンバーが見つかりません。';
        END IF;

        SELECT role, COALESCE(is_past, FALSE), COALESCE(is_suspended, FALSE)
        INTO v_existing_role, v_prev_is_past, v_prev_is_suspended
        FROM public.members
        WHERE member_id = v_member_id
        LIMIT 1;

        v_existing_level := CASE
            WHEN TRIM(COALESCE(v_existing_role, '')) = '代表' THEN 2
            WHEN TRIM(COALESCE(v_existing_role, '')) IN ('副代表', '管理者', 'admin', 'ADMIN') THEN 1
            ELSE 0
        END;

        IF v_existing_level > v_actor_level THEN
            RAISE EXCEPTION 'Forbidden: cannot edit member with higher role';
        END IF;

        UPDATE public.members
        SET
            name = v_name,
            number = v_number,
            role = v_role,
            position = v_position,
            birthday = v_birthday,
            phone = v_phone,
            email = v_email,
            member_type = v_member_type,
            is_past = v_is_past,
            is_suspended = v_is_suspended,
            updated_at = NOW()
        WHERE member_id = v_member_id;
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'member_id', v_member_id,
        'is_new', v_is_new,
        'prev_is_past', v_prev_is_past,
        'prev_is_suspended', v_prev_is_suspended
    );
END;
$$;

-- 管理者用 OB移動 RPC
CREATE OR REPLACE FUNCTION public.admin_retire_member(p_member_id VARCHAR)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_actor_level INTEGER;
    v_target_role TEXT;
    v_target_level INTEGER;
BEGIN
    IF NOT public.is_admin_member() THEN
        RAISE EXCEPTION 'Forbidden: admin permission required';
    END IF;
    IF p_member_id = public.current_member_id() THEN
        RAISE EXCEPTION '自分自身をOBへ移動することはできません。';
    END IF;

    SELECT role INTO v_target_role FROM public.members WHERE member_id = p_member_id LIMIT 1;
    IF NOT FOUND THEN
        RAISE EXCEPTION '対象メンバーが見つかりません。';
    END IF;

    v_actor_level := CASE WHEN public.current_member_role() = '代表' THEN 2 ELSE 1 END;
    v_target_level := CASE
        WHEN TRIM(COALESCE(v_target_role, '')) = '代表' THEN 2
        WHEN TRIM(COALESCE(v_target_role, '')) IN ('副代表', '管理者', 'admin', 'ADMIN') THEN 1
        ELSE 0
    END;
    IF v_target_level > v_actor_level THEN
        RAISE EXCEPTION 'Forbidden: cannot retire member with higher role';
    END IF;

    UPDATE public.members
    SET is_past = TRUE, member_type = 'PAST', is_suspended = FALSE, updated_at = NOW()
    WHERE member_id = p_member_id;

    RETURN jsonb_build_object('success', TRUE, 'member_id', p_member_id);
END;
$$;

-- 管理者用 完全削除 RPC
CREATE OR REPLACE FUNCTION public.admin_delete_member_permanently(p_member_id VARCHAR)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_actor_level INTEGER;
    v_target_role TEXT;
    v_target_level INTEGER;
    v_auth_uid UUID;
BEGIN
    IF NOT public.is_admin_member() THEN
        RAISE EXCEPTION 'Forbidden: admin permission required';
    END IF;
    IF p_member_id = public.current_member_id() THEN
        RAISE EXCEPTION '自分自身を削除することはできません。';
    END IF;

    SELECT role, auth_user_id INTO v_target_role, v_auth_uid FROM public.members WHERE member_id = p_member_id LIMIT 1;
    IF NOT FOUND THEN
        RAISE EXCEPTION '対象メンバーが見つかりません。';
    END IF;

    v_actor_level := CASE WHEN public.current_member_role() = '代表' THEN 2 ELSE 1 END;
    v_target_level := CASE
        WHEN TRIM(COALESCE(v_target_role, '')) = '代表' THEN 2
        WHEN TRIM(COALESCE(v_target_role, '')) IN ('副代表', '管理者', 'admin', 'ADMIN') THEN 1
        ELSE 0
    END;
    IF v_target_level > v_actor_level THEN
        RAISE EXCEPTION 'Forbidden: cannot delete member with higher role';
    END IF;

    DELETE FROM public.members WHERE member_id = p_member_id;
    IF v_auth_uid IS NOT NULL THEN
        DELETE FROM auth.users WHERE id = v_auth_uid;
    END IF;

    RETURN jsonb_build_object('success', TRUE, 'member_id', p_member_id);
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_member_profile() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_my_profile_settings(TEXT, BOOLEAN, TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_admin_member_list() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_schedule_guest_directory() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_save_member(JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_retire_member(VARCHAR) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_delete_member_permanently(VARCHAR) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.get_my_member_profile() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_my_profile_settings(TEXT, BOOLEAN, TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_admin_member_list() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_schedule_guest_directory() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_save_member(JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_retire_member(VARCHAR) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_delete_member_permanently(VARCHAR) TO authenticated, service_role;

-- 既存の全開放ポリシー（Allow anon full access）を全テーブルから削除
DO $$
DECLARE
    tbl text;
BEGIN
    FOR tbl IN
        SELECT tablename FROM pg_tables WHERE schemaname = 'public'
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS "Allow anon full access" ON public.%I', tbl);
    END LOOP;
END $$;

-- anon ロールの直接テーブル権限を完全剥奪
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;

-- members テーブルは非機微カラムのみ SELECT を許可（機微情報は RPC / service_role 経由）
REVOKE ALL ON TABLE public.members FROM PUBLIC, anon, authenticated;
GRANT SELECT (
    member_id, name, number, role, position, avatar_url,
    member_type, is_past, is_suspended, has_calendar_link,
    linked_at, created_at, updated_at, auth_user_id
) ON public.members TO authenticated;
GRANT ALL ON TABLE public.members TO service_role;

DROP POLICY IF EXISTS "Active members can view member directory" ON public.members;
CREATE POLICY "Active members can view member directory" ON public.members
    FOR SELECT TO authenticated
    USING (public.is_active_member());

-- チーム共同利用テーブル（現役メンバーのみ読み書き可）
DO $$
DECLARE
    tbl text;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'matches', 'score_logs', 'attendance', 'equipment_event_logs',
        'bulletin_posts', 'bulletin_reads', 'bulletin_comments'
    ]
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS "Active members full access" ON public.%I', tbl);
        EXECUTE format(
            'CREATE POLICY "Active members full access" ON public.%I FOR ALL TO authenticated USING (public.is_active_member()) WITH CHECK (public.is_active_member())',
            tbl
        );
    END LOOP;
END $$;

-- 管理者（代表・副代表）のみ編集可能なテーブル（閲覧は現役全員）
DO $$
DECLARE
    tbl text;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'equipment_master', 'equipment_items',
        'annual_fee_settings', 'team_fee_payments',
        'merchandise_orders', 'merchandise_order_items'
    ]
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS "Active members can read" ON public.%I', tbl);
        EXECUTE format('DROP POLICY IF EXISTS "Admins can write" ON public.%I', tbl);
        EXECUTE format(
            'CREATE POLICY "Active members can read" ON public.%I FOR SELECT TO authenticated USING (public.is_active_member())',
            tbl
        );
        EXECUTE format(
            'CREATE POLICY "Admins can write" ON public.%I FOR ALL TO authenticated USING (public.is_admin_member()) WITH CHECK (public.is_admin_member())',
            tbl
        );
    END LOOP;
END $$;

-- 通知ルール（閲覧は現役全員、変更は代表のみ）
DROP POLICY IF EXISTS "Active members can read notification rules" ON public.notification_rules;
CREATE POLICY "Active members can read notification rules" ON public.notification_rules
    FOR SELECT TO authenticated USING (public.is_active_member());

DROP POLICY IF EXISTS "Representative can manage notification rules" ON public.notification_rules;
CREATE POLICY "Representative can manage notification rules" ON public.notification_rules
    FOR ALL TO authenticated USING (public.is_representative()) WITH CHECK (public.is_representative());

-- お知らせ（自分宛または全員宛のみ閲覧、発行は現役、管理操作は管理者）
DROP POLICY IF EXISTS "Active members can read own announcements" ON public.announcements;
CREATE POLICY "Active members can read own announcements" ON public.announcements
    FOR SELECT TO authenticated
    USING (public.is_active_member() AND (target_member_id IS NULL OR target_member_id = public.current_member_id()));

DROP POLICY IF EXISTS "Active members can insert announcements" ON public.announcements;
CREATE POLICY "Active members can insert announcements" ON public.announcements
    FOR INSERT TO authenticated
    WITH CHECK (public.is_active_member());

DROP POLICY IF EXISTS "Admins can manage announcements" ON public.announcements;
CREATE POLICY "Admins can manage announcements" ON public.announcements
    FOR UPDATE TO authenticated
    USING (public.is_admin_member()) WITH CHECK (public.is_admin_member());

DROP POLICY IF EXISTS "Admins can delete announcements" ON public.announcements;
CREATE POLICY "Admins can delete announcements" ON public.announcements
    FOR DELETE TO authenticated
    USING (public.is_admin_member());

-- お知らせ既読（本人のレコードのみ操作可）
DROP POLICY IF EXISTS "Members manage own announcement reads" ON public.announcement_reads;
CREATE POLICY "Members manage own announcement reads" ON public.announcement_reads
    FOR ALL TO authenticated
    USING (public.is_active_member() AND member_id = public.current_member_id())
    WITH CHECK (public.is_active_member() AND member_id = public.current_member_id());

-- システムエラーログ（記録は現役全員、閲覧・削除は代表のみ）
DROP POLICY IF EXISTS "Active members can insert error logs" ON public.system_error_logs;
CREATE POLICY "Active members can insert error logs" ON public.system_error_logs
    FOR INSERT TO authenticated
    WITH CHECK (public.is_active_member());

DROP POLICY IF EXISTS "Representative can manage error logs" ON public.system_error_logs;
CREATE POLICY "Representative can manage error logs" ON public.system_error_logs
    FOR ALL TO authenticated
    USING (public.is_representative()) WITH CHECK (public.is_representative());

-- リマインド送信履歴は service_role 専用
REVOKE ALL ON TABLE public.reminder_dispatch_logs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.reminder_dispatch_logs TO service_role;

-- Web Push 複数端末購読（本人のみ参照可、更新は主に RPC 経由・service_role 全権限）
ALTER TABLE public.member_push_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.member_push_subscriptions FROM PUBLIC, anon;
GRANT SELECT, DELETE ON TABLE public.member_push_subscriptions TO authenticated;
GRANT ALL ON TABLE public.member_push_subscriptions TO service_role;
DROP POLICY IF EXISTS "Members manage own push subscriptions" ON public.member_push_subscriptions;
CREATE POLICY "Members manage own push subscriptions" ON public.member_push_subscriptions
    FOR ALL TO authenticated
    USING (public.is_active_member() AND member_id = public.current_member_id())
    WITH CHECK (public.is_active_member() AND member_id = public.current_member_id());

-- ==============================================================================
-- プロフィール画像用ストレージバケット作成 (member-avatars)
-- ==============================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('member-avatars', 'member-avatars', true)
ON CONFLICT (id) DO UPDATE SET public = true;

-- ストレージバケット: 画像閲覧のみ公開、アップロード・更新・削除は認証済み現役メンバー限定
DROP POLICY IF EXISTS "Allow public avatar access" ON storage.objects;
DROP POLICY IF EXISTS "Allow public avatar read" ON storage.objects;
DROP POLICY IF EXISTS "Allow active member avatar insert" ON storage.objects;
DROP POLICY IF EXISTS "Allow active member avatar update" ON storage.objects;
DROP POLICY IF EXISTS "Allow active member avatar delete" ON storage.objects;

CREATE POLICY "Allow public avatar read" ON storage.objects
    FOR SELECT USING (bucket_id = 'member-avatars');
CREATE POLICY "Allow active member avatar insert" ON storage.objects
    FOR INSERT TO authenticated WITH CHECK (bucket_id = 'member-avatars' AND public.is_active_member());
CREATE POLICY "Allow active member avatar update" ON storage.objects
    FOR UPDATE TO authenticated USING (bucket_id = 'member-avatars' AND public.is_active_member()) WITH CHECK (bucket_id = 'member-avatars' AND public.is_active_member());
CREATE POLICY "Allow active member avatar delete" ON storage.objects
    FOR DELETE TO authenticated USING (bucket_id = 'member-avatars' AND public.is_active_member());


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
    END AS attendance_rate,
    COUNT(CASE WHEN (a.category = '公式戦' OR a.event_title LIKE '%公式戦%' OR a.event_title LIKE '%都リーグ%' OR a.event_title LIKE '%選手権%' OR a.event_title LIKE '%カップ%') AND a.status = 'yes' THEN 1 END) AS attended_official,
    COUNT(CASE WHEN a.category = '公式戦' OR a.event_title LIKE '%公式戦%' OR a.event_title LIKE '%都リーグ%' OR a.event_title LIKE '%選手権%' OR a.event_title LIKE '%カップ%' THEN 1 END) AS invited_official,
    COUNT(CASE WHEN (a.category = 'TRM' OR a.event_title LIKE '%TRM%' OR a.event_title LIKE '%練習試合%' OR a.event_title LIKE '%vs%' OR a.event_title LIKE '%VS%') AND NOT (a.event_title LIKE '%公式戦%' OR a.event_title LIKE '%都リーグ%') AND a.status = 'yes' THEN 1 END) AS attended_trm,
    COUNT(CASE WHEN (a.category = 'TRM' OR a.event_title LIKE '%TRM%' OR a.event_title LIKE '%練習試合%' OR a.event_title LIKE '%vs%' OR a.event_title LIKE '%VS%') AND NOT (a.event_title LIKE '%公式戦%' OR a.event_title LIKE '%都リーグ%') THEN 1 END) AS invited_trm,
    COUNT(CASE WHEN (a.category = 'TR' OR a.event_title LIKE 'TR%' OR a.event_title LIKE '% TR' OR a.event_title LIKE '%トレーニング%' OR (a.event_title LIKE '%練習%' AND NOT a.event_title LIKE '%練習試合%')) AND a.status = 'yes' THEN 1 END) AS attended_tr,
    COUNT(CASE WHEN a.category = 'TR' OR a.event_title LIKE 'TR%' OR a.event_title LIKE '% TR' OR a.event_title LIKE '%トレーニング%' OR (a.event_title LIKE '%練習%' AND NOT a.event_title LIKE '%練習試合%') THEN 1 END) AS invited_tr,
    COUNT(CASE WHEN (a.category = 'その他' OR a.category = 'イベント') AND a.status = 'yes' THEN 1 END) AS attended_other,
    COUNT(CASE WHEN a.category = 'その他' OR a.category = 'イベント' THEN 1 END) AS invited_other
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

ALTER VIEW public.view_player_attendance_stats SET (security_invoker = true);
ALTER VIEW public.view_bulletin_summary SET (security_invoker = true);
REVOKE ALL ON public.view_player_attendance_stats FROM PUBLIC, anon;
REVOKE ALL ON public.view_bulletin_summary FROM PUBLIC, anon;
GRANT SELECT ON public.view_player_attendance_stats TO authenticated, service_role;
GRANT SELECT ON public.view_bulletin_summary TO authenticated, service_role;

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
    league_fee_new_amount INTEGER NOT NULL DEFAULT 0,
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

-- 会計テーブルは閲覧のみ現役全員、更新は管理者（代表・副代表）のみ
DROP POLICY IF EXISTS "Allow anon full access" ON public.annual_fee_settings;
DROP POLICY IF EXISTS "Active members can read" ON public.annual_fee_settings;
DROP POLICY IF EXISTS "Admins can write" ON public.annual_fee_settings;
CREATE POLICY "Active members can read" ON public.annual_fee_settings FOR SELECT TO authenticated USING (public.is_active_member());
CREATE POLICY "Admins can write" ON public.annual_fee_settings FOR ALL TO authenticated USING (public.is_admin_member()) WITH CHECK (public.is_admin_member());

DROP POLICY IF EXISTS "Allow anon full access" ON public.team_fee_payments;
DROP POLICY IF EXISTS "Active members can read" ON public.team_fee_payments;
DROP POLICY IF EXISTS "Admins can write" ON public.team_fee_payments;
CREATE POLICY "Active members can read" ON public.team_fee_payments FOR SELECT TO authenticated USING (public.is_active_member());
CREATE POLICY "Admins can write" ON public.team_fee_payments FOR ALL TO authenticated USING (public.is_admin_member()) WITH CHECK (public.is_admin_member());

DROP POLICY IF EXISTS "Allow anon full access" ON public.merchandise_orders;
DROP POLICY IF EXISTS "Active members can read" ON public.merchandise_orders;
DROP POLICY IF EXISTS "Admins can write" ON public.merchandise_orders;
CREATE POLICY "Active members can read" ON public.merchandise_orders FOR SELECT TO authenticated USING (public.is_active_member());
CREATE POLICY "Admins can write" ON public.merchandise_orders FOR ALL TO authenticated USING (public.is_admin_member()) WITH CHECK (public.is_admin_member());

DROP POLICY IF EXISTS "Allow anon full access" ON public.merchandise_order_items;
DROP POLICY IF EXISTS "Active members can read" ON public.merchandise_order_items;
DROP POLICY IF EXISTS "Admins can write" ON public.merchandise_order_items;
CREATE POLICY "Active members can read" ON public.merchandise_order_items FOR SELECT TO authenticated USING (public.is_active_member());
CREATE POLICY "Admins can write" ON public.merchandise_order_items FOR ALL TO authenticated USING (public.is_admin_member()) WITH CHECK (public.is_admin_member());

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
