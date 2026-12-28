import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout } from "node:timers/promises";
import { publishSensorLiveEvent, subscribeSensorLiveEvents, type SensorLiveEvent, type SensorLiveFrame } from "./sensor-live-broker";

test("live hints coalesce per patient and closed listeners cannot interrupt delivery", async () => {
  const previous = process.env.APP_MODE;
  process.env.APP_MODE = "demo";
  const received: SensorLiveEvent[] = [];
  const bad = subscribeSensorLiveEvents(() => { throw new Error("disconnected"); });
  const good = subscribeSensorLiveEvents((event) => received.push(event));
  try {
    const event = { patientId: "a", gatewaySampleId: "old", placement: "THIGH", receivedAt: new Date().toISOString() };
    publishSensorLiveEvent(event);
    publishSensorLiveEvent({ ...event, gatewaySampleId: "latest" });
    publishSensorLiveEvent({ ...event, patientId: "b" });
    await setTimeout(180);
    assert.deepEqual(received.map((item) => [item.patientId, item.gatewaySampleId]), [["a", "latest"], ["b", "old"]]);
    good(); bad();
    publishSensorLiveEvent(event);
    await setTimeout(180);
    assert.equal(received.length, 2);
  } finally {
    good(); bad();
    if (previous === undefined) delete process.env.APP_MODE;
    else process.env.APP_MODE = previous;
  }
});


test("one batch retains the newest THIGH and SHANK captures per patient despite reordered completion", async () => {
  const previous = process.env.APP_MODE;
  process.env.APP_MODE = "demo";
  const received: SensorLiveEvent[] = [];
  const unsubscribe = subscribeSensorLiveEvents(event => received.push(event));
  function send(patientId: string, placement: "THIGH" | "SHANK", sequence: number) {
    const recordedAt = new Date(sequence * 10).toISOString();
    const id = patientId + placement + sequence;
    const sample: SensorLiveFrame = {
      id, patientId, placement, captureSequence: sequence, gatewaySampleId: id,
      deviceId: placement, sessionId: patientId, placementRevision: 1, source: "DEMO",
      recordedAt, receivedAt: recordedAt, roll: sequence, pitch: 2, yaw: 3,
      ax: null, ay: null, az: null, gx: null, gy: null, gz: null,
      flexionAngle: null, extensionAngle: null, confidence: null, batteryLevel: null,
      signalStrength: null, kneeAngleMode: null, clinicalEligible: false,
    };
    publishSensorLiveEvent({ patientId, placement, gatewaySampleId: id, receivedAt: recordedAt, sample });
    return sample;
  }
  try {
    send("a", "THIGH", 1);
    const shank = send("a", "SHANK", 4);
    const other = send("b", "THIGH", 9);
    const thigh = send("a", "THIGH", 5);
    send("a", "SHANK", 2);
    send("a", "THIGH", 3);
    await setTimeout(100);
    assert.equal(received.length, 2);
    assert.deepEqual(received.find(e => e.patientId === "a")?.latestByPlacement, { THIGH: thigh, SHANK: shank });
    assert.deepEqual(received.find(e => e.patientId === "b")?.latestByPlacement, { THIGH: other });
  } finally {
    unsubscribe();
    if (previous === undefined) delete process.env.APP_MODE;
    else process.env.APP_MODE = previous;
  }
});
