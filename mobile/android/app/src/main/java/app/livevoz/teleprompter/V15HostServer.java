package app.livevoz.teleprompter;

import android.content.Context;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import fi.iki.elonen.NanoHTTPD;
import fi.iki.elonen.NanoHTTPD.IHTTPSession;
import fi.iki.elonen.NanoHTTPD.Response;
import fi.iki.elonen.NanoHTTPD.Response.Status;
import fi.iki.elonen.NanoWSD;
import fi.iki.elonen.NanoWSD.WebSocket;
import fi.iki.elonen.NanoWSD.WebSocketFrame;
import fi.iki.elonen.NanoWSD.WebSocketFrame.CloseCode;

import java.io.ByteArrayOutputStream;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArraySet;
import java.util.concurrent.atomic.AtomicInteger;

final class V15HostServer extends NanoWSD {
    private static final String TAG = "LiveVozHost";
    private static final int MAX_MESSAGE_BYTES = 64 * 1024;
    private static final int MAX_MESSAGES_PER_SECOND = 30;
    private static final int MAX_CLIENTS_PER_ROOM = 40;
    private static final int MAX_CLIENTS_PER_IP = 12;
    private static final long HEARTBEAT_MS = 15_000L;
    private static final long CLIENT_TIMEOUT_MS = 45_000L;
    private static final long ROOM_TTL_MS = 6 * 60 * 60 * 1000L;
    private static final Set<String> ROLES = Collections.unmodifiableSet(new HashSet<>(Arrays.asList("operator", "singer", "musician", "hybrid")));
    private static final Set<String> TYPES = Collections.unmodifiableSet(new HashSet<>(Arrays.asList(
        "STATE", "STATE_ACK", "COMMAND", "PING", "PONG", "DEVICE_JOIN", "DEVICE_LEAVE",
        "DEVICE_PROFILE", "SIGNAL", "COUNTDOWN", "PRELOAD", "LOCK_STAGE", "PRIVATE_NOTE",
        "DEVICE_TELEMETRY", "STAGE_MODE", "RESYNC_REQUEST"
    )));
    private static final Set<String> OPERATOR_TYPES = Collections.unmodifiableSet(new HashSet<>(Arrays.asList(
        "STATE", "COMMAND", "SIGNAL", "COUNTDOWN", "PRELOAD", "LOCK_STAGE", "PRIVATE_NOTE", "STAGE_MODE"
    )));

    private final Context appContext;
    private final long startedAt = System.currentTimeMillis();
    private final Map<String, Room> rooms = new ConcurrentHashMap<>();
    private final Map<String, AtomicInteger> ipCounts = new ConcurrentHashMap<>();
    private final AtomicInteger connections = new AtomicInteger();
    private final AtomicInteger messages = new AtomicInteger();
    private final AtomicInteger rejected = new AtomicInteger();
    private final AtomicInteger roomsCreated = new AtomicInteger();
    private final AtomicInteger reconnectReplacements = new AtomicInteger();
    private final AtomicInteger resyncRequests = new AtomicInteger();
    private final AtomicInteger stateAcks = new AtomicInteger();

    V15HostServer(Context context, int port) {
        super("0.0.0.0", port);
        this.appContext = context.getApplicationContext();
    }

    @Override
    public Response serve(IHTTPSession session) {
        if (isWebsocketRequested(session)) return super.serve(session);
        String route = session.getUri();
        Map<String, String> query = session.getParms();
        try {
            if ("/health".equals(route)) return json(Status.OK, health());
            if ("/metrics".equals(route)) return json(Status.OK, metrics());
            if ("/invite-data".equals(route)) return json(Status.OK, invite(query, session));
            if ("/join".equals(route) || "/".equals(route) || "/app".equals(route)) {
                return asset("public/index.html", "text/html; charset=utf-8");
            }
            if ("/companion.js".equals(route)) return asset("public/companion.js", "text/javascript; charset=utf-8");
            if ("/qrcode.js".equals(route)) return asset("public/qrcode.js", "text/javascript; charset=utf-8");
            if ("/qr.js".equals(route)) return asset("public/qr.js", "text/javascript; charset=utf-8");
            if ("/livevoz-logo.png".equals(route)) return asset("public/livevoz-logo.png", "image/png");
            return NanoHTTPD.newFixedLengthResponse(Status.NOT_FOUND, NanoHTTPD.MIME_PLAINTEXT, "Not found");
        } catch (Exception error) {
            Log.e(TAG, "HTTP route failed: " + route, error);
            return NanoHTTPD.newFixedLengthResponse(Status.INTERNAL_ERROR, NanoHTTPD.MIME_PLAINTEXT, "LiveVoz Stage error");
        }
    }

    @Override
    protected WebSocket openWebSocket(IHTTPSession handshake) {
        return new ClientSocket(handshake);
    }

