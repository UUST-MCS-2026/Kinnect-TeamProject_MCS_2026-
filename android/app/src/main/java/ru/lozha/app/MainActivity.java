package ru.lozha.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

/**
 * Kinnect для Android — день 8.
 * В дополнение ко встроенному браузеру поиска (browseView) подключён режим «сайт целиком / только плеер»:
 * отдельный WebView (siteView) с автоинъекцией assets/site-sync.js, выбором главного видео среди всех кадров,
 * синхронизацией команд (play / pause / seek / rate / focus), полным экраном и тостами чата поверх видео.
 */
public class MainActivity extends Activity {
    private static final int FILE_REQUEST = 1001;
    private static final int MATCH = ViewGroup.LayoutParams.MATCH_PARENT;

    private FrameLayout root;
    private WebView web;
    private String appUrl;
    private String homeHost;

    // встроенный браузер для поиска видео
    private WebView browseView;
    private boolean browseVisible = false;

    // плеер «сайт целиком» с синхронизацией и режимом «только плеер»
    private WebView siteView;
    private String siteScript = "";
    private JavaScriptReplyProxy lozhaReply;
    private JavaScriptReplyProxy activeFrame;
    private double activeArea = 0;
    private long activeSeen = 0;
    private boolean siteVisible = false;
    private boolean siteFullscreen = false;
    private TextView toastView;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Runnable noVideoCheck = () -> {
        if (siteView != null && activeFrame == null) sendToLozha("{\"type\":\"site:event\",\"ev\":\"novideo\"}");
    };
    private final Runnable hideToast = () -> {
        if (toastView != null) toastView.animate().alpha(0f).setDuration(400).start();
    };

