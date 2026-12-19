package in.offergadi.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.service.notification.StatusBarNotification;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

/**
 * Receives every FCM message (replaces the Capacitor plugin's service, which it extends, so
 * tokens and the JS listeners keep working). A "RIDE_ALERT" data message becomes a ringing,
 * high-priority notification with every detail in big text, fully visible on the lock screen.
 * It keeps ringing until the driver opens it, taps Ignore, or the request expires.
 * (No lock-screen takeover activity: Play Protect blocks apps that do that.)
 */
public class RideAlertMessagingService extends MessagingService {

    public static final String CHANNEL_ID = "ride_request_fullscreen";
    public static final String UPDATE_CHANNEL_ID = "app_updates_channel";
    public static final String TAG = "ride_alert";

    @Override
    public void onMessageReceived(@NonNull RemoteMessage msg) {
        super.onMessageReceived(msg); // forwards to the JS app when it is running
        Map<String, String> d = msg.getData();
        if (!"RIDE_ALERT".equals(d.get("type"))) return;
        // App open on screen: the in-app alert (socket) already rings and shows the request.
        if (MainActivity.inForeground) return;
        showRideAlert(this, d);
    }

    static String lang(Context ctx) {
        String l = ctx.getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE).getString("og_lang", "en");
        return "bn".equals(l) ? "bn" : "en";
    }

    /** Pick the field in the driver's language, e.g. title_bn, falling back to English. */
    static String f(Map<String, String> d, String key, String lang) {
        String v = d.get(key + "_" + lang);
        if (v == null || v.isEmpty()) v = d.get(key + "_en");
        return v == null ? "" : v;
    }

    static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return;
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "Ride requests", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("New ride and parcel requests: loud ringing, all details, shown on the lock screen");
            Uri sound = Uri.parse("android.resource://" + ctx.getPackageName() + "/" + R.raw.ride_alert);
            AudioAttributes aa = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
            ch.setSound(sound, aa);
            ch.enableVibration(true);
            ch.setVibrationPattern(new long[] { 0, 800, 400, 800, 400, 800 });
            ch.enableLights(true);
            ch.setLightColor(Color.YELLOW);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(ch);
        }
        ensureUpdateChannel(ctx);
    }

    static void ensureUpdateChannel(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(UPDATE_CHANNEL_ID) != null) return;
        NotificationChannel ch = new NotificationChannel(UPDATE_CHANNEL_ID, "App updates", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("OfferGari app update notices");
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ch);
    }

    static void showRideAlert(Context ctx, Map<String, String> d) {
        ensureChannel(ctx);
        String lang = lang(ctx);
        String rideId = d.get("rideId") == null ? "" : d.get("rideId");
        int id = rideId.hashCode();
        long expiresAt = parseLong(d.get("expiresAt"), System.currentTimeMillis() + 25000);
        long timeout = Math.max(5000, expiresAt - System.currentTimeMillis());
        boolean bn = "bn".equals(lang);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        // Tap / "View & accept": open OfferGari; it fetches the open request and shows Accept / bid.
        Intent open = new Intent(ctx, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        PendingIntent openPi = PendingIntent.getActivity(ctx, id, open, flags);
        Intent ignore = new Intent(ctx, RideAlertDismissReceiver.class).putExtra("notifId", id);
        PendingIntent ignorePi = PendingIntent.getBroadcast(ctx, id, ignore, flags);

        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_ride)
            .setColor(0xFFFACC15)
            .setContentTitle(f(d, "title", lang))
            .setContentText(f(d, "body", lang))
            .setStyle(new NotificationCompat.BigTextStyle().bigText(f(d, "big", lang)).setBigContentTitle(f(d, "title", lang)))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setSound(Uri.parse("android.resource://" + ctx.getPackageName() + "/" + R.raw.ride_alert))
            .setVibrate(new long[] { 0, 800, 400, 800, 400, 800 })
            .setContentIntent(openPi)
            .setAutoCancel(true)
            .setOngoing(true)
            .setTimeoutAfter(timeout)
            .addAction(0, bn ? "✅ দেখুন ও নিন" : "✅ View & accept", openPi)
            .addAction(0, bn ? "✖ বাদ দিন" : "✖ Ignore", ignorePi);
        Notification n = b.build();
        n.flags |= Notification.FLAG_INSISTENT; // keep ringing until handled / expired

        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        nm.notify(TAG, id, n);
    }

    /** Remove every ride-request notification (driver opened the app or handled one). */
    static void cancelAll(Context ctx) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        for (StatusBarNotification s : nm.getActiveNotifications()) {
            if (TAG.equals(s.getTag())) nm.cancel(TAG, s.getId());
        }
    }

    static long parseLong(String s, long def) {
        try {
            return Long.parseLong(s);
        } catch (Exception e) {
            return def;
        }
    }
}
