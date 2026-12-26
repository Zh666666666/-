package cn.tkarehab.gateway;

import android.content.SharedPreferences;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.bluetooth.BluetoothAdapter;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.FileProvider;
import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;

import com.wit.witsdk.Bluetooth.WitBluetoothManager;

import java.io.File;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Field gateway screen with official-app style live visualization:
 * 3D attitude cube, Acc/Gyro/Angle grids, and scrolling waveforms.
 */
public final class MainActivity extends AppCompatActivity {
    private static final int WIT_PERMISSION_REQUEST = 1001;
    private static final String PREFERENCES = "gateway-config";

    private final Set<String> renderedDevices = new HashSet<>();
    private LinearLayout devices;
    private TextView status;
    private volatile GuidedHinge trial;
    private TextView trialHint;
    private Button trialConfirm;
    private Button trialCheck;
    private Button trialToggle;
    private TextView recordStatus;
    private TextView linkState;
    private TextView sampleSummary;
    private TextView sessionState;
    private TextView localEvidenceState;
    private TextView syncState;
    private EditText apiUrl;
    private EditText patientId;
    private EditText apiToken;
    private Button start;
    private Button stop;
    private Button exportEvidence;
    private TextView historyTotal;
    private LinearLayout historyRows;
    private String latestId;
    private boolean starting;
    private volatile boolean recording;
    private int historyVersion;
    private LinearLayout platformSettings;
    private boolean advancedVisible;
    private LiveSensorPanel thighPanel;
    private LiveSensorPanel shankPanel;
    private WitBleGateway bleGateway;
    private PlatformGateway platformGateway;
    private LocalEvidenceStore evidenceStore;
    private SharedPreferences preferences;
    private SharedPreferences securePreferences;
    private String bleInitializationFailure;
    private int liveSampleCount;
    private String connectedThighAddress = "";
    private String connectedShankAddress = "";
    private boolean thighConnected;
    private boolean shankConnected;
    private LinearLayout sessionActions;
    private final AtomicBoolean stopInProgress = new AtomicBoolean(false);
    private final AtomicBoolean exportInProgress = new AtomicBoolean(false);
    private LocalEvidenceStore.Summary lastQueuedSummary; // Accessed only on evidenceWorker.
    private final ExecutorService evidenceWorker = Executors.newSingleThreadExecutor();
    private final Preview thighPreview = new Preview();
    private final Preview shankPreview = new Preview();
    private long previewRevision = -1;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        preferences = getSharedPreferences(PREFERENCES, MODE_PRIVATE);

        // Render the operational UI first so a later SDK/keystore failure cannot
        // blank the process before the user sees anything. Then clear the
        // incomplete-launch flag so the next cold start does not false-alarm.
        androidx.core.view.WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        setContentView(createContent());
        try {
            MasterKey masterKey = new MasterKey.Builder(this)
                    .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                    .build();
            securePreferences = EncryptedSharedPreferences.create(
                    this,
                    "gateway-secure-config",
                    masterKey,
                    EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                    EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            );
        } catch (Exception error) {
            renderStatus("安全配置存储初始化失败；Bearer Token 本次可用但不会保存" + detail(error));
        }
        restoreConfiguration();
        TkaApplication.markLaunchSucceeded(this);

        try {
            evidenceStore = new LocalEvidenceStore(this);
            evidenceWorker.execute(() -> {
                try {
                    renderEvidenceSummary(evidenceStore.latestSummary());
                } catch (Exception error) {
                    renderStatus("读取最近任务失败" + detail(error));
                }
            });
        } catch (Exception error) {
            renderStatus("本地证据存储初始化失败" + detail(error));
        }

        try {
            EncryptedSampleQueue queue = new EncryptedSampleQueue(this);
            platformGateway = new PlatformGateway(
                    queue,
                    new PlatformGateway.Listener() {
                        @Override
                        public void onStatus(String message) {
                            renderStatus(message);
                        }

                        @Override
                        public void onUploadReceipt(UploadReceipt receipt) {
                            renderUploadReceipt(receipt);
                        }

                        @Override
                        public void onError(String message, Exception error) {
                            renderStatus(message + detail(error));
                        }

                        @Override
                        public void onDrainComplete() {
                            runOnUiThread(() -> {
                                if (!recording && !starting) {
                                    start.setEnabled(true);
                                }
                            });
                        }
                    },
                    preferences
            );
        } catch (Exception error) {
            renderStatus("加密离线队列初始化失败" + detail(error));
        }

