package cn.tkarehab.gateway;

import android.content.Context;

import androidx.security.crypto.EncryptedFile;
import androidx.security.crypto.MasterKey;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.regex.Pattern;

/**
 * Encrypted, server-independent evidence journal. Export is the only point at
 * which a user-readable JSON copy is written, and it is placed in app cache.
 */
final class LocalEvidenceStore {
    static final String SCHEMA_VERSION = "tka-local-evidence/v1";
    private static final long MIN_SAMPLE_INTERVAL_MS = 500L;
    private static final int MAX_SAMPLES_PER_SESSION = 20_000;
    // Older versions formatted the timestamp using the device locale.
    private static final Pattern SESSION_ID = Pattern.compile(
            "session-\\p{Nd}{19}-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}");

    static final class Summary {
        final String sessionId;
        final String status;
        final int sampleCount;
        final int eventCount;
        final long startedAtMs;
        final long endedAtMs;
        final long storageBytes;

        Summary(String sessionId, String status, int sampleCount, int eventCount, long startedAtMs, long endedAtMs) {
            this(sessionId, status, sampleCount, eventCount, startedAtMs, endedAtMs, 0L);
        }

        Summary(String sessionId, String status, int sampleCount, int eventCount, long startedAtMs, long endedAtMs, long storageBytes) {
            this.sessionId = sessionId;
            this.status = status;
            this.sampleCount = sampleCount;
            this.eventCount = eventCount;
            this.startedAtMs = startedAtMs;
            this.endedAtMs = endedAtMs;
            this.storageBytes = storageBytes;
        }
    }

    private record AlertKey(SensorPlacement placement, String device, ImuHealthDetector.Code code) {}

    private static final class ActiveSession {
        final ImuHealthDetector imu = new ImuHealthDetector();
        final HashSet<AlertKey> reported = new HashSet<>();
        final String id;
        final String subjectId;
        final String appVersion;
        final long startedAtMs;
        final File directory;
        int sampleCount;
        int eventCount;
        long lastSavedAtMs;
        long storageBytes;

        ActiveSession(String id, String subjectId, String appVersion, long startedAtMs, File directory) {
            this.id = id;
            this.subjectId = subjectId;
            this.appVersion = appVersion;
            this.startedAtMs = startedAtMs;
            this.directory = directory;
        }
    }

    interface RecordIO {
        InputStream read(File file) throws Exception;
        OutputStream write(File file) throws Exception;
    }

    private final RecordIO records;
    private final File exportDirectory;
    private final File root;
    private EvidenceEventDetector detector = new EvidenceEventDetector();
    private ActiveSession active;

    LocalEvidenceStore(Context context) throws Exception {
        this(new File(context.getFilesDir(), "local-evidence-sessions"),
                context.getCacheDir(), encryptedRecords(context.getApplicationContext()));
    }

    LocalEvidenceStore(File root, File cache, RecordIO records) throws Exception {
        this.root = root;
        this.exportDirectory = new File(cache, "evidence-exports");
        this.records = records;
        ensureDirectory(root);
        recoverInterruptedSession();
    }

    private static RecordIO encryptedRecords(Context context) throws Exception {
        MasterKey masterKey = new MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build();
        return new RecordIO() {
            private EncryptedFile encrypted(File file) throws Exception {
                return new EncryptedFile.Builder(context, file, masterKey,
                        EncryptedFile.FileEncryptionScheme.AES256_GCM_HKDF_4KB).build();
            }

            public InputStream read(File file) throws Exception {
                return encrypted(file).openFileInput();
            }

            public OutputStream write(File file) throws Exception {
                return encrypted(file).openFileOutput();
            }
        };
    }

