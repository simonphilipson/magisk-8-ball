import { createOrb3D } from "./orb3d.js";
import { createMotionReader, createShakeGesture } from "./motion.js";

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
const motionDialog = document.querySelector("#motion-dialog");
const motionDialogOk = document.querySelector("#motion-dialog-ok");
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
let phoneShaking = false;
let motionPermissionRequested = false;
let drag = null;
let gesture = null;
let lastPointerActivity = -Infinity;
let fallbackMotionTimer = null;
const motionSupported = "DeviceMotionEvent" in window;
const motionSecureContext = window.isSecureContext;
const motionNeedsPermission = motionSecureContext && motionSupported &&
  typeof window.DeviceMotionEvent.requestPermission === "function";

const GESTURE_GAP = 850;
const GESTURE_WINDOW = 2800;
const readMotion = createMotionReader();
const phoneGesture = createShakeGesture({
  onStart() {
    phoneShaking = true;
    gesture = null;
    answerText.textContent = "";
    experience.dataset.phase = "shaking";
    announcement.textContent = "Bollen skakas.";
    orb?.beginMotion();
  },
  onEnd() {
    phoneShaking = false;
    revealAnswer();
  },
});

// Some browsers stop sending sensor events once the phone is still.
window.setInterval(() => phoneGesture.tick(performance.now()), 80);

function announceMotionStatus(state) {
  const messages = {
    enabled: "Rörelsesensorer aktiverade. Skaka för ett nytt svar.",
    insecure: "Rörelsesensorer kräver HTTPS. Dra bollen fram och tillbaka för att skaka.",
    denied: "Rörelseåtkomst nekades. Dra bollen fram och tillbaka för att skaka.",
    unavailable: "Rörelsesensorer saknas. Dra bollen fram och tillbaka för att skaka.",
  };
  if (messages[state]) announcement.textContent = messages[state];
}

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

function revealAnswer() {
  if (isRevealing) return;

  isRevealing = true;
  gesture = null;
  drag = null;
  phoneGesture.setBusy(true, performance.now());
  const answer = chooseAnswer();
  ball.classList.remove("dragging");
  orb?.release();
  ball.style.removeProperty("--drag-x");
  ball.style.removeProperty("--drag-y");
  ball.style.removeProperty("--drag-rotate");
  answerText.textContent = "";
  announcement.textContent = "Tärningen stannar.";
  experience.dataset.phase = "settling";
  orb?.settle(answer, reducedMotion.matches);

  schedule(() => {
    answerText.textContent = answer;
    answerText.classList.toggle("long", answer.length > 19);
    experience.dataset.phase = "revealing";
  }, 450, 160);

  schedule(() => {
    experience.dataset.phase = "ready";
    announcement.textContent = `Magiska 8-bollen säger: ${answer}.`;
    isRevealing = false;
    phoneGesture.setBusy(false, performance.now());
  }, 2600, 350);
}

function onDeviceMotion(event) {
  if (!motionDialog.hidden || document.hidden) return;
  const now = performance.now();
  const sample = readMotion(event, now, window.screen.orientation?.angle ?? window.orientation ?? 0);
  if (drag || now - lastPointerActivity < 750) return;
  // Keep sampling through the reveal so continued movement cannot rearm it.
  phoneGesture.sample(sample, now);
  orb?.motion(sample);
  if (!orb) {
    const scale = reducedMotion.matches ? .15 : 1;
    ball.style.setProperty("--drag-x", `${Math.max(-18, Math.min(18, sample.acceleration.x * 1.2)) * scale}px`);
    ball.style.setProperty("--drag-y", `${Math.max(-14, Math.min(14, -sample.acceleration.y)) * scale}px`);
    ball.style.setProperty("--drag-rotate", `${Math.max(-3, Math.min(3, sample.rotation.z * .012)) * scale}deg`);
    window.clearTimeout(fallbackMotionTimer);
    fallbackMotionTimer = window.setTimeout(() => {
      ball.style.removeProperty("--drag-x");
      ball.style.removeProperty("--drag-y");
      ball.style.removeProperty("--drag-rotate");
    }, 150);
  }
}

function listenForMotion() {
  if (motionListening || !("DeviceMotionEvent" in window)) return;
  window.addEventListener("devicemotion", onDeviceMotion, { passive: true });
  motionListening = true;
}

function requestMotionIfNeeded() {
  if (!motionSecureContext) {
    announceMotionStatus("insecure");
    return;
  }
  if (!motionSupported) {
    announceMotionStatus("unavailable");
    return;
  }
  if (!motionNeedsPermission) {
    listenForMotion();
    announceMotionStatus("enabled");
    return;
  }
  if (motionPermissionRequested) return;
  motionPermissionRequested = true;

  // iOS requires this request directly inside a user gesture.
  window.DeviceMotionEvent.requestPermission()
    .then(permission => {
      if (permission === "granted") {
        listenForMotion();
        announceMotionStatus("enabled");
      } else {
        announceMotionStatus("denied");
      }
    })
    .catch(() => {
      motionPermissionRequested = false;
      announceMotionStatus("denied");
    });
}

ball.addEventListener("keydown", event => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    requestMotionIfNeeded();
    if (!phoneShaking) revealAnswer();
  }
});

ball.addEventListener("pointerdown", event => {
  if (isRevealing || phoneShaking || drag || !event.isPrimary || event.button !== 0) return;
  const now = performance.now();
  startGesture(now);
  lastPointerActivity = now;
  phoneGesture.setBusy(true, now);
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
  if (intentionalShake) revealAnswer();
  else {
    phoneGesture.setBusy(false, now);
    if (event.type === "pointercancel") gesture = null;
  }
}

ball.addEventListener("pointerup", endDrag);
ball.addEventListener("pointercancel", endDrag);
ball.addEventListener("lostpointercapture", endDrag);
ball.addEventListener("click", requestMotionIfNeeded);

if (motionSecureContext && motionSupported && !motionNeedsPermission) {
  listenForMotion();
}

experience.inert = true;
motionDialog.hidden = false;
motionDialogOk.focus();

motionDialog.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
  } else if (event.key === "Tab") {
    event.preventDefault();
    motionDialogOk.focus();
  }
});

motionDialogOk.addEventListener("click", () => {
  requestMotionIfNeeded();
  motionDialog.hidden = true;
  experience.inert = false;
  ball.focus();
});
