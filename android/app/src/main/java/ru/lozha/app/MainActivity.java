package ru.lozha.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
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

import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONObject;

import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

/**
 * Kinnect для Android — день 5.
 * Основной WebView показывает сайт Kinnect, а поверх него может открываться второй WebView —
 * встроенный браузер для поиска страниц с видео, плюс выбор локальных файлов и полный экран плеера.
 * Подключение режима «сайт целиком» с синхронизацией добавится на дне 8.
 */
public class MainActivity extends Activity {
    private static final int FILE_REQUEST = 1001;
    private static final int MATCH = ViewGroup.LayoutParams.MATCH_PARENT;

    private FrameLayout root;
    private WebView web;
    private String appUrl;
    private String homeHost;

    // встроенный браузер для поиска видео (открывается поверх контейнера на странице)
    private WebView browseView;
    private boolean browseVisible = false;
    private JavaScriptReplyProxy lozhaReply;

    // выбор файлов (<input type="file">) и полноэкранный режим плеера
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
        s.setMediaPlaybackRequiresUserGesture(false); // нужно для совместного запуска видео
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        // по этой метке сайт узнаёт, что открыт внутри Android-приложения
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
                closeBrowse();
            }
        });
        chrome = new Chrome();
        web.setWebChromeClient(chrome);
        setupNativeBridge();

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(appUrl);
    }

    /** Проверка возможностей приложения со стороны сайта (window.LozhaAndroid.canBrowse()) */
    private class Bridge {
        @JavascriptInterface
        public boolean canBrowse() {
            return true;
        }
    }

    /** Выбор видеофайлов и полноэкранный режим встроенных плееров (YouTube, Rutube, VK, <video>) */
    private class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            try {
                startActivityForResult(params.createIntent(), FILE_REQUEST);
            } catch (ActivityNotFoundException e) {
                fileCallback = null;
                return false;
            }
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
            setFullscreen(false);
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
            } else {
                c.show(WindowInsets.Type.systemBars());
            }
        } else {
            View d = getWindow().getDecorView();
            d.setSystemUiVisibility(on
                ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                : View.SYSTEM_UI_FLAG_VISIBLE);
        }
    }

    /* ---------- канал связи «сайт Kinnect ↔ Android» и встроенный браузер ---------- */

    private static Set<String> setOf(String v) {
        return new HashSet<>(Collections.singletonList(v));
    }

    /** Безопасный мост lozhaNative: работает только для origin самого сайта Kinnect */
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
                case "browse:open":
                    openBrowse(m.optString("url"));
                    break;
                case "browse:rect":
                    if (browseView != null) {
                        browseVisible = place(browseView, m.optDouble("x"), m.optDouble("y"),
                            m.optDouble("w"), m.optDouble("h"), m.optBoolean("visible"));
                    }
                    break;
                case "browse:go":
                    if (browseView == null) break;
                    int n = m.optInt("n");
                    if (n < 0 && browseView.canGoBack()) browseView.goBack();
                    else if (n > 0 && browseView.canGoForward()) browseView.goForward();
                    else if (n == 0) browseView.reload();
                    break;
                case "browse:close":
                    closeBrowse();
                    break;
                default:
                    break;
            }
        } catch (Exception ignored) {}
    }

    /** Ставит встроенный браузер ровно на место выделенного блока на странице (в CSS-пикселях) */
    private boolean place(View v, double x, double y, double w, double h, boolean visible) {
        boolean shown = visible && w > 0 && h > 0;
        float d = getResources().getDisplayMetrics().density;
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) v.getLayoutParams();
        int nw = Math.max(1, Math.round((float) w * d));
        int nh = Math.max(1, Math.round((float) h * d));
        if (lp.width != nw || lp.height != nh) {
            lp.width = nw;
            lp.height = nh;
            v.setLayoutParams(lp);
        }
        v.setTranslationX((float) x * d);
        v.setTranslationY((float) y * d);
        v.setVisibility(shown ? View.VISIBLE : View.INVISIBLE);
        return shown;
    }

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
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String sc = request.getUrl().getScheme();
                // внешние схемы вроде intent:// или tel:// не открываем из встроенного браузера
                return !("http".equals(sc) || "https".equals(sc));
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) { sendBrowse(true); }
            @Override public void onPageFinished(WebView view, String url) { sendBrowse(false); }
            @Override public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) { sendBrowse(false); }
        });
        browseView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest r) {
                // разрешаем только защищённое медиа (DRM), камеру и микрофон сайтам не даём
                for (String res : r.getResources()) {
                    if (PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID.equals(res)) {
                        r.grant(new String[]{ res });
                        return;
                    }
                }
                r.deny();
            }
            @Override public void onReceivedTitle(WebView view, String title) { sendBrowse(false); }
            @Override public void onShowCustomView(View view, CustomViewCallback callback) { chrome.onShowCustomView(view, callback); }
            @Override public void onHideCustomView() { chrome.onHideCustomView(); }
        });
        root.addView(browseView, new FrameLayout.LayoutParams(1, 1));
        browseView.setVisibility(View.INVISIBLE);
    }

    /** Передать на страницу Kinnect текущий адрес, заголовок и доступность кнопок «Назад / Вперёд» */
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

    /** Кнопка «Назад»: сначала выходим из полного экрана, затем листаем встроенный браузер, потом сайт */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (customView != null) { chrome.onHideCustomView(); return; }
        if (browseView != null && browseVisible) {
            if (browseView.canGoBack()) browseView.goBack();
            else sendToLozha("{\"type\":\"browse:event\",\"ev\":\"close\"}");
            return;
        }
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        if (browseView != null) browseView.onResume();
    }

    @Override
    protected void onPause() {
        web.onPause();
        if (browseView != null) browseView.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (browseView != null) { browseView.destroy(); browseView = null; }
        if (web != null) { web.removeAllViews(); web.destroy(); }
        super.onDestroy();
    }
}
