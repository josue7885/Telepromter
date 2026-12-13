package app.livevoz.teleprompter;

import android.content.Intent;
import android.os.Build;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "LiveVozHost")
public final class LiveVozHostPlugin extends Plugin {
    @PluginMethod
    public void start(PluginCall call) {
        String room = call.getString("room", "livevoz-stage").trim();
        String token = call.getString("token", "").trim();
        int port = call.getInt("port", 8080);
        if (room.isEmpty() || room.length() > 128) { call.reject("Sala inválida."); return; }
        if (token.length() < 8 || token.length() > 64) { call.reject("El PIN debe tener entre 8 y 64 caracteres."); return; }
        Intent intent = new Intent(getContext(), StageHostService.class)
            .setAction(StageHostService.ACTION_START)
            .putExtra(StageHostService.EXTRA_ROOM, room)
            .putExtra(StageHostService.EXTRA_TOKEN, token)
            .putExtra(StageHostService.EXTRA_PORT, port);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ContextCompat.startForegroundService(getContext(), intent);
            else getContext().startService(intent);
            JSObject result = new JSObject();
            String ip = StageHostService.localIpv4();
            result.put("running", true);
            result.put("room", room);
            result.put("token", token);
            result.put("ip", ip);
            result.put("port", port);
            result.put("wsUrl", "ws://" + ip + ":" + port);
            result.put("localWsUrl", "ws://127.0.0.1:" + port);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("No se pudo iniciar Stage Network: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getContext().stopService(new Intent(getContext(), StageHostService.class));
        JSObject result = new JSObject();
        result.put("running", false);
        call.resolve(result);
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("running", StageHostService.isRunning());
        result.put("ip", StageHostService.localIpv4());
        result.put("port", 8080);
        result.put("rooms", StageHostService.roomCount());
        result.put("clients", StageHostService.clientCount());
        result.put("protocol", "15.0");
        call.resolve(result);
    }
}