    private Response json(Status status, JSONObject body) {
        Response response = NanoHTTPD.newFixedLengthResponse(status, "application/json; charset=utf-8", body.toString());
        response.addHeader("Cache-Control", "no-store");
        response.addHeader("Access-Control-Allow-Origin", "*");
        response.addHeader("X-Content-Type-Options", "nosniff");
        return response;
    }

    private Response asset(String name, String contentType) throws IOException {
        try (InputStream input = appContext.getAssets().open(name); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            byte[] data = output.toByteArray();
            Response response = NanoHTTPD.newFixedLengthResponse(Status.OK, contentType, new ByteArrayInputStream(data), data.length);
            response.addHeader("Cache-Control", "no-store");
            response.addHeader("Access-Control-Allow-Origin", "*");
            if ("text/html; charset=utf-8".equals(contentType)) {
                response.addHeader("Content-Security-Policy", "default-src 'self' 'unsafe-inline' data:; connect-src ws: wss: http: https:; img-src 'self' data:;");
            }
            return response;
        }
    }

    private JSONObject health() throws JSONException {
        int clients = 0;
        for (Room room : rooms.values()) clients += room.clients.size();
        return new JSONObject().put("ok", true).put("service", "livevoz-stage-network").put("protocol", "15.0")
            .put("uptimeSeconds", Math.max(0, (System.currentTimeMillis() - startedAt) / 1000L))
            .put("rooms", rooms.size()).put("clients", clients);
    }

    private JSONObject metrics() throws JSONException {
        JSONArray activeRooms = new JSONArray();
        long now = System.currentTimeMillis();
        for (Map.Entry<String, Room> entry : rooms.entrySet()) {
            Room room = entry.getValue();
            JSONObject statePayload = room.lastState == null ? null : room.lastState.optJSONObject("payload");
            JSONObject row = new JSONObject().put("id", entry.getKey()).put("clients", room.clients.size())
                .put("ageSeconds", Math.max(0, (now - room.createdAt) / 1000L))
                .put("idleSeconds", Math.max(0, (now - room.updatedAt) / 1000L))
                .put("hasState", room.lastState != null)
                .put("lastRevision", statePayload == null ? 0 : statePayload.optInt("stateRevision", 0));
            JSONArray devices = new JSONArray();
            for (ClientSocket client : room.clients) devices.put(client.summary());
            row.put("devices", devices);
            activeRooms.put(row);
        }
        return new JSONObject().put("connections", connections.get()).put("messages", messages.get())
            .put("rejected", rejected.get()).put("roomsCreated", roomsCreated.get())
            .put("reconnectReplacements", reconnectReplacements.get()).put("resyncRequests", resyncRequests.get())
            .put("stateAcks", stateAcks.get()).put("uptimeSeconds", Math.max(0, (now - startedAt) / 1000L))
            .put("activeRooms", activeRooms);
    }

    private JSONObject invite(Map<String, String> query, IHTTPSession session) throws JSONException {
        String room = safe(query.get("room"), 120);
        if (room.isEmpty()) room = "livevoz-stage";
        String token = safe(query.get("token"), 64);
        if (token.isEmpty()) token = randomPin();
        String host = session.getHeaders().get("host");
        if (host == null || host.isEmpty()) host = "127.0.0.1:8080";
        String joinUrl = "http://" + host + "/join?room=" + encode(room) + "&token=" + encode(token);
        return new JSONObject().put("url", joinUrl).put("room", room).put("token", token)
            .put("wsUrl", "ws://" + host).put("qrDataUrl", "");
    }

    private static String randomPin() {
        byte[] bytes = new byte[4];
        new SecureRandom().nextBytes(bytes);
        StringBuilder value = new StringBuilder(8);
        for (byte item : bytes) value.append(String.format(Locale.US, "%02X", item & 0xff));
        return value.toString();
    }

    private static String encode(String value) {
        try { return java.net.URLEncoder.encode(value, "UTF-8"); }
        catch (Exception ignored) { return value; }
    }

    private static String safe(String value, int max) {
        if (value == null) return "";
        return value.length() <= max ? value : value.substring(0, max);
    }

