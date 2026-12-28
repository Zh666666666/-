"""Windows Dual-BLE Gateway for WT9011DCL-BT50 sensors.

Connects concurrently to two WitMotion WT9011DCL-BT50 BLE 5.0 sensors using
Windows native Bluetooth (bleak), performs straight-leg software zeroing matching
the platform's gravity-tilt-v2 + pose-consistency contract, streams real
HARDWARE frames to /api/sensor-samples/batch in real time, and exports a
schema-valid tka-local-evidence/v1 JSON package on stop.

No configuration write commands are sent to the sensors (read-only BLE notify).
"""

from __future__ import annotations

import argparse
import asyncio
import http.client
import json
import threading
import urllib.parse
import math
import signal
import struct
import sys
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from bleak import BleakClient, BleakScanner

NOTIFY_UUID = "0000ffe4-0000-1000-8000-00805f9a34fb"
ANGLE_VERSION = "gravity-tilt-v2"


def iso_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def wrap180(deg: float) -> float:
    while deg > 180.0:
        deg -= 360.0
    while deg < -180.0:
        deg += 360.0
    return round(deg, 3)


def decode_wit_0x61(data: bytes) -> dict[str, float] | None:
    if len(data) < 20 or data[0] != 0x55 or data[1] != 0x61:
        return None
    vals = struct.unpack_from("<9h", data, 2)
    return {
        "ax": round(vals[0] / 32768.0 * 16.0, 4),
        "ay": round(vals[1] / 32768.0 * 16.0, 4),
        "az": round(vals[2] / 32768.0 * 16.0, 4),
        "gx": round(vals[3] / 32768.0 * 2000.0, 3),
        "gy": round(vals[4] / 32768.0 * 2000.0, 3),
        "gz": round(vals[5] / 32768.0 * 2000.0, 3),
        "roll": round(vals[6] / 32768.0 * 180.0, 3),
        "pitch": round(vals[7] / 32768.0 * 180.0, 3),
        "yaw": round(vals[8] / 32768.0 * 180.0, 3),
    }


def iter_wit_0x61_frames(data: bytes):
    offset = 0
    while offset + 20 <= len(data):
        if data[offset] != 0x55:
            offset += 1
            continue
        frame = decode_wit_0x61(data[offset:offset + 20])
        if frame is not None:
            yield frame
        offset += 20  # Skip the entire register response too, including embedded headers.


def is_corrupt_six_axis(frame):
    return (frame["ax"] == frame["ay"] == frame["az"] == 0
            or any(not abs(frame[k]) < 15.8 for k in ("ax", "ay", "az"))
            or any(not abs(frame[k]) < 1980 for k in ("gx", "gy", "gz")))


def rotation(roll, pitch, yaw):
    r, p, y = (math.radians(v) / 2 for v in (roll, pitch, yaw))
    cr, cp, cy = map(math.cos, (r, p, y))
    sr, sp, sy = map(math.sin, (r, p, y))
    return (cr*cp*cy + sr*sp*sy, sr*cp*cy - cr*sp*sy,
            cr*sp*cy + sr*cp*sy, cr*cp*sy - sr*sp*cy)


def angle_deg(a, b):
    return math.degrees(2 * math.acos(min(1, abs(sum(x*y for x, y in zip(a, b))))))


def tilt_change(pose, zero):
    # Inverse baseline times restored orientation, both ZYX with yaw suppressed.
    r, p = zero["roll"], zero["pitch"]
    w, x, y, z = rotation(r, p, 0)
    a, b, c, d = rotation(r + pose["roll"], p + pose["pitch"], 0)
    return (w*a + x*b + y*c + z*d, w*b - x*a - y*d + z*c,
            w*c + x*d - y*a - z*b, w*d - x*c + y*b - z*a)


def gravity_tilt_flexion_deg(thigh_pose, thigh_zero, shank_pose, shank_zero):
    return angle_deg(tilt_change(thigh_pose, thigh_zero), tilt_change(shank_pose, shank_zero))


def circular_mean_deg(values: list[float]) -> float:
    sin_sum = sum(math.sin(math.radians(v)) for v in values)
    cos_sum = sum(math.cos(math.radians(v)) for v in values)
    return round(math.degrees(math.atan2(sin_sum, cos_sum)), 3)


_local_http = threading.local()


