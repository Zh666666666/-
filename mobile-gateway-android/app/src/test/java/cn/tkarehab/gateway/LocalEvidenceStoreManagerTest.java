package cn.tkarehab.gateway;

import org.json.JSONObject;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.List;
import java.util.Locale;

import static org.junit.Assert.*;

public class LocalEvidenceStoreManagerTest {
    @Rule public final TemporaryFolder temp = new TemporaryFolder();
    private File root;
    private LocalEvidenceStore store;

    @Before public void setUp() throws Exception {
        root = temp.newFolder("sessions");
        store = new LocalEvidenceStore(root, temp.newFolder("cache"), new LocalEvidenceStore.RecordIO() {
            public FileInputStream read(File file) throws IOException {
                return new FileInputStream(file);
            }

            public FileOutputStream write(File file) throws IOException {
                return new FileOutputStream(file);
            }
        });
    }

    private static String id(int time) {
        return String.format(Locale.ROOT, "session-%019d-00000000-0000-4000-8000-000000000000", time);
    }

    private long addSession(int time, String status) throws Exception {
        File directory = new File(root, id(time));
        assertTrue(new File(directory, "samples").mkdirs());
        assertTrue(new File(directory, "events").mkdir());
        JSONObject manifest = new JSONObject().put("id", id(time)).put("startedAtMs", time)
                .put("status", status);
        byte[] bytes = manifest.toString().getBytes(StandardCharsets.UTF_8);
        Files.write(new File(directory, "1-manifest-test.payload").toPath(), bytes);
        Files.write(new File(directory, "samples/1.payload").toPath(), "{}".getBytes(StandardCharsets.UTF_8));
        return bytes.length + 2L;
    }

    @Test public void emptyDirectory() throws Exception {
        assertTrue(store.listSessions().isEmpty());
        assertEquals(0L, store.totalStorageBytes());
        assertNull(store.latestSummary());
        assertThrows(IllegalStateException.class, store::exportLatestToCache);
        assertThrows(IllegalStateException.class, () -> store.exportSessionToCache(id(1)));
    }

    @Test public void listsNewestFirstAndCountsActualFiles() throws Exception {
        long older = addSession(1, "COMPLETED");
        long newer = addSession(3, "COMPLETED");
        long middle = addSession(2, "COMPLETED");
        List<LocalEvidenceStore.Summary> sessions = store.listSessions();
        assertEquals(3, sessions.size());
        assertEquals(id(3), sessions.get(0).sessionId);
        assertEquals(id(2), sessions.get(1).sessionId);
        assertEquals(id(1), sessions.get(2).sessionId);
        assertEquals(1, sessions.get(0).sampleCount);
        assertEquals(newer, sessions.get(0).storageBytes);
        assertEquals(older, LocalEvidenceStore.directoryBytes(new File(root, id(1))));
        assertEquals(older + middle + newer, store.totalStorageBytes());
    }

    @Test public void protectsLiveSessionUntilFinished() throws Exception {
        String current = store.start("test", "1").sessionId;
        long before = store.totalStorageBytes();
        assertTrue(before > 0);
        assertEquals(before, store.latestSummary().storageBytes);
        assertThrows(IllegalStateException.class, () -> store.deleteSession(current));
        assertEquals(before, store.totalStorageBytes());
        assertTrue(store.isActive());
        LocalEvidenceStore.Summary finished = store.finish("USER_FINISHED");
        assertEquals(store.totalStorageBytes(), finished.storageBytes);
        assertTrue(finished.storageBytes > before);
        store.deleteSession(current);
        assertEquals(0, store.totalStorageBytes());
    }

    @Test public void protectsActiveManifestEvenWithoutLiveSession() throws Exception {
        long before = addSession(1, "ACTIVE");
        assertThrows(IllegalStateException.class, () -> store.deleteSession(id(1)));
        assertEquals(before, store.totalStorageBytes());
    }

    @Test public void rejectsTraversalAndMalformedIdsBeforeLookup() throws Exception {
        File outside = temp.newFolder("outside");
        long before = addSession(1, "COMPLETED");
        for (String invalid : new String[]{null, "", ".", "..", "../outside", "..\\outside",
                outside.getAbsolutePath(), id(1) + "/../../outside", id(1) + " ", "session-1"}) {
            assertThrows(IllegalArgumentException.class, () -> store.deleteSession(invalid));
            assertThrows(IllegalArgumentException.class, () -> store.exportSessionToCache(invalid));
        }
        assertTrue(outside.isDirectory());
        assertEquals(before, store.totalStorageBytes());
    }

    @Test public void exportsSelectedAndLatestThenDeletesOnlySelected() throws Exception {
        long removed = addSession(1, "COMPLETED");
        long remaining = addSession(2, "COMPLETED");
        File selected = store.exportSessionToCache(id(1));
        JSONObject evidence = new JSONObject(new String(Files.readAllBytes(selected.toPath()), StandardCharsets.UTF_8));
        assertEquals(id(1), evidence.getJSONObject("session").getString("id"));
        assertEquals(1, evidence.getJSONArray("samples").length());
        File latest = store.exportLatestToCache();
        assertEquals(id(2) + ".json", latest.getName());
        assertEquals(latest, store.exportLatest());
        assertEquals(removed + remaining, store.totalStorageBytes());
        store.deleteSession(id(1));
        assertFalse(selected.exists());
        assertFalse(new File(root, id(1)).exists());
        assertTrue(latest.exists());
        assertEquals(remaining, store.totalStorageBytes());
        assertEquals(1, store.listSessions().size());
        assertEquals(id(2), store.latestSummary().sessionId);
    }

    @Test public void mismatchedManifestBlocksExportAndDeletion() throws Exception {
        addSession(1, "COMPLETED");
        assertTrue(new File(root, id(1)).renameTo(new File(root, id(2))));
        IOException failure = assertThrows(IOException.class, () -> store.exportSessionToCache(id(2)));
        assertTrue(failure.getMessage().contains("导出本地任务失败"));
        assertThrows(IllegalStateException.class, () -> store.deleteSession(id(2)));
        assertTrue(new File(root, id(2)).exists());
    }
}
