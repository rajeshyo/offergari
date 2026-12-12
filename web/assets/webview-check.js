/*
 * OfferGari: old-phone safety net (plain ES5, loads before the app).
 * Phones on Android 7-9 that never updated "Android System WebView" cannot run the app code and
 * would only show a blank screen. Then this shows how to fix it (both languages, since the
 * language setting is not readable yet).
 */
(function () {
  var m = /Chrome\/(\d+)/.exec(navigator.userAgent || '');
  var version = m ? parseInt(m[1], 10) : 0;
  var sawError = false;
  window.addEventListener('error', function () {
    sawError = true;
  });

  function show() {
    if (window.__ogBooted || document.getElementById('og-webview-old')) return;
    var android = /Android/i.test(navigator.userAgent || '');
    var link = android
      ? 'https://play.google.com/store/apps/details?id=com.google.android.webview'
      : 'https://www.google.com/chrome/';
    var box = document.createElement('div');
    box.id = 'og-webview-old';
    box.setAttribute(
      'style',
      'position:fixed;top:0;left:0;right:0;bottom:0;z-index:2147483647;background:#111827;color:#fff;' +
        'font-family:sans-serif;padding:32px 24px;text-align:center;overflow:auto'
    );
    box.innerHTML =
      '<div style="font-size:54px">📱</div>' +
      '<h2 style="color:#facc15;margin:12px 0 8px">Please update ' + (android ? 'Android System WebView' : 'your browser') + '</h2>' +
      '<p style="color:#d1d5db;line-height:1.5;margin:0 0 6px">Your phone\'s web engine is too old to run OfferGari. Update it from the Play Store, then open OfferGari again.</p>' +
      '<h3 style="color:#facc15;margin:18px 0 8px">' + (android ? 'Android System WebView আপডেট করুন' : 'ব্রাউজার আপডেট করুন') + '</h3>' +
      '<p style="color:#d1d5db;line-height:1.5;margin:0 0 22px">আপনার ফোনের ওয়েব ইঞ্জিন খুব পুরোনো। Play Store থেকে আপডেট করে আবার OfferGari খুলুন।</p>' +
      '<a href="' + link + '" style="display:inline-block;background:#facc15;color:#111827;font-weight:bold;' +
      'padding:14px 22px;border-radius:14px;text-decoration:none;font-size:17px">Update now / এখনই আপডেট</a>';
    document.body.appendChild(box);
  }

  // Far too old: say so straight away. Otherwise wait and only warn if the app never started.
  if (version && version < 90) {
    document.addEventListener('DOMContentLoaded', show);
  } else {
    setTimeout(function () {
      if (!window.__ogBooted && (sawError || (version && version < 110))) show();
    }, 12000);
  }
})();