def api_request(
    base_url: str,
    path: str,
    method: str = "GET",
    payload: dict[str, Any] | None = None,
    token: str | None = None,
) -> Any:
    url = base_url.rstrip("/") + path
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    # Only reuse direct loopback connections. Keep proxy/TLS handling for remote URLs.
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme == "http" and parsed.hostname in ("localhost", "127.0.0.1", "::1"):
        origin = (parsed.hostname, parsed.port or 80)
        conn = getattr(_local_http, "connection", None)
        last_used = getattr(_local_http, "last_used", 0.0)
        # Node.js default keepAliveTimeout is 5s; refresh idle sockets proactively so
        # BLE connect/calibration pauses never hit a half-closed socket (WinError 10053).
        if conn is None or (conn.host, conn.port) != origin or (time.monotonic() - last_used) > 3.5:
            if conn is not None:
                conn.close()
            conn = _local_http.connection = http.client.HTTPConnection(*origin, timeout=8)
        try:
            target = parsed.path + ("?" + parsed.query if parsed.query else "")
            conn.request(method, target, body=data, headers=headers)
            with conn.getresponse() as response:
                body = response.read()
                _local_http.last_used = time.monotonic()
                if not 200 <= response.status < 300:
                    raise RuntimeError(f"API {method} {path} -> HTTP {response.status}")
                return json.loads(body) if body else {}
        except Exception:
            # Never replay an ambiguous POST here. The queue owns receipt-based retries.
            conn.close()
            _local_http.connection = None
            raise
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            body = resp.read().decode("utf-8")
            return json.loads(body) if body else {}
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"API {method} {path} -> HTTP {exc.code}: {detail}") from exc


async def scan_wt_sensors(timeout: float = 6.0) -> list[tuple[str, str, int]]:
    print(f"[BLE] 正在扫描 WT9011DCL-BT50 传感器 ({timeout:.0f}s)...", flush=True)
    discovered = await BleakScanner.discover(timeout=timeout, return_adv=True)
    found: list[tuple[str, str, int]] = []
    for _, (dev, adv) in discovered.items():
        name = dev.name or adv.local_name or ""
        if name.upper().startswith("WT"):
            found.append((dev.address, name, adv.rssi))
    found.sort(key=lambda item: item[0])
    return found


async def identify_sensors(addrs: list[str], seconds: float = 4.0) -> None:
    print(f"\n[识别模式] 请现在拿起【大腿传感器】轻轻晃动 {seconds:.0f} 秒，另一只保持静止...\n", flush=True)
    motion: dict[str, list[float]] = {a: [] for a in addrs}

    async def watch(addr: str) -> None:
        async with BleakClient(addr, timeout=12.0) as client:
            def cb(_: Any, data: bytearray) -> None:
                for parsed in iter_wit_0x61_frames(bytes(data)):
                    if is_corrupt_six_axis(parsed):
                        continue
                    gyro = math.sqrt(parsed["gx"] ** 2 + parsed["gy"] ** 2 + parsed["gz"] ** 2)
                    motion[addr].append(gyro)

            await client.start_notify(NOTIFY_UUID, cb)
            await asyncio.sleep(seconds)
            await client.stop_notify(NOTIFY_UUID)

    await asyncio.gather(*(watch(a) for a in addrs))
    ranked = sorted(
        ((max(vals) if vals else 0.0, sum(vals) / len(vals) if vals else 0.0, addr) for addr, vals in motion.items()),
        reverse=True,
    )
    print("=== 晃动识别结果 ===", flush=True)
    for peak, avg, addr in ranked:
        print(f"  {addr} | 峰值角速度={peak:6.1f} °/s | 平均={avg:5.1f} °/s", flush=True)
    if len(ranked) >= 2:
        print(f"\n建议分配: --thigh {ranked[0][2]} --shank {ranked[1][2]}", flush=True)


def imu_issue(window: list, frame: dict[str, float], now: float) -> str | None:
    if is_corrupt_six_axis(frame):
        window.clear()
        return "SIX_AXIS_DEGRADED"
    if window and not 0 < now - window[-1][0] <= 0.25:
        window.clear()
    if any(abs(frame[k]) > 0.1 for k in ("gx", "gy", "gz")):
        window.clear()
        return None
    while window and now - window[0][0] > 1:
        window.pop(0)

    # ZYX quaternion, matching imu-health.ts. Absolute dot handles sign flips.
    q = rotation(frame["roll"], frame["pitch"], frame["yaw"])
    window.append((now, q))

    start = window[0][1]
    if len(window) >= 5 and angle_deg(start, q) >= 12:
        previous = steps = 0
        for _, point in window:
            distance = angle_deg(start, point)
            if distance >= previous + 2 and angle_deg(point, q) >= 2:
                previous = distance
                steps += 1
                if steps == 2:
                    return "GYRO_ZERO_POSE_MOTION"
    return None


