package com.dongchen.advisor.mobile;

import android.Manifest;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.*;

import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import java.io.*;
import java.net.URI;
import java.net.URL;
import java.net.URLConnection;
import java.util.Arrays;
import java.util.HashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends AppCompatActivity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String BASE = "https://" + HOST;
    private static final String VERSION = "0.5.2";
    private static final int MIC = 11;
    private static final ExecutorService WORKER = Executors.newSingleThreadExecutor();
    private WebView web;
    private OtaStore store;
    private SharedPreferences prefs;
    private PermissionRequest pending;
    private boolean clearHistory;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        store = new OtaStore(getFilesDir());
        prefs = getSharedPreferences("updates", MODE_PRIVATE);
        // Recover if the process stopped between the atomic swap and preference write.
        if (hasOtaBundle()) {
            try (BufferedReader reader = new BufferedReader(new FileReader(new File(store.live, ".bundle_version")))) {
                prefs.edit().putString("bundle_version", reader.readLine()).apply();
            } catch (IOException ignored) { /* Legacy bundle without metadata. */ }
        } else prefs.edit().remove("bundle_version").apply();

        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.obsidian));
        web.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        ViewCompat.setOnApplyWindowInsetsListener(web, (view, insets) -> {
            var bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.ime()
                    | WindowInsetsCompat.Type.displayCutout());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return insets;
        });
        setContentView(web);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/www/", path -> asset(path, false))
                .addPathHandler("/ota/", path -> asset(path, true)).build();
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!HOST.equals(uri.getHost())) return null;
                WebResourceResponse response = loader.shouldInterceptRequest(uri);
                return response != null ? response : new WebResourceResponse("text/plain", null, null);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (local(request.getUrl())) return false;
                if (request.isForMainFrame() && request.hasGesture()) openExternal(request.getUrl().toString());
                return true;
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (clearHistory) {
                    view.clearHistory();
                    clearHistory = false;
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest request) {
                if (!local(request.getOrigin()) || pending != null || !Arrays.asList(request.getResources())
                        .contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
                    request.deny();
                } else if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    grantAudio(request);
                } else {
                    pending = request;
                    requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MIC);
                }
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                if (pending == request) pending = null;
            }
        });
        web.addJavascriptInterface(new Bridge(), "__DONGCHEN_ANDROID__");
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() {
                if (web.canGoBack()) web.goBack();
                else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                }
            }
        });
        load(hasOtaBundle(), false);
    }

    private static boolean local(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getAuthority());
    }

    private WebResourceResponse asset(String path, boolean ota) {
        if (path.startsWith("/") || path.contains("\\") || Arrays.asList(path.split("/")).contains("..")) return null;
        try {
            InputStream stream = ota ? new FileInputStream(new File(store.live, path)) : getAssets().open("www/" + path);
            String mime = switch (path.substring(path.lastIndexOf('.') + 1)) {
                case "js", "mjs" -> "application/javascript";
                case "css" -> "text/css";
                case "png" -> "image/png";
                case "mp3" -> "audio/mpeg";
                case "webmanifest" -> "application/manifest+json";
                case "html" -> "text/html";
                case "svg" -> "image/svg+xml";
                default -> URLConnection.guessContentTypeFromName(path);
            };
            HashMap<String, String> headers = new HashMap<>();
            headers.put("Content-Security-Policy", "frame-src 'none'; object-src 'none'; script-src 'self'");
            headers.put("Cache-Control", "no-store");
            return new WebResourceResponse(mime, null, 200, "OK", headers, stream);
        } catch (IOException e) { return null; }
    }

    private static void grantAudio(PermissionRequest request) {
        request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == MIC && pending != null) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) grantAudio(pending);
            else pending.deny();
            pending = null;
        }
    }

    private boolean hasOtaBundle() { return new File(store.live, "index.html").isFile(); }

    private void load(boolean ota, boolean refresh) {
        if (web == null) return;
        if (refresh) {
            web.clearCache(true);
            clearHistory = true;
        }
        web.loadUrl(BASE + (ota ? "/ota/" : "/www/") + "index.html?view=mobile"
                + (ota && refresh ? "&v=" + System.currentTimeMillis() : ""));
    }

    private static URL validate(String text) throws Exception {
        URI uri = new URI(text);
        if (uri.getHost() == null || uri.getUserInfo() != null || !("https".equalsIgnoreCase(uri.getScheme())
                || "http".equalsIgnoreCase(uri.getScheme()))) throw new IOException("地址无效");
        return uri.toURL();
    }

    private void openExternal(String text) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(validate(text).toExternalForm())));
        } catch (Exception ignored) { /* Invalid URL or no browser installed. */ }
    }

    private void emit(String stage, int percent, String message) {
        HashMap<String, Object> fields = new HashMap<>();
        fields.put("stage", stage);
        fields.put("percent", percent);
        fields.put("message", message);
        JSONObject detail = new JSONObject(fields);
        runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript("window.dispatchEvent(new CustomEvent('dongchen-android-ota',"
                    + "{detail:" + detail + "}))", null);
        });
    }

    public final class Bridge {
        @JavascriptInterface public String getInfo() {
            HashMap<String, Object> info = new HashMap<>();
            info.put("platform", "android");
            info.put("appVersion", VERSION);
            info.put("bundleVersion", prefs.getString("bundle_version", VERSION));
            info.put("usingOta", hasOtaBundle());
            return new JSONObject(info).toString();
        }

        @JavascriptInterface public void applyOtaBundle(String zipUrl, String version, String bearerToken) {
            WORKER.execute(() -> {
                try {
                    if (version == null || !version.matches("v?[0-9]+\\.[0-9]+\\.[0-9]+(?:-[A-Za-z0-9.-]+)?")) {
                        throw new IOException("更新版本无效");
                    }
                    store.install(validate(zipUrl), version, bearerToken, (stage, pct) -> emit(stage, pct, ""));
                    prefs.edit().putString("bundle_version", version).commit();
                    emit("restarting", 100, "");
                    runOnUiThread(() -> load(true, true));
                } catch (Exception e) {
                    emit("error", 0, e.getMessage());
                }
            });
        }

        @JavascriptInterface public void resetOtaBundle() {
            WORKER.execute(() -> {
                try {
                    store.reset();
                    prefs.edit().remove("bundle_version").commit();
                    runOnUiThread(() -> load(false, true));
                } catch (IOException e) { emit("error", 0, e.getMessage()); }
            });
        }

        @JavascriptInterface public void openExternalUrl(String url) {
            runOnUiThread(() -> openExternal(url));
        }
    }

    @Override protected void onDestroy() {
        if (pending != null) pending.deny();
        web.removeJavascriptInterface("__DONGCHEN_ANDROID__");
        web.destroy();
        web = null;
        super.onDestroy();
    }
}
