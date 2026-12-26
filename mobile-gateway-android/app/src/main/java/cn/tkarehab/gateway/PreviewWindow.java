package cn.tkarehab.gateway;

import java.util.ArrayList;
import java.util.List;

// Ephemeral latest-only lane. Never owns a durable queue key or acknowledges archive data.
final class PreviewWindow<T> {
    static final int PERIOD_MS = 250;
    static final int MAX_AGE_MS = 500;
    private final List<T> latest = new ArrayList<>(2);
    private final long[] captured = new long[2];

    PreviewWindow() {
        latest.add(null);
        latest.add(null);
    }

    synchronized void offer(int side, long time, T value) {
        if (time < captured[side]) return;
        captured[side] = time;
        latest.set(side, value);
    }

    synchronized List<T> take(long now) {
        List<T> result = new ArrayList<>(2);
        for (int i = 0; i < 2; i++) {
            T item = latest.set(i, null);
            long age = now - captured[i];
            if (item != null && age >= 0 && age <= MAX_AGE_MS) result.add(item);
        }
        return result;
    }
}