    synchronized Summary start(String subjectId, String appVersion) throws Exception {
        if (active != null) {
            throw new IllegalStateException("已有本地任务正在采集。");
        }
        long now = System.currentTimeMillis();
        String id = String.format(Locale.ROOT, "session-%019d-%s", now, UUID.randomUUID());
        File directory = new File(root, id);
        ensureDirectory(directory);
        ensureDirectory(new File(directory, "samples"));
        ensureDirectory(new File(directory, "events"));
        active = new ActiveSession(id, normalizeSubject(subjectId), appVersion, now, directory);
        detector = new EvidenceEventDetector();
        appendEvent("SESSION_STARTED", "INFO", "本地采集任务已开始", "真实 BLE 样本开始写入手机加密存储。", false, now);
        writeManifest(active, "ACTIVE", 0L, "USER_STARTED");
        return summary(active, "ACTIVE", 0L);
    }

    private void inspectEvents(SensorSample sample) throws Exception {
        for (EvidenceEventDetector.Signal signal : detector.inspect(sample)) {
            appendEvent(signal.type, signal.severity, signal.title, signal.evidence, signal.requiresAction, sample.recordedAtMs);
        }
    }

    synchronized Summary accept(SensorSample sample) throws Exception {
        return accept(sample, ignored -> {});
    }

    synchronized Summary accept(SensorSample sample, Consumer<String> warn) throws Exception {
        if (active == null) return latestSummary();
        StringBuilder titles = new StringBuilder();
        String side = sample.placement == SensorPlacement.THIGH ? "大腿" : "小腿";
        for (ImuHealthDetector.Code code : active.imu.inspect(sample)) {
            AlertKey key = new AlertKey(sample.placement, sample.gatewayDeviceId, code);
            if (active.reported.contains(key)) continue;
            String evidence = side + " " + sample.gatewayDeviceId + " 第 " + sample.captureSequence
                    + " 帧：" + code.evidence + "。";
            appendEvent(code.name(), "HIGH", code.title, evidence, false, sample.recordedAtMs);
            active.reported.add(key);
            if (titles.length() > 0) titles.append("、");
            titles.append(code.title);
        }
        if (titles.length() > 0) warn.accept("IMU 告警：" + side + "传感器" + titles + "，请检查设备。");
        if (active.sampleCount >= MAX_SAMPLES_PER_SESSION) {
            appendEvent("STORAGE_LIMIT", "HIGH", "本地任务已达到样本上限", "单任务最多保存 20000 个样本，系统已停止继续写入。", false, sample.recordedAtMs);
            return finish("STORAGE_LIMIT");
        }
        // Even unsaved frames must break the impact window. JSON cannot represent NaN.
        boolean corrupt = ImuHealthDetector.isCorruptSixAxis(sample);
        if (corrupt) inspectEvents(sample);
        if (!sample.hasFiniteAcceleration() || sample.recordedAtMs - active.lastSavedAtMs < MIN_SAMPLE_INTERVAL_MS) {
            return summary(active, "ACTIVE", 0L);
        }
        active.lastSavedAtMs = sample.recordedAtMs;
        writeRecord(new File(active.directory, "samples"), sample.recordedAtMs, "sample", sample.toEvidenceJson());
        active.sampleCount += 1;
        if (!corrupt) inspectEvents(sample);
        if (active.sampleCount % 20 == 0) {
            writeManifest(active, "ACTIVE", 0L, "CHECKPOINT");
        }
        return summary(active, "ACTIVE", 0L);
    }

    synchronized Summary recordConnectionEvent(String address, boolean connected) throws Exception {
        if (active == null) return latestSummary();
        appendEvent(
                connected ? "DEVICE_RECONNECTED" : "DEVICE_DISCONNECTED",
                connected ? "INFO" : "HIGH",
                connected ? "传感器已重新连接" : "采集中传感器断开",
                address + (connected ? " 已恢复 BLE 连接。" : " 已断开 BLE 连接，需要确认设备电量、距离或任务状态。"),
                false,
                System.currentTimeMillis()
        );
        return summary(active, "ACTIVE", 0L);
    }

    synchronized Summary finish(String reason) throws Exception {
        if (active == null) return latestSummary();
        long now = System.currentTimeMillis();
        appendEvent("SESSION_FINISHED", "INFO", "本地采集任务已结束", "结束原因：" + reason, false, now);
        writeManifest(active, "COMPLETED", now, reason);
        Summary result = summary(active, "COMPLETED", now);
        active = null;
        return result;
    }

