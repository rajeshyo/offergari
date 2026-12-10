package in.offergadi.app;

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** "Ignore" button on a ride-request notification: stops the ringing. */
public class RideAlertDismissReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(RideAlertMessagingService.TAG, intent.getIntExtra("notifId", 0));
    }
}
