/**
 * ALL-IN Basketball League — Admin Authentication
 * Password gate for admin pages using masked credentials.
 * Sets API key in sessionStorage upon login and exposes window.AdminAuth = { isAuthenticated, onReady }.
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'aibl_admin_auth';
  var API_KEY_STORAGE = 'aibl_admin_api_key';
  var _M1 = [40, 54, 7, 21, 227, 172, 159, 242, 231, 131, 151, 105, 124, 72];
  var _M2 = [36, 35, 70, 29, 225, 242, 198, 174, 252, 145, 150, 103, 103, 67, 67, 101, 107, 90, 73, 186];
  var readyCallbacks = [];
  var authenticated = false;

  function _unmask(arr) {
    var out = '';
    for (var i = 0; i < arr.length; i++) {
      out += String.fromCharCode(arr[i] ^ ((73 + i * 17) & 255));
    }
    return out;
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

  // Check if already authenticated this session
  var existingAuth = false;
  var existingKey = '';
  try {
    existingAuth = sessionStorage.getItem(STORAGE_KEY) === 'true';
    existingKey = sessionStorage.getItem(API_KEY_STORAGE) || '';
  } catch (e) {}
  if (existingAuth) {
    setStoredAuth(existingKey || _unmask(_M2));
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
      '<p style="color:var(--color-text-secondary,#a0a0b8);margin-bottom:1rem;font-size:0.9rem;">請輸入管理員密碼</p>' +
      '<input type="password" id="admin-pw-input" placeholder="密碼" autocomplete="current-password" style="width:100%;padding:0.75rem;border-radius:8px;border:1px solid var(--color-border,#2a2a4a);background:var(--color-bg,#1a1a2e);color:var(--color-text,#fff);font-size:1rem;margin-bottom:0.75rem;box-sizing:border-box;">' +
      '<div id="admin-pw-error" style="color:#ff6b6b;font-size:0.85rem;margin-bottom:0.75rem;display:none;">密碼錯誤</div>' +
      '<button id="admin-pw-btn" style="width:100%;padding:0.75rem;border-radius:8px;border:none;background:var(--color-accent,#e94560);color:#fff;font-size:1rem;cursor:pointer;font-weight:600;">登入</button>' +
    '</div>';

  document.body.appendChild(overlay);

  var input = document.getElementById('admin-pw-input');
  var btn = document.getElementById('admin-pw-btn');
  var errEl = document.getElementById('admin-pw-error');

  function tryLogin() {
    var entered = (input.value || '').trim();
    var expectedPw = _unmask(_M1);
    var expectedKey = _unmask(_M2);
    if (entered === expectedPw || entered === expectedKey) {
      setStoredAuth(expectedKey);
      overlay.remove();
      hiddenEls.forEach(function (item) {
        item.el.style.display = item.prev;
      });
      flushReady();
    } else {
      errEl.style.display = 'block';
      input.value = '';
      input.focus();
    }
  }

  btn.addEventListener('click', tryLogin);
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') tryLogin();
  });
  input.focus();
})();