    synchronized boolean isActive() {
        return active != null;
    }

    synchronized Summary latestSummary() throws Exception {
        if (active != null) return summary(active, "ACTIVE", 0L);
        File directory = latestSessionDirectory();
        if (directory == null) return null;
        return storedSummary(directory);
    }

    synchronized long totalStorageBytes() throws IOException {
        return directoryBytes(root);
    }

    synchronized List<Summary> listSessions() throws Exception {
        List<Summary> sessions = new ArrayList<>();
        for (File directory : sessionDirectories()) {
            sessions.add(storedSummary(directory));
        }
        sessions.sort(Comparator.comparingLong((Summary s) -> s.startedAtMs)
                .thenComparing(s -> s.sessionId).reversed());
        return sessions;
    }

    private Summary storedSummary(File directory) throws Exception {
        long bytes = directoryBytes(directory);
        if (active != null && active.directory.equals(directory)) {
            return new Summary(active.id, "ACTIVE", active.sampleCount, active.eventCount,
                    active.startedAtMs, 0L, bytes);
        }
        JSONObject manifest = readLatestManifest(directory);
        return new Summary(
                manifest.getString("id"),
                manifest.optString("status", "UNKNOWN"),
                countRecords(new File(directory, "samples")),
                countRecords(new File(directory, "events")),
                manifest.optLong("startedAtMs", 0L),
                manifest.optLong("endedAtMs", 0L), bytes
        );
    }

    synchronized File exportLatest() throws Exception {
        return exportLatestToCache();
    }

    synchronized File exportLatestToCache() throws Exception {
        File directory = latestSessionDirectory();
        if (directory == null) {
            throw new IllegalStateException("还没有可导出的本地采集任务。");
        }
        return exportSessionToCache(directory.getName());
    }

    private File sessionDirectory(String sessionId) throws IOException {
        if (sessionId == null || !SESSION_ID.matcher(sessionId).matches()) {
            throw new IllegalArgumentException("本地任务编号无效。");
        }
        File directory = new File(root, sessionId);
        checkPath(root);
        checkPath(directory);
        if (!directory.isDirectory()) throw new IllegalStateException("找不到指定的本地任务。");
        return directory;
    }

    synchronized void deleteSession(String sessionId) throws Exception {
        File directory = sessionDirectory(sessionId);
        if (active != null && active.id.equals(sessionId)) {
            throw new IllegalStateException("正在采集的任务不能删除，请先结束采集。");
        }
        String status = readLatestManifest(directory).optString("status");
        if ("ACTIVE".equals(status)) {
            throw new IllegalStateException("正在采集的任务不能删除，请先结束采集。");
        }
        if (!"COMPLETED".equals(status)) throw new IllegalStateException("任务状态异常，无法删除。");
        List<File> files = new ArrayList<>();
        walk(directory, files);
        checkPath(exportDirectory);
        File cached = new File(exportDirectory, sessionId + ".json");
        if (cached.exists() && !cached.delete()) throw new IOException("无法删除任务导出缓存。");
        for (File file : files) {
            if (!file.delete()) throw new IOException("本地任务未能完全删除。");
        }
    }

    synchronized File exportSessionToCache(String sessionId) throws Exception {
        File directory = sessionDirectory(sessionId);
        try {
            return exportDirectoryToCache(directory);
        } catch (Exception e) {
            throw new IOException("导出本地任务失败，请检查任务文件是否完整及缓存空间是否充足。", e);
        }
    }

