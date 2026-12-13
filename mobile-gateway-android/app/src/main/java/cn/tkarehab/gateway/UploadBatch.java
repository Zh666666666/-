package cn.tkarehab.gateway;

import java.util.LinkedHashSet;
import java.util.NavigableSet;

final class UploadBatch {
    static final int LIMIT = 100;
    static final int CAPACITY = 75_000;

    static <T> LinkedHashSet<T> select(NavigableSet<T> pending, int limit) {
        int count = Math.min(Math.max(1, limit), pending.size());
        LinkedHashSet<T> keys = new LinkedHashSet<>();
        if (count == 0) return keys;
        int historical = count == pending.size() ? count : Math.max(1, count / 4);
        for (T key : pending.descendingSet()) {
            if (keys.size() >= count - historical) break;
            keys.add(key);
        }
        for (T key : pending) {
            if (keys.size() >= count) break;
            keys.add(key);
        }
        return keys;
    }
}
