import { createOrb3D } from "./orb3d.js";

const answers = [
  "It is certain",
  "It is decidedly so",
  "Without a doubt",
  "Yes, definitely",
  "You may rely on it",
  "As I see it, yes",
  "Most likely",
  "Outlook good",
  "Yes",
  "Signs point to yes",
  "Reply hazy, try again",
  "Ask again later",
  "Better not tell you now",
  "Cannot predict now",
  "Concentrate and ask again",
  "Don't count on it",
  "My reply is no",
  "My sources say no",
  "Outlook not so good",
  "Very doubtful",
];

const experience = document.querySelector(".experience");
const ball = document.querySelector("#ball");
const gestureHint = document.querySelector("#gesture-hint");
const answerText = document.querySelector("#answer-text");
const announcement = document.querySelector("#announcement");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let orb = null;
try {
  orb = createOrb3D(document.querySelector("#orb-canvas"), answers);
  experience.classList.add("has-3d");
} catch (error) {
  // The CSS ball remains usable if WebGL is unavailable.
  console.warn("3D rendering is unavailable; using the CSS ball.", error);
}

let isRevealing = false;
let lastAnswer = "";
let motionListening = false;
let lastMotion = null;
let lastMotionTrigger = -Infinity;
let motionPermissionRequested = false;
let drag = null;
let gesture = null;
let lastPointerActivity = -Infinity;
const motionSupported = "DeviceMotionEvent" in window;
const motionNeedsPermission = motionSupported && typeof DeviceMotionEvent.requestPermission === "function";

const GESTURE_GAP = 850;
const GESTURE_WINDOW = 2800;

function updateGestureHint(state = "initial") {
  if (!gestureHint) return;
  if (state === "enabled") {
    gestureHint.textContent = "Phone motion enabled · shake to ask again";
  } else if (state === "unavailable") {
    gestureHint.textContent = "Motion unavailable · drag back and forth to shake";
  } else if (motionNeedsPermission) {
    gestureHint.textContent = "Tap the ball to enable phone motion, then shake";
  } else if (motionSupported) {
    gestureHint.textContent = "Shake your phone · drag back and forth to shake";
  } else {
    gestureHint.textContent = "Drag the ball back and forth to shake";
  }
}

updateGestureHint();

function startGesture(now) {
  if (gesture && now - gesture.lastInput <= GESTURE_GAP && now - gesture.started <= GESTURE_WINDOW) return;
  gesture = {
    started: now,
    lastInput: now,
    travel: 0,
    peakSpeed: 0,
    reversals: 0,
    strokeX: 0,
    strokeY: 0,
    reverseX: 0,
    reverseY: 0,
  };
}

function recordGesture(stepX, stepY, speed, now) {
  if (!gesture) return;
  const distance = Math.hypot(stepX, stepY);
  if (distance < 2) return;
  gesture.lastInput = now;
  gesture.travel += distance;
  gesture.peakSpeed = Math.max(gesture.peakSpeed, speed);

  const strokeLength = Math.hypot(gesture.strokeX, gesture.strokeY);
  if (strokeLength >= 40 && (stepX * gesture.strokeX + stepY * gesture.strokeY) / (distance * strokeLength) < -.55) {
    gesture.reverseX += stepX;
    gesture.reverseY += stepY;
    if (Math.hypot(gesture.reverseX, gesture.reverseY) >= 38) {
      gesture.reversals += 1;
      gesture.strokeX = gesture.reverseX;
      gesture.strokeY = gesture.reverseY;
      gesture.reverseX = gesture.reverseY = 0;
    }
  } else {
    gesture.strokeX += stepX;
    gesture.strokeY += stepY;
    gesture.reverseX = gesture.reverseY = 0;
  }
}

function wasShakenByHand(now) {
  return gesture && now - gesture.started <= GESTURE_WINDOW &&
    gesture.reversals >= 2 && gesture.travel >= 210 && gesture.peakSpeed >= 320;
}

function chooseAnswer() {
  let next;
  do {
    next = answers[Math.floor(Math.random() * answers.length)];
  } while (next === lastAnswer && answers.length > 1);
  lastAnswer = next;
  return next;
}

function schedule(callback, normalDelay, reducedDelay) {
  window.setTimeout(callback, reducedMotion.matches ? reducedDelay : normalDelay);
}

function revealAnswer(manual = false) {
  if (isRevealing) return;

  isRevealing = true;
  gesture = null;
  drag = null;
  lastMotion = null;
  lastMotionTrigger = performance.now();
  const answer = chooseAnswer();
  ball.classList.remove("dragging");
  orb?.release();
  ball.style.removeProperty("--drag-x");
  ball.style.removeProperty("--drag-y");
  ball.style.removeProperty("--drag-rotate");
  answerText.textContent = "";
  announcement.textContent = manual ? "The die is settling." : "The ball is shaking.";
  experience.dataset.phase = manual ? "settling" : "shaking";
  if (manual) orb?.manualShake(answer, reducedMotion.matches);
  else orb?.shake(answer, reducedMotion.matches);

  if (!manual) {
    schedule(() => {
      experience.dataset.phase = "settling";
    }, 720, 80);
  }

  schedule(() => {
    answerText.textContent = answer;
    answerText.classList.toggle("long", answer.length > 19);
    experience.dataset.phase = "revealing";
  }, manual ? 550 : 1220, 160);

  schedule(() => {
    experience.dataset.phase = "ready";
    announcement.textContent = `The Magic 8 Ball says: ${answer}.`;
    isRevealing = false;
  }, manual ? 2600 : 3120, 350);
}