        try {
            bleGateway = new WitBleGateway(this, new WitBleGateway.Listener() {
                @Override
                public void onDeviceFound(String address, String name) {
                    runOnUiThread(() -> addDiscoveredDevice(address, name));
                }

                @Override
                public void onConnectionChanged(String address, boolean connected) {
                    invalidateTrial();
                    if (platformGateway != null) platformGateway.resetMotion();
                    runOnUiThread(() -> handleConnectionChanged(address, connected));
                }

                @Override
                public void onReading(SensorSample sample) {
                    queueEvidenceSample(sample);
                    GuidedHinge current = trial;
                    if (current != null) {
                        current.add(sample.placement == SensorPlacement.THIGH ? 0 : 1, sample.gatewayDeviceId,
                                sample.placementRevision, sample.recordedAtMs, sample.rawRoll, sample.rawPitch,
                                sample.rawYaw, Math.sqrt(sample.gx*sample.gx + sample.gy*sample.gy + sample.gz*sample.gz));
                        renderLiveReading(sample);
                        return;
                    }
                    renderLiveReading(sample);
                    if (platformGateway != null) {
                        platformGateway.accept(sample);
                    }
                }

                @Override
                public void onError(String message, Exception error) {
                    renderStatus(message + detail(error));
                }

                @Override
                public void onStatus(String message) {
                    renderStatus(message);
                }

                @Override
                public void onPlacementRevisionChanged(long revision) {
                    invalidateTrial();
                    runOnUiThread(() -> handlePlacementRevisionChanged(revision));
                }

                @Override
                public void onSoftwareZeroApplied(SensorPlacement placement) {
                    invalidateTrial();
                    if (platformGateway != null) platformGateway.resetMotion();
                    runOnUiThread(() -> {
                        if (placement == SensorPlacement.THIGH) {
                            thighPanel.showSoftwareZero();
                        } else {
                            shankPanel.showSoftwareZero();
                        }
                    });
                }
            });
        } catch (Throwable error) {
            bleInitializationFailure = describe(error);
            renderStatus("蓝牙 SDK 初始化失败。应用仍可打开，请保存此信息并反馈：" + bleInitializationFailure);
        }

    }

    @Override
    protected void onResume() {
        super.onResume();
        if (bleGateway != null) {
            bleGateway.onHostResumed();
        }
    }

    private void invalidateTrial() {
        GuidedHinge current = trial;
        if (current != null) current.fail();
    }

    private void endTrial() {
        trial = null;
        trialHint.removeCallbacks(refreshTrial);
        trialHint.setVisibility(View.GONE);
        trialConfirm.setVisibility(View.GONE);
        trialCheck.setVisibility(View.GONE);
        trialToggle.setText("试测屈伸方向（仅本机）");
    }

    private final Runnable refreshTrial = new Runnable() {
        @Override public void run() {
            GuidedHinge current = trial;
            if (current == null) return;
            current.tick(System.currentTimeMillis());
            GuidedHinge.Stage stage = current.stage();
            String hint;
            switch (stage) {
                case REST: hint = "保持起始姿势不动 1 秒。试测不上传，也不计入训练。"; break;
                case FIRST: hint = "第 1 次：按平时的幅度弯曲膝盖，再回到起点。无需用力。"; break;
                case SECOND: hint = "第 2 次：再重复一次相同动作，回到起点。"; break;
                case CONFIRM: hint = "回到起点。如果刚才是侧摆或转身，请退出重试。"; break;
                case CHECKING: hint = "正在核对起点，请保持原来的起始姿势不动 1 秒。"; break;
                case PREVIEW:
                    Double value = current.angle();
                    hint = value == null ? "试测已中断" : "相对起点变化 " + Math.round(value) + "° · 仅供试测，不是正式测量";
                    if (current.recentlyChecked(System.currentTimeMillis())) hint = "起点复核通过。" + hint;
                    break;
                default:
                    switch (current.fault()) {
                        case BASELINE: hint = "读数与原起点不一致，试测已停止。请检查起始姿势和绑带，退出后重试。"; break;
                        case UNSTEADY: hint = "没能取得稳定读数。请退出后重新试测。"; break;
                        case SYNC: hint = "两只设备没有同步。请检查连接，退出后重试。"; break;
                        case AXIS: hint = "动作方向发生变化。请检查绑带是否移位，退出后重试。"; break;
                        case TIMEOUT: hint = "本次试测已超时。请退出后重试。"; break;
                        case TOO_FAST: hint = "动作太快，未能确认方向。请退出后重试。"; break;
                        default: hint = "连接或佩戴设置已改变。请退出后重试。";
                    }
            }
            if (stage != GuidedHinge.Stage.FAILED && current.waiting()) hint = "等待两只设备同步…";
            trialConfirm.setEnabled(current.ready());
            if (!hint.contentEquals(trialHint.getText())) trialHint.setText(hint);
            trialConfirm.setVisibility(stage == GuidedHinge.Stage.CONFIRM ? View.VISIBLE : View.GONE);
            trialCheck.setVisibility(stage == GuidedHinge.Stage.PREVIEW ? View.VISIBLE : View.GONE);
            trialCheck.setEnabled(!current.waiting());
            if (stage != GuidedHinge.Stage.FAILED) trialHint.postDelayed(this, 150);
        }
    };

    @Override protected void onPause() {
        if (trial != null) endTrial();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (bleGateway != null) {
            bleGateway.stop();
        }
        if (platformGateway != null) {
            platformGateway.close();
        }
        evidenceWorker.shutdown();
        super.onDestroy();
    }

    @Override
    public void onRequestPermissionsResult(
            int requestCode,
            @NonNull String[] permissions,
            @NonNull int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != WIT_PERMISSION_REQUEST || bleGateway == null) {
            return;
        }
        boolean granted = grantResults.length > 0;
        for (int result : grantResults) {
            granted &= result == PackageManager.PERMISSION_GRANTED;
        }
        bleGateway.onPermissionsResult(granted);
    }

    private static final int INK = 0xFF103C38;
    private static final int PAPER = 0xFFF4F8F7;
    private static final int MINT = 0xFFCBF875;
    private FitDiagram fitDiagram;
    private TextView upperLabel, lowerLabel;
    private final Button[] tabs = new Button[3];
    private final ScrollView[] pages = new ScrollView[3];
    private Button toggleSettings;

    private LinearLayout column() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        return box;
    }

    private TextView label(String title, int size, int color) {
        TextView view = new TextView(this);
        view.setText(title);
        view.setTextSize(size);
        view.setTextColor(color);
        view.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        return view;
    }

    private void selectPage(int selected) {
        for (int i = 0; i < tabs.length; i++) {
            boolean active = selected == i;
            pages[i].setVisibility(active ? View.VISIBLE : View.GONE);
            tabs[i].setSelected(active);
            tabs[i].setBackground(rounded(active ? INK : 0x00000000, dp(18)));
            tabs[i].setTextColor(active ? 0xFFFFFFFF : 0xFF476461);
            tabs[i].getCompoundDrawables()[0].setTint(active ? MINT : 0xFF476461);
        }
        if (selected == 2) {
            refreshHistory();
        } else {
            getSystemService(android.view.inputmethod.InputMethodManager.class)
                    .hideSoftInputFromWindow(tabs[0].getWindowToken(), 0);
        }
    }

    private View createContent() {
        int padding = dp(18);
        LinearLayout screen = column();
        screen.setBackgroundColor(PAPER);
        androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(screen, (v, insets) -> {
            androidx.core.graphics.Insets bars = insets.getInsets(
                    androidx.core.view.WindowInsetsCompat.Type.systemBars()
                    | androidx.core.view.WindowInsetsCompat.Type.displayCutout()
                    | androidx.core.view.WindowInsetsCompat.Type.ime());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return insets;
        });

        LinearLayout nav = new LinearLayout(this);
        nav.setPadding(padding, dp(10), padding, dp(10));
        screen.addView(nav);
        String[] labels = {"设备", "姿态", "记录"};
        int[] icons = {R.drawable.ic_bluetooth, R.drawable.ic_activity, R.drawable.ic_controls};
        LinearLayout[] bodies = {column(), column(), column()};
        for (int i = 0; i < tabs.length; i++) {
            final int index = i;
            Button tab = actionButton(labels[i], INK, v -> selectPage(index));
            tab.setPadding(dp(6), dp(8), dp(6), dp(8));
            centerIcon(tab, icons[i]);
            tabs[i] = tab;
            nav.addView(tab, weightedButton());
            pages[i] = new ScrollView(this);
            bodies[i].setPadding(padding, dp(4), padding, dp(24));
            pages[i].addView(bodies[i]);
            screen.addView(pages[i], new LinearLayout.LayoutParams(-1, 0, 1));
        }
        LinearLayout content = bodies[0];
        LinearLayout live = bodies[1];
        LinearLayout records = bodies[2];
        LinearLayout hero = new LinearLayout(this);
        hero.setGravity(Gravity.CENTER_VERTICAL);
        hero.setBackground(gradient(0xFF103B39, 0xFF146659, dp(24)));
        hero.setPadding(dp(18), dp(18), dp(8), dp(18));
        LinearLayout summary = column();
        summary.addView(label("TKA Care   /   居家训练", 13, MINT));
        linkState = label("连接传感器", 23, 0xFFFFFFFF);
        linkState.setPadding(0, dp(10), 0, dp(16));
        summary.addView(linkState);
        upperLabel = label("大腿   未连接", 15, 0xFFCCE4DF);
        lowerLabel = label("小腿   未连接", 15, 0xFFCCE4DF);
        lowerLabel.setPadding(0, dp(8), 0, 0);
        summary.addView(upperLabel);
        summary.addView(lowerLabel);
        hero.addView(summary, new LinearLayout.LayoutParams(0, -2, 1.3f));
        fitDiagram = new FitDiagram(this);
        hero.addView(fitDiagram, new LinearLayout.LayoutParams(0, dp(166), 1));
        content.addView(hero);
        content.addView(sectionTitle("附近的设备"));
        Button scan = actionButton("扫描附近传感器", 0xFF007668, view -> {
            if (!requireBleGateway()) return;
            renderedDevices.clear();
            devices.removeAllViews();
            bleGateway.requestPermissionsAndScan();
        });
        centerIcon(scan, R.drawable.ic_scan);
        content.addView(scan);
        devices = column();
        content.addView(devices);
        status = banner("请打开两只传感器，扫描后分别选择大腿和小腿。", INK, 0xFFFFFFFF);
        status.setMinLines(2);
        content.addView(status);
        content.addView(actionButton("检查蓝牙与权限", 0xFF33443B, view -> runReadinessCheck()));
        content.addView(sectionTitle("佩戴校准"));
        content.addView(actionButton("保持不动 1 秒，两只设备一起归零", 0xFF285641, view -> {
            if (requireBleGateway()) bleGateway.setAngleZero(SensorPlacement.THIGH, SensorPlacement.SHANK);
        }));
        LinearLayout calibration = new LinearLayout(this);
        calibration.setOrientation(LinearLayout.HORIZONTAL);
        Button zeroThigh = actionButton("大腿归零", 0xFF497A62, view -> {
            if (requireBleGateway()) {
                bleGateway.setAngleZero(SensorPlacement.THIGH);
            }
        });
        calibration.addView(zeroThigh, weightedButton());
        Button zeroShank = actionButton("小腿归零", 0xFF2F6076, view -> {
            if (requireBleGateway()) {
                bleGateway.setAngleZero(SensorPlacement.SHANK);
            }
        });
        calibration.addView(zeroShank, weightedButton());
        content.addView(calibration);
        trialToggle = actionButton("试测屈伸方向（仅本机）", 0xFF33443B, view -> {
            if (trial != null) { endTrial(); return; }
            if (!thighConnected || !shankConnected) {
                renderStatus("请先连接大腿和小腿两只设备。");
                return;
            }
            if (stop.isEnabled() || stopInProgress.get() || starting || recording
                    || (platformGateway != null && platformGateway.isStartRequested())) {
                renderStatus("请先结束当前训练，再进行本机试测。");
                return;
            }
            trial = new GuidedHinge(System.currentTimeMillis());
            trialToggle.setText("退出试测");
            trialHint.setVisibility(View.VISIBLE);
            refreshTrial.run();
        });
        content.addView(trialToggle);
        trialHint = banner("", INK, 0xFFE7F4EE);
        trialHint.setVisibility(View.GONE);
        content.addView(trialHint);
        trialConfirm = actionButton("确认刚才两次都是屈伸", 0xFF285641, view -> {
            if (trial != null) trial.confirm(System.currentTimeMillis());
        });
        trialConfirm.setVisibility(View.GONE);
        content.addView(trialConfirm);
        trialCheck = actionButton("已回到起始姿势，核对读数", 0xFF33443B, view -> {
            if (trial != null) trial.checkStart(System.currentTimeMillis());
        });
        trialCheck.setVisibility(View.GONE);
        content.addView(trialCheck);

        live.addView(sectionTitle("实时佩戴姿态"));
        thighPanel = new LiveSensorPanel(this, "大腿", 0xFF117865);
        shankPanel = new LiveSensorPanel(this, "小腿", 0xFF3169A5);
        live.addView(thighPanel.view());
        live.addView(shankPanel.view());
        live.addView(actionButton("显示专业数据", 0xFF33443B, view -> {
            advancedVisible = !advancedVisible;
            sampleSummary.setVisibility(advancedVisible ? View.VISIBLE : View.GONE);
            thighPanel.setAdvancedVisible(advancedVisible);
            shankPanel.setAdvancedVisible(advancedVisible);
            ((Button) view).setText(advancedVisible ? "收起专业数据" : "显示专业数据");
        }));
        sampleSummary = banner("等待传感器数据", INK, 0xFFFFFFFF);
        sampleSummary.setMinLines(5);
        sampleSummary.setVisibility(View.GONE);
        live.addView(sampleSummary);

        content.addView(sectionTitle("网页同步"));
        syncState = banner("等待连接。首次使用请在「记录」中设置平台。", INK, 0xFFFFFFFF);
        syncState.setMinLines(3);
        content.addView(syncState);

        records.addView(sectionTitle("平台连接"));
        recordStatus = banner("连接后可在这里查看上传状态。", INK, 0xFFFFFFFF);
        recordStatus.setMinLines(2);
        records.addView(recordStatus);
        toggleSettings = actionButton("展开平台设置", 0xFF33443B, view -> {
            boolean show = platformSettings.getVisibility() != View.VISIBLE;
            platformSettings.setVisibility(show ? View.VISIBLE : View.GONE);
            ((Button) view).setText(show ? "收起平台设置" : "展开平台设置");
        });
        records.addView(toggleSettings);

        platformSettings = new LinearLayout(this);
        platformSettings.setOrientation(LinearLayout.VERTICAL);
        platformSettings.setVisibility(View.GONE);

        apiUrl = labeledInput(
                platformSettings,
                "平台地址",
                "正式平台：https://www.dorianaistudio.cloud",
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI
        );
        patientId = labeledInput(
                platformSettings,
                "患者 ID（必须与 Web 实时页完全一致）",
                "从 Web 设备页复制，例如 prod-patient-1",
                InputType.TYPE_CLASS_TEXT
        );
        apiToken = labeledInput(
                platformSettings,
                "上传密钥（Token）",
                "用于验证并上传真实传感器帧",
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD
        );

        Button testConnection = actionButton("测试平台连接", 0xFF2F6076, view -> testPlatformConnection());
        platformSettings.addView(testConnection);
        records.addView(platformSettings);
        records.addView(sectionTitle("本机训练记录"));
        localEvidenceState = banner(
                "本地证据：暂无任务。连接 BT50 后即可开始，样本会加密保存在手机。",
                0xFF12211C,
                0xFFFFFFFF
        );
        localEvidenceState.setMinLines(3);
        records.addView(localEvidenceState);
        exportEvidence = actionButton("导出最近证据包", 0xFF33443B, view -> exportLatestEvidence());
        exportEvidence.setEnabled(false);
        records.addView(exportEvidence);
        records.addView(sectionTitle("本机历史任务"));
        LinearLayout history = column();
        history.setBackground(hairlineCard(0xFFFFFFFF, dp(16)));
        history.setPadding(dp(12), dp(12), dp(12), dp(12));
        historyTotal = label("正在读取本机任务…", 15, INK);
        history.addView(historyTotal);
        historyRows = column();
        history.addView(historyRows);
        records.addView(history);
        sessionState = label("尚未开始训练", 14, INK);
        sessionState.setGravity(Gravity.CENTER);
        sessionState.setPadding(dp(12), dp(6), dp(12), dp(6));
        screen.addView(sessionState);
        sessionActions = new LinearLayout(this);
        sessionActions.setOrientation(LinearLayout.HORIZONTAL);
        sessionActions.setBackgroundColor(0xFFFFFFFF);
        sessionActions.setPadding(padding, dp(8), padding, dp(8));
        sessionActions.setElevation(dp(8));
        start = actionButton("开始训练", 0xFF007668, view -> startSession());
        centerIcon(start, R.drawable.ic_play);
        sessionActions.addView(start, weightedButton());
        stop = actionButton("结束训练", 0xFFB04338, view -> stopSession());
        stop.setEnabled(false);
        sessionActions.addView(stop, weightedButton());
        screen.addView(sessionActions);
        selectPage(0);
        return screen;
    }

    private TextView sectionTitle(String text) {
        TextView title = new TextView(this);
        title.setText(text);
        title.setTextSize(17);
        title.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        title.setTextColor(0xFF12211C);
        title.setLetterSpacing(0);
        title.setPadding(0, dp(18), 0, dp(8));
        return title;
    }

    private TextView banner(String text, int textColor, int background) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextColor(textColor);
        view.setBackground(hairlineCard(background, dp(16)));
        view.setTextIsSelectable(true);
        view.setLineSpacing(dp(2), 1f);
        view.setPadding(dp(14), dp(12), dp(14), dp(12));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        params.bottomMargin = dp(8);
        view.setLayoutParams(params);
        return view;
    }



    private void centerIcon(Button button, int icon) {
        button.setCompoundDrawablesWithIntrinsicBounds(icon, 0, 0, 0);
        button.getCompoundDrawables()[0].mutate();
        button.setCompoundDrawablePadding(dp(6));
        button.addOnLayoutChangeListener((v, l, t, r, b, oldL, oldT, oldR, oldB) -> {
            int used = (int) Math.ceil(button.getPaint().measureText(button.getText().toString()))
                    + button.getCompoundDrawables()[0].getIntrinsicWidth() + button.getCompoundDrawablePadding();
            int inset = Math.max(dp(3), (r - l - used) / 2 - dp(1));
            button.setPadding(inset, button.getPaddingTop(), inset, button.getPaddingBottom());
        });
    }

    private Button actionButton(String text, int color, View.OnClickListener listener) {
        Button button = new Button(this);
        button.setText(text);
        boolean secondary = color == 0xFF33443B;
        int[][] states = {{-android.R.attr.state_enabled}, {}};
        button.setTextColor(new android.content.res.ColorStateList(states,
                new int[]{0xFF596C69, secondary ? INK : 0xFFFFFFFF}));
        button.setMinimumHeight(dp(48));
        button.setTextSize(15);
        button.setLetterSpacing(0);
        button.setStateListAnimator(null);
        button.setAllCaps(false);
        GradientDrawable fill = rounded(color, dp(14));
        fill.setColor(new android.content.res.ColorStateList(states,
                new int[]{0xFFE7ECEB, secondary ? 0xFFDFEEEB : color}));
        button.setBackground(new android.graphics.drawable.RippleDrawable(
                android.content.res.ColorStateList.valueOf(0x30000000), fill, null));
        button.setOnClickListener(listener);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        params.bottomMargin = dp(8);
        button.setLayoutParams(params);
        button.setPadding(dp(12), dp(12), dp(12), dp(12));
        return button;
    }

    private EditText labeledInput(LinearLayout container, String label, String hint, int inputType) {
        TextView text = new TextView(this);
        text.setText(label);
        text.setTextColor(0xFF4D5C53);
        text.setPadding(0, dp(8), 0, dp(4));
        container.addView(text);

        EditText input = new EditText(this);
        input.setHint(hint);
        input.setInputType(inputType);
        input.setSingleLine(true);
        input.setBackground(hairlineCard(0xFFFFFFFF, dp(12)));
        input.setPadding(dp(12), dp(12), dp(12), dp(12));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        params.bottomMargin = dp(6);
        input.setLayoutParams(params);
        container.addView(input);
        return input;
    }

    private void testPlatformConnection() {
        GatewayConfig.Validation validation = GatewayConfig.validate(
                apiUrl.getText().toString(),
                patientId.getText().toString()
        );
        if (!validation.valid) {
            renderStatus(validation.message);
            return;
        }
        if (platformGateway == null) {
            renderStatus("加密队列不可用，无法测试上传。");
            return;
        }
        persistPlatformConfiguration(validation);
        String token = apiToken.getText().toString().trim();
        if (recording && thighConnected && shankConnected) {
            renderStatus("正在重新验证平台配置并恢复网页上传…");
            platformGateway.start(validation.baseUrl, validation.patientId, token);
            return;
        }
        renderStatus("正在验证平台、Bearer Token 与患者 ID…");
        platformGateway.testConnection(
                validation.baseUrl,
                validation.patientId,
                token
        );
    }

    private void startSession() {
        if (starting || stopInProgress.get()) return;
        if (trial != null) endTrial();
        if (stop.isEnabled()) {
            return;
        }
        if (platformGateway != null && platformGateway.isDraining()) {
            renderStatus("上一次训练仍在补传并关闭平台会话，请等待“平台会话已可靠关闭”后再开始。");
            return;
        }
        if (evidenceStore == null) {
            renderStatus("本地证据存储不可用，已阻止采集，避免产生不可追溯数据。");
            return;
        }
        if (connectedThighAddress.isEmpty() && connectedShankAddress.isEmpty()) {
            selectPage(0);
            pages[0].smoothScrollTo(0, 0);
            renderStatus("请先扫描并连接至少一只传感器。");
            return;
        }
        // History and capture share the store monitor. Never wait for an export on the UI thread.
        starting = true;
        start.setEnabled(false);
        String subject = patientId.getText().toString();
        GatewayConfig.Validation validation = GatewayConfig.validate(apiUrl.getText().toString(), subject);
        String token = apiToken.getText().toString().trim();
        sessionState.setText("正在准备本地采集…");
        evidenceWorker.execute(() -> {
            try {
                LocalEvidenceStore.Summary summary = evidenceStore.start(subject, BuildConfig.VERSION_NAME);
                runOnUiThread(() -> {
                    if (isDestroyed() || isFinishing()) return;
                    starting = false;
                    renderEvidenceSummary(summary);
                    completeStart(validation, token);
                });
            } catch (Exception error) {
                runOnUiThread(() -> {
                    starting = false;
                    start.setEnabled(true);
                    sessionState.setText("无法开始本地采集");
                    renderStatus("无法开始本地采集" + detail(error));
                });
            }
        });
    }

    private void completeStart(GatewayConfig.Validation validation, String token) {
        boolean uploadEnabled = validation.valid && platformGateway != null;
        if (uploadEnabled) {
            persistPlatformConfiguration(validation, token);
            platformGateway.start(validation.baseUrl, validation.patientId, token);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        start.setEnabled(false);
        stop.setEnabled(true);
        exportEvidence.setEnabled(false);
        sessionState.setText(uploadEnabled
                ? "训练状态：正在记录并同步网页"
                : "训练状态：正在保存到手机（未配置网页同步）");
        sessionState.setTextColor(0xFF27684D);
        sessionState.setBackground(hairlineCard(0xFFE6F2EA, dp(16)));
        renderStatus(uploadEnabled
                ? "训练已开始。每帧会先保存在手机，收到服务器一致性回执后才标记为已同步。"
                : "训练已开始。真实样本正在手机加密保存，结束后可导出证据包。");
        syncState.setText(uploadEnabled
                ? "网页同步：正在等待首个服务器确认样本…"
                : "网页同步：未启用，数据仅保存在本机。");
    }

    private void stopSession() {
        if (!stopInProgress.compareAndSet(false, true)) {
            return;
        }
        stop.setEnabled(false);
        if (evidenceStore == null) {
            renderStatus("本地证据存储不可用，无法封存任务。");
            stop.setEnabled(true);
            stopInProgress.set(false);
            return;
        }
        if (platformGateway != null) platformGateway.stop();
        sessionState.setText("采集状态：正在后台封存，请稍候…");
        renderStatus("正在后台封存本次训练；界面不会因样本较多而卡住。");
        evidenceWorker.execute(() -> {
            try {
                LocalEvidenceStore.Summary summary = evidenceStore.finish("USER_FINISHED");
                runOnUiThread(() -> {
                    renderEvidenceSummary(summary);
                    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    start.setEnabled(platformGateway == null || !platformGateway.isDraining());
                    stop.setEnabled(false);
                    sessionState.setText("采集状态：本地任务已结束（仍可预览实时数据）");
                    sessionState.setTextColor(0xFF6F4C1C);
                    sessionState.setBackground(hairlineCard(0xFFFBF1DD, dp(16)));
                    renderStatus("本地任务已封存。可导出证据包，网页端会继续完成剩余同步。");
                    stopInProgress.set(false);
                });
            } catch (Exception error) {
                runOnUiThread(() -> {
                    exportEvidence.setEnabled(false);
                    sessionState.setText("采集状态：封存失败，请再次点击结束本地任务");
                    sessionState.setTextColor(0xFFB04338);
                    sessionState.setBackground(hairlineCard(0xFFFBECEB, dp(16)));
                    renderStatus("结束任务时封存证据失败，数据仍保留在加密存储中，请重试" + detail(error));
                    stop.setEnabled(true);
                    stopInProgress.set(false);
                });
            }
        });
    }

    private static String formatStorage(long bytes) {
        if (bytes < 1024) return bytes + " B";
        if (bytes < 1024 * 1024) return String.format(Locale.ROOT, "%.1f KB", bytes / 1024.0);
        return String.format(Locale.ROOT, "%.1f MB", bytes / (1024.0 * 1024));
    }

    private void refreshHistory() {
        if (evidenceStore == null) {
            historyTotal.setText("本地证据存储不可用，无法读取历史任务。");
            return;
        }
        if (evidenceWorker.isShutdown()) return;
        int version = ++historyVersion;
        evidenceWorker.execute(() -> {
            try {
                List<LocalEvidenceStore.Summary> sessions = evidenceStore.listSessions();
                String total = "共 " + sessions.size() + " 个任务  ·  占用 "
                        + formatStorage(evidenceStore.totalStorageBytes());
                SimpleDateFormat date = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.CHINA);
                String[] descriptions = new String[sessions.size()];
                for (int i = 0; i < sessions.size(); i++) {
                    LocalEvidenceStore.Summary item = sessions.get(i);
                    String state = "ACTIVE".equals(item.status) ? "进行中"
                            : "COMPLETED".equals(item.status) ? "已结束" : "状态未知";
                    String time = item.startedAtMs > 0 ? date.format(new Date(item.startedAtMs)) : "未知";
                    descriptions[i] = state + "  ·  开始时间 " + time
                            + "\n样本 " + item.sampleCount + "  ·  事件 " + item.eventCount
                            + "  ·  " + formatStorage(item.storageBytes);
                }
                runOnUiThread(() -> {
                    if (isDestroyed() || isFinishing() || version != historyVersion) return;
                    historyTotal.setText(total);
                    historyRows.removeAllViews();
                    if (sessions.isEmpty()) {
                        historyRows.addView(label("暂无本机历史任务，开始训练后可在这里查看。", 14, INK));
                    } else {
                        appendHistoryRows(version, sessions, descriptions, 0);
                    }
                });
            } catch (Exception error) {
                runOnUiThread(() -> {
                    if (version != historyVersion || isDestroyed()) return;
                    historyRows.removeAllViews();
                    historyTotal.setText("读取历史任务失败，请重新打开记录页重试。" + detail(error));
                });
            }
        });
    }

    private void appendHistoryRows(int version, List<LocalEvidenceStore.Summary> sessions,
                                   String[] descriptions, int offset) {
        if (version != historyVersion || isDestroyed() || isFinishing()) return;
        int end = Math.min(offset + 6, sessions.size());
        for (int i = offset; i < end; i++) {
            LocalEvidenceStore.Summary item = sessions.get(i);
            String description = descriptions[i];
            TextView summary = label(description, 14, INK);
            summary.setPadding(dp(3), dp(14), dp(3), dp(6));
            historyRows.addView(summary);
            LinearLayout actions = new LinearLayout(this);
            actions.addView(actionButton("导出", 0xFF33443B,
                    v -> exportEvidencePackage(item.sessionId)), weightedButton());
            Button delete = actionButton("删除", 0xFFB04338, v -> new AlertDialog.Builder(this)
                    .setTitle("删除本机任务？")
                    .setMessage(description + "\n\n任务记录和导出缓存将被删除，无法恢复。")
                    .setNegativeButton("取消", null)
                    .setPositiveButton("确认删除", (dialog, which) -> deleteHistory(item.sessionId))
                    .show());
            delete.setEnabled("COMPLETED".equals(item.status));
            actions.addView(delete, weightedButton());
            historyRows.addView(actions);
        }
        if (end < sessions.size()) {
            historyRows.postOnAnimation(() -> appendHistoryRows(version, sessions, descriptions, end));
        }
    }

    private void showEvidenceError(String title, String reason) {
        if (isDestroyed() || isFinishing()) return;
        new AlertDialog.Builder(this).setTitle(title).setMessage(reason)
                .setPositiveButton("知道了", null).show();
    }

    private void deleteHistory(String sessionId) {
        evidenceWorker.execute(() -> {
            try {
                evidenceStore.deleteSession(sessionId);
                renderEvidenceSummary(evidenceStore.latestSummary());
                renderStatus("本机任务已删除。");
            } catch (Exception error) {
                runOnUiThread(() -> showEvidenceError("删除或更新本机任务失败",
                        "请检查任务状态和本机文件" + detail(error)));
            } finally {
                runOnUiThread(this::refreshHistory);
            }
        });
    }

    private void exportLatestEvidence() {
        exportEvidencePackage(null);
    }

    private void exportEvidencePackage(String sessionId) {
        if (!exportInProgress.compareAndSet(false, true)) {
            renderStatus("正在导出证据包，请稍候。");
            return;
        }
        exportEvidence.setEnabled(false);
        renderStatus("正在后台生成证据包；样本较多时可能需要几秒，请勿重复点击。");
        evidenceWorker.execute(() -> {
            try {
                File file = sessionId == null ? evidenceStore.exportLatest()
                        : evidenceStore.exportSessionToCache(sessionId);
                Intent share = new Intent(Intent.ACTION_SEND);
                share.setType("application/json");
                share.putExtra(Intent.EXTRA_STREAM,
                        FileProvider.getUriForFile(this, BuildConfig.APPLICATION_ID + ".fileprovider", file));
                share.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                runOnUiThread(() -> {
                    if (isDestroyed() || isFinishing()) return;
                    try {
                        startActivity(Intent.createChooser(share, "导出 TKA 本地证据包"));
                        renderStatus("证据包已生成：" + file.getName());
                    } catch (RuntimeException error) {
                        showEvidenceError("分享失败", "无法打开系统分享窗口，请检查可用的分享应用。" + detail(error));
                    }
                });
            } catch (Exception error) {
                runOnUiThread(() -> showEvidenceError("证据包导出失败",
                        "无法生成分享文件，请检查任务文件是否完整及缓存空间是否充足。" + detail(error)));
            } finally {
                runOnUiThread(() -> {
                    exportInProgress.set(false);
                    exportEvidence.setEnabled(latestId != null && !recording);
                });
            }
        });
    }

    private void queueEvidenceSample(SensorSample sample) {
        if (!recording || evidenceWorker.isShutdown()) return;
        evidenceWorker.execute(() -> {
            try {
                LocalEvidenceStore.Summary summary = evidenceStore.accept(sample, this::renderStatus);
                if (summary == null || (lastQueuedSummary != null
                        && summary.sessionId.equals(lastQueuedSummary.sessionId)
                        && summary.sampleCount == lastQueuedSummary.sampleCount
                        && summary.eventCount == lastQueuedSummary.eventCount)) return;
                lastQueuedSummary = summary;
                renderEvidenceSummary(summary);
            } catch (Exception error) {
                runOnUiThread(() -> renderStatus("真实样本无法写入本地证据包" + detail(error)));
            }
        });
    }

    private void restoreConfiguration() {
        apiUrl.setText(preferences.getString("apiUrl", "https://www.dorianaistudio.cloud"));
        patientId.setText(preferences.getString("patientId", ""));
        if (securePreferences != null) {
            apiToken.setText(securePreferences.getString("apiToken", ""));
        }
    }

    private void persistPlatformConfiguration(GatewayConfig.Validation validation) {
        persistPlatformConfiguration(validation, apiToken.getText().toString().trim());
    }

    private void persistPlatformConfiguration(GatewayConfig.Validation validation, String token) {
        preferences.edit()
                .putString("apiUrl", validation.baseUrl)
                .putString("patientId", validation.patientId)
                .apply();
        if (securePreferences != null) {
            securePreferences.edit().putString("apiToken", token).apply();
        }
    }

    private void runReadinessCheck() {
        boolean supportsBle = getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE);
        BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
        boolean bluetoothEnabled = adapter != null && adapter.isEnabled();
        boolean permissionsGranted = false;
        try {
            permissionsGranted = WitBluetoothManager.checkPermissions(this);
        } catch (Throwable error) {
            bleInitializationFailure = describe(error);
        }
        boolean locationEnabled = LocationServices.isEnabled(this);
        GatewayConfig.Validation configuration = GatewayConfig.validate(
                apiUrl.getText().toString(),
                patientId.getText().toString()
        );
        renderStatus(GatewayReadiness.report(
                BuildConfig.VERSION_NAME,
                supportsBle,
                bluetoothEnabled,
                permissionsGranted,
                locationEnabled,
                platformGateway != null,
                configuration
        ) + (bleInitializationFailure == null ? "" : "\n蓝牙 SDK：初始化失败 - " + bleInitializationFailure));
    }

    private void addDiscoveredDevice(String address, String name) {
        if (!renderedDevices.add(address)) {
            return;
        }
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.VERTICAL);
        row.setBackground(hairlineCard(0xFFFFFFFF, dp(16)));
        row.setPadding(dp(12), dp(12), dp(12), dp(12));
        LinearLayout.LayoutParams rowParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        rowParams.bottomMargin = dp(8);
        row.setLayoutParams(rowParams);

        TextView label = new TextView(this);
        label.setText(name + "\n" + address);
        label.setTextIsSelectable(true);
        label.setTextColor(0xFF12211C);
        label.setTypeface(Typeface.DEFAULT_BOLD);
        row.addView(label);

        LinearLayout actions = new LinearLayout(this);
        actions.setGravity(Gravity.START);
        actions.setPadding(0, dp(8), 0, 0);
        Button thigh = actionButton("设为大腿", 0xFF497A62, view -> {
            if (!requireBleGateway()) {
                return;
            }
            if (address.equals(shankPreview.address)) {
                shankPreview.assign("");
                connectedShankAddress = "";
                shankConnected = false;
                shankPanel.markDisconnected();
            }
            connectedThighAddress = address;
            thighPreview.assign(address);
            thighConnected = false;
            thighPanel.markConnecting(name, address);
            updateLinkState();
            bleGateway.assignAndConnect(address, SensorPlacement.THIGH);
            renderStatus("正在连接大腿传感器：" + name);
        });
        actions.addView(thigh, weightedButton());
        Button shank = actionButton("设为小腿", 0xFF2F6076, view -> {
            if (!requireBleGateway()) {
                return;
            }
            if (address.equals(thighPreview.address)) {
                thighPreview.assign("");
                connectedThighAddress = "";
                thighConnected = false;
                thighPanel.markDisconnected();
            }
            connectedShankAddress = address;
            shankPreview.assign(address);
            shankConnected = false;
            shankPanel.markConnecting(name, address);
            updateLinkState();
            bleGateway.assignAndConnect(address, SensorPlacement.SHANK);
            renderStatus("正在连接小腿传感器：" + name);
        });
        actions.addView(shank, weightedButton());
        row.addView(actions);
        devices.addView(row);
    }

    private void handleConnectionChanged(String address, boolean connected) {
        if ((recording || starting) && !evidenceWorker.isShutdown()) {
            evidenceWorker.execute(() -> {
                try {
                    if (evidenceStore.isActive()) renderEvidenceSummary(evidenceStore.recordConnectionEvent(address, connected));
                } catch (Exception error) {
                    renderStatus("连接事件无法写入证据包" + detail(error));
                }
            });
        }
        if (address.equals(thighPreview.address)) {
            thighConnected = connected;
            if (connected) {
                connectedThighAddress = address;
                thighPanel.markConnected("大腿传感器", address);
            } else {
                thighPreview.reset();
                thighPanel.markDisconnected();
                connectedThighAddress = "";
            }
        }
        if (address.equals(shankPreview.address)) {
            shankConnected = connected;
            if (connected) {
                connectedShankAddress = address;
                shankPanel.markConnected("小腿传感器", address);
            } else {
                shankPreview.reset();
                shankPanel.markDisconnected();
                connectedShankAddress = "";
            }
        }
        updateLinkState();
        renderStatus(address + (connected ? " 已连接，正在准备实时上传…" : " 已断开"));
        if (connected) {
            maybeStartAfterDualConnection();
        }
    }

    private void updateLinkState() {
        int count = (thighConnected ? 1 : 0) + (shankConnected ? 1 : 0);
        linkState.setText(count == 2 ? "已连接 2 / 2" : count == 1 ? "已连接 1 / 2"
                : connectedThighAddress.isEmpty() && connectedShankAddress.isEmpty() ? "连接传感器" : "正在连接");
        upperLabel.setText(thighConnected ? "大腿   已连接" : "大腿   未连接");
        lowerLabel.setText(shankConnected ? "小腿   已连接" : "小腿   未连接");
        upperLabel.setTextColor(thighConnected ? MINT : 0xFFCCE4DF);
        lowerLabel.setTextColor(shankConnected ? MINT : 0xFFCCE4DF);
        fitDiagram.setConnected(thighConnected, shankConnected);
    }

    private void handlePlacementRevisionChanged(long revision) {
        // The SDK stamps both placements with the same revision.
        previewRevision = revision;
        thighPreview.reset();
        shankPreview.reset();
        thighPanel.clearImuFault();
        thighPanel.clearMountingAxisHint();
        shankPanel.clearImuFault();
        shankPanel.clearMountingAxisHint();
        if (platformGateway != null) {
            platformGateway.onPlacementRevisionChanged(revision);
        }
        if ((recording || starting) && !evidenceWorker.isShutdown()) {
            String subject = patientId.getText().toString();
            evidenceWorker.execute(() -> {
                try {
                    if (!evidenceStore.isActive()) return;
                    renderEvidenceSummary(evidenceStore.finish("PLACEMENT_CHANGED"));
                    renderEvidenceSummary(evidenceStore.start(subject, BuildConfig.VERSION_NAME));
                } catch (Exception error) {
                    renderStatus("佩戴位置已更新，但本地任务切换失败" + detail(error));
                }
            });
        }
        syncState.setText(
                "网页同步：佩戴位置版本 " + revision
                        + "\n旧任务已隔离，新帧将重新绑定大腿/小腿"
                        + "\n等待双路服务器回执…"
        );
    }

    private void maybeStartAfterDualConnection() {
        if (trial != null) return;
        if (!thighConnected || !shankConnected) return;
        GatewayConfig.Validation validation = GatewayConfig.validate(
                apiUrl.getText().toString(),
                patientId.getText().toString()
        );
        if (!validation.valid) {
            syncState.setText("网页同步：双传感器已连接，但平台配置不完整。请展开平台设置填写正式域名与患者 ID。");
            platformSettings.setVisibility(View.VISIBLE);
            toggleSettings.setText("收起平台设置");
            selectPage(2);
            renderStatus(validation.message);
            return;
        }
        if (stop.isEnabled()) {
            if (platformGateway == null || platformGateway.isStartRequested()) {
                return;
            }
            persistPlatformConfiguration(validation);
            syncState.setText("网页同步：双路已恢复，正在重新验证患者与 Token…");
            platformGateway.start(
                    validation.baseUrl,
                    validation.patientId,
                    apiToken.getText().toString().trim()
            );
            return;
        }
        startSession();
    }

    private LinearLayout.LayoutParams weightedButton() {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1);
        params.setMargins(dp(3), 0, dp(3), 0);
        return params;
    }

    private void renderStatus(String message) {
        runOnUiThread(() -> {
            status.setText(message);
            recordStatus.setText(message);
        });
    }

    private void renderUploadReceipt(UploadReceipt receipt) {
        runOnUiThread(() -> {
            String location = receipt.placement == SensorPlacement.THIGH ? "大腿" : "小腿";
            syncState.setText(
                    "上次服务器回执 · 数据一致"
                            + "\n" + location + "样本 #" + receipt.captureSequence
                            + " · 编号 …" + receipt.shortId()
                            + "\n手机采集 → 服务器 " + receipt.ingestLatencyMs + " ms"
            );
            syncState.setTextColor(receipt.ingestLatencyMs <= 2_000L ? 0xFF27684D : 0xFFB04338);
            syncState.setBackground(hairlineCard(
                    receipt.ingestLatencyMs <= 2_000L ? 0xFFE6F2EA : 0xFFFBECEB,
                    dp(14)
            ));
        });
    }

    // UI-thread only. Each side has its own latch, independent of evidence sessions.
    private static final class Preview {
        String address = "";
        long lastRender;
        ImuHealthDetector health = new ImuHealthDetector();
        MountingAxisHint axis = new MountingAxisHint();
        final EnumSet<ImuHealthDetector.Code> faults = EnumSet.noneOf(ImuHealthDetector.Code.class);

        void assign(String address) {
            this.address = address;
            reset();
        }

        void reset() {
            lastRender = 0;
            health = new ImuHealthDetector();
            axis = new MountingAxisHint();
            faults.clear();
        }

        boolean inspectAndShouldRender(SensorSample sample, LiveSensorPanel panel) {
            if (faults.addAll(health.inspect(sample))) {
                StringBuilder message = new StringBuilder("IMU 故障");
                for (ImuHealthDetector.Code fault : faults) message.append(" · ").append(fault.title);
                panel.showImuFault(message.toString());
            }
            String hint = axis.inspect(sample);
            if (hint == null) panel.clearMountingAxisHint();
            else panel.showMountingAxisHint(hint);

            long now = System.currentTimeMillis();
            if (now - lastRender < 100L) return false;
            lastRender = now;
            return true;
        }
    }

    private void renderLiveReading(SensorSample sample) {
        runOnUiThread(() -> {
            if (previewRevision >= 0 && sample.placementRevision != previewRevision) return;
            boolean connectionStateChanged = false;
            if (sample.placement == SensorPlacement.THIGH) {
                if (!sample.deviceName.equals(thighPreview.address)) return;
                if (connectedThighAddress.isEmpty()) connectedThighAddress = sample.deviceName;
                liveSampleCount += 1;
                if (!thighConnected) {
                    thighConnected = true;
                    connectionStateChanged = true;
                    thighPanel.markConnected("大腿传感器", sample.deviceName);
                }
                if (!thighPreview.inspectAndShouldRender(sample, thighPanel)) return;
                thighPanel.update(sample, false);
            } else {
                if (!sample.deviceName.equals(shankPreview.address)) return;
                if (connectedShankAddress.isEmpty()) connectedShankAddress = sample.deviceName;
                liveSampleCount += 1;
                if (!shankConnected) {
                    shankConnected = true;
                    connectionStateChanged = true;
                    shankPanel.markConnected("小腿传感器", sample.deviceName);
                }
                if (!shankPreview.inspectAndShouldRender(sample, shankPanel)) return;
                shankPanel.update(sample, false);
            }
            if (connectionStateChanged) {
                updateLinkState();
                maybeStartAfterDualConnection();
            }
            sampleSummary.setText(
                    "实时帧数：" + liveSampleCount
                            + "\n最新设备：" + sample.deviceName
                            + "\n部位：" + (sample.placement == SensorPlacement.THIGH ? "大腿" : "小腿")
                            + "\n角度(°)：X " + format(sample.roll)
                            + "  Y " + format(sample.pitch)
                            + "  Z " + format(sample.yaw)
                            + "\n传感器电量：" + (sample.batteryLevel == null ? "设备暂未返回" : sample.batteryLevel + "%")
            );
            if (stop.isEnabled()) {
                sessionState.setText("正在记录   ·   " + liveSampleCount + " 帧");
            }
        });
    }

    private void renderEvidenceSummary(LocalEvidenceStore.Summary summary) {
        runOnUiThread(() -> {
            if (isDestroyed() || isFinishing()) return;
            boolean active = summary != null && "ACTIVE".equals(summary.status);
            boolean changed = summary != null && (!summary.sessionId.equals(latestId) || active != recording);
            recording = active;
            latestId = summary == null ? null : summary.sessionId;
            if (changed && pages[2].getVisibility() == View.VISIBLE) refreshHistory();
            if (summary == null) {
                localEvidenceState.setText("本地证据：暂无任务。连接 BT50 后即可开始。");
                exportEvidence.setEnabled(false);
                return;
            }
            localEvidenceState.setText(
                    "本地证据：" + summary.status
                            + "\n任务：" + summary.sessionId
                            + "\n已保存样本：" + summary.sampleCount
                            + " · 事件：" + summary.eventCount
            );
            exportEvidence.setEnabled(!active && !exportInProgress.get());
        });
    }

    private boolean requireBleGateway() {
        if (bleGateway != null) {
            return true;
        }
        renderStatus("蓝牙 SDK 未就绪，无法执行此操作。请反馈：" + (bleInitializationFailure == null ? "初始化未完成" : bleInitializationFailure));
        return false;
    }

    private static GradientDrawable rounded(int color, int radius) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(color);
        drawable.setCornerRadius(radius);
        return drawable;
    }

    /** 发丝描边卡片：比纯色块多一层「印刷品」的克制感。 */
    private GradientDrawable hairlineCard(int color, int radius) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(color);
        drawable.setCornerRadius(radius);
        drawable.setStroke(dp(1), 0x1712211C);
        return drawable;
    }

    private static GradientDrawable gradient(int start, int end, int radius) {
        GradientDrawable drawable = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{start, end}
        );
        drawable.setCornerRadius(radius);
        return drawable;
    }

    private static String format(double value) {
        return String.format(Locale.US, "%+.2f", value);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private static String detail(Exception error) {
        if (error == null || error.getMessage() == null || error.getMessage().isEmpty()) {
            return "";
        }
        return "：" + error.getMessage();
    }

    private static String describe(Throwable error) {
        String message = error.getMessage();
        return error.getClass().getSimpleName() + (message == null || message.isEmpty() ? "" : "：" + message);
    }
}
