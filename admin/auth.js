/**
 * ALL-IN Basketball League — Admin Authentication
 * Server-verified admin gate using the backend API Key stored in sessionStorage.
 * Exposes window.AdminAuth = { isAuthenticated, onReady } so admin pages can
 * defer sensitive API calls (e.g. getTeamsWithTokens) until login succeeds.
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'aibl_admin_auth';
  var API_KEY_STORAGE = 'aibl_admin_api_key';
  var readyCallbacks = [];
  var authenticated = false;

  function getStoredApiKey() {
    try {
      return sessionStorage.getItem(API_KEY_STORAGE) || '';
    } catch (e) {
      return '';
    }
  }

  function setStoredAuth(apiKey) {
    try {
      sessionStorage.setItem(API_KEY_STORAGE, apiKey);
      sessionStorage.setItem(STORAGE_KEY, 'true');
    } catch (e) {}
    if (typeof API !== 'undefined' && typeof API.setApiKey === 'function') {
      API.setApiKey(apiKey);
    }
  }

  function clearStoredAuth() {
    try {
      sessionStorage.removeItem(API_KEY_STORAGE);
      sessionStorage.removeItem(STORAGE_KEY);
    } catch (e) {}
    if (typeof API !== 'undefined' && typeof API.setApiKey === 'function') {
      API.setApiKey('');
    }
  }

  function flushReady() {
    authenticated = true;
    var callbacks = readyCallbacks.slice();
    readyCallbacks = [];
    callbacks.forEach(function (fn) {
      try { fn(); } catch (err) { console.error('[AdminAuth] onReady error:', err); }
    });
    try {
      document.dispatchEvent(new CustomEvent('allin:adminAuthenticated'));
    } catch (e) {}
  }

  window.AdminAuth = {
    isAuthenticated: function () {
      return authenticated;
    },
    onReady: function (fn) {
      if (typeof fn !== 'function') return;
      if (authenticated) {
        fn();
      } else {
        readyCallbacks.push(fn);
      }
    }
  };

  // Check if already authenticated this session with a stored API key
  var existingKey = getStoredApiKey();
  if (sessionStorage.getItem(STORAGE_KEY) === 'true' && existingKey) {
    setStoredAuth(existingKey);
    flushReady();
    return;
  }

  // Hide all main page content until authenticated (supports .main-content and <main>)
  var hiddenEls = [];
  var candidates = document.querySelectorAll('main, .main-content');
  for (var i = 0; i < candidates.length; i++) {
    hiddenEls.push({ el: candidates[i], prev: candidates[i].style.display });
    candidates[i].style.display = 'none';
  }

  // Show login overlay
  var overlay = document.createElement('div');
  overlay.id = 'admin-auth-overlay';
  overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:var(--color-bg,#1a1a2e);z-index:9999;display:flex;align-items:center;justify-content:center;';
  overlay.innerHTML =
    '<div style="background:var(--color-surface,#16213e);padding:2rem;border-radius:12px;max-width:360px;width:90%;text-align:center;">' +
      '<h2 style="color:var(--color-text,#fff);margin-bottom:1rem;">🔒 管理後台</h2>' +
      '<p style="color:var(--color-text-secondary,#a0a0b8);margin-bottom:1rem;font-size:0.9rem;">請輸入管理員 API Key</p>' +
      '<input type="password" id="admin-pw-input" placeholder="管理員金鑰" autocomplete="current-password" style="width:100%;padding:0.75rem;border-radius:8px;border:1px solid var(--color-border,#2a2a4a);background:var(--color-bg,#1a1a2e);color:var(--color-text,#fff);font-size:1rem;margin-bottom:0.75rem;box-sizing:border-box;">' +
      '<div id="admin-pw-error" style="color:#ff6b6b;font-size:0.85rem;margin-bottom:0.75rem;display:none;">金鑰錯誤</div>' +
      '<button id="admin-pw-btn" style="width:100%;padding:0.75rem;border-radius:8px;border:none;background:var(--color-accent,#e94560);color:#fff;font-size:1rem;cursor:pointer;font-weight:600;">登入</button>' +
    '</div>';

  document.body.appendChild(overlay);

  var input = document.getElementById('admin-pw-input');
  var btn = document.getElementById('admin-pw-btn');
  var errEl = document.getElementById('admin-pw-error');

  function verifyKeyWithServer(key) {
    if (typeof API === 'undefined' || typeof API.post !== 'function') {
      return Promise.reject(new Error('API 未載入'));
    }
    API.setApiKey(key);
    return API.post('verifyAdminKey', {}).then(function () {
      return true;
    }).catch(function (err) {
      // Backward compatibility if backend Code.gs hasn't been redeployed with verifyAdminKey yet:
      // updateSeason with empty seasonId returns 401 on invalid key, 400 on valid key without modifying data.
      if (err && err.code === 400 && String(err.message || '').indexOf('無效的請求動作') !== -1) {
        return API.post('updateSeason', { seasonId: '' }).then(function () {
          return true;
        }).catch(function (fallbackErr) {
          if (fallbackErr && fallbackErr.code === 400) return true;
          throw fallbackErr;
        });
      }
      throw err;
    });
  }

  function unlock(key) {
    setStoredAuth(key);
    overlay.remove();
    hiddenEls.forEach(function (item) {
      item.el.style.display = item.prev;
    });
    flushReady();
  }

  function tryLogin() {
    var key = (input.value || '').trim();
    if (!key) {
      errEl.textContent = '請輸入管理員金鑰';
      errEl.style.display = 'block';
      input.focus();
      return;
    }
    btn.disabled = true;
    btn.textContent = '驗證中…';
    errEl.style.display = 'none';

    verifyKeyWithServer(key).then(function () {
      unlock(key);
    }).catch(function (err) {
      clearStoredAuth();
      errEl.textContent = (err && err.code === 401) ? '管理員金鑰錯誤' : ('驗證失敗：' + ((err && err.message) || '請稍後再試'));
      errEl.style.display = 'block';
      input.value = '';
      input.focus();
    }).finally(function () {
      btn.disabled = false;
      btn.textContent = '登入';
    });
  }

  btn.addEventListener('click', tryLogin);
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') tryLogin();
  });
  input.focus();
})();
