package cn.tkarehab.gateway;

import android.content.Context;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.Locale;

/**
 * Official-app style live sensor card with:
 * - 3D attitude cube
 * - Acc / Gyro / Angle numeric grid
 * - scrolling waveforms
 */
final class LiveSensorPanel {
    private final String placementLabel;
    private final int accentColor;
    private final TextView title;
    private final TextView subtitle;
    private final TextView meta;
    private final TextView imuFault;
    private final TextView mountingAxisHint;
    private final MetricRow acceleration;
    private final MetricRow gyroscope;
    private final MetricRow angle;
    private final AttitudeCubeView cube;
    private final WaveformView angleWave;
    private final WaveformView accWave;
    private final WaveformView gyroWave;
    private final LinearLayout root;
    private final LinearLayout advancedContent;
    private int sampleCount;
    private long lastRenderAtMs;
    private String connectedAddress = "";
    private boolean receiving;
    private boolean showDetails;

    LiveSensorPanel(Context context, String placementLabel, int accentColor) {
        this.placementLabel = placementLabel;
        this.accentColor = accentColor;
        int padding = dp(context, 12);

        root = new LinearLayout(context);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackground(hairlineCard(0xFFFFFFFF, dp(context, 20)));
        root.setPadding(padding, padding, padding, padding);
        root.setElevation(dp(context, 1));

        LinearLayout header = new LinearLayout(context);
        header.setOrientation(LinearLayout.VERTICAL);
        header.setBackground(cardBackground(accentColor, dp(context, 14)));
        header.setPadding(dp(context, 14), dp(context, 10), dp(context, 14), dp(context, 10));

        title = new TextView(context);
        title.setText(placementLabel + "   ·   未连接");
        title.setTextColor(0xFFFFFFFF);
        title.setTextSize(18);
        title.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        header.addView(title);

        subtitle = new TextView(context);
        subtitle.setText("等待分配传感器");
        subtitle.setTextColor(0xE6FFFFFF);
        subtitle.setTextSize(13);
        header.addView(subtitle);

        meta = new TextView(context);
        meta.setText("等待实时姿态");
        meta.setTextColor(0xCCFFFFFF);
        meta.setTextSize(12);
        meta.setPadding(0, dp(context, 4), 0, 0);
        header.addView(meta);
        root.addView(header);
        imuFault = addBanner(context, 0xFFB42318, 0xFFFFFFFF);
        mountingAxisHint = addBanner(context, 0xFFFFE6A3, 0xFF683800);

        cube = new AttitudeCubeView(context);
        cube.setAccent(accentColor);
        cube.setVisibility(View.GONE);
        LinearLayout.LayoutParams cubeParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(context, 190)
        );
        cubeParams.topMargin = dp(context, 10);
        cube.setLayoutParams(cubeParams);
        root.addView(cube);

        advancedContent = new LinearLayout(context);
        advancedContent.setOrientation(LinearLayout.VERTICAL);
        acceleration = addMetricBlock(context, advancedContent, "身体移动（加速度，g）", 0xFF2F6076);
        gyroscope = addMetricBlock(context, advancedContent, "转动速度（角速度，°/s）", 0xFF27684D);
        angle = addMetricBlock(context, advancedContent, "佩戴姿态（角度，°）", 0xFF8F6427);

