package in.offergadi.app;

import android.app.Activity;
import android.app.KeyguardManager;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.CountDownTimer;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.HashMap;
import java.util.Map;

/**
 * Full-screen ride request shown over the lock screen (like an incoming call):
 * big fare, pickup, drop and every detail, a countdown, and "View & accept" / "Ignore".
 * The ringing comes from the notification (FLAG_INSISTENT) and stops when one is pressed.
 */
public class RideAlertActivity extends Activity {

    static final String ACTION_OPEN_APP = "in.offergadi.app.RIDE_OPEN";
    static final String ACTION_IGNORE = "in.offergadi.app.RIDE_IGNORE";

    private CountDownTimer timer;
    private int notifId;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        showOverLockScreen();
        handle(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handle(intent);
    }

    private void handle(Intent intent) {
        notifId = intent.getIntExtra("notifId", 0);
        String action = intent.getAction();
        if (ACTION_OPEN_APP.equals(action)) {
            openApp();
            return;
        }
        if (ACTION_IGNORE.equals(action)) {
            ignore();
            return;
        }
        render(intent);
    }

    @SuppressWarnings("deprecation")
    private void showOverLockScreen() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED |
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON |
                WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD
            );
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(Color.parseColor("#111827"));
        getWindow().setNavigationBarColor(Color.parseColor("#111827"));
    }

    private Map<String, String> data(Intent i) {
        Map<String, String> d = new HashMap<>();
        Bundle b = i.getExtras();
        if (b != null) for (String k : b.keySet()) {
            Object v = b.get(k);
            if (v instanceof String) d.put(k, (String) v);
        }
        return d;
    }

    private int dp(float v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    private TextView text(String s, float sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private GradientDrawable box(int fill, int stroke, float radius) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(fill);
        g.setCornerRadius(dp(radius));
        if (stroke != 0) g.setStroke(dp(2), stroke);
        return g;
    }

    private void render(Intent intent) {
        Map<String, String> d = data(intent);
        String lang = RideAlertMessagingService.lang(this);
        boolean bn = "bn".equals(lang);
        int yellow = Color.parseColor("#FACC15");
        int white = Color.WHITE;
        int muted = Color.parseColor("#9CA3AF");

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#111827"));
        root.setPadding(dp(20), dp(28), dp(20), dp(20));

        // Header: kind + countdown
        LinearLayout head = new LinearLayout(this);
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView kind = text(RideAlertMessagingService.f(d, "kind", lang), 22, yellow, true);
        head.addView(kind, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        TextView count = text("", 20, white, true);
        count.setPadding(dp(14), dp(6), dp(14), dp(6));
        count.setBackground(box(Color.parseColor("#DC2626"), 0, 20));
        head.addView(count);
        root.addView(head);

        // Fare (huge)
        TextView fare = text("₹" + (d.get("fare") == null ? "" : d.get("fare")), 64, yellow, true);
        fare.setGravity(Gravity.CENTER);
        fare.setPadding(0, dp(10), 0, dp(4));
        root.addView(fare);
        TextView veh = text(RideAlertMessagingService.f(d, "vehicle", lang) + "  •  " + RideAlertMessagingService.f(d, "pay", lang), 20, white, true);
        veh.setGravity(Gravity.CENTER);
        root.addView(veh);

        // Scrollable details
        ScrollView sv = new ScrollView(this);
        LinearLayout body = new LinearLayout(this);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(0, dp(16), 0, dp(8));

        body.addView(stop(bn ? "🟢 পিকআপ" : "🟢 PICKUP", RideAlertMessagingService.f(d, "pickup", lang),
            RideAlertMessagingService.f(d, "pickupZone", lang), Color.parseColor("#22C55E")));
        body.addView(stop(bn ? "🔴 ড্রপ" : "🔴 DROP", RideAlertMessagingService.f(d, "drop", lang),
            RideAlertMessagingService.f(d, "dropZone", lang), Color.parseColor("#EF4444")));

        String extra = RideAlertMessagingService.f(d, "extra", lang);
        if (!extra.isEmpty()) {
            TextView ex = text(extra, 19, white, false);
            ex.setLineSpacing(dp(6), 1f);
            ex.setPadding(dp(16), dp(14), dp(16), dp(14));
            ex.setBackground(box(Color.parseColor("#1F2937"), 0, 16));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
            lp.topMargin = dp(12);
            body.addView(ex, lp);
        }
        sv.addView(body);
        root.addView(sv, new LinearLayout.LayoutParams(-1, 0, 1));

        // Buttons
        Button accept = new Button(this);
        accept.setText(bn ? "✅  দেখুন ও রাইড নিন" : "✅  View & accept");
        accept.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        accept.setTypeface(Typeface.DEFAULT_BOLD);
        accept.setAllCaps(false);
        accept.setTextColor(Color.parseColor("#111827"));
        accept.setBackground(box(yellow, 0, 18));
        accept.setOnClickListener(v -> openApp());
        LinearLayout.LayoutParams ap = new LinearLayout.LayoutParams(-1, dp(68));
        ap.topMargin = dp(10);
        root.addView(accept, ap);

        Button ignore = new Button(this);
        ignore.setText(bn ? "✖  বাদ দিন" : "✖  Ignore");
        ignore.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        ignore.setAllCaps(false);
        ignore.setTextColor(muted);
        ignore.setBackground(box(Color.TRANSPARENT, Color.parseColor("#374151"), 18));
        ignore.setOnClickListener(v -> ignore());
        LinearLayout.LayoutParams ip = new LinearLayout.LayoutParams(-1, dp(54));
        ip.topMargin = dp(10);
        root.addView(ignore, ip);

        setContentView(root);

        // Countdown until the request expires
        if (timer != null) timer.cancel();
        long left = RideAlertMessagingService.parseLong(d.get("expiresAt"), System.currentTimeMillis() + 25000) - System.currentTimeMillis();
        if (left <= 0) {
            ignore();
            return;
        }
        timer = new CountDownTimer(left, 250) {
            public void onTick(long ms) {
                count.setText((ms / 1000 + 1) + (bn ? " সে" : "s"));
            }

            public void onFinish() {
                ignore();
            }
        }.start();
    }

    private View stop(String label, String name, String zone, int color) {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setPadding(dp(16), dp(12), dp(16), dp(12));
        c.setBackground(box(Color.parseColor("#1F2937"), color, 16));
        c.addView(text(label, 14, color, true));
        c.addView(text(name, 26, Color.WHITE, true));
        if (zone != null && !zone.isEmpty()) c.addView(text(zone, 16, Color.parseColor("#9CA3AF"), false));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.topMargin = dp(10);
        c.setLayoutParams(lp);
        return c;
    }

    private void stopRinging() {
        if (timer != null) timer.cancel();
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(RideAlertMessagingService.TAG, notifId);
    }

    /** Unlock (asks for PIN / fingerprint if the phone has one) and open OfferGari on the request. */
    private void openApp() {
        stopRinging();
        RideAlertMessagingService.cancelAll(this);
        Intent main = new Intent(this, MainActivity.class);
        main.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && km != null && km.isKeyguardLocked()) {
            km.requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() {
                @Override
                public void onDismissSucceeded() {
                    startActivity(main);
                    finish();
                }

                @Override
                public void onDismissCancelled() {
                    startActivity(main);
                    finish();
                }

                @Override
                public void onDismissError() {
                    startActivity(main);
                    finish();
                }
            });
        } else {
            startActivity(main);
            finish();
        }
    }

    private void ignore() {
        stopRinging();
        finish();
    }

    @Override
    protected void onDestroy() {
        if (timer != null) timer.cancel();
        super.onDestroy();
    }
}
