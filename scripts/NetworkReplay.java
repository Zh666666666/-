package cn.tkarehab.gateway;

import java.util.*;

// Virtual time, in ms. One archive request and optionally one latest-only preview in flight.
// Each synthetic ID encodes capture time and placement; an ACK loss is not a failed insert.
public final class NetworkReplay {
    static void run(String name, int hz, int duration, int rtt, int down, int up,
                    int lostAt, int shankStop) {
        run(name, hz, duration, rtt, down, up, lostAt, shankStop, 0);
    }

    static void run(String name, int hz, int duration, int rtt, int down, int up,
                    int lostAt, int shankStop, int previewRtt) {
        PreviewWindow<Integer> preview = new PreviewWindow<>();
        int capacity = previewRtt == 0 ? 50000 : UploadBatch.CAPACITY;
        int nextPreview = PreviewWindow.PERIOD_MS, previewFinish = -1;
        List<Integer> sending = Collections.emptyList();
        Set<Integer> archived = new HashSet<>();
        TreeSet<Integer> pending = new TreeSet<>();
        Set<Integer> stored = new HashSet<>();
        Set<Integer> flight = Set.of();
        int finish = -1, due = -1, peak = 0, repeats = 0, rejected = 0, total = 0;
        boolean lose = false, lost = false, failed = false;
        int drained = -1;
        for (int t = 0; t < duration + 180000; t++) {
            int phase = name.equals("dualFlapping") ? t % 60000 : t;
            boolean disconnected = phase >= down && phase < up;
            if (t < duration && t % (1000 / hz) == 0) {
                for (int side = 0; side < 2; side++) {
                    if (side == 1 && t >= shankStop) continue;
                    total++;
                    if (pending.size() == capacity) rejected++;
                    else {
                        pending.add(2 * t + side);
                        if (previewRtt > 0) preview.offer(side, t, 2 * t + side);
                    }
                }
                if (due < 0) due = t + (pending.size() >= 24 ? 0 : 120);
                peak = Math.max(peak, pending.size());
            }
            if (previewFinish == t) {
                int[] newest = {-1, -1};
                for (int id : sending) {
                    if (!stored.add(id)) repeats++;
                    newest[id % 2] = id / 2;
                }
                System.out.println(name + " " + t + " " + newest[0] + " " + newest[1]);
                previewFinish = -1;
            }
            if (previewRtt > 0 && t == nextPreview && t < duration) {
                sending = preview.take(t);
                int delay = 0;
                if (!sending.isEmpty()) {
                    if (disconnected) delay = 1000;
                    else {
                        delay = previewRtt;
                        previewFinish = t + delay;
                    }
                }
                nextPreview = t + delay + PreviewWindow.PERIOD_MS;
            }
            if (finish == t) {
                if (!failed) {
                    int[] newest = {-1, -1};
                    for (int id : flight) {
                        archived.add(id);
                        if (!stored.add(id)) repeats++;
                        newest[id % 2] = Math.max(newest[id % 2], id / 2);
                    }
                    System.out.println(name + " " + t + " " + newest[0] + " " + newest[1]);
                    if (!lose) pending.removeAll(flight);
                }
                finish = -1;
                if (!pending.isEmpty() && due < 0) due = t + (failed || lose ? 15000 : 5);
            }
            if (finish < 0 && due >= 0 && t >= due) {
                due = -1;
                if (!pending.isEmpty()) {
                    flight = UploadBatch.select(pending, UploadBatch.LIMIT);
                    failed = disconnected;
                    lose = !failed && !lost && t >= lostAt;
                    lost |= lose;
                    finish = t + (failed ? 1000 : rtt);
                }
            }
            if (t >= up && drained < 0 && (pending.isEmpty() || pending.first() / 2 >= up)) drained = t;
            if (t >= duration && pending.isEmpty()) break;
        }
        if (!pending.isEmpty() || stored.size() + rejected != total || !archived.equals(stored)) throw new AssertionError(name);
        System.out.println(name + " end " + stored.size() + " " + repeats + " " + rejected
                + " " + peak + " " + (drained - up));
    }

    public static void main(String[] args) {
        int never = Integer.MAX_VALUE;
        run("dualFlapping", 50, 180000, 200, 10000, 30000, 45000, never, 150);
        run("normal", 20, 60000, 80, 0, 0, never, never);
        run("fast", 50, 60000, 120, 0, 0, never, never);
        run("offline", 50, 120000, 200, 10000, 70000, never, never);
        run("lostAck", 20, 60000, 80, 0, 0, 10000, never);
        run("single", 20, 60000, 80, 0, 0, never, 30000);
        run("slow", 50, 60000, 1500, 0, 0, never, never);
        run("overflow", 50, 540000, 100, 0, 520000, never, never);
        run("dualSlow", 50, 60000, 1500, 0, 0, never, never, 150);
        run("dualFixed", 50, 60000, 1500, 0, 0, never, never, 1500);
        run("dualLong", 50, 540000, 100, 0, 520000, never, never, 100);
        run("dualSingle", 20, 60000, 80, 0, 0, 10000, 30000, 80);
        run("dualOffline", 50, 120000, 200, 10000, 70000, never, never, 150);
        run("dualFull", 50, 800000, 100, 0, 780000, never, never, 100);
    }
}