    private File exportDirectoryToCache(File directory) throws Exception {
        JSONObject manifest = readLatestManifest(directory);
        JSONArray samples = readRecords(new File(directory, "samples"));
        JSONArray events = readRecords(new File(directory, "events"));
        JSONObject session = new JSONObject(manifest.toString());
        session.put("sampleCount", samples.length());
        session.put("eventCount", events.length());

        JSONObject evidence = new JSONObject();
        evidence.put("schemaVersion", SCHEMA_VERSION);
        evidence.put("exportedAt", SensorSample.formatRecordedAt(System.currentTimeMillis()));
        evidence.put("session", session);
        evidence.put("samples", samples);
        evidence.put("events", events);

        checkPath(exportDirectory);
        ensureDirectory(exportDirectory);
        File destination = new File(exportDirectory, directory.getName() + ".json");
        File temp = File.createTempFile("export-", ".tmp", exportDirectory);
        try {
            try (OutputStream output = new FileOutputStream(temp)) {
                output.write(evidence.toString(2).getBytes(StandardCharsets.UTF_8));
            }
            // Some JVM filesystems cannot replace an existing cache file by rename.
            if (!temp.renameTo(destination)
                    && !(destination.isFile() && destination.delete() && temp.renameTo(destination))) {
                throw new IOException("无法保存任务导出文件。");
            }
        } finally {
            if (temp.exists()) temp.delete();
        }
        return destination;
    }

    private void recoverInterruptedSession() throws Exception {
        File directory = latestSessionDirectory();
        if (directory == null) return;
        JSONObject manifest = readLatestManifest(directory);
        if (!"ACTIVE".equals(manifest.optString("status"))) return;
        active = new ActiveSession(
                manifest.getString("id"),
                manifest.optString("subjectId", "local-subject"),
                manifest.optString("appVersion", "unknown"),
                manifest.optLong("startedAtMs", System.currentTimeMillis()),
                directory
        );
        active.sampleCount = countRecords(new File(directory, "samples"));
        active.eventCount = countRecords(new File(directory, "events"));
        active.storageBytes = directoryBytes(directory);
        appendEvent("SESSION_INTERRUPTED", "HIGH", "上次采集未正常结束", "应用退出或系统终止了采集任务，已自动封存现有数据。", false, System.currentTimeMillis());
        finish("APP_INTERRUPTED");
    }

    private void appendEvent(String type, String severity, String title, String evidence, boolean requiresAction, long occurredAtMs) throws Exception {
        if (active == null) return;
        JSONObject event = new JSONObject();
        event.put("id", UUID.randomUUID().toString());
        event.put("type", type);
        event.put("severity", severity);
        event.put("status", "OPEN");
        event.put("occurredAt", SensorSample.formatRecordedAt(occurredAtMs));
        event.put("title", title);
        event.put("evidence", evidence);
        event.put("requiresAction", requiresAction);
        writeRecord(new File(active.directory, "events"), occurredAtMs, "event", event);
        active.eventCount += 1;
    }

    private void writeManifest(ActiveSession session, String status, long endedAtMs, String reason) throws Exception {
        JSONObject manifest = new JSONObject();
        manifest.put("id", session.id);
        manifest.put("subjectId", session.subjectId);
        manifest.put("status", status);
        manifest.put("source", "HARDWARE");
        manifest.put("sensorModel", "WT9011DCL-BT50");
        manifest.put("appVersion", session.appVersion);
        manifest.put("startedAt", SensorSample.formatRecordedAt(session.startedAtMs));
        manifest.put("startedAtMs", session.startedAtMs);
        manifest.put("endedAt", endedAtMs > 0 ? SensorSample.formatRecordedAt(endedAtMs) : JSONObject.NULL);
        manifest.put("endedAtMs", endedAtMs);
        manifest.put("endReason", reason);
        manifest.put("sampleCount", session.sampleCount);
        manifest.put("eventCount", session.eventCount);
        writeRecord(session.directory, System.currentTimeMillis(), "manifest", manifest);
    }

    private void writeRecord(File directory, long atMs, String label, JSONObject payload) throws Exception {
        ensureDirectory(directory);
        File destination = new File(directory, String.format(Locale.ROOT, "%019d-%s-%s.payload", atMs, label, UUID.randomUUID()));
        try (OutputStream output = records.write(destination)) {
            output.write(payload.toString().getBytes(StandardCharsets.UTF_8));
        }
        // Include encryption overhead after close without rescanning on every sample.
        active.storageBytes += destination.length();
    }

    private JSONArray readRecords(File directory) throws Exception {
        JSONArray result = new JSONArray();
        for (File file : payloadFiles(directory, null)) {
            result.put(readJson(file));
        }
        return result;
    }

