package social.sensors.app;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Altruist devices on the phone's Wi-Fi: mDNS browse for _altruist._tcp (the firmware advertises it
 * with device_model in TXT). Android resolves one service at a time, so found services are resolved
 * in a queue. Everything runs on the main looper; calls that arrive during a browse share its result.
 */
@CapacitorPlugin(name = "LocalDevices")
public class LocalDevicesPlugin extends Plugin {

    private static final String TYPE = "_altruist._tcp.";
    private final Handler main = new Handler(Looper.getMainLooper());
    private final List<PluginCall> waiting = new ArrayList<>();
    private final Map<String, JSObject> found = new LinkedHashMap<>();
    private final ArrayDeque<NsdServiceInfo> queue = new ArrayDeque<>();
    private NsdManager nsd;
    private NsdManager.DiscoveryListener discovery;
    private boolean resolving;

    @PluginMethod
    public void browse(PluginCall call) {
        int timeout = Math.max(1000, Math.min(10000, call.getInt("timeout", 3000)));
        main.post(() -> {
            waiting.add(call);
            if (discovery != null) return;
            found.clear();
            queue.clear();
            resolving = false;
            nsd = (NsdManager) getContext().getSystemService(Context.NSD_SERVICE);
            discovery = new Listener();
            try {
                nsd.discoverServices(TYPE, NsdManager.PROTOCOL_DNS_SD, discovery);
            } catch (RuntimeException e) {
                discovery = null;
                finish();
                return;
            }
            main.postDelayed(this::finish, timeout);
        });
    }

    private void finish() {
        if (discovery != null) {
            try { nsd.stopServiceDiscovery(discovery); } catch (RuntimeException ignored) { }
            discovery = null;
        }
        JSArray list = new JSArray();
        for (JSObject d : found.values()) list.put(d);
        JSObject ret = new JSObject();
        ret.put("devices", list);
        for (PluginCall c : waiting) c.resolve(ret);
        waiting.clear();
        queue.clear();
    }

    private void resolveNext() {
        if (resolving || discovery == null) return;
        NsdServiceInfo next = queue.poll();
        if (next == null) return;
        resolving = true;
        nsd.resolveService(next, new NsdManager.ResolveListener() {
            @Override
            public void onResolveFailed(NsdServiceInfo info, int code) {
                main.post(() -> { resolving = false; resolveNext(); });
            }

            @Override
            public void onServiceResolved(NsdServiceInfo info) {
                main.post(() -> {
                    resolving = false;
                    if (info.getHost() != null) {
                        JSObject d = new JSObject();
                        d.put("name", info.getServiceName());
                        d.put("ip", info.getHost().getHostAddress());
                        d.put("port", info.getPort());
                        byte[] model = info.getAttributes().get("device_model");
                        d.put("model", model == null ? "" : new String(model, StandardCharsets.UTF_8));
                        found.put(info.getServiceName(), d);
                    }
                    resolveNext();
                });
            }
        });
    }

    private class Listener implements NsdManager.DiscoveryListener {
        @Override public void onDiscoveryStarted(String type) { }
        @Override public void onDiscoveryStopped(String type) { }
        @Override public void onStartDiscoveryFailed(String type, int code) { main.post(LocalDevicesPlugin.this::finish); }
        @Override public void onStopDiscoveryFailed(String type, int code) { }
        @Override public void onServiceLost(NsdServiceInfo info) { }

        @Override
        public void onServiceFound(NsdServiceInfo info) {
            main.post(() -> {
                if (found.containsKey(info.getServiceName())) return;
                for (NsdServiceInfo q : queue) if (q.getServiceName().equals(info.getServiceName())) return;
                queue.add(info);
                resolveNext();
            });
        }
    }
}
