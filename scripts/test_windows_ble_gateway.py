import asyncio
import importlib.util
import itertools
import json
import struct
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch


spec = importlib.util.spec_from_file_location("gateway", Path(__file__).with_name("windows-ble-gateway.py"))
gateway = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, bleak=Mock()):
    spec.loader.exec_module(gateway)


def packet(az=2048, roll=0, gyro=0):
    return struct.pack("<BB9h", 0x55, 0x61, 0, 0, az, gyro, 0, 0, roll, 0, 0)


GOOD = packet()
BAD = packet(az=0, roll=16384)


class FrameTests(unittest.TestCase):
    def test_combined_notifications(self):
        register = b"\x55\x71\x55\x61" + bytes(16)
        second = packet(roll=8192)
        for data, expected in [
            (GOOD + register, [0]), (register + GOOD, [0]),
            (GOOD + second, [0, 45]), (b"\x00" + second + GOOD[:-1], [45]),
            (register + register, []),
        ]:
            self.assertEqual([f["roll"] for f in gateway.iter_wit_0x61_frames(data)], expected)

    def test_tilt_against_three_zyx(self):
        def pose(r, p, y=0):
            return dict(roll=r, pitch=p, yaw=y)

        zero = pose(0, 0)
        solve = gateway.gravity_tilt_flexion_deg
        self.assertEqual(gateway.ANGLE_VERSION, "gravity-tilt-v2")
        self.assertAlmostEqual(solve(pose(23, -17, 90), pose(82, 38, 10),
                                     pose(-42, 63, -170), pose(-57, 11, -20)),
                               76.07781045227395, places=7)
        self.assertAlmostEqual(solve(pose(179, 0), zero, pose(-179, 0), zero), 2)
        self.assertAlmostEqual(solve(zero, zero, pose(170, 0), zero), 170)

    def test_corruption_thresholds_and_pose_reset(self):
        good = gateway.decode_wit_0x61(GOOD)
        self.assertFalse(gateway.is_corrupt_six_axis(good))
        self.assertTrue(gateway.is_corrupt_six_axis(gateway.decode_wit_0x61(BAD)))
        for axis in ("ax", "ay", "az", "gx", "gy", "gz"):
            limit = 15.8 if axis.startswith("a") else 1980
            for sign in (-1, 1):
                self.assertTrue(gateway.is_corrupt_six_axis({**good, axis: sign * limit}))
                self.assertFalse(gateway.is_corrupt_six_axis({**good, axis: sign * (limit - .01)}))
        window = []
        for i in range(4):
            self.assertIsNone(gateway.imu_issue(window, dict(good, roll=i * 4), i / 10))
        gateway.imu_issue(window, dict(good, gx=-1997), .4)
        self.assertEqual(window, [])


class SessionTests(unittest.IsolatedAsyncioTestCase):
    async def replay(self, calibration, live, failure=None):
        callbacks = {}
        uploaded = []
        baselines = []
        clock = Mock()
        ticks = itertools.count()
        elapsed = 0
        clock.perf_counter.side_effect = lambda: elapsed + next(ticks) / 1000

        class Client:
            is_connected = True

            def __init__(self, address, **kwargs):
                self.address = address

            async def connect(self):
                pass

            async def start_notify(self, uuid, callback):
                callbacks[self.address] = callback

            async def disconnect(self):
                self.is_connected = False

        async def sleep(seconds):
            nonlocal elapsed
            if seconds == 2:
                callbacks["T"](None, calibration)
                callbacks["S"](None, GOOD * 8)
            else:
                callbacks["S"](None, GOOD * 20)
                callbacks["T"](None, live)
                elapsed += 1

        def api(url, path, method, payload, token):
            if path.endswith("/device-calibrations"):
                baselines.append(payload["baseline"])
            if path.endswith("/batch"):
                batch = payload["samples"]
                uploaded.extend(batch)
                return {"results": [{"status": 201}] * len(batch), "accepted": len(batch)}
            if method == "PATCH":
                return payload
            return {"id": "mock"}

        args = SimpleNamespace(thigh="T", shank="S", identify=False, url="", token=None,
                               patient_id="mock", placement_revision=1, duration=1, evidence_dir=".")
        with (patch.object(gateway, "BleakClient", Client), patch.object(gateway, "api_request", api),
              patch.object(gateway, "time", clock), patch.object(asyncio, "sleep", sleep),
              patch.object(gateway.signal, "signal"), patch("builtins.print"),
              patch.object(Path, "write_text") as write):
            if failure:
                with self.assertRaisesRegex(RuntimeError, failure):
                    await gateway.run_gateway(args)
            else:
                await gateway.run_gateway(args)
        evidence = json.loads(write.call_args.args[0])
        return baselines, [s for s in uploaded if s["placement"] == "THIGH"], evidence

    async def test_quarter_allowed_bad_frames_retained_only_in_live_capture(self):
        zeros, frames, evidence = await self.replay(GOOD * 6 + BAD * 2, BAD * 5 + GOOD * 15)
        self.assertEqual(zeros[0]["thigh"]["offset"]["roll"], 0)
        self.assertEqual(zeros[0]["angleVersion"], "gravity-tilt-v2")
        self.assertEqual(len(frames), 20)
        self.assertEqual(frames[0]["az"], 0)
        self.assertEqual(frames[0]["flexionAngle"], 90)
        self.assertEqual(frames[0]["raw"]["angleVersion"], "gravity-tilt-v2")
        self.assertEqual([(e["type"], e["severity"]) for e in evidence["events"]],
                         [("SIX_AXIS_DEGRADED", "WATCH")] * 2)

    async def test_preflight_rejects_excess_or_insufficient_clean_frames(self):
        for data, reason in [(GOOD * 5 + BAD * 2, "SIX_AXIS_FAILURE"),
                             (GOOD * 4 + BAD, "PREFLIGHT_INCOMPLETE")]:
            zeros, frames, _ = await self.replay(data, GOOD, reason)
            self.assertEqual((zeros, frames), ([], []))

    async def test_single_side_stops_at_twenty_even_when_twentieth_is_clean(self):
        _, frames, _ = await self.replay(GOOD * 5, BAD * 6 + GOOD * 16, "SIX_AXIS_FAILURE")
        self.assertEqual(len(frames), 20)

    async def test_pose_distortion_remains_fatal(self):
        motion = b"".join(packet(roll=i * 800) for i in range(5))
        await self.replay(GOOD * 5, motion, "GYRO_ZERO_POSE_MOTION")
