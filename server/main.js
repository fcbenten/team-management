// ==========================================
// main.js (Entry Point & Utilities)
// ==========================================
// Google カレンダー同期 ＆ OAuth トークン交換用 バックエンド API

/**
 * Web API 初期エンドポイント (GET)
 * APIアクションの処理、またはステータス情報の返却
 */
function isValidGasInternalSecret(candidate) {
  const expected = Config.GAS_INTERNAL_SECRET;
  const given = String(candidate || '').trim();
  if (!expected || !given || expected.length !== given.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  }
  return diff === 0;
}

function getCalendarEventsForUser() {
  const memberMap = GasSupabaseService.getMemberMap();
  const events = getCalendarEvents(memberMap);
  return { success: true, events: events };
}

function getCalendarEventsInternal() {
  const memberMap = GasSupabaseService.getMemberMap();
  const events = getCalendarEvents(memberMap);
  return { success: true, events: events };
}

function doGet(e) {
  try {
    const action = e && e.parameter && e.parameter.action;
    const clearCache = e && e.parameter && e.parameter.clearCache;
    if (clearCache && isValidGasInternalSecret(e && e.parameter && e.parameter.secret)) {
      try { clearAppCache(); } catch(err) {}
    }

    // Google カレンダーのイベント一覧取得アクション（内部シークレット必須）
    if (action === 'getEvents') {
      if (!isValidGasInternalSecret(e && e.parameter && e.parameter.secret)) {
        return ContentService.createTextOutput(JSON.stringify({
          success: false,
          error: 'Unauthorized'
        })).setMimeType(ContentService.MimeType.JSON);
      }
      const memberMap = GasSupabaseService.getMemberMap();
      const events = getCalendarEvents(memberMap);
      return ContentService.createTextOutput(JSON.stringify({
        success: true,
        events: events
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 直接アクセスされた場合は API ステータスおよび PWA 案内を JSON で返却
    return ContentService.createTextOutput(JSON.stringify({
      status: 'active',
      service: 'FC Benten Backend API',
      pwaUrl: Config.PWA_URL,
      timestamp: new Date().toISOString()
    })).setMimeType(ContentService.MimeType.JSON);

  } catch (fatalErr) {
    SystemLogger.error('Fatal error in doGet: ' + fatalErr.toString());
    return ContentService.createTextOutput(JSON.stringify({
      status: 'error',
      message: fatalErr.toString()
    })).setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * Web API エンドポイント (POST)
 * PWAからの認可済み RPC リクエストおよび内部バッチリクエストを処理
 *
 * @param {Object} e - POSTリクエストイベント
 * @returns {TextOutput} JSONレスポンス
 */
function doPost(e) {
  try {
    let postData = {};
    if (e && e.postData && e.postData.contents) {
      postData = JSON.parse(e.postData.contents);
    }
    const functionName = postData.functionName;
    const args = Array.isArray(postData.args) ? postData.args : [];

    if (!functionName || typeof functionName !== 'string') {
      return ContentService.createTextOutput(JSON.stringify({
        success: false,
        error: '関数名が指定されていません。'
      })).setMimeType(ContentService.MimeType.JSON);
    }

    const USER_AUTH_FUNCTIONS = new Set([
      'saveCalendarEvent',
      'deleteCalendarEvent',
      'getCalendarEventsForUser',
      'updateEventAttendance'
    ]);
    const PUBLIC_OAUTH_FUNCTIONS = new Set([
      'apiGetOAuthAuthUrl',
      'apiExchangeOAuthCode'
    ]);
    const INTERNAL_FUNCTIONS = new Set([
      'getCalendarEventsInternal'
    ]);

    if (USER_AUTH_FUNCTIONS.has(functionName)) {
      const authCheck = GasSupabaseService.verifySupabaseUserJwt(postData.accessToken);
      if (!authCheck.valid) {
        return ContentService.createTextOutput(JSON.stringify({
          success: false,
          error: authCheck.error || 'Unauthorized'
        })).setMimeType(ContentService.MimeType.JSON);
      }
      GasSupabaseService.setRequestAccessToken(postData.accessToken);
      if (typeof GasSupabaseService.setRequestUser === 'function') {
        GasSupabaseService.setRequestUser(authCheck);
      }
    } else if (INTERNAL_FUNCTIONS.has(functionName)) {
      if (!isValidGasInternalSecret(postData.internalSecret)) {
        return ContentService.createTextOutput(JSON.stringify({
          success: false,
          error: 'Unauthorized'
        })).setMimeType(ContentService.MimeType.JSON);
      }
    } else if (!PUBLIC_OAUTH_FUNCTIONS.has(functionName)) {
      const rpcErrMsg = `許可されていない RPC 呼び出しです: ${functionName}`;
      SystemLogger.error(rpcErrMsg);
      return ContentService.createTextOutput(JSON.stringify({
        success: false,
        error: rpcErrMsg
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 許可リストを通過した関数のみ実行
    const targetFunc = (typeof this[functionName] === 'function') ? this[functionName] : (typeof globalThis !== 'undefined' ? globalThis[functionName] : null);
    if (typeof targetFunc === 'function') {
      const result = targetFunc.apply(null, args);
      return ContentService.createTextOutput(JSON.stringify({
        success: true,
        data: result
      })).setMimeType(ContentService.MimeType.JSON);
    } else {
      return ContentService.createTextOutput(JSON.stringify({
        success: false,
        error: `関数 ${functionName} が見つかりません。`
      })).setMimeType(ContentService.MimeType.JSON);
    }
  } catch (err) {
    SystemLogger.error('Error in doPost: ' + err.toString());
    return ContentService.createTextOutput(JSON.stringify({
      success: false,
      error: err.toString()
    })).setMimeType(ContentService.MimeType.JSON);
  } finally {
    if (typeof GasSupabaseService !== 'undefined' && typeof GasSupabaseService.clearRequestAccessToken === 'function') {
      GasSupabaseService.clearRequestAccessToken();
    }
  }
}

/**
 * キャッシュを完全に破棄する
 * 
 * @param {string} [key] - キャッシュキー
 */
function clearAppCache(key) {
  try {
    const cache = CacheService.getScriptCache();
    const legacyKeys = [
      'appSheetsCache_v1', 'appSheetsCache_v2', 'appSheetsCache_v4',
      'appInitialData', 'appInitialData_v2', 'appInitialData_v3', 'appInitialData_v4', 'appInitialData_v5'
    ];
    if (key) legacyKeys.push(key);
    cache.removeAll(legacyKeys);
  } catch (e) {
    SystemLogger.error('clearAppCache error: ' + e.toString());
  }
}
