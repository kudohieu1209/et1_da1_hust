package vn.hust.advisor;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.net.Uri;
import android.webkit.CookieManager;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

@CapacitorPlugin(name = "CttPortal")
public class CttPortalPlugin extends Plugin {
    private static final String DEFAULT_SERVER_ORIGIN = "https://hust-course-advisor.onrender.com";
    private static final String CTT_LOGOUT_URL = "https://ctt-sis.hust.edu.vn/Account/Logout.aspx";
    private final ExecutorService mExecutor = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void openLogin(PluginCall call) {
        Intent intent = new Intent(getContext(), CttLoginActivity.class);
        startActivityForResult(call, intent, "handleLoginResult");
    }

    @ActivityCallback
    private void handleLoginResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        int resultCode = result.getResultCode();
        Intent data = result.getData();
        if (resultCode == Activity.RESULT_OK && data != null) {
            String cookie = data.getStringExtra(CttLoginActivity.EXTRA_CTT_COOKIE);
            String userAgent = data.getStringExtra(CttLoginActivity.EXTRA_USER_AGENT);
            if (cookie == null || cookie.trim().isEmpty()) {
                call.reject("Không đọc được phiên đăng nhập CTT.");
                return;
            }
            String programCode = call.getString("programCode", "ET1");
            String serverOrigin = resolveServerOrigin();
            if (serverOrigin == null) {
                logoutCttQuietly(cookie);
                call.reject("Nguồn máy chủ không hợp lệ để đồng bộ CTT.");
                return;
            }
            // Keep raw HttpOnly CTT cookies in native code only; WebView JS receives
            // only the sanitized Advisor account view after server-side verification.
            mExecutor.execute(() -> completeNativeSchoolLogin(call, serverOrigin, programCode, cookie, userAgent));
            return;
        }
        if (resultCode == Activity.RESULT_CANCELED) {
            call.reject("Đã hủy đăng nhập CTT.", "CANCELLED");
            return;
        }
        String err = data != null ? data.getStringExtra(CttLoginActivity.EXTRA_ERROR) : null;
        call.reject(err != null && !err.isEmpty() ? err : "Không hoàn tất được đăng nhập CTT.");
    }

    private String resolveServerOrigin() {
        String raw = getBridge() != null ? getBridge().getServerUrl() : null;
        if (raw == null || raw.trim().isEmpty()) {
            return DEFAULT_SERVER_ORIGIN;
        }
        Uri uri = Uri.parse(raw.trim());
        String scheme = uri.getScheme();
        String host = uri.getHost();
        if (scheme == null || host == null) {
            return null;
        }
        boolean isDebug = (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        String lowerHost = host.toLowerCase(Locale.ROOT);
        boolean isLoopback = "localhost".equals(lowerHost) || "127.0.0.1".equals(lowerHost);
        if ("https".equalsIgnoreCase(scheme)) {
            int port = uri.getPort();
            return port > 0 && port != 443 ? "https://" + host + ":" + port : "https://" + host;
        }
        if (isDebug && "http".equalsIgnoreCase(scheme) && isLoopback) {
            int port = uri.getPort();
            return port > 0 && port != 80 ? "http://" + host + ":" + port : "http://" + host;
        }
        return null;
    }

    private void completeNativeSchoolLogin(
        PluginCall call,
        String serverOrigin,
        String programCode,
        String cttCookie,
        String userAgent
    ) {
        HttpURLConnection conn = null;
        boolean succeeded = false;
        try {
            URL endpoint = new URL(serverOrigin + "/api/auth/ctt/mobile-complete");
            conn = (HttpURLConnection) endpoint.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(90000);
            conn.setDoOutput(true);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("Origin", serverOrigin);

            String existingSession = CookieManager.getInstance().getCookie(serverOrigin);
            if (existingSession != null && !existingSession.trim().isEmpty()) {
                conn.setRequestProperty("Cookie", existingSession);
            }

            JSONObject body = new JSONObject();
            body.put("program_code", programCode != null && !programCode.trim().isEmpty() ? programCode.trim() : "ET1");
            body.put("ctt_cookie", cttCookie);
            if (userAgent != null && !userAgent.isEmpty()) {
                body.put("user_agent", userAgent);
            }
            byte[] payloadBytes = body.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(payloadBytes);
            }

            int status = conn.getResponseCode();
            InputStream stream = status >= 200 && status < 300 ? conn.getInputStream() : conn.getErrorStream();
            String responseText = readAll(stream);

            if (status >= 200 && status < 300) {
                CookieManager cookieManager = CookieManager.getInstance();
                for (Map.Entry<String, List<String>> entry : conn.getHeaderFields().entrySet()) {
                    if (entry.getKey() != null && "set-cookie".equalsIgnoreCase(entry.getKey()) && entry.getValue() != null) {
                        for (String setCookie : entry.getValue()) {
                            cookieManager.setCookie(serverOrigin, setCookie);
                        }
                    }
                }
                cookieManager.flush();
                succeeded = true;
                JSObject account = new JSObject(responseText);
                JSObject result = new JSObject();
                result.put("account", account);
                call.resolve(result);
                return;
            }

            String errorDetail = extractErrorDetail(responseText, "Không kết nối được CTT. Vui lòng thử lại.");
            if (status == 429) {
                String retryAfter = conn.getHeaderField("Retry-After");
                JSObject errData = new JSObject();
                if (retryAfter != null) {
                    errData.put("retryAfter", retryAfter);
                }
                call.reject(errorDetail, "RATE_LIMITED", errData);
            } else {
                call.reject(errorDetail, "HTTP_" + status);
            }
        } catch (Exception e) {
            call.reject("Không thể kết nối tới máy chủ để xác minh CTT. Vui lòng thử lại.");
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
            if (!succeeded) {
                logoutCttQuietly(cttCookie);
            }
        }
    }

    private static void logoutCttQuietly(String cttCookie) {
        HttpURLConnection logoutConn = null;
        try {
            logoutConn = (HttpURLConnection) new URL(CTT_LOGOUT_URL).openConnection();
            logoutConn.setRequestMethod("GET");
            logoutConn.setConnectTimeout(4000);
            logoutConn.setReadTimeout(4000);
            logoutConn.setInstanceFollowRedirects(false);
            logoutConn.setRequestProperty("Cookie", cttCookie);
            logoutConn.getResponseCode();
        } catch (Exception ignored) {
        } finally {
            if (logoutConn != null) {
                logoutConn.disconnect();
            }
        }
    }

    private static String readAll(InputStream stream) throws Exception {
        if (stream == null) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line);
            }
        }
        return sb.toString();
    }

    private static String extractErrorDetail(String body, String fallback) {
        try {
            JSONObject obj = new JSONObject(body);
            String detail = obj.optString("detail", "");
            if (!detail.isEmpty()) {
                return detail;
            }
        } catch (Exception ignored) {
        }
        return fallback;
    }

    @Override
    protected void handleOnDestroy() {
        mExecutor.shutdownNow();
        super.handleOnDestroy();
    }
}