    private JSONObject readLatestManifest(File directory) throws Exception {
        File[] files = payloadFiles(directory, "-manifest-");
        if (files.length == 0) throw new IllegalStateException("本地任务缺少清单文件。");
        JSONObject latest = null;
        for (File file : files) {
            JSONObject candidate = readJson(file);
            if (!directory.getName().equals(candidate.optString("id"))) {
                throw new IllegalStateException("任务清单编号与目录不一致。");
            }
            if (latest == null || isNewerManifest(candidate, latest)) {
                latest = candidate;
            }
        }
        return latest;
    }

    private static boolean isNewerManifest(JSONObject candidate, JSONObject current) {
        boolean candidateCompleted = "COMPLETED".equals(candidate.optString("status"));
        boolean currentCompleted = "COMPLETED".equals(current.optString("status"));
        if (candidateCompleted != currentCompleted) return candidateCompleted;
        if (candidateCompleted) {
            return candidate.optLong("endedAtMs", 0L) >= current.optLong("endedAtMs", 0L);
        }
        int candidateProgress = candidate.optInt("sampleCount", 0) + candidate.optInt("eventCount", 0);
        int currentProgress = current.optInt("sampleCount", 0) + current.optInt("eventCount", 0);
        return candidateProgress >= currentProgress;
    }

    private JSONObject readJson(File file) throws Exception {
        try (InputStream input = records.read(file); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            return new JSONObject(output.toString(StandardCharsets.UTF_8.name()));
        }
    }

    private static void checkPath(File file) throws IOException {
        File absolute = file.getAbsoluteFile();
        File expected = new File(absolute.getParentFile().getCanonicalFile(), absolute.getName());
        if (!expected.equals(absolute.getCanonicalFile())) throw new IOException("本地任务路径不安全。");
    }

    static long directoryBytes(File directory) throws IOException {
        return walk(directory, null);
    }

    // Validate the entire tree before deleting anything, collecting children first.
    private static long walk(File file, List<File> deletionOrder) throws IOException {
        checkPath(file);
        long bytes = 0;
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children == null) throw new IOException("无法读取本地任务目录。");
            for (File child : children) bytes += walk(child, deletionOrder);
        } else {
            bytes = file.length();
        }
        if (deletionOrder != null) deletionOrder.add(file);
        return bytes;
    }

    private File[] sessionDirectories() throws IOException {
        checkPath(root);
        File[] directories = root.listFiles(f -> SESSION_ID.matcher(f.getName()).matches() && f.isDirectory());
        if (directories == null) throw new IOException("无法读取本地任务目录。");
        for (File directory : directories) checkPath(directory);
        return directories;
    }

    private File latestSessionDirectory() throws IOException {
        if (active != null) return active.directory;
        File[] directories = sessionDirectories();
        return Arrays.stream(directories).max(Comparator.comparing(File::getName)).orElse(null);
    }

    private static File[] payloadFiles(File directory, String contains) throws IOException {
        checkPath(directory);
        File[] files = directory.listFiles((file, name) -> name.endsWith(".payload") && (contains == null || name.contains(contains)));
        if (files == null) throw new IOException("无法读取本地任务记录。");
        for (File file : files) checkPath(file);
        Arrays.sort(files, Comparator.comparing(File::getName));
        return files;
    }

    private static int countRecords(File directory) throws IOException {
        return payloadFiles(directory, null).length;
    }

    private static void ensureDirectory(File directory) {
        if (!directory.exists() && !directory.mkdirs()) {
            throw new IllegalStateException("Could not create local evidence directory: " + directory.getName());
        }
    }

    private static String normalizeSubject(String subjectId) {
        String value = subjectId == null ? "" : subjectId.trim();
        return value.isEmpty() ? "local-subject" : value;
    }

    private static Summary summary(ActiveSession session, String status, long endedAtMs) {
        return new Summary(session.id, status, session.sampleCount, session.eventCount,
                session.startedAtMs, endedAtMs, session.storageBytes);
    }
}
