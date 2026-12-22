package in.offergadi.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.IBinder;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.util.Log;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageView;
import androidx.core.app.NotificationCompat;

public class FloatingBubbleService extends Service {

    public static final String ACTION_SHOW = "in.offergadi.app.FLOATING_BUBBLE_SHOW";
    private static final String CHANNEL_ID = "floating_bubble";
    private static final int NOTIFICATION_ID = 8201;
    private static final String TAG = "FloatingBubble";

    private WindowManager windowManager;
    private WindowManager.LayoutParams layoutParams;
    private View bubbleView;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && !ACTION_SHOW.equals(intent.getAction())) {
            stopSelf(startId);
            return START_NOT_STICKY;
        }
        if (!Settings.canDrawOverlays(this)) {
            stopSelf(startId);
            return START_NOT_STICKY;
        }

        startAsForegroundService();
        addBubbleView();
        return START_STICKY;
    }

    private void startAsForegroundService() {
        createNotificationChannel();
        Intent launch = new Intent(this, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        PendingIntent pendingLaunch = PendingIntent.getActivity(
            this,
            0,
            launch,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_ride)
            .setColor(0xFFFACC15)
            .setContentTitle("OfferGari is online")
            .setContentText("Floating ride shortcut is active")
            .setContentIntent(pendingLaunch)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOngoing(true)
            .build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null || manager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Floating ride shortcut",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Shown while the driver floating ride shortcut is active");
        manager.createNotificationChannel(channel);
    }

    private void addBubbleView() {
        if (bubbleView != null) return;
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        if (windowManager == null) {
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
            return;
        }

        int size = dp(60);
        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;
        layoutParams = new WindowManager.LayoutParams(
            size,
            size,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        );
        layoutParams.gravity = Gravity.TOP | Gravity.START;
        layoutParams.x = dp(12);
        layoutParams.y = dp(120);

        FrameLayout bubble = new FrameLayout(this);
        GradientDrawable border = new GradientDrawable();
        border.setShape(GradientDrawable.OVAL);
        border.setColor(Color.rgb(250, 204, 21));
        border.setStroke(dp(2), Color.rgb(250, 204, 21));
        bubble.setBackground(border);
        bubble.setPadding(dp(4), dp(4), dp(4), dp(4));
        bubble.setElevation(dp(6));
        bubble.setContentDescription("Open OfferGari");

        ImageView logo = new ImageView(this);
        logo.setImageResource(R.mipmap.ic_launcher);
        logo.setScaleType(ImageView.ScaleType.CENTER_CROP);
        GradientDrawable clip = new GradientDrawable();
        clip.setShape(GradientDrawable.OVAL);
        clip.setColor(Color.WHITE);
        logo.setBackground(clip);
        logo.setClipToOutline(true);
        bubble.addView(logo, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ));
        installTouchHandler(bubble);
        bubbleView = bubble;

        try {
            windowManager.addView(bubbleView, layoutParams);
        } catch (WindowManager.BadTokenException | SecurityException e) {
            Log.e(TAG, "Unable to add overlay bubble", e);
            bubbleView = null;
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
        }
    }

    private void installTouchHandler(View bubble) {
        final float[] down = new float[2];
        final int[] origin = new int[2];
        final boolean[] dragged = new boolean[1];
        final int touchSlop = ViewConfiguration.get(this).getScaledTouchSlop();

        bubble.setOnClickListener(v -> openMainActivity());
        bubble.setOnTouchListener((view, event) -> {
            switch (event.getAction()) {
                case MotionEvent.ACTION_DOWN:
                    down[0] = event.getRawX();
                    down[1] = event.getRawY();
                    origin[0] = layoutParams.x;
                    origin[1] = layoutParams.y;
                    dragged[0] = false;
                    return true;
                case MotionEvent.ACTION_MOVE:
                    int dx = Math.round(event.getRawX() - down[0]);
                    int dy = Math.round(event.getRawY() - down[1]);
                    if (Math.abs(dx) > touchSlop || Math.abs(dy) > touchSlop) dragged[0] = true;
                    if (dragged[0]) {
                        DisplayMetrics metrics = new DisplayMetrics();
                        windowManager.getDefaultDisplay().getRealMetrics(metrics);
                        layoutParams.x = Math.max(0, Math.min(origin[0] + dx, metrics.widthPixels - bubble.getWidth()));
                        layoutParams.y = Math.max(0, Math.min(origin[1] + dy, metrics.heightPixels - bubble.getHeight()));
                        windowManager.updateViewLayout(bubble, layoutParams);
                    }
                    return true;
                case MotionEvent.ACTION_UP:
                    if (!dragged[0]) bubble.performClick();
                    return true;
                case MotionEvent.ACTION_CANCEL:
                    return true;
                default:
                    return false;
            }
        });
    }

    private void openMainActivity() {
        Intent intent = new Intent(this, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        startActivity(intent);
    }

    private int dp(float value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void removeBubbleView() {
        if (bubbleView == null || windowManager == null) return;
        try {
            windowManager.removeViewImmediate(bubbleView);
        } catch (IllegalArgumentException e) {
            Log.w(TAG, "Overlay bubble was already detached", e);
        } finally {
            bubbleView = null;
            layoutParams = null;
            windowManager = null;
        }
    }

    @Override
    public void onDestroy() {
        removeBubbleView();
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