def confirmed_indices(response: Any, count: int) -> set[int]:
    results = response.get("results") if isinstance(response, dict) else None
    if not isinstance(results, list) or len(results) != count:
        raise ValueError("批量回执长度不符")
    confirmed = set()
    for i, item in enumerate(results):
        status = item.get("status") if isinstance(item, dict) else None
        if type(status) is not int or not 100 <= status <= 599:
            raise ValueError("逐帧回执状态无效")
        if 200 <= status < 300:
            confirmed.add(i)
    if type(response.get("accepted")) is not int or response["accepted"] != len(confirmed):
        raise ValueError("accepted 与逐帧状态不符")
    return confirmed


async def run_gateway(args: argparse.Namespace) -> None:
    thigh_addr = args.thigh
    shank_addr = args.shank
    names: dict[str, str] = {}

    if not thigh_addr or not shank_addr:
        found = await scan_wt_sensors(timeout=6.0)
        if len(found) < 2:
            raise RuntimeError(f"只扫到 {len(found)} 只 WT 传感器 ({found})，请确认两只传感器均已开机且未被手机占用。")
        for addr, name, rssi in found:
            names[addr] = name
            print(f"  发现: {name} | {addr} | RSSI {rssi} dBm", flush=True)
        thigh_addr = thigh_addr or found[0][0]
        shank_addr = shank_addr or [item[0] for item in found if item[0] != thigh_addr][0]

    if args.identify:
        await identify_sensors([thigh_addr, shank_addr])
        return

    print(f"\n[分配] 大腿(THIGH) = {thigh_addr} | 小腿(SHANK) = {shank_addr}", flush=True)

    # 1. Provision devices, bindings, and start session on platform API
    base_url = args.url
    patient_id = args.patient_id
    token = args.token
    placement_rev = args.placement_revision

    print(f"[平台] 正在连接 {base_url} (patientId={patient_id})...", flush=True)
    thigh_serial = f"WIN-BLE-{thigh_addr.replace(':', '')}"
    shank_serial = f"WIN-BLE-{shank_addr.replace(':', '')}"

    def provision(serial_no: str, placement: str) -> str:
        dev = api_request(
            base_url,
            "/api/devices",
            method="POST",
            payload={
                "patientId": patient_id,
                "serialNo": serial_no,
                "name": f"WT9011DCL-BT50 {'Thigh' if placement == 'THIGH' else 'Shank'}",
                "model": "WT9011DCL-BT50",
                "manufacturer": "WitMotion",
            },
            token=token,
        )
        device_id = dev["id"]
        api_request(
            base_url,
            "/api/device-bindings",
            method="POST",
            payload={
                "deviceId": device_id,
                "patientId": patient_id,
                "placement": placement,
                "placementRevision": placement_rev,
            },
            token=token,
        )
        return device_id

    thigh_device_id = await asyncio.to_thread(provision, thigh_serial, "THIGH")
    shank_device_id = await asyncio.to_thread(provision, shank_serial, "SHANK")
    session = await asyncio.to_thread(
        api_request, base_url,
        "/api/sensor-sessions",
        method="POST",
        payload={"patientId": patient_id, "source": "HARDWARE", "placementRevision": placement_rev},
        token=token,
    )
    session_id = session["id"]
    session_started_at = iso_now()
    print(f"[平台] 会话已创建: sessionId={session_id}", flush=True)

    # State for calibration, live pairing, upload queue, and evidence recording
    calibrating = True
    cal_buffers: dict[str, list[dict[str, float]]] = {"THIGH": [], "SHANK": []}
    zeros: dict[str, dict[str, float]] = {}
    zero_gens = {"THIGH": str(uuid.uuid4()), "SHANK": str(uuid.uuid4())}

    latest_zeroed: dict[str, tuple[float, dict[str, float]]] = {}
    seq_counter = {"THIGH": 0, "SHANK": 0}
    cal_bad = {"THIGH": 0, "SHANK": 0}
    live_bad = {"THIGH": 0, "SHANK": 0}
    upload_queue: list[dict[str, Any]] = []
    evidence_samples: list[dict[str, Any]] = []
    evidence_events: list[dict[str, Any]] = []
    stats = {"received": 0, "uploaded": 0, "errors": 0, "last_angle": None}
    stop_event = asyncio.Event()

    clients = {}
    windows = {"THIGH": [], "SHANK": []}
    last_frame = {}
    failure = None
    closing = False
    end_reason = "USER_STOPPED"

    def diagnose(code, detail, fatal=True):
        nonlocal failure
        if fatal:
            failure = failure or code
            stop_event.set()
        print(f"[网关告警] {code} {detail}", flush=True)
        if not any(e["type"] == code and e["evidence"] == detail for e in evidence_events) and len(evidence_events) < 2000:
            evidence_events.append({
                "id": uuid.uuid4().hex, "type": code, "occurredAt": iso_now(),
                "severity": "HIGH" if fatal else "WATCH", "status": "OPEN",
                "title": code, "evidence": detail, "requiresAction": True,
            })

    def disconnected(side):
        if not closing:
            diagnose("BLE_DISCONNECTED", f"{side} 单侧断连，停止双路采集")

    async def upload():
        batch = upload_queue[:40]
        try:
            response = await asyncio.to_thread(
                api_request, base_url, "/api/sensor-samples/batch", "POST", {"samples": batch}, token,
            )
            confirmed = confirmed_indices(response, len(batch))
        except Exception as exc:
            diagnose("UPLOAD_FAILED", f"{type(exc).__name__}，保留原帧重试", False)
            stats["errors"] += 1
            return False
        # Notifications can append during HTTP. Replace only the submitted prefix.
        upload_queue[:len(batch)] = [s for i, s in enumerate(batch) if i not in confirmed]
        stats["uploaded"] += len(confirmed)
        if len(confirmed) != len(batch):
            stats["errors"] += 1
            diagnose("UPLOAD_PARTIAL", "逐帧回执含失败项，保留未确认帧重试", False)
            return False
        return True

    def handle_stop(*_: Any) -> None:
        stop_event.set()

    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            signal.signal(sig, handle_stop)
        except (ValueError, OSError):
            pass

    preflight_start = None

    def make_callback(placement: str, device_id: str, ble_addr: str) -> Any:
        adv_name = names.get(ble_addr, "WT901BLE67")

        def cb(_: Any, raw_bytes: bytearray) -> None:
            for parsed in iter_wit_0x61_frames(bytes(raw_bytes)):
                if closing or stop_event.is_set():
                    return
                process_frame(parsed)

        def process_frame(parsed: dict[str, float]) -> None:
            now_mono = time.perf_counter()
            if calibrating and preflight_start is not None and now_mono - last_frame.get(placement, preflight_start) > 0.25:
                diagnose("PREFLIGHT_INCOMPLETE", f"{placement} 预检断流，拒绝提交 GOOD 校准")
                return
            if not calibrating and any(now_mono - t > 2 for t in last_frame.values()):
                disconnected(min(last_frame, key=last_frame.get))
                return
            last_frame[placement] = now_mono
            if calibrating and preflight_start is None:
                return
            problem = imu_issue(windows[placement], parsed, now_mono)
            if problem == "SIX_AXIS_DEGRADED":
                if calibrating:
                    cal_bad[placement] += 1
                    return
                if not any(live_bad.values()):
                    diagnose(problem, f"{placement} 采集中六轴异常，保留原帧", fatal=False)
                live_bad[placement] += 1
            elif problem:
                action = "拒绝提交 GOOD 校准" if calibrating else "中止采集"
                diagnose(problem, f"{placement} IMU 异常，{action}")
                return
            if calibrating:
                cal_buffers[placement].append(parsed)
                return

            now_iso = iso_now()
            zero = zeros[placement]
            z_roll = wrap180(parsed["roll"] - zero["roll"])
            z_pitch = wrap180(parsed["pitch"] - zero["pitch"])
            z_yaw = wrap180(parsed["yaw"] - zero["yaw"])

            frame_pose = {
                **parsed,
                "roll": z_roll,
                "pitch": z_pitch,
                "yaw": z_yaw,
            }
            latest_zeroed[placement] = (now_mono, frame_pose)
            seq_counter[placement] += 1
            stats["received"] += 1

            other_side = "SHANK" if placement == "THIGH" else "THIGH"
            other = latest_zeroed.get(other_side)
            dual_ready = other is not None and abs(now_mono - other[0]) <= 0.200
            if dual_ready and other is not None:
                angle = gravity_tilt_flexion_deg(
                    latest_zeroed["THIGH"][1], zeros["THIGH"],
                    latest_zeroed["SHANK"][1], zeros["SHANK"],
                )
                flexion = round(min(150.0, angle), 3)
                knee_mode = "DUAL_SENSOR"
                confidence = 0.92
                stats["last_angle"] = flexion
            else:
                flexion = None
                knee_mode = "SINGLE_SENSOR_PROVISIONAL"
                confidence = 0.35

            sample_id = f"win-{placement.lower()}-{uuid.uuid4().hex[:12]}"
            upload_queue.append({
                "gatewaySampleId": sample_id,
                "captureSequence": seq_counter[placement],
                "sessionId": session_id,
                "deviceId": device_id,
                "patientId": patient_id,
                "source": "HARDWARE",
                "placement": placement,
                "placementRevision": placement_rev,
                "recordedAt": now_iso,
                "roll": z_roll,
                "pitch": z_pitch,
                "yaw": z_yaw,
                "ax": parsed["ax"],
                "ay": parsed["ay"],
                "az": parsed["az"],
                "gx": parsed["gx"],
                "gy": parsed["gy"],
                "gz": parsed["gz"],
                "flexionAngle": flexion,
                "confidence": confidence,
                "raw": {
                    "kneeAngleMode": knee_mode,
                    "angleVersion": ANGLE_VERSION,
                    "zeroGeneration": zero_gens[placement],
                    "softwareZero": zero,
                    "bleAddress": ble_addr,
                    "advertisingName": adv_name,
                    "gateway": "windows-ble-gateway/v1",
                },
            })

            if len(upload_queue) >= 1000:
                diagnose("QUEUE_FULL", "待确认帧达到 1000，停止采集并重试")
            if stats["received"] == 20_001:
                diagnose("EVIDENCE_LIMIT", "证据包仅包含前 20000 帧", False)
            if len(evidence_samples) < 20_000:
                evidence_samples.append({
                    "id": sample_id,
                    "recordedAt": now_iso,
                    "deviceId": device_id,
                    "deviceName": adv_name,
                    "placement": placement,
                    "roll": z_roll,
                    "pitch": z_pitch,
                    "yaw": z_yaw,
                    "ax": parsed["ax"],
                    "ay": parsed["ay"],
                    "az": parsed["az"],
                    "gx": parsed["gx"],
                    "gy": parsed["gy"],
                    "gz": parsed["gz"],
                })

            total = seq_counter[placement]
            if total >= 20 and live_bad[placement] * 4 > total:
                diagnose("SIX_AXIS_FAILURE", f"{placement} 六轴坏帧 {live_bad[placement]}/{total}，中止采集")

        return cb

    try:
        # Resolve BLEDevice objects upfront and connect sequentially so Windows WinRT
        # Bluetooth LE arbitration does not drop the first peripheral during parallel scans.
        scanned_devs: dict[str, Any] = {}
        if ":" in thigh_addr or ":" in shank_addr:
            try:
                discovered = await BleakScanner.discover(timeout=5.0)
                scanned_devs = {d.address.upper(): d for d in discovered}
            except Exception:
                pass
        for side, addr in (("THIGH", thigh_addr), ("SHANK", shank_addr)):
            target = scanned_devs.get(addr.upper(), addr)
            clients[side] = BleakClient(target, timeout=15.0, disconnected_callback=lambda _, side=side: disconnected(side))
        thigh_client, shank_client = clients.values()
        for side, client in clients.items():
            last_err: BaseException | None = None
            for attempt in range(2):
                try:
                    await client.connect()
                    if client.is_connected:
                        last_err = None
                        break
                except Exception as exc:
                    last_err = exc
                    if attempt == 0 and (":" in thigh_addr or ":" in shank_addr):
                        await asyncio.sleep(0.8)
            if last_err is not None or not client.is_connected:
                if last_err is not None:
                    print(f"[BLE] {side} 连接异常: {type(last_err).__name__}: {last_err}", flush=True)
                disconnected(side)
                raise RuntimeError("BLE 连接失败")
            print(f"[BLE] {side} 已连接", flush=True)
        await thigh_client.start_notify(NOTIFY_UUID, make_callback("THIGH", thigh_device_id, thigh_addr))
        await shank_client.start_notify(NOTIFY_UUID, make_callback("SHANK", shank_device_id, shank_addr))

        print("[归零校准] 请保持伸直位静止 2 秒，进行双侧 IMU 预检...", flush=True)
        for side in clients:
            cal_buffers[side].clear()
            windows[side].clear()
        preflight_start = time.perf_counter()
        last_frame.clear()
        await asyncio.sleep(2.0)
        if stop_event.is_set():
            if not failure:
                diagnose("PREFLIGHT_INTERRUPTED", "预检中止，未提交 GOOD 校准")
            raise RuntimeError("预检中止")
        for side, client in clients.items():
            buf = cal_buffers[side]
            if cal_bad[side] * 4 > len(buf) + cal_bad[side]:
                diagnose("SIX_AXIS_FAILURE", f"{side} 预检六轴坏帧超过 25%，拒绝归零")
                raise RuntimeError("预检六轴异常")
            if not client.is_connected or len(buf) < 5 or time.perf_counter() - last_frame[side] > 0.25:
                diagnose("PREFLIGHT_INCOMPLETE", f"{side} 帧不足或断流，拒绝提交 GOOD 校准")
                raise RuntimeError("预检不完整")
            zeros[side] = {
                "roll": circular_mean_deg([f["roll"] for f in buf]),
                "pitch": circular_mean_deg([f["pitch"] for f in buf]),
                "yaw": circular_mean_deg([f["yaw"] for f in buf]),
            }

        if any(cal_bad.values()):
            diagnose("SIX_AXIS_DEGRADED", f"预检已剔除坏帧 THIGH={cal_bad['THIGH']} SHANK={cal_bad['SHANK']}", fatal=False)
        preflight_start = None
        for window in windows.values():
            window.clear()
        await asyncio.to_thread(
            api_request, base_url,
            "/api/device-calibrations",
            method="POST",
            payload={
                "patientId": patient_id,
                "sessionId": session_id,
                "thighDeviceId": thigh_device_id,
                "shankDeviceId": shank_device_id,
                "placementRevision": placement_rev,
                "quality": "GOOD",
                "zeroFlexionAngle": 0,
                "baseline": {
                    "angleVersion": ANGLE_VERSION,
                    "thigh": {"zeroGeneration": zero_gens["THIGH"], "offset": zeros["THIGH"]},
                    "shank": {"zeroGeneration": zero_gens["SHANK"], "offset": zeros["SHANK"]},
                },
                "notes": "windows-ble-gateway/v1 伸直位软件归零（只读 BLE，不改传感器固件寄存器）。",
            },
            token=token,
        )
        if stop_event.is_set() or not all(c.is_connected for c in clients.values()):
            raise RuntimeError("校准期间采集中断")
        calibrating = False
        print(f"[归零校准] 已保存！THIGH零点={zeros['THIGH']} | SHANK零点={zeros['SHANK']}", flush=True)
        print(f"\n[实时上传中] 现在打开 {base_url}/sensor-live 即可看到真实双传感器 3D 姿态与角度！", flush=True)
        if args.duration > 0:
            print(f"[提示] 本次将自动采集 {args.duration} 秒后结束并导出证据包（也可按 Ctrl+C 提前结束）。\n", flush=True)
        else:
            print("[提示] 按 Ctrl+C 结束本次训练并自动导出 tka-local-evidence/v1 证据包。\n", flush=True)

        started_mono = time.perf_counter()
        last_log = started_mono

        while not stop_event.is_set():
            for side, client in clients.items():
                if not client.is_connected or time.perf_counter() - last_frame[side] > 2:
                    disconnected(side)
                    break
            if stop_event.is_set():
                break
            if args.duration > 0 and (time.perf_counter() - started_mono) >= args.duration:
                end_reason = "DURATION_COMPLETED"
                break
            if upload_queue and not await upload():
                await asyncio.sleep(0.5)

            now = time.perf_counter()
            if now - last_log >= 1.5:
                elapsed = now - started_mono
                angle_str = f"{stats['last_angle']:5.1f}°" if stats["last_angle"] is not None else "  -- °"
                print(
                    f"  t={elapsed:5.1f}s | 弯曲角={angle_str} | THIGH={seq_counter['THIGH']:4d}帧 | SHANK={seq_counter['SHANK']:4d}帧 | 已上传={stats['uploaded']:4d} | 异常={stats['errors']}",
                    flush=True,
                )
                last_log = now

            # Drain arrivals during HTTP immediately, otherwise allow a short pairing window.
            if not upload_queue:
                await asyncio.sleep(0.016)

    except Exception as exc:
        if not failure:
            diagnose("SESSION_INTERRUPTED", f"采集未完成：{type(exc).__name__}")
    finally:
        closing = True
        for side, client in clients.items():
            try:
                if client.is_connected:
                    await client.disconnect()
            except Exception:
                diagnose("DISCONNECT_FAILED", f"{side} 连接清理失败", False)

    # No new callbacks can enqueue during drain. Bound failures even on permanent 4xx.
    retries = 0
    while upload_queue and retries < 3:
        if not await upload():
            retries += 1
            if retries < 3:
                await asyncio.sleep(0.5 * retries)
    if upload_queue:
        diagnose("UPLOAD_PENDING", f"{len(upload_queue)} 帧未确认，已停止重试")
    if not all(seq_counter.values()):
        diagnose("INCOMPLETE_CAPTURE", "未采集到双侧训练帧")

    requested = "ABORTED" if failure else "COMPLETED"
    completed = False
    try:
        final = await asyncio.to_thread(
            api_request, base_url, f"/api/sensor-sessions/{session_id}",
            method="PATCH", payload={"status": requested}, token=token,
        )
        if final.get("status") != requested:
            raise ValueError("结训状态不一致")
        completed = requested == "COMPLETED"
        if not completed:
            diagnose("SESSION_ABORTED", f"平台已确认中止：{failure}")
        print(f"[平台] 会话状态 {requested}", flush=True)
    except Exception as exc:
        diagnose("SESSION_CLOSE_FAILED", f"{requested} 未获确认：{type(exc).__name__}")
    ended_at = iso_now()

    # 5. Export standard tka-local-evidence/v1 JSON package
    evidence_samples.sort(key=lambda s: s["recordedAt"])
    out_dir = Path(args.evidence_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / f"{session_id}.json"
    evidence_payload = {
        "schemaVersion": "tka-local-evidence/v1",
        "exportedAt": ended_at,
        "session": {
            "id": session_id,
            "subjectId": patient_id,
            "status": "COMPLETED" if completed else "ACTIVE",
            "source": "HARDWARE",
            "sensorModel": "WT9011DCL-BT50",
            "appVersion": "windows-ble-gateway-1.0.0",
            "startedAt": session_started_at,
            "endedAt": ended_at if completed else None,
            "endReason": failure or end_reason,
            "sampleCount": len(evidence_samples),
            "eventCount": len(evidence_events),
        },
        "samples": evidence_samples,
        "events": evidence_events,
    }
    out_path.write_text(json.dumps(evidence_payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[证据包] 已导出标准 tka-local-evidence/v1 ({len(evidence_samples)} 帧): {out_path}", flush=True)
    if not completed:
        raise RuntimeError(f"会话未正常完成：{failure}，请检查证据包事件")
    print(f"[精度分析] 可直接运行: node --import tsx scripts/analyze-evidence-package.ts \"{out_path}\"", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Windows 双路 WT9011DCL-BT50 BLE 实时网关")
    parser.add_argument("--url", default="http://127.0.0.1:3015", help="平台地址，默认本地 http://127.0.0.1:3015")
    parser.add_argument("--patient-id", default="demo-patient-1", help="患者 ID，默认 demo-patient-1")
    parser.add_argument("--token", default=None, help="正式环境采集凭据 Bearer Token（本地 demo 模式无需）")
    parser.add_argument("--thigh", default=None, help="大腿传感器 MAC 地址（留空自动扫描）")
    parser.add_argument("--shank", default=None, help="小腿传感器 MAC 地址（留空自动扫描）")
    parser.add_argument("--placement-revision", type=int, default=0, help="佩戴版本号")
    parser.add_argument("--duration", type=int, default=0, help="自动采集秒数（0 表示持续采集直到 Ctrl+C）")
    parser.add_argument("--identify", action="store_true", help="晃动识别模式：分辨哪只 MAC 是大腿传感器")
    parser.add_argument("--evidence-dir", default="artifacts/windows-ble-evidence", help="证据包导出目录")
    args = parser.parse_args()

    try:
        asyncio.run(run_gateway(args))
    except KeyboardInterrupt:
        pass
    except Exception as exc:
        print(f"[错误] {exc}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
