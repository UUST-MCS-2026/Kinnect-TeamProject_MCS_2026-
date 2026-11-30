package ru.lozha.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Kinnect для Android — заготовка.
 * Приложение показывает сайт Kinnect во встроенном браузере (WebView):
 * интерфейс пишется один раз, а обновления сайта сразу появляются в приложении.
 * Встроенный браузер для сайтов с видео и полноэкранный режим добавятся позже (дни 5 и 8).
 */
public class MainActivity extends Activity {

    private WebView web;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);          // сайт Kinnect написан на JavaScript
        s.setDomStorageEnabled(true);          // localStorage и вход в Firebase
        s.setMediaPlaybackRequiresUserGesture(false);
        // по этой метке сайт узнаёт, что открыт внутри Android-приложения
        s.setUserAgentString(s.getUserAgentString() + " LozhaAndroid");
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);

        final String home = Uri.parse(getString(R.string.app_url)).getHost();
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                // страницы Kinnect и вход Firebase открываем внутри приложения, остальные ссылки — в браузере телефона
                String host = u.getHost() == null ? "" : u.getHost();
                if (host.equals(home) || host.endsWith(".firebaseapp.com")) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) {}
                return true;
            }
        });

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(getString(R.string.app_url));
    }

    /** Кнопка «Назад»: сначала по истории страницы, потом выход из приложения */
    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
