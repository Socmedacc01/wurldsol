// ============================================================
// TELEGRAM BRIDGE
// Connects the Globe Dodge game to the Telegram WebApp API.
// Submits final score to the backend, which validates it
// server-side via HMAC and reports it back to the bot chat.
// ============================================================

(function () {
  'use strict';

  const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;

  // IMPORTANT: If your game is hosted on a DIFFERENT domain than your backend
  // (e.g. game on GitHub Pages, backend on Render), set the full backend URL
  // here, e.g. 'https://your-app.onrender.com/submit-score'.
  // If the backend serves the game itself (same origin, e.g. via the
  // backend's /game static route), the relative path below works as-is.
  const SCORE_ENDPOINT = window.GLOBE_DODGE_BACKEND_URL
    ? window.GLOBE_DODGE_BACKEND_URL.replace(/\/+$/, '') + '/submit-score'
    : '/submit-score';

  if (tg) {
    tg.ready();
    tg.expand();

    // Optional: match Telegram's theme for a native feel
    try {
      if (tg.colorScheme === 'dark') {
        document.body.style.background = '#03040a';
      }
    } catch (e) {
      // themeParams not critical, ignore if unavailable
    }
  }

  async function submitScore(payload) {
    // payload: { score, survivedMs }
    if (!tg || !tg.initData) {
      // Not running inside Telegram (e.g. local browser testing) — skip submission.
      console.log('[TelegramBridge] Not in Telegram context, skipping score submit.', payload);
      return;
    }

    try {
      const res = await fetch(SCORE_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          initData: tg.initData,
          score: payload.score,
          survivedMs: payload.survivedMs,
        }),
      });

      if (!res.ok) {
        console.error('[TelegramBridge] Score submit failed:', res.status);
        return;
      }

      const data = await res.json();
      console.log('[TelegramBridge] Score submitted:', data);

      // Give the user haptic feedback on successful submission, if supported
      if (tg.HapticFeedback) {
        tg.HapticFeedback.notificationOccurred('success');
      }
    } catch (err) {
      console.error('[TelegramBridge] Network error submitting score:', err);
    }
  }

  // Haptic feedback on death for extra game-feel polish inside Telegram
  function onGameOverHaptic() {
    if (tg && tg.HapticFeedback) {
      tg.HapticFeedback.notificationOccurred('error');
    }
  }

  window.GlobeDodgeBridge = {
    onGameOver: function (payload) {
      onGameOverHaptic();
      submitScore(payload);
    },
  };
})();