        advancedContent.addView(sectionLabel(context, "专业数据曲线"));
        angleWave = addWave(context, advancedContent, "佩戴姿态", "°", 180f);
        accWave = addWave(context, advancedContent, "身体移动", "g", 4f);
        gyroWave = addWave(context, advancedContent, "转动速度", "°/s", 500f);
        advancedContent.setVisibility(View.GONE);
        root.addView(advancedContent);

        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        params.bottomMargin = dp(context, 14);
        root.setLayoutParams(params);
    }

    View view() {
        return root;
    }

    void setAdvancedVisible(boolean visible) {
        showDetails = visible;
        advancedContent.setVisibility(visible && receiving ? View.VISIBLE : View.GONE);
    }

    void markConnecting(String deviceName, String address) {
        resetStream();
        connectedAddress = address;
        title.setText(placementLabel + " · 正在连接");
        subtitle.setText(deviceName + " · " + address);
        meta.setText("等待设备响应");
    }

    void markConnected(String deviceName, String address) {
        if (!address.equals(connectedAddress)) {
            resetStream();
            connectedAddress = address;
        }
        if (receiving) return;
        title.setText(placementLabel + " · 已连接");
        subtitle.setText(deviceName + " · " + address);
        meta.setText("等待首条数据");
    }

    void markDisconnected() {
        title.setText(placementLabel + " · 未连接");
        subtitle.setText("等待分配传感器");
        meta.setText("等待实时姿态");
        resetStream();
        connectedAddress = "";
    }

    private TextView addBanner(Context context, int background, int foreground) {
        TextView banner = new TextView(context);
        banner.setBackground(cardBackground(background, dp(context, 10)));
        banner.setTextColor(foreground);
        banner.setTextSize(15);
        banner.setTypeface(Typeface.DEFAULT_BOLD);
        int inset = dp(context, 10);
        banner.setPadding(inset, inset, inset, inset);
        banner.setVisibility(View.GONE);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        params.topMargin = dp(context, 8);
        root.addView(banner, params);
        return banner;
    }

    void showImuFault(String message) {
        imuFault.setText(message);
        imuFault.setVisibility(View.VISIBLE);
    }

    void clearImuFault() {
        imuFault.setVisibility(View.GONE);
    }

    void showMountingAxisHint(String message) {
        if (!message.contentEquals(mountingAxisHint.getText())) mountingAxisHint.setText(message);
        mountingAxisHint.setVisibility(View.VISIBLE);
    }

    void clearMountingAxisHint() {
        mountingAxisHint.setVisibility(View.GONE);
    }

    private void resetStream() {
        clearImuFault();
        clearMountingAxisHint();
        sampleCount = 0;
        lastRenderAtMs = 0L;
        receiving = false;
        cube.setVisibility(View.GONE);
        advancedContent.setVisibility(View.GONE);
        acceleration.setValues(0, 0, 0);
        gyroscope.setValues(0, 0, 0);
        angle.setValues(0, 0, 0);
        cube.setAttitude(0, 0, 0);
        angleWave.clear();
        accWave.clear();
        gyroWave.clear();
    }

    void update(SensorSample sample, boolean force) {
        sampleCount += 1;
        long now = System.currentTimeMillis();
        if (!force && now - lastRenderAtMs < 50L && sampleCount > 1) {
            // Keep waveform dense, but avoid over-invalidating text every packet.
        }
        boolean renderUi = force || now - lastRenderAtMs >= 100L || sampleCount <= 2;
        if (!renderUi) return;
        lastRenderAtMs = now;
        if (!receiving || !sample.deviceName.equals(connectedAddress)) {
            receiving = true;
            cube.setVisibility(View.VISIBLE);
            advancedContent.setVisibility(showDetails ? View.VISIBLE : View.GONE);
            connectedAddress = sample.deviceName;
            title.setText(placementLabel + " · 接收中");
            subtitle.setText(sample.deviceName);
        }
        meta.setText(
                "帧数：" + sampleCount
                        + "    刷新：" + formatTime(sample.recordedAtMs)
                        + "    电量：" + (sample.batteryLevel == null ? "--" : sample.batteryLevel + "%")
        );
        acceleration.setValues(sample.ax, sample.ay, sample.az);
        gyroscope.setValues(sample.gx, sample.gy, sample.gz);
        angle.setValues(sample.roll, sample.pitch, sample.yaw);
        cube.setAttitude(sample.roll, sample.pitch, sample.yaw);

        // Rendering is capped at 10 Hz; acquisition and upload retain every SDK frame.
        angleWave.push((float) sample.roll, (float) sample.pitch, (float) sample.yaw);
        accWave.push((float) sample.ax, (float) sample.ay, (float) sample.az);
        gyroWave.push((float) sample.gx, (float) sample.gy, (float) sample.gz);
    }

    void showSoftwareZero() {
        angle.setValues(0, 0, 0);
        cube.setAttitude(0, 0, 0);
        meta.setText("软件归零已保存 · 等待下一帧");
    }

    private static WaveformView addWave(
            Context context,
            LinearLayout parent,
            String title,
            String unit,
            float fixedRange
    ) {
        WaveformView wave = new WaveformView(context);
        wave.configure(title, unit, fixedRange);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(context, 140)
        );
        params.bottomMargin = dp(context, 8);
        wave.setLayoutParams(params);
        parent.addView(wave);
        return wave;
    }

    private static TextView sectionLabel(Context context, String text) {
        TextView heading = new TextView(context);
        heading.setText(text);
        heading.setTextColor(0xFF576860);
        heading.setTextSize(14);
        heading.setTypeface(Typeface.DEFAULT_BOLD);
        heading.setPadding(0, dp(context, 10), 0, dp(context, 4));
        return heading;
    }

    private static MetricRow addMetricBlock(Context context, LinearLayout parent, String label, int valueColor) {
        parent.addView(sectionLabel(context, label));
        MetricRow row = new MetricRow(context, valueColor);
        parent.addView(row.view);
        return row;
    }

    private static GradientDrawable cardBackground(int color, int radius) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(color);
        drawable.setCornerRadius(radius);
        return drawable;
    }

    /** 发丝描边卡片：与主界面横幅同一材质语言。 */
    private static GradientDrawable hairlineCard(int color, int radius) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(color);
        drawable.setCornerRadius(radius);
        drawable.setStroke(1, 0x1712211C);
        return drawable;
    }

    /** 部位卡头部：accent 到深墨的斜向渐变，呼应网页端 panel-ink。 */
    private static GradientDrawable headerGradient(int accent, int radius) {
        GradientDrawable drawable = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{accent, darken(accent, 0.62f)}
        );
        drawable.setCornerRadius(radius);
        return drawable;
    }

    private static int darken(int color, float factor) {
        int a = (color >>> 24) & 0xFF;
        int r = (int) (((color >>> 16) & 0xFF) * factor);
        int g = (int) (((color >>> 8) & 0xFF) * factor);
        int b = (int) ((color & 0xFF) * factor);
        return (a << 24) | (r << 16) | (g << 8) | b;
    }

    private static String formatTime(long epochMs) {
        return new java.text.SimpleDateFormat("HH:mm:ss.SSS", Locale.US)
                .format(new java.util.Date(epochMs));
    }

    private static int dp(Context context, int value) {
        return Math.round(value * context.getResources().getDisplayMetrics().density);
    }

    private static final class MetricRow {
        final LinearLayout view;
        private final TextView x;
        private final TextView y;
        private final TextView z;

        MetricRow(Context context, int valueColor) {
            view = new LinearLayout(context);
            view.setOrientation(LinearLayout.HORIZONTAL);
            view.setBackground(cardBackground(0xFFF1F6F5, dp(context, 12)));
            view.setPadding(dp(context, 8), dp(context, 10), dp(context, 8), dp(context, 10));

            x = axis(context, "X", valueColor);
            y = axis(context, "Y", valueColor);
            z = axis(context, "Z", valueColor);
            view.addView(wrap(context, x));
            view.addView(wrap(context, y));
            view.addView(wrap(context, z));
            setValues(0, 0, 0);
        }

        void setValues(double xv, double yv, double zv) {
            x.setText(format(xv));
            y.setText(format(yv));
            z.setText(format(zv));
        }

        private static TextView axis(Context context, String axis, int valueColor) {
            TextView value = new TextView(context);
            value.setTextColor(valueColor);
            value.setTextSize(15);
            value.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
            value.setGravity(Gravity.CENTER);
            value.setTag(axis);
            return value;
        }

        private static LinearLayout wrap(Context context, TextView value) {
            LinearLayout column = new LinearLayout(context);
            column.setOrientation(LinearLayout.VERTICAL);
            column.setGravity(Gravity.CENTER_HORIZONTAL);
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1);
            column.setLayoutParams(params);

            TextView axis = new TextView(context);
            axis.setText(String.valueOf(value.getTag()));
            axis.setTextColor(0xFF61716A);
            axis.setTextSize(12);
            axis.setGravity(Gravity.CENTER);
            column.addView(axis);
            column.addView(value);
            return column;
        }

        private static String format(double value) {
            return String.format(Locale.US, "%+.2f", value);
        }
    }
}
