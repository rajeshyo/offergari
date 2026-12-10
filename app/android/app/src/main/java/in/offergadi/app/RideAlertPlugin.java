package in.offergadi.app;

import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Checks / opens the phone settings a driver needs for full-screen ride requests on the lock screen. */
@CapacitorPlugin(name = "RideAlert")
public class RideAlertPlugin extends Plugin {

    @PluginMethod
    public void status(PluginCall call) {
        Context ctx = getContext();
        RideAlertMessagingService.ensureChannel(ctx);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        boolean fullScreen = Build.VERSION.SDK_INT < 34 || nm.canUseFullScreenIntent();
        boolean notifications = nm.areNotificationsEnabled();
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        boolean battery = pm == null || pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
        JSObject r = new JSObject();
        r.put("fullScreen", fullScreen);
        r.put("notifications", notifications);
        r.put("batteryUnrestricted", battery);
        r.put("manufacturer", Build.MANUFACTURER);
        call.resolve(r);
    }

    /** Android 14+: "Allow full screen notifications" page for OfferGari. */
    @PluginMethod
    public void openFullScreenSettings(PluginCall call) {
        Intent i;
        if (Build.VERSION.SDK_INT >= 34) {
            i = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + getContext().getPackageName()));
        } else {
            i = appDetails();
        }
        start(i, call);
    }

    /** Ask Android to stop killing OfferGari in the background (so requests arrive when closed). */
    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        // Settings list (no special permission needed): driver picks OfferGari -> "Don't optimise".
        Intent i = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
        start(i, call);
    }

    /** App info page: Xiaomi / Vivo / Oppo "Show on lock screen", "Autostart", notifications. */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        start(appDetails(), call);
    }

    private Intent appDetails() {
        return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
    }

    private void start(Intent i, PluginCall call) {
        try {
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception e) {
            try {
                getContext().startActivity(appDetails().addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } catch (Exception ignored) {}
        }
        call.resolve();
    }
}
