const length = vector => Math.hypot(vector.x, vector.y, vector.z);
const finite = value => Number.isFinite(value) ? value : 0;
const hasVector = vector => vector && [vector.x, vector.y, vector.z].some(Number.isFinite);

// Prefer linear acceleration. Older devices need a time-based gravity filter.
export function createMotionReader() {
  let gravity = null;
  let previousTime = null;
  return (event, now, screenAngle = 0) => {
    if (previousTime !== null && now - previousTime > 500) gravity = null;
    const dt = previousTime === null ? 1 / 60 : Math.min(.05, Math.max(.001, (now - previousTime) / 1000));
    previousTime = now;
    let acceleration = { x: 0, y: 0, z: 0 };
    if (hasVector(event.acceleration)) {
      acceleration = Object.fromEntries(["x", "y", "z"].map(axis => [axis, finite(event.acceleration[axis])]));
    } else if (hasVector(event.accelerationIncludingGravity)) {
      const current = Object.fromEntries(["x", "y", "z"].map(axis => [axis, finite(event.accelerationIncludingGravity[axis])]));
      gravity ??= { ...current };
      const blend = 1 - Math.exp(-dt / .65);
      for (const axis of ["x", "y", "z"]) {
        gravity[axis] += (current[axis] - gravity[axis]) * blend;
        acceleration[axis] = current[axis] - gravity[axis];
      }
    }
    const angle = screenAngle * Math.PI / 180;
    const rotate = (x, y) => ({ x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) });
    const screenAcceleration = rotate(acceleration.x, acceleration.y);
    const screenRotation = rotate(finite(event.rotationRate?.beta), finite(event.rotationRate?.gamma));
    return {
      acceleration: { ...screenAcceleration, z: acceleration.z },
      rotation: { x: screenRotation.x, y: screenRotation.y, z: finite(event.rotationRate?.alpha) },
      dt,
    };
  };
}

// One continuous movement produces one answer. A quiet pause rearms the gesture.
export function createShakeGesture({ onStart, onEnd }) {
  let state = "armed";
  let busy = false;
  let lastActive = -Infinity;
  let firstImpulse = -Infinity;
  let lastImpulse = -Infinity;
  let previousDirection = null;

  function tick(now) {
    if (state === "shaking" && now - lastActive >= 650) {
      state = "locked";
      onEnd();
    } else if (state === "locked" && !busy && now - lastActive >= 950) {
      state = "armed";
      firstImpulse = lastImpulse = -Infinity;
      previousDirection = null;
    }
  }

  return {
    sample({ acceleration, rotation }, now) {
      const force = length(acceleration);
      const angularSpeed = length(rotation);
      if (force > 2.2 || angularSpeed > 40) lastActive = now;
      if (state !== "armed" || busy || (force < 7.5 && angularSpeed < 200)) return;
      const vector = force >= 7.5 ? acceleration : rotation;
      const magnitude = length(vector);
      const direction = { x: vector.x / magnitude, y: vector.y / magnitude, z: vector.z / magnitude };
      const reversal = previousDirection && direction.x * previousDirection.x + direction.y * previousDirection.y + direction.z * previousDirection.z < -.2;
      const gap = now - lastImpulse;
      if (gap < 100 || (!reversal && gap < 240)) return;
      if (now - firstImpulse > 900) firstImpulse = now;
      else {
        state = "shaking";
        onStart();
      }
      lastImpulse = now;
      previousDirection = direction;
    },
    tick,
    setBusy(value, now) {
      busy = value;
      state = "locked";
      if (value) lastActive = now;
    },
  };
}