    private ValueCallback<Uri[]> fileCallback;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private Chrome chrome;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        appUrl = getString(R.string.app_url);
        homeHost = Uri.parse(appUrl).getHost();

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#031F27"));
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(MATCH, MATCH));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setUserAgentString(s.getUserAgentString() + " LozhaAndroid");
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);

        web.addJavascriptInterface(new Bridge(), "LozhaAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (!req.isForMainFrame()) return false;
                String host = u.getHost() == null ? "" : u.getHost();
                if (host.equals(homeHost) || host.endsWith(".firebaseapp.com")) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) {}
                return true;
            }
            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                closeSite();
                closeBrowse();
            }
        });
        chrome = new Chrome();
        web.setWebChromeClient(chrome);
        setupNativeBridge();

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(appUrl);
    }

    private class Bridge {
        @JavascriptInterface
        public boolean canBrowse() { return true; }
    }

    private class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            try { startActivityForResult(params.createIntent(), FILE_REQUEST); }
            catch (ActivityNotFoundException e) { fileCallback = null; return false; }
            return true;
        }
        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (customView != null) { callback.onCustomViewHidden(); return; }
            customView = view;
            customViewCallback = callback;
            root.addView(view, new FrameLayout.LayoutParams(MATCH, MATCH));
            web.setVisibility(View.GONE);
            setFullscreen(true);
        }
        @Override
        public void onHideCustomView() {
            if (customView == null) return;
            root.removeView(customView);
            customView = null;
            web.setVisibility(View.VISIBLE);
            setFullscreen(siteFullscreen);
            if (siteView != null && !siteFullscreen) siteView.setVisibility(siteVisible ? View.VISIBLE : View.INVISIBLE);
            if (customViewCallback != null) customViewCallback.onCustomViewHidden();
            customViewCallback = null;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_REQUEST && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            fileCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @SuppressWarnings("deprecation")
    private void setFullscreen(boolean on) {
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        setRequestedOrientation(on ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c == null) return;
            if (on) {
                c.hide(WindowInsets.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            } else c.show(WindowInsets.Type.systemBars());
        } else {
            View d = getWindow().getDecorView();
            d.setSystemUiVisibility(on
                ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                : View.SYSTEM_UI_FLAG_VISIBLE);
        }
    }

    /* ---------- мост lozhaNative и чтение assets/site-sync.js ---------- */

    private static Set<String> setOf(String v) { return new HashSet<>(Collections.singletonList(v)); }

    private void setupNativeBridge() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        Uri u = Uri.parse(appUrl);
        String origin = u.getScheme() + "://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "");
        WebViewCompat.addWebMessageListener(web, "lozhaNative", setOf(origin),
            (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                if (!isMainFrame) return;
                lozhaReply = replyProxy;
                handleLozha(message.getData());
            });
        // читаем скрипт синхронизации и режима «только плеер» из assets/site-sync.js
        try (InputStream in = getAssets().open("site-sync.js"); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192]; int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            siteScript = out.toString("UTF-8");
        } catch (Exception ignored) {}
    }

    private void sendToLozha(String json) {
        if (lozhaReply == null) return;
        try { lozhaReply.postMessage(json); } catch (Exception ignored) {}
    }

    private void handleLozha(String data) {
        if (data == null) return;
        try {
            JSONObject m = new JSONObject(data);
            switch (m.optString("type")) {
                case "site:open": openSite(m.optString("url")); break;
                case "site:rect": positionSite(m.optDouble("x"), m.optDouble("y"), m.optDouble("w"), m.optDouble("h"), m.optBoolean("visible")); break;
                case "site:close": closeSite(); break;
                case "site:cmd": if (activeFrame != null) activeFrame.postMessage(data); break;
                case "site:fullscreen": setSiteFullscreen(m.optBoolean("on")); break;
                case "site:toast": showSiteToast(m.optString("who"), m.optString("text")); break;
                case "site:reload": if (siteView != null) siteView.reload(); break;
                case "browse:open": openBrowse(m.optString("url")); break;
                case "browse:rect":
                    if (browseView != null) browseVisible = place(browseView, m.optDouble("x"), m.optDouble("y"), m.optDouble("w"), m.optDouble("h"), m.optBoolean("visible"));
                    break;
                case "browse:go":
                    if (browseView == null) break;
                    int n = m.optInt("n");
                    if (n < 0 && browseView.canGoBack()) browseView.goBack();
                    else if (n > 0 && browseView.canGoForward()) browseView.goForward();
                    else if (n == 0) browseView.reload();
                    break;
                case "browse:close": closeBrowse(); break;
                default: break;
            }
        } catch (Exception ignored) {}
    }

    private boolean place(View v, double x, double y, double w, double h, boolean visible) {
        boolean shown = visible && w > 0 && h > 0;
        float d = getResources().getDisplayMetrics().density;
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) v.getLayoutParams();
        int nw = Math.max(1, Math.round((float) w * d));
        int nh = Math.max(1, Math.round((float) h * d));
        if (lp.width != nw || lp.height != nh) { lp.width = nw; lp.height = nh; v.setLayoutParams(lp); }
        v.setTranslationX((float) x * d);
        v.setTranslationY((float) y * d);
        v.setVisibility(shown ? View.VISIBLE : View.INVISIBLE);
        return shown;
    }

    /* ---------- режим «сайт целиком / только плеер» (siteView) ---------- */

    private void openSite(String url) {
        Uri u = Uri.parse(url == null ? "" : url);
        if (!"https".equals(u.getScheme()) && !"http".equals(u.getScheme())) return;
        if (siteView == null) createSiteView();
        activeFrame = null; activeArea = 0; activeSeen = 0;
        ui.removeCallbacks(noVideoCheck);
        siteView.loadUrl(url);
        ui.postDelayed(noVideoCheck, 20000);
    }

    private void createSiteView() {
        siteView = new WebView(this);
        siteView.setBackgroundColor(Color.BLACK);
        WebSettings s = siteView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setSupportMultipleWindows(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(siteView, true);

        siteView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                String sc = req.getUrl().getScheme();
                return !("http".equals(sc) || "https".equals(sc));
            }
            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                activeFrame = null; activeArea = 0;
            }
        });
        siteView.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest r) { grantProtectedMedia(r); }
            @Override public void onShowCustomView(View view, CustomViewCallback callback) { chrome.onShowCustomView(view, callback); }
            @Override public void onHideCustomView() { chrome.onHideCustomView(); }
        });

        Set<String> all = setOf("*");
        WebViewCompat.addWebMessageListener(siteView, "lozhaSite", all,
            (view, message, sourceOrigin, isMainFrame, replyProxy) -> onSiteMessage(message.getData(), replyProxy));
        // внедряем site-sync.js в каждый загружаемый документ и вложенный iframe до выполнения скриптов сайта
        if (!siteScript.isEmpty() && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(siteView, siteScript, all);
        }
        root.addView(siteView, new FrameLayout.LayoutParams(1, 1));
        siteView.setVisibility(View.INVISIBLE);
    }

    /** Приём события от site-sync.js: выбираем кадр с самым крупным видео и пересылаем в Kinnect */
    private void onSiteMessage(String data, JavaScriptReplyProxy reply) {
        if (data == null) return;
        try {
            JSONObject m = new JSONObject(data);
            long now = SystemClock.uptimeMillis();
            double area = m.optDouble("area", 0);
            if (activeFrame == null || reply == activeFrame || area > activeArea * 1.2 || now - activeSeen > 3000) {
                activeFrame = reply;
                activeArea = area;
                activeSeen = now;
                ui.removeCallbacks(noVideoCheck);
                m.put("type", "site:event");
                sendToLozha(m.toString());
            }
        } catch (Exception ignored) {}
    }

    private void positionSite(double x, double y, double w, double h, boolean visible) {
        if (siteView == null) return;
        if (siteFullscreen || customView != null) { siteVisible = visible && w > 0 && h > 0; return; }
        siteVisible = place(siteView, x, y, w, h, visible);
    }

    private void setSiteFullscreen(boolean on) {
        if (siteView == null) return;
        siteFullscreen = on;
        if (on) {
            FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) siteView.getLayoutParams();
            lp.width = MATCH; lp.height = MATCH;
            siteView.setLayoutParams(lp);
            siteView.setTranslationX(0); siteView.setTranslationY(0);
            siteView.setVisibility(View.VISIBLE);
            setFullscreen(true);
        } else {
            setFullscreen(false);
        }
    }

    private void showSiteToast(String who, String text) {
        if (toastView == null) {
            toastView = new TextView(this);
            toastView.setTextColor(Color.WHITE);
            toastView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
            int pad = Math.round(10 * getResources().getDisplayMetrics().density);
            toastView.setPadding(pad * 2, pad, pad * 2, pad);
            GradientDrawable bg = new GradientDrawable();
            bg.setColor(0xD9031F27);
            bg.setCornerRadius(pad * 2);
            toastView.setBackground(bg);
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.START);
            lp.setMargins(pad * 2, pad, pad * 2, pad * 2);
            root.addView(toastView, lp);
        }
        toastView.setText(who + ": " + text);
        toastView.bringToFront();
        toastView.animate().cancel();
        toastView.setAlpha(1f);
        ui.removeCallbacks(hideToast);
        ui.postDelayed(hideToast, 4000);
    }

    private void closeSite() {
        ui.removeCallbacks(noVideoCheck);
        if (siteView == null) return;
        if (siteFullscreen) { siteFullscreen = false; setFullscreen(false); }
        siteVisible = false;
        activeFrame = null; activeArea = 0;
        root.removeView(siteView);
        siteView.stopLoading();
        siteView.destroy();
        siteView = null;
    }

    /* ---------- встроенный браузер для поиска видео (browseView) ---------- */

    private void openBrowse(String url) {
        Uri u = Uri.parse(url == null ? "" : url);
        if (!"https".equals(u.getScheme()) && !"http".equals(u.getScheme())) return;
        if (browseView == null) createBrowseView();
        browseView.loadUrl(url);
    }

    private void createBrowseView() {
        browseView = new WebView(this);
        browseView.setBackgroundColor(Color.WHITE);
        WebSettings s = browseView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setSupportMultipleWindows(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(browseView, true);

        browseView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                String sc = req.getUrl().getScheme();
                return !("http".equals(sc) || "https".equals(sc));
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) { sendBrowse(true); }
            @Override public void onPageFinished(WebView view, String url) { sendBrowse(false); }
            @Override public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) { sendBrowse(false); }
        });
        browseView.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest r) { grantProtectedMedia(r); }
            @Override public void onReceivedTitle(WebView view, String title) { sendBrowse(false); }
            @Override public void onShowCustomView(View view, CustomViewCallback callback) { chrome.onShowCustomView(view, callback); }
            @Override public void onHideCustomView() { chrome.onHideCustomView(); }
        });
        root.addView(browseView, new FrameLayout.LayoutParams(1, 1));
        browseView.setVisibility(View.INVISIBLE);
    }

    private void sendBrowse(boolean loading) {
        if (browseView == null) return;
        try {
            JSONObject m = new JSONObject();
            m.put("type", "browse:event");
            m.put("ev", "nav");
            m.put("url", browseView.getUrl() == null ? "" : browseView.getUrl());
            m.put("title", browseView.getTitle() == null ? "" : browseView.getTitle());
            m.put("back", browseView.canGoBack());
            m.put("fwd", browseView.canGoForward());
            m.put("loading", loading);
            sendToLozha(m.toString());
        } catch (Exception ignored) {}
    }

    private void closeBrowse() {
        if (browseView == null) return;
        browseVisible = false;
        root.removeView(browseView);
        browseView.stopLoading();
        browseView.destroy();
        browseView = null;
    }

    private void grantProtectedMedia(PermissionRequest r) {
        for (String res : r.getResources()) {
            if (PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID.equals(res)) {
                r.grant(new String[]{ res });
                return;
            }
        }
        r.deny();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (customView != null) { chrome.onHideCustomView(); return; }
        if (siteFullscreen) { setSiteFullscreen(false); sendToLozha("{\"type\":\"site:event\",\"ev\":\"fs-exit\"}"); return; }
        if (browseView != null && browseVisible) {
            if (browseView.canGoBack()) browseView.goBack();
            else sendToLozha("{\"type\":\"browse:event\",\"ev\":\"close\"}");
            return;
        }
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        if (siteView != null) siteView.onResume();
        if (browseView != null) browseView.onResume();
    }

    @Override
    protected void onPause() {
        web.onPause();
        if (siteView != null) siteView.onPause();
        if (browseView != null) browseView.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (siteView != null) { siteView.destroy(); siteView = null; }
        if (browseView != null) { browseView.destroy(); browseView = null; }
        if (web != null) { web.removeAllViews(); web.destroy(); }
        super.onDestroy();
    }
}