function shake() {
  revealAnswer(false);
}

function onDeviceMotion(event) {
  if (isRevealing) return;
  const withGravity = event.accelerationIncludingGravity;
  const hasGravityVector = withGravity && [withGravity.x, withGravity.y, withGravity.z].some(value => value != null);
  const vector = hasGravityVector ? withGravity : event.acceleration;
  const hasAcceleration = vector && [vector.x, vector.y, vector.z].some(value => value != null);
  const rotation = event.rotationRate;
  const angularSpeed = rotation
    ? Math.hypot(rotation.alpha || 0, rotation.beta || 0, rotation.gamma || 0)
    : 0;
  if (!hasAcceleration && !rotation) return;

  const current = hasAcceleration ? {
    x: vector.x || 0,
    y: vector.y || 0,
    z: vector.z || 0,
  } : null;

  const now = performance.now();
  if (drag || now - lastPointerActivity < 750) {
    lastMotion = current;
    return;
  }

  let accelerationDelta = 0;
  if (current && lastMotion) {
    accelerationDelta = Math.hypot(
      current.x - lastMotion.x,
      current.y - lastMotion.y,
      current.z - lastMotion.z,
    );
  }

  if ((accelerationDelta > 15 || angularSpeed > 220) && now - lastMotionTrigger > 3000) {
    lastMotionTrigger = now;
    shake();
  }

  lastMotion = current;
}

function listenForMotion() {
  if (motionListening || !("DeviceMotionEvent" in window)) return;
  window.addEventListener("devicemotion", onDeviceMotion, { passive: true });
  motionListening = true;
}

function requestMotionIfNeeded() {
  if (!("DeviceMotionEvent" in window)) return;
  if (typeof DeviceMotionEvent.requestPermission !== "function") {
    listenForMotion();
    return;
  }
  if (motionPermissionRequested) return;
  motionPermissionRequested = true;

  // iOS requires this request directly inside a user gesture.
  DeviceMotionEvent.requestPermission()
    .then(permission => {
      if (permission === "granted") {
        listenForMotion();
        updateGestureHint("enabled");
      } else {
        updateGestureHint("unavailable");
      }
    })
    .catch(() => {
      motionPermissionRequested = false;
      updateGestureHint("unavailable");
    });
}

ball.addEventListener("keydown", event => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    requestMotionIfNeeded();
    shake();
  }
});

ball.addEventListener("pointerdown", event => {
  if (isRevealing || drag || !event.isPrimary || event.button !== 0) return;
  requestMotionIfNeeded();
  const now = performance.now();
  startGesture(now);
  lastPointerActivity = now;
  drag = {
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    previousX: event.clientX,
    previousY: event.clientY,
    previousTime: now,
  };
  ball.setPointerCapture(event.pointerId);
  ball.classList.add("dragging");
});

ball.addEventListener("pointermove", event => {
  if (!drag || drag.id !== event.pointerId || isRevealing) return;
  const now = performance.now();
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  const stepX = event.clientX - drag.previousX;
  const stepY = event.clientY - drag.previousY;
  const speed = Math.hypot(stepX, stepY) * 1000 / Math.max(now - drag.previousTime, 12);
  drag.previousX = event.clientX;
  drag.previousY = event.clientY;
  drag.previousTime = now;
  lastPointerActivity = now;
  recordGesture(stepX, stepY, speed, now);

  if (orb) orb.drag(dx, dy, stepX, stepY, speed);
  else {
    ball.style.setProperty("--drag-x", `${Math.max(-18, Math.min(18, dx * .13))}px`);
    ball.style.setProperty("--drag-y", `${Math.max(-14, Math.min(14, dy * .1))}px`);
    ball.style.setProperty("--drag-rotate", `${Math.max(-3, Math.min(3, dx * .025))}deg`);
  }
});

function endDrag(event) {
  if (!drag || drag.id !== event.pointerId) return;
  const now = performance.now();
  lastPointerActivity = now;
  const intentionalShake = event.type === "pointerup" && wasShakenByHand(now);
  drag = null;
  ball.classList.remove("dragging");
  orb?.release();
  ball.style.removeProperty("--drag-x");
  ball.style.removeProperty("--drag-y");
  ball.style.removeProperty("--drag-rotate");
  if (intentionalShake) revealAnswer(true);
  else if (event.type === "pointercancel") gesture = null;
}

ball.addEventListener("pointerup", endDrag);
ball.addEventListener("pointercancel", endDrag);
ball.addEventListener("lostpointercapture", endDrag);

if (motionSupported && !motionNeedsPermission) {
  listenForMotion();
}
