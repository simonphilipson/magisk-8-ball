import test from "node:test";
import assert from "node:assert/strict";
import { createMotionReader, createShakeGesture } from "./motion.js";

const sample = (x = 0, angular = 0) => ({
  acceleration: { x, y: 0, z: 0 },
  rotation: { x: angular, y: 0, z: 0 },
});

for (const hz of [30, 60, 120]) {
  test(`sustained shaking at ${hz} Hz gives one reveal, then rearms after rest`, () => {
    let starts = 0;
    let ends = 0;
    const gesture = createShakeGesture({ onStart: () => starts++, onEnd: () => ends++ });
    for (let now = 0; now < 8000; now += 1000 / hz) {
      gesture.sample(sample(Math.sin(now / 70) * 18), now);
      gesture.tick(now);
    }
    assert.equal(starts, 1);
    assert.equal(ends, 0, "an answer waits for stillness");
    gesture.tick(8800);
    gesture.tick(9000);
    assert.equal(ends, 1, "missing stationary events still settle once");
    gesture.sample(sample(16), 9200);
    gesture.sample(sample(-16), 9350);
    assert.equal(starts, 2, "a separate shake works after the quiet pause");
  });
}

test("movement throughout a reveal stays locked until a new quiet pause", () => {
  let starts = 0;
  let ends = 0;
  let gesture;
  gesture = createShakeGesture({
    onStart: () => starts++,
    onEnd: () => { ends++; gesture.setBusy(true, 1000); },
  });
  gesture.sample(sample(16), 0);
  gesture.sample(sample(-16), 150);
  gesture.tick(1000);
  for (let now = 1100; now < 6000; now += 150) {
    if (now === 3650) gesture.setBusy(false, now);
    gesture.sample(sample(now % 300 === 50 ? 18 : -18), now);
    gesture.tick(now);
  }
  assert.equal(starts, 1);
  assert.equal(ends, 1);
  gesture.tick(7100);
  gesture.sample(sample(16), 7200);
  gesture.sample(sample(-16), 7350);
  assert.equal(starts, 2);
});

test("noise and a single accidental bump do not start a shake", () => {
  let starts = 0;
  const gesture = createShakeGesture({ onStart: () => starts++, onEnd() {} });
  for (let now = 0; now < 2000; now += 16) {
    gesture.sample(sample(Math.sin(now) * 1.5, 15), now);
    gesture.tick(now);
  }
  gesture.sample(sample(20), 2100);
  gesture.tick(4000);
  assert.equal(starts, 0);
});

test("rotation-only sensors can start and settle a shake", () => {
  let starts = 0;
  let ends = 0;
  const gesture = createShakeGesture({ onStart: () => starts++, onEnd: () => ends++ });
  gesture.sample(sample(0, 250), 0);
  gesture.sample(sample(0, -250), 150);
  gesture.tick(900);
  assert.equal(starts, 1);
  assert.equal(ends, 1);
});

test("gravity fallback ignores a stationary phone and resets after a long gap", () => {
  const read = createMotionReader();
  const still = { acceleration: null, accelerationIncludingGravity: { x: 0, y: 9.81, z: 0 } };
  for (let now = 0; now < 1000; now += 16) assert.equal(read(still, now).acceleration.y, 0);
  const rotated = read({ accelerationIncludingGravity: { x: 9.81, y: 0, z: 0 } }, 5000);
  assert.deepEqual(rotated.acceleration, { x: 0, y: 0, z: 0 });
});

test("linear acceleration and rotation follow screen orientation with finite values", () => {
  const read = createMotionReader();
  const result = read({ acceleration: { x: 12, y: null, z: null }, rotationRate: { beta: 80 } }, 0, 90);
  assert.ok(Math.abs(result.acceleration.x) < 1e-10);
  assert.equal(result.acceleration.y, 12);
  assert.equal(result.acceleration.z, 0);
  assert.equal(result.rotation.y, 80);
  assert.equal(result.rotation.z, 0);
});
