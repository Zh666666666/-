package cn.tkarehab.gateway;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.view.View;
import androidx.core.graphics.PathParser;

/** Placement illustration, never a measured joint angle. */
final class FitDiagram extends View {
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF band = new RectF(-22, -9, 22, 9);
    private final RectF sensor = new RectF(-9, -11, 9, 11);
    private final Path leg = PathParser.createPathFromPathData(
            "M9 30 Q16 4 46 14 L132 57 Q153 67 145 89 L109 164 L86 157 Q92 113 108 87 L23 67 Q1 58 9 30Z");
    private final Path shade = PathParser.createPathFromPathData(
            "M20 59 L116 79 Q130 82 122 99 L97 160 L86 157 Q92 113 108 87 L23 67Z");
    private final Path shorts = PathParser.createPathFromPathData(
            "M3 30 Q12 1 46 9 L71 21 L50 78 L18 69 Q-2 61 3 30Z");
    private final Path shoe = PathParser.createPathFromPathData(
            "M85 150 L110 158 Q114 169 136 174 Q152 178 146 188 L78 176 Q75 169 85 150Z");
    private boolean thigh, shank;

    FitDiagram(Context context) {
        super(context);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    void setConnected(boolean upper, boolean lower) {
        thigh = upper;
        shank = lower;
        invalidate();
    }

    @Override protected void onDraw(Canvas c) {
        float scale = Math.min(getWidth() / 166f, getHeight() / 200f);
        c.save();
        c.translate((getWidth() - 166 * scale) / 2, (getHeight() - 200 * scale) / 2);
        c.scale(scale, scale);
        paint.setColor(0xFFB0E2D6);
        c.drawPath(leg, paint);
        paint.setColor(0xFF76BFB3);
        c.drawPath(shade, paint);
        paint.setColor(0xFF368A80);
        c.drawPath(shorts, paint);
        paint.setColor(0xFFE1FF99);
        c.drawPath(shoe, paint);
        paint.setStrokeWidth(3);
        c.drawLine(61, 19, 43, 73, paint);
        paint.setColor(0xFF205F59);
        c.drawLine(82, 172, 145, 184, paint);
        c.drawLine(115, 162, 109, 169, paint);
        c.drawLine(122, 166, 117, 172, paint);
        marker(c, 84, 57, -69, thigh);
        marker(c, 114, 119, 21, shank);
        c.restore();
    }

    private void marker(Canvas c, int x, int y, int rotation, boolean connected) {
        c.save();
        c.translate(x, y);
        c.rotate(rotation);
        paint.setColor(0xFF144B49);
        c.drawRoundRect(band, 4, 4, paint);
        paint.setColor(connected ? 0xFFC1FA62 : 0xFFFFFFFF);
        c.drawRoundRect(sensor, 5, 5, paint);
        paint.setColor(0xFF11453E);
        c.drawCircle(0, 0, 5, paint);
        paint.setColor(connected ? 0xFFC1FA62 : 0xFF9FB7B5);
        c.drawCircle(0, 0, 3, paint);
        c.restore();
    }
}