    private static String hashToken(String token) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest((token == null ? "" : token).getBytes(StandardCharsets.UTF_8));
            StringBuilder output = new StringBuilder(digest.length * 2);
            for (byte value : digest) output.append(String.format(Locale.US, "%02x", value & 0xff));
            return output.toString();
        } catch (Exception error) { throw new IllegalStateException(error); }
    }

    private Room getOrCreateRoom(String id, String token) {
        Room existing = rooms.get(id);
        if (existing != null) return existing;
        Room created = new Room(token);
        Room raced = rooms.putIfAbsent(id, created);
        if (raced == null) roomsCreated.incrementAndGet();
        return raced == null ? created : raced;
    }

    private void increaseIp(String ip) { ipCounts.computeIfAbsent(ip, unused -> new AtomicInteger()).incrementAndGet(); }
    private void decreaseIp(String ip) {
        AtomicInteger count = ipCounts.get(ip);
        if (count != null && count.decrementAndGet() <= 0) ipCounts.remove(ip, count);
    }

    void heartbeat() {
        long now = System.currentTimeMillis();
        for (Map.Entry<String, Room> entry : rooms.entrySet()) {
            Room room = entry.getValue();
            for (ClientSocket client : room.clients) {
                if (now - client.lastSeen > CLIENT_TIMEOUT_MS) client.closeSafely(CloseCode.GoingAway, "heartbeat-timeout");
                else {
                    try { client.ping(new byte[0]); }
                    catch (IOException error) { client.closeSafely(CloseCode.AbnormalClosure, "heartbeat-failed"); }
                }
            }
            if (room.clients.isEmpty() && now - room.updatedAt > ROOM_TTL_MS) rooms.remove(entry.getKey(), room);
        }
    }

    int roomCount() { return rooms.size(); }
    int clientCount() { int count = 0; for (Room room : rooms.values()) count += room.clients.size(); return count; }

    private final class ClientSocket extends WebSocket {
        private String roomId = "";
        private String token = "";
        private String deviceId = "";
        private String role = "";
        private String ip = "";
        private String name = "";
        private String instrument = "";
        private int transpose;
        private volatile long lastSeen = System.currentTimeMillis();
        private volatile long lastAckRevision;
        private volatile long lastAckAt;
        private volatile long rateWindow = System.currentTimeMillis();
        private volatile int rateCount;
        private volatile boolean left;
        private Room room;

        ClientSocket(IHTTPSession handshake) { super(handshake); }

        private void sendSafely(String message) {
            try { send(message); }
            catch (IOException error) { closeSafely(CloseCode.AbnormalClosure, "send-failed"); }
        }

        private void closeSafely(CloseCode code, String reason) {
            try { close(code, reason, false); }
            catch (IOException error) { leave(); }
        }

        @Override
        protected void onOpen() {
            Map<String, String> query = getHandshakeRequest().getParms();
            roomId = safe(query.get("room"), 128);
            token = safe(query.get("token"), 64);
            deviceId = safe(query.get("device"), 120);
            role = safe(query.get("role"), 24);
            name = safe(query.get("name"), 60);
            instrument = safe(query.get("instrument"), 40);
            transpose = Math.max(-12, Math.min(12, parseInt(query.get("transpose"), 0)));
            ip = safe(getHandshakeRequest().getRemoteIpAddress(), 128);

            if (roomId.isEmpty() || deviceId.isEmpty() || !ROLES.contains(role)) {
                rejected.incrementAndGet();
                closeSafely(CloseCode.PolicyViolation, "invalid-client");
                return;
            }
            AtomicInteger count = ipCounts.get(ip);
            if (count != null && count.get() >= MAX_CLIENTS_PER_IP) {
                rejected.incrementAndGet();
                closeSafely(CloseCode.PolicyViolation, "ip-limit");
                return;
            }

            room = getOrCreateRoom(roomId, token);
            String incomingHash = hashToken(token);
            synchronized (room) {
                if (!room.tokenHash.equals(incomingHash) && room.clients.isEmpty() && room.tokenHash.equals(hashToken("")) && !token.isEmpty()) room.tokenHash = incomingHash;
                if (!room.tokenHash.equals(incomingHash)) {
                    rejected.incrementAndGet();
                    closeSafely(CloseCode.PolicyViolation, "invalid-room-token");
                    return;
                }
                for (ClientSocket previous : room.clients) {
                    if (previous.deviceId.equals(deviceId)) {
                        reconnectReplacements.incrementAndGet();
                        previous.closeSafely(CloseCode.GoingAway, "replaced-by-reconnect");
                    }
                }
                if (room.clients.size() >= MAX_CLIENTS_PER_ROOM) {
                    rejected.incrementAndGet();
                    closeSafely(CloseCode.PolicyViolation, "room-full");
                    return;
                }
                room.clients.add(this);
                room.updatedAt = System.currentTimeMillis();
            }
            increaseIp(ip);
            connections.incrementAndGet();
            JSONObject welcome = new JSONObject();
            try {
                welcome.put("type", "WELCOME").put("payload", new JSONObject().put("protocol", "15.0").put("roomId", roomId)
                    .put("serverTime", System.currentTimeMillis()).put("compatible", true))
                    .put("timestamp", System.currentTimeMillis()).put("messageId", "server:" + java.util.UUID.randomUUID())
                    .put("senderId", "server").put("senderRole", "server").put("roomId", roomId);
                sendSafely(welcome.toString());
                if (room.lastState != null) sendSafely(room.lastState.toString());
            } catch (Exception error) { Log.w(TAG, "Welcome message failed", error); }
        }

        @Override
        protected void onClose(CloseCode code, String reason, boolean remote) { leave(); }
        @Override
        protected void onPong(WebSocketFrame frame) { lastSeen = System.currentTimeMillis(); }
        @Override
        protected void onException(IOException error) { leave(); }

        @Override
        protected void onMessage(WebSocketFrame frame) {
            lastSeen = System.currentTimeMillis();
            if (frame.getTextPayload() == null) return;
            String raw = frame.getTextPayload();
            if (raw.getBytes(StandardCharsets.UTF_8).length > MAX_MESSAGE_BYTES) {
                closeSafely(CloseCode.MessageTooBig, "message-too-large");
                return;
            }
            long now = System.currentTimeMillis();
            if (now - rateWindow >= 1000) { rateWindow = now; rateCount = 0; }
            if (++rateCount > MAX_MESSAGES_PER_SECOND) { closeSafely(CloseCode.PolicyViolation, "rate-limit"); return; }
            messages.incrementAndGet();
            try {
                JSONObject message = new JSONObject(raw);
                if (!roomId.equals(message.optString("roomId")) || !deviceId.equals(message.optString("senderId")) || !role.equals(message.optString("senderRole"))) return;
                String type = message.optString("type");
                if (!TYPES.contains(type) || (OPERATOR_TYPES.contains(type) && !"operator".equals(role))) return;
                JSONObject payload = message.optJSONObject("payload");
                if (payload == null) payload = new JSONObject();
                room.updatedAt = now;
                if ("DEVICE_JOIN".equals(type) || "DEVICE_PROFILE".equals(type) || "PING".equals(type) || "PONG".equals(type) || "DEVICE_TELEMETRY".equals(type)) applyProfile(payload);
                if ("STATE".equals(type) && "operator".equals(role)) room.lastState = message;
                if ("STATE_ACK".equals(type)) {
                    stateAcks.incrementAndGet();
                    lastAckRevision = Math.max(0, payload.optLong("revision", 0));
                    lastAckAt = now;
                    return;
                }
                if ("RESYNC_REQUEST".equals(type)) {
                    resyncRequests.incrementAndGet();
                    if (room.lastState != null) sendSafely(room.lastState.toString());
                    return;
                }
                if ("PING".equals(type)) sendSafely(makeEnvelope(roomId, "PONG", new JSONObject().put("deviceId", deviceId).put("name", name).put("role", role)));
                relay(room, this, raw);
            } catch (JSONException error) { rejected.incrementAndGet(); }
        }

        private void applyProfile(JSONObject payload) {
            name = safe(payload.optString("name", name), 60);
            instrument = safe(payload.optString("instrument", instrument), 40);
            transpose = Math.max(-12, Math.min(12, payload.optInt("transpose", transpose)));
        }

        private JSONObject summary() throws JSONException {
            return new JSONObject().put("device", deviceId).put("name", name).put("role", role)
                .put("instrument", instrument).put("transpose", transpose).put("battery", JSONObject.NULL)
                .put("charging", JSONObject.NULL).put("network", "wifi").put("downlink", JSONObject.NULL)
                .put("lastAckRevision", lastAckRevision).put("lastAckAt", lastAckAt)
                .put("lastSeen", lastSeen).put("connected", true);
        }

        private void leave() {
            if (left) return;
            left = true;
            if (room != null) {
                room.clients.remove(this);
                room.updatedAt = System.currentTimeMillis();
            }
            if (!ip.isEmpty()) decreaseIp(ip);
        }
    }

    private String makeEnvelope(String roomId, String type, JSONObject payload) throws JSONException {
        return new JSONObject().put("type", type).put("payload", payload).put("timestamp", System.currentTimeMillis())
            .put("messageId", "server:" + java.util.UUID.randomUUID()).put("senderId", "server")
            .put("senderRole", "server").put("roomId", roomId).toString();
    }

    private void relay(Room room, ClientSocket sender, String message) {
        for (ClientSocket client : room.clients) {
            if (client != sender && client.isOpen()) {
                client.sendSafely(message);
            }
        }
    }

    private final class Room {
        private volatile String tokenHash;
        private volatile JSONObject lastState;
        private final long createdAt = System.currentTimeMillis();
        private volatile long updatedAt = createdAt;
        private final Set<ClientSocket> clients = new CopyOnWriteArraySet<>();
        Room(String token) { tokenHash = hashToken(token); }
    }

    private static int parseInt(String value, int fallback) {
        try { return Integer.parseInt(value); } catch (Exception ignored) { return fallback; }
    }
}
