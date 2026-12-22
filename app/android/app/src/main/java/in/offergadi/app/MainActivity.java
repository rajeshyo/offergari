package in.offergadi.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /** True while OfferGari is on screen: ride requests then ring inside the app instead of full screen. */
    public static volatile boolean inForeground = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Local plugins must be registered before the bridge starts.
        RideAlertMessagingService.ensureChannel(this);
        registerPlugin(UpiPayPlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        registerPlugin(RideAlertPlugin.class);
        registerPlugin(FloatingBubblePlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onResume() {
        super.onResume();
        inForeground = true;
        RideAlertMessagingService.cancelAll(this); // the app now shows the requests itself
    }

    @Override
    public void onPause() {
        inForeground = false;
        super.onPause();
    }
}
