import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const TAU = Math.PI * 2;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const smoothstep = (edge0, edge1, value) => {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

function makeGlowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d");
  const gradient = context.createRadialGradient(128, 128, 12, 128, 128, 126);
  gradient.addColorStop(0, "rgba(24, 63, 255, .34)");
  gradient.addColorStop(.42, "rgba(15, 45, 255, .2)");
  gradient.addColorStop(1, "rgba(9, 28, 194, 0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(canvas);
}

function makeFaceTexture(label) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 384;
  const context = canvas.getContext("2d");
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  function write(answer) {
    context.clearRect(0, 0, 384, 384);
    const words = answer.toLocaleUpperCase("sv-SE").split(/\s+/);
    const triangle = { left: 24, right: 360, top: 22, bottom: 366 };
    const baseWidth = triangle.right - triangle.left;
    const widthAt = y => Math.max(0, baseWidth * (triangle.bottom - y) / (triangle.bottom - triangle.top) - 14);
    let layout = null;

    for (let fontSize = 64; fontSize >= 30 && !layout; fontSize -= 1) {
      context.font = `700 ${fontSize}px Arial, sans-serif`;
      let bestAtSize = null;

      for (let lineCount = 1; lineCount <= Math.min(4, words.length); lineCount += 1) {
        const lineHeight = fontSize * 1.08;
        const firstLine = triangle.top + 100;
        const rowWidths = Array.from({ length: lineCount }, (_, index) => widthAt(firstLine + index * lineHeight) - 4);
        let bestLines = null;
        let bestScore = -Infinity;

        function fitLines(wordIndex, lineIndex, lines, usedWidths) {
          const wordsLeft = words.length - wordIndex;
          const rowsLeft = lineCount - lineIndex;
          if (wordsLeft < rowsLeft) return;

          if (lineIndex === lineCount - 1) {
            const line = words.slice(wordIndex).join(" ");
            const width = context.measureText(line).width;
            const available = rowWidths[lineIndex];
            if (width > available) return;
            const finalLines = [...lines, line];
            const widths = [...usedWidths, width];
            const fill = widths.reduce((total, item, index) => total + item / rowWidths[index], 0);
            const score = fill - (lineCount - 1) * .17 - Math.abs(lineCount - 2) * .025;
            if (score > bestScore) {
              bestScore = score;
              bestLines = finalLines;
            }
            return;
          }

          const lastEnd = words.length - (rowsLeft - 1);
          for (let end = wordIndex + 1; end <= lastEnd; end += 1) {
            const line = words.slice(wordIndex, end).join(" ");
            const width = context.measureText(line).width;
            if (width > rowWidths[lineIndex]) break;
            fitLines(end, lineIndex + 1, [...lines, line], [...usedWidths, width]);
          }
        }

        fitLines(0, 0, [], []);
        if (bestLines && bestScore > (bestAtSize?.score ?? -Infinity)) {
          bestAtSize = { fontSize, lines: bestLines, lineHeight, firstLine, score: bestScore };
        }
      }

      layout = bestAtSize;
    }

    const { fontSize, lines, lineHeight, firstLine } = layout || {
      fontSize: 30,
      lines: [answer.toLocaleUpperCase("sv-SE")],
      lineHeight: 32,
      firstLine: triangle.top + 100,
    };
    context.save();
    context.beginPath();
    context.moveTo(triangle.left, triangle.top);
    context.lineTo(triangle.right, triangle.top);
    context.lineTo(192, triangle.bottom);
    context.closePath();
    context.clip();
    context.font = `700 ${fontSize}px Arial, sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = "#f5f7ff";
    context.shadowColor = "rgba(178, 208, 255, .95)";
    context.shadowBlur = 7;
    lines.forEach((line, index) => {
      const y = firstLine + index * lineHeight;
      context.fillText(line, 192, y, widthAt(y));
    });
    context.restore();
    texture.needsUpdate = true;
  }

  write(label);
  return { texture, write };
}

export function createOrb3D(canvas, answers) {
  if (answers.length !== 20) throw new Error("An icosahedral answer die needs exactly 20 answers.");
  const sceneElement = canvas.parentElement;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, .1, 30);
  camera.position.set(0, 0, 8.8);
  camera.lookAt(0, 0, 0);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, .13);
  scene.environment = environment.texture;
  scene.environmentIntensity = .2;
  room.dispose();
  pmrem.dispose();

  scene.add(new THREE.AmbientLight(0x8190c7, .12));
  const key = new THREE.DirectionalLight(0xe7e8ff, .95);
  key.position.set(-4, 5, 7);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0x8792c8, .3);
  fill.position.set(5, 1, 3);
  scene.add(fill);
  const rimLight = new THREE.DirectionalLight(0x8ca9e4, .11);
  rimLight.position.set(5, 2, -4);
  scene.add(rimLight);

  const ball = new THREE.Group();
  scene.add(ball);

  const chamberInverse = { value: new THREE.Matrix4() };
  function absorbInLiquid(material, fadeAlpha = false) {
    material.onBeforeCompile = shader => {
      shader.uniforms.uChamberInverse = chamberInverse;
      shader.vertexShader = `uniform mat4 uChamberInverse; varying float vLiquidDepth;\n${shader.vertexShader}`;
      shader.vertexShader = shader.vertexShader.replace("#include <project_vertex>", `
        #include <project_vertex>
        vec3 chamberPosition = (uChamberInverse * modelMatrix * vec4(transformed, 1.0)).xyz;
        vLiquidDepth = max(0.0, 2.06 - chamberPosition.z);
      `);
      shader.fragmentShader = `varying float vLiquidDepth;\n${shader.fragmentShader}`;
      shader.fragmentShader = shader.fragmentShader.replace("#include <tonemapping_fragment>", `
        float liquidTransmission = exp(-max(0.0, vLiquidDepth) * 7.5);
        ${fadeAlpha ? "gl_FragColor.a *= liquidTransmission;" : "gl_FragColor.rgb = mix(vec3(0.001, 0.003, 0.012), gl_FragColor.rgb, liquidTransmission);"}
        #include <tonemapping_fragment>
      `);
    };
    material.customProgramCacheKey = () => `liquid-depth-${fadeAlpha}`;
    return material;
  }

  // The missing polar cap is the actual opening for the recessed answer well.
  const radius = 2.5;
  const capAngle = .49;
  const openingRadius = radius * Math.sin(capAngle);
  const openingZ = radius * Math.cos(capAngle);
  const shellGeometry = new THREE.SphereGeometry(radius, 96, 64, 0, TAU, capAngle, Math.PI - capAngle);
  shellGeometry.rotateX(Math.PI / 2);
  const shell = new THREE.Mesh(shellGeometry, new THREE.MeshPhysicalMaterial({
    color: 0x060709,
    metalness: .05,
    roughness: .25,
    clearcoat: 1,
    clearcoatRoughness: .17,
    envMapIntensity: .5,
  }));
  ball.add(shell);

  // A faint molded seam gives the smooth shell a fixed point of reference as it turns.
  const seam = new THREE.Mesh(
    new THREE.TorusGeometry(2.505, .005, 6, 160),
    new THREE.MeshBasicMaterial({ color: 0x777b86, transparent: true, opacity: .12, depthWrite: false }),
  );
  seam.rotation.set(.28, -.18, .06);
  ball.add(seam);

  const wall = new THREE.Mesh(
    new THREE.CylinderGeometry(openingRadius, 1.12, .57, 80, 1, true),
    new THREE.MeshPhysicalMaterial({
      color: 0x05070d,
      metalness: .5,
      roughness: .2,
      clearcoat: 1,
      side: THREE.DoubleSide,
      envMapIntensity: .28,
    }),
  );
  wall.rotation.x = Math.PI / 2;
  wall.position.z = openingZ - .28;
  ball.add(wall);

  const back = new THREE.Mesh(
    new THREE.CircleGeometry(1.12, 80),
    new THREE.MeshBasicMaterial({ color: 0x01030a }),
  );
  back.position.z = 1.63;
  ball.add(back);

  // The chamber is filled all the way to the glass. This disk is a dark
  // backscatter layer at the rear, not a free surface in front of the die.
  const fluidBody = new THREE.Mesh(
    new THREE.CircleGeometry(1.1, 80),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uAgitation: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        uniform float uTime;
        uniform float uAgitation;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          float edge = smoothstep(0.18, 1.0, r);
          float drift = sin(p.x * 8.0 + p.y * 5.0 + uTime * 0.7) *
                        sin(p.y * 9.0 - p.x * 4.0 - uTime * 0.55);
          vec3 color = mix(vec3(0.004, 0.012, 0.045), vec3(0.001, 0.003, 0.013), edge);
          color += vec3(0.002, 0.005, 0.02) * drift * (0.25 + uAgitation * 0.75);
          gl_FragColor = vec4(color, 1.0);
        }
      `,
    }),
  );
  fluidBody.position.z = 1.65;
  ball.add(fluidBody);

  const rimMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x101116,
    metalness: .64,
    roughness: .17,
    clearcoat: 1,
    clearcoatRoughness: .07,
    envMapIntensity: .45,
  });
  const addRim = (r, tube, z, material = rimMaterial) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 12, 96), material);
    ring.position.z = z;
    ball.add(ring);
    return ring;
  };
  addRim(openingRadius, .09, openingZ + .012);
  addRim(1.105, .025, openingZ + .032, new THREE.MeshPhysicalMaterial({
    color: 0x282b35,
    metalness: .72,
    roughness: .13,
    clearcoat: 1,
    envMapIntensity: .5,
  }));
  addRim(1.06, .045, openingZ - .07);

  const glowTexture = makeGlowTexture();
  const die = new THREE.Group();
  ball.add(die);

  // A real Magic 8 Ball has one response on each face of an icosahedron.
  const dieGeometry = new THREE.IcosahedronGeometry(1.55, 0);
  const dieMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x020817,
    emissive: 0x06125d,
    emissiveIntensity: .02,
    roughness: .4,
    flatShading: true,
  });
  absorbInLiquid(dieMaterial);
  const dieMesh = new THREE.Mesh(dieGeometry, dieMaterial);
  die.add(dieMesh);

  const brightFaceMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x0829cc,
    emissive: 0x0928de,
    emissiveIntensity: .38,
    metalness: .03,
    roughness: .32,
    flatShading: true,
    clearcoat: .35,
    clearcoatRoughness: .07,
    envMapIntensity: .12,
    side: THREE.DoubleSide,
  });
  absorbInLiquid(brightFaceMaterial);

  const dieEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(dieGeometry, 28),
    absorbInLiquid(new THREE.LineBasicMaterial({ color: 0x102d9c, transparent: true, opacity: .008 }), true),
  );
  die.add(dieEdges);

  const positions = dieGeometry.getAttribute("position");
  const faces = [];
  const faceTextures = [];
  const labelMaterials = [];
  const brightFaces = [];
  for (let index = 0; index < 20; index += 1) {
    const a = new THREE.Vector3().fromBufferAttribute(positions, index * 3);
    const b = new THREE.Vector3().fromBufferAttribute(positions, index * 3 + 1);
    const c = new THREE.Vector3().fromBufferAttribute(positions, index * 3 + 2);
    const centroid = a.clone().add(b).add(c).divideScalar(3);
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    if (normal.dot(centroid) < 0) normal.negate();

    // The edge opposite a is horizontal; a becomes the downward point.
    const xAxis = c.clone().sub(b).normalize();
    const yAxis = normal.clone().cross(xAxis).normalize();
    const topDirection = b.clone().add(c).multiplyScalar(.5).sub(a);
    if (yAxis.dot(topDirection) < 0) {
      xAxis.negate();
      yAxis.negate();
    }
    const basis = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(xAxis, yAxis, normal),
    );
    const facetGeometry = new THREE.BufferGeometry();
    const offset = normal.clone().multiplyScalar(.012);
    facetGeometry.setFromPoints([a.clone().add(offset), b.clone().add(offset), c.clone().add(offset)]);
    facetGeometry.computeVertexNormals();
    const brightFacet = new THREE.Mesh(facetGeometry, brightFaceMaterial);
    brightFacet.visible = index === 0;
    brightFaces.push(brightFacet);
    die.add(brightFacet);
    const faceTexture = makeFaceTexture(index === 0 ? "Fråga och skaka" : answers[index]);
    faceTextures.push(faceTexture);
    const material = new THREE.MeshBasicMaterial({
      map: faceTexture.texture,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    absorbInLiquid(material, true);
    labelMaterials.push(material);
    const faceCoords = [a, b, c].map(vertex => {
      const relative = vertex.clone().sub(centroid);
      return { x: relative.dot(xAxis), y: relative.dot(yAxis) };
    });
    const minX = Math.min(...faceCoords.map(point => point.x));
    const maxX = Math.max(...faceCoords.map(point => point.x));
    const minY = Math.min(...faceCoords.map(point => point.y));
    const maxY = Math.max(...faceCoords.map(point => point.y));
    const labelVertices = [a, b, c].map(vertex =>
      centroid.clone()
        .addScaledVector(vertex.clone().sub(centroid), .9)
        .addScaledVector(normal, .035)
    );
    const labelGeometry = new THREE.BufferGeometry();
    labelGeometry.setAttribute("position", new THREE.Float32BufferAttribute(
      labelVertices.flatMap(vertex => vertex.toArray()), 3,
    ));
    labelGeometry.setAttribute("uv", new THREE.Float32BufferAttribute(
      faceCoords.flatMap(point => [
        (point.x - minX) / (maxX - minX),
        (point.y - minY) / (maxY - minY),
      ]), 2,
    ));
    labelGeometry.setIndex([0, 1, 2]);
    labelGeometry.computeVertexNormals();
    const label = new THREE.Mesh(labelGeometry, material);
    die.add(label);
    faces.push({
      centroid,
      normal,
      basis,
      frontRotation: basis.clone().invert(),
    });
  }

  const glowMaterial = new THREE.MeshBasicMaterial({
    map: glowTexture,
    transparent: true,
    opacity: .72,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  absorbInLiquid(glowMaterial, true);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1), glowMaterial);
  die.add(glow);

  const blueLight = new THREE.PointLight(0x2247ff, .38, 3.5);
  die.add(blueLight);

  let selectedFace = 0;
  let introFace = true;
  function illuminateFace(index) {
    const face = faces[index];
    brightFaces.forEach((facet, facetIndex) => { facet.visible = facetIndex === index; });
    glow.position.copy(face.centroid).addScaledVector(face.normal, .05);
    glow.quaternion.copy(face.basis);
    blueLight.position.copy(face.centroid).addScaledVector(face.normal, .22);
  }
  illuminateFace(0);
  die.quaternion.copy(faces[0].frontRotation);
  die.position.z = .86;

  // The fluid reaches the glass; density hides the die's angled and distant faces.
  const fluidVeil = new THREE.Mesh(
    new THREE.CircleGeometry(1.075, 80),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uAgitation: { value: 0 } },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        uniform float uTime;
        uniform float uAgitation;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          float drift = sin(p.x * 7.0 + p.y * 5.0 + uTime * 0.9) *
                        sin(p.y * 8.0 - p.x * 3.0 - uTime * 0.7);
          float edge = smoothstep(0.30, 0.96, r);
          float haze = drift * (0.02 + uAgitation * 0.065);
          float alpha = clamp(0.28 + edge * 0.70 + haze + uAgitation * 0.08, 0.23, 0.98);
          vec3 color = mix(vec3(0.006, 0.018, 0.075), vec3(0.001, 0.004, 0.018), edge);
          gl_FragColor = vec4(color, alpha);
        }
      `,
    }),
  );
  fluidVeil.position.z = 2.045;
  fluidVeil.renderOrder = 3;
  ball.add(fluidVeil);

  // A thin glass cover and a small crescent reflection seal the filled chamber.
  const glass = new THREE.Mesh(
    new THREE.CircleGeometry(1.075, 80),
    new THREE.MeshPhysicalMaterial({
      color: 0xc1d2ff,
      metalness: .12,
      roughness: .08,
      transparent: true,
      opacity: .035,
      clearcoat: 1,
      clearcoatRoughness: .03,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  glass.position.z = 2.06;
  glass.renderOrder = 4;
  ball.add(glass);

  const reflection = new THREE.Mesh(
    new THREE.TorusGeometry(1.04, .014, 6, 96, Math.PI * .72),
    new THREE.MeshBasicMaterial({
      color: 0xb5c4ef,
      transparent: true,
      opacity: .2,
      depthWrite: false,
    }),
  );
  reflection.rotation.z = .38;
  reflection.position.z = 2.075;
  ball.add(reflection);

  let dragTargetX = 0;
  let dragTargetY = 0;
  let dragX = 0;
  let dragY = 0;
  let dragVelocityX = 0;
  let dragVelocityY = 0;
  let dragging = false;
  let settleState = null;
  let motionAgitating = false;
  let motionUntil = 0;
  let motionTargetX = 0;
  let motionTargetY = 0;
  let motionTargetRoll = 0;
  let motionRoll = 0;
  let rollVelocity = 0;
  let manualEnergy = 0;
  const manualRotation = die.quaternion.clone();
  let frame = 0;
  let lastFrameTime = 0;
  let lastPhysicsTime = performance.now();
  let visible = true;
  let disposed = false;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const coarsePointer = window.matchMedia("(pointer: coarse)");
  const startTime = performance.now();
  const spin = new THREE.Quaternion();
  const restRotation = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const sunkY = -.9;
  const sunkZ = -.25;
  const glassContactZ = .86;

  function setLabelOpacity(opacity, otherFaces = .003) {
    labelMaterials.forEach((material, index) => {
      material.opacity = opacity * (index === selectedFace ? 1 : otherFaces);
    });
  }

  function faceAtRest() {
    restRotation.copy(faces[selectedFace].frontRotation);
    if (!dragging && !motionAgitating) {
      manualRotation.slerp(restRotation, Math.min(1, .16 + (1 - manualEnergy) * .08));
    }
    die.quaternion.copy(manualRotation);
  }

  function settle(answerText, reduced) {
    const nextFace = answers.indexOf(answerText);
    if (nextFace < 0) throw new Error(`Unknown 8 Ball answer: ${answerText}`);
    if (introFace) {
      faceTextures[0].write(answers[0]);
      introFace = false;
    }
    const from = die.quaternion.clone();
    const fromPosition = die.position.clone();
    selectedFace = nextFace;
    illuminateFace(nextFace);
    const target = faces[nextFace].frontRotation.clone();
    setLabelOpacity(0);
    manualRotation.copy(from);
    manualEnergy = 0;
    dragTargetX = dragTargetY = 0;
    dragging = false;
    motionAgitating = false;
    settleState = { start: performance.now(), reduced, from, fromPosition, target };
  }

  function resize() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas);
  resize();

  function update() {
    if (disposed) return;
    frame = requestAnimationFrame(update);
    if (!visible) return;

    const now = performance.now();
    const frameInterval = reducedMotion.matches ? 1000 / 24 : coarsePointer.matches ? 1000 / 45 : 0;
    if (now - lastFrameTime < frameInterval) return;
    lastFrameTime = now;
    const dt = Math.min((now - lastPhysicsTime) / 1000, .05);
    lastPhysicsTime = now;
    const time = (now - startTime) / 1000;
    fluidBody.material.uniforms.uTime.value = reducedMotion.matches && !settleState && !dragging ? 0 : time;
    fluidVeil.material.uniforms.uTime.value = reducedMotion.matches && !settleState && !dragging ? 0 : time;
    if (!dragging) {
      const sensorActive = now < motionUntil;
      dragTargetX = sensorActive ? motionTargetX : 0;
      dragTargetY = sensorActive ? motionTargetY : 0;
      const stiffness = sensorActive ? 150 : 36;
      const damping = sensorActive ? 14 : 7.5;
      dragVelocityX = (dragVelocityX + (dragTargetX - dragX) * stiffness * dt) * Math.exp(-damping * dt);
      dragVelocityY = (dragVelocityY + (dragTargetY - dragY) * stiffness * dt) * Math.exp(-damping * dt);
      dragX = clamp(dragX + dragVelocityX * dt, -.48, .48);
      dragY = clamp(dragY + dragVelocityY * dt, -.52, .52);
      const targetRoll = sensorActive ? motionTargetRoll : 0;
      rollVelocity = (rollVelocity + (targetRoll - motionRoll) * stiffness * dt) * Math.exp(-damping * dt);
      motionRoll = clamp(motionRoll + rollVelocity * dt, -.25, .25);
    }
    let agitation = 0;

    if (settleState) {
      const { start, reduced, from, fromPosition, target } = settleState;
      const elapsed = (now - start) / 1000;
      const riseStart = reduced ? .16 : .45;
      const riseEnd = reduced ? .3 : 2.3;

      if (reduced) {
        const waiting = elapsed < .16;
        die.position.set(0, waiting ? sunkY : 0, waiting ? sunkZ : glassContactZ);
        die.quaternion.copy(target);
        setLabelOpacity(waiting ? 0 : 1);
        glowMaterial.opacity = waiting ? .27 : .72;
        agitation = 0;
        if (elapsed > .34) {
          manualRotation.copy(target);
          settleState = null;
        }
      } else if (elapsed < riseStart) {
        die.position.copy(fromPosition);
        die.quaternion.copy(from);
        setLabelOpacity(0);
        glowMaterial.opacity = .27;
        agitation = .6 * (1 - elapsed / riseStart);
      } else {
        const p = clamp((elapsed - riseStart) / (riseEnd - riseStart), 0, 1);
        const buoyancy = smoothstep(0, 1, p);
        die.position.set(
          fromPosition.x * (1 - buoyancy),
          fromPosition.y * (1 - buoyancy),
          THREE.MathUtils.lerp(fromPosition.z, glassContactZ, buoyancy),
        );
        die.quaternion.copy(from).slerp(target, smoothstep(.08, .95, p));
        setLabelOpacity(smoothstep(.42, .88, p));
        glowMaterial.opacity = .27 + .5 * smoothstep(.2, .9, p);
        brightFaceMaterial.emissiveIntensity = .2 + .18 * smoothstep(.25, 1, p);
        blueLight.intensity = .12 + .26 * smoothstep(.25, 1, p);
        agitation = Math.exp(-3 * p) * .55;
        if (elapsed > riseEnd + .25) {
          manualRotation.copy(target);
          settleState = null;
        }
      }
    } else {
      if (!dragging) manualEnergy *= Math.exp(-(motionAgitating ? 1.4 : 3.8) * dt);
      if (motionAgitating) manualEnergy = Math.max(manualEnergy, reducedMotion.matches ? .15 : .55);
      die.position.x = -dragY * .28 * manualEnergy;
      die.position.y = -manualEnergy * .38;
      die.position.z = glassContactZ - manualEnergy * 1.05;
      faceAtRest();
      setLabelOpacity(motionAgitating ? 0 : 1 - manualEnergy * .8);
      glowMaterial.opacity = (reducedMotion.matches ? .72 : .72 + Math.sin(time * 1.8) * .06) - manualEnergy * .35;
      brightFaceMaterial.emissiveIntensity = .38;
      blueLight.intensity = .38;
      agitation = manualEnergy * .9;
    }

    ball.rotation.set(dragX, dragY, motionRoll);
    const pixelsPerUnit = canvas.clientWidth / 5;
    const shiftX = dragY * .24 * pixelsPerUnit;
    const shiftY = -dragX * .2 * pixelsPerUnit;
    const roll = (dragY * .18 + motionRoll * .7) * 180 / Math.PI;
    sceneElement.style.setProperty("--scene-shift-x", `${Math.abs(shiftX) < .02 ? 0 : shiftX.toFixed(2)}px`);
    sceneElement.style.setProperty("--scene-shift-y", `${Math.abs(shiftY) < .02 ? 0 : shiftY.toFixed(2)}px`);
    sceneElement.style.setProperty("--scene-roll", `${Math.abs(roll) < .02 ? 0 : roll.toFixed(2)}deg`);
    dieMaterial.emissiveIntensity = .008 + agitation * .035;
    dieEdges.material.opacity = .008 + agitation * .015;
    fluidBody.material.uniforms.uAgitation.value = agitation;
    fluidVeil.material.uniforms.uAgitation.value = agitation;
    ball.updateMatrixWorld(true);
    chamberInverse.value.copy(ball.matrixWorld).invert();
    renderer.render(scene, camera);
  }

  function onVisibility() { visible = !document.hidden; }
  document.addEventListener("visibilitychange", onVisibility);
  update();

  return {
    settle(answerText, reduced = false) {
      settle(answerText, reduced);
    },
    beginMotion() {
      motionAgitating = true;
      manualRotation.copy(die.quaternion);
    },
    motion({ acceleration, rotation, dt }) {
      const scale = reducedMotion.matches ? .18 : 1;
      motionUntil = performance.now() + 150;
      motionTargetX = clamp((-acceleration.y * .024 + rotation.x * .0009) * scale, -.43, .43);
      motionTargetY = clamp((acceleration.x * .024 + rotation.y * .0009) * scale, -.48, .48);
      motionTargetRoll = clamp((rotation.z * .0008 + acceleration.x * .006) * scale, -.22, .22);
      if (settleState) return;
      const force = Math.hypot(acceleration.x, acceleration.y, acceleration.z);
      const angularSpeed = Math.hypot(rotation.x, rotation.y, rotation.z);
      const engagement = smoothstep(2, 15, force + angularSpeed * .025);
      euler.set(
        clamp((rotation.x * .012 + acceleration.y * .07) * dt * scale, -.35, .35),
        clamp((rotation.y * .012 - acceleration.x * .07) * dt * scale, -.35, .35),
        clamp((rotation.z * .012 + acceleration.z * .05) * dt * scale, -.35, .35),
      );
      spin.setFromEuler(euler);
      manualRotation.multiply(spin).normalize();
      manualEnergy = Math.max(manualEnergy, engagement * scale);
    },
    drag(dx, dy, stepX = 0, stepY = 0, speed = 0) {
      const factor = reducedMotion.matches ? .0012 : .0038;
      dragging = true;
      dragTargetX = clamp(dy * factor, -.43, .43);
      dragTargetY = clamp(dx * factor, -.48, .48);
      dragX = dragTargetX;
      dragY = dragTargetY;
      dragVelocityX = dragVelocityY = 0;
      const engagement = smoothstep(110, 450, speed);
      if (engagement > 0) {
        const motionScale = reducedMotion.matches ? .22 : 1;
        euler.set(
          clamp(stepY * .012 * engagement * motionScale, -.7, .7),
          clamp(stepX * .012 * engagement * motionScale, -.7, .7),
          clamp((stepX - stepY) * .003 * engagement * motionScale, -.28, .28),
        );
        spin.setFromEuler(euler);
        manualRotation.multiply(spin).normalize();
        manualEnergy = clamp(Math.max(manualEnergy, engagement * .45) + Math.hypot(stepX, stepY) * .0028 * engagement, 0, 1) * motionScale;
      }
    },
    release() {
      dragging = false;
      dragTargetX = dragTargetY = 0;
    },
    destroy() {
      disposed = true;
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      sceneElement.style.removeProperty("--scene-shift-x");
      sceneElement.style.removeProperty("--scene-shift-y");
      sceneElement.style.removeProperty("--scene-roll");
      scene.traverse(object => {
        object.geometry?.dispose();
        if (Array.isArray(object.material)) object.material.forEach(material => material.dispose());
        else object.material?.dispose();
      });
      faceTextures.forEach(item => item.texture.dispose());
      glowTexture.dispose();
      environment.dispose();
      renderer.dispose();
    },
  };
}
