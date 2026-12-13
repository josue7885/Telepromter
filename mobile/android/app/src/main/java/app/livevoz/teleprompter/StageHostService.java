package app.livevoz.teleprompter;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import androidx.core.app.NotificationCompat;

import java.net.Inet4Address;
import java.net.NetworkInterface;
import java.util.Enumeration;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

public final class StageHostService extends Service {
    static final String ACTION_START = "app.livevoz.teleprompter.START_HOST";
    static final String ACTION_STOP = "app.livevoz.teleprompter.STOP_HOST";
    static final String EXTRA_ROOM = "room";
    static final String EXTRA_TOKEN = "token";
    static final String EXTRA_PORT = "port";
    private static final String CHANNEL_ID = "livevoz-stage-host";
    private static final int NOTIFICATION_ID = 15015;
    private static volatile V15HostServer server;
    private ScheduledExecutorService heartbeat;
    private PowerManager.WakeLock wakeLock;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopHosting();
            stopSelf(startId);
            return START_NOT_STICKY;
        }
        startHosting(intent);
        return START_STICKY;
    }

    private void startHosting(Intent intent) {
        if (server != null && server.isAlive()) return;
        int port = intent == null ? 8080 : intent.getIntExtra(EXTRA_PORT, 8080);
        createNotificationChannel();
        Notification notification = buildNotification(port);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
        acquireWakeLock();
        try {
            V15HostServer created = new V15HostServer(getApplicationContext(), port);
            created.start(5000, false);
            server = created;
            heartbeat = Executors.newSingleThreadScheduledExecutor();
            heartbeat.scheduleAtFixedRate(created::heartbeat, 15, 15, TimeUnit.SECONDS);
        } catch (Exception error) {
            stopHosting();
            stopSelf();
        }
    }

    private void stopHosting() {
        ScheduledExecutorService task = heartbeat;
        heartbeat = null;
        if (task != null) task.shutdownNow();
        V15HostServer current = server;
        server = null;
        if (current != null) current.stop();
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        wakeLock = null;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) stopForeground(STOP_FOREGROUND_REMOVE);
        else stopForeground(true);
    }

    private void acquireWakeLock() {
        PowerManager manager = getSystemService(PowerManager.class);
        if (manager == null) return;
        wakeLock = manager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "LiveVoz:StageHost");
        wakeLock.setReferenceCounted(false);
        wakeLock.acquire();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Servidor de escenario", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("Mantiene Stage Network disponible durante el concierto.");
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.createNotificationChannel(channel);
    }

    private Notification buildNotification(int port) {
        Intent launch = new Intent(this, MainActivity.class);
        PendingIntent pending = PendingIntent.getActivity(this, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_upload_done)
            .setContentTitle("LiveVoz: servidor activo")
            .setContentText("Stage Network V15 · puerto " + port)
            .setContentIntent(pending)
            .setOngoing(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .build();
    }

    static boolean isRunning() {
        V15HostServer current = server;
        return current != null && current.isAlive();
    }

    static int roomCount() { V15HostServer current = server; return current == null ? 0 : current.roomCount(); }
    static int clientCount() { V15HostServer current = server; return current == null ? 0 : current.clientCount(); }

    static String localIpv4() {
        String fallback = "127.0.0.1";
        try {
            Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
            while (interfaces.hasMoreElements()) {
                NetworkInterface network = interfaces.nextElement();
                Enumeration<java.net.InetAddress> addresses = network.getInetAddresses();
                while (addresses.hasMoreElements()) {
                    java.net.InetAddress address = addresses.nextElement();
                    if (!(address instanceof Inet4Address) || address.isLoopbackAddress() || address.isLinkLocalAddress()) continue;
                    String value = address.getHostAddress();
                    if (value.startsWith("192.168.") || value.startsWith("10.") || value.matches("172\\.(1[6-9]|2[0-9]|3[01])\\..*")) return value;
                    fallback = value;
                }
            }
        } catch (Exception ignored) {}
        return fallback;
    }

    @Override
    public void onDestroy() {
        stopHosting();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}