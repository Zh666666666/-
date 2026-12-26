package cn.tkarehab.gateway;

import org.junit.Test;
import java.util.Arrays;
import java.util.Collections;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

public class PreviewWindowTest {
    @Test public void sendsLatestOnceAndNeverReplaysOlderFrames() {
        PreviewWindow<Integer> lane = new PreviewWindow<>();
        lane.offer(0, 10, 1);
        lane.offer(0, 30, 2);
        lane.offer(1, 32, 3);
        assertEquals(Arrays.asList(2, 3), lane.take(40));
        lane.offer(0, 20, 4);
        assertTrue(lane.take(50).isEmpty());
    }

    @Test public void expiryIsIndependentPerDevice() {
        PreviewWindow<Integer> lane = new PreviewWindow<>();
        lane.offer(0, 100, 1);
        lane.offer(1, 200, 2);
        assertEquals(Collections.singletonList(2), lane.take(700));
        lane.offer(0, 900, 3);
        assertTrue(lane.take(800).isEmpty());
    }
}
