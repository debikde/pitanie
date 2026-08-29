(() => {
  'use strict';

  const canvas = document.getElementById('liquid');
  const fallback = document.getElementById('fallback');

  const gl =
    canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'default',
      preserveDrawingBuffer: false
    }) ||
    canvas.getContext('experimental-webgl');

  if (!gl) {
    fallback.hidden = false;
    canvas.hidden = true;
    return;
  }

  const vertexSource = `
    attribute vec2 aPosition;

    void main() {
      gl_Position = vec4(aPosition, 0.0, 1.0);
    }
  `;

  const fragmentSource = `
    precision highp float;

    uniform vec2 uResolution;
    uniform float uTime;
    uniform float uFill;

    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 345.45));
      p += dot(p, p + 34.345);
      return fract(p.x * p.y);
    }

    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);

      float a = hash21(i);
      float b = hash21(i + vec2(1.0, 0.0));
      float c = hash21(i + vec2(0.0, 1.0));
      float d = hash21(i + vec2(1.0, 1.0));

      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    float fbm(vec2 p) {
      float v = 0.0;
      float a = 0.55;
      mat2 r = mat2(0.84, 0.54, -0.54, 0.84);

      for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = r * p * 2.04 + 8.17;
        a *= 0.48;
      }

      return v;
    }

    float baseSurfaceHeight(float x, float t) {
      float n = fbm(vec2(x * 2.55 + t * 0.030, t * 0.018));
      float slow =
        sin(x * 5.4 + t * 0.33) * 0.006 +
        sin(x * 12.0 - t * 0.21) * 0.003;

      float amplitude = mix(0.016, 0.006, smoothstep(0.58, 0.94, uFill));
      return uFill + (n - 0.5) * amplitude + slow;
    }

    float dropRate(float index) {
      return mix(1.05, 1.75, hash21(vec2(index * 3.73, 6.41)));
    }

    float dropClock(float index, float t) {
      return t * dropRate(index) + index * 0.371;
    }

    float dropPhase(float index, float t) {
      return fract(dropClock(index, t));
    }

    float dropCycle(float index, float t) {
      return floor(dropClock(index, t));
    }

    float dropX(float index, float t) {
      float cycle = dropCycle(index, t);
      float phase = dropPhase(index, t);
      float a = hash21(vec2(index * 17.13 + cycle, 2.71));
      float b = hash21(vec2(index * 11.81 - cycle, 8.37));
      float c = hash21(vec2(cycle + index * 5.19, 14.63));

      float centered = a + b - 1.0;
      float base = clamp(0.50 + centered * 0.155, 0.34, 0.66);
      float drift = mix(-0.026, 0.026, c) * (phase - 0.22);
      float twitch = sin((phase * 6.28318) + a * 6.28318) * 0.004;

      return base + drift + twitch;
    }

    float dropRadius(float index, float t) {
      float cycle = dropCycle(index, t);
      float rnd = hash21(vec2(index + cycle * 1.37, 9.4));
      return mix(0.0052, 0.0118, rnd);
    }

    float surfaceHeight(float x, float t) {
      float h = baseSurfaceHeight(x, t);

      for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float phase = dropPhase(fi, t);
        float center = dropX(fi, t);
        float afterHit = smoothstep(0.82, 0.91, phase) * (1.0 - smoothstep(0.91, 1.0, phase));
        float dist = abs(x - center);
        float ripple = exp(-dist * 31.0) * sin(dist * 92.0 - phase * 13.0);
        h += ripple * afterHit * 0.0048;
      }

      return h;
    }

    float poolMaskFromSurface(vec2 uv, float surface) {
      float edge = 0.0045;
      return 1.0 - smoothstep(surface - edge, surface + edge, uv.y);
    }

    float poolMask(vec2 uv, float t) {
      float surface = surfaceHeight(uv.x, t);
      return poolMaskFromSurface(uv, surface);
    }

    float ellipseField(vec2 p, vec2 radius) {
      return length(p / radius);
    }

    vec2 dropletFields(vec2 uv, float t) {
      float resultMask = 0.0;
      float resultHighlight = 0.0;
      float aspect = uResolution.x / uResolution.y;

      for (int i = 0; i < 6; i++) {
        float fi = float(i);
        float phase = dropPhase(fi, t);

        float x = dropX(fi, t);
        float surface = baseSurfaceHeight(x, t);
        float fall = phase * (1.0 + phase * 0.18);
        float y = 1.12 - fall * (1.21 - surface);
        float life = smoothstep(0.015, 0.075, phase) * (1.0 - smoothstep(0.86, 0.97, phase));

        float r = dropRadius(fi, t);
        float stretch = mix(1.18, 1.86, smoothstep(0.18, 0.84, phase));

        vec2 p = uv - vec2(x, y);
        p.x *= aspect;

        float main = 1.0 - smoothstep(0.82, 1.04, ellipseField(p, vec2(r * 0.64, r * stretch)));

        vec2 tailP = uv - vec2(x - sin(fi * 2.7 + phase * 4.0) * 0.002, y + r * (1.25 + phase * 0.75));
        tailP.x *= aspect;
        float tail = 1.0 - smoothstep(0.86, 1.06, ellipseField(tailP, vec2(r * 0.22, r * 0.92)));

        float satellite = hash21(vec2(fi * 4.7, dropCycle(fi, t) + 5.2));
        vec2 beadP = uv - vec2(x + mix(-0.014, 0.014, satellite), y + r * (2.20 + satellite));
        beadP.x *= aspect;
        float bead = 1.0 - smoothstep(0.78, 1.05, ellipseField(beadP, vec2(r * 0.16, r * 0.20)));

        float drop = max(main, max(tail * 0.42, bead * 0.38));
        resultMask = max(resultMask, drop * life);

        vec2 highlightP = uv - vec2(x - r * 0.18 / max(aspect, 0.001), y + r * 0.33);
        highlightP.x *= aspect;

        float sharp = 1.0 - smoothstep(0.20, 1.0, ellipseField(highlightP, vec2(r * 0.13, r * 0.30)));

        vec2 rimP = uv - vec2(x + r * 0.30 / max(aspect, 0.001), y - r * 0.10);
        rimP.x *= aspect;
        float rim = 1.0 - smoothstep(0.78, 1.05, ellipseField(rimP, vec2(r * 0.28, r * 0.66)));
        rim *= smoothstep(-0.10, 0.35, rimP.x / max(r, 0.001));

        resultHighlight = max(resultHighlight, (sharp * 0.86 + rim * 0.22) * life);
      }

      return vec2(resultMask, resultHighlight);
    }

    vec2 fieldNormal(vec2 uv, float t) {
      vec2 px = 1.0 / uResolution;
      float e = max(px.x, px.y) * 2.0;

      float l = poolMask(uv - vec2(e, 0.0), t);
      float r = poolMask(uv + vec2(e, 0.0), t);
      float d = poolMask(uv - vec2(0.0, e), t);
      float u = poolMask(uv + vec2(0.0, e), t);

      return normalize(vec2(l - r, d - u) + vec2(0.0001));
    }

    float bubbleRings(vec2 uv, float t, float body) {
      float b = 0.0;

      vec2 gridUv = uv * vec2(8.0, 15.0);
      vec2 cell = floor(gridUv);
      vec2 local = fract(gridUv) - 0.5;
      float rnd = hash21(cell);
      local.y += fract(t * mix(0.025, 0.078, rnd) + rnd) - 0.5;

      float radius = mix(0.06, 0.18, hash21(cell + 4.9));
      float dist = length(local);
      float ring =
        smoothstep(radius + 0.032, radius, dist) -
        smoothstep(radius, radius - 0.034, dist);

      b += ring * step(0.82, rnd);

      vec2 g2 = uv * vec2(15.0, 24.0);
      vec2 c2 = floor(g2);
      vec2 l2 = fract(g2) - 0.5;
      float r2 = hash21(c2 + 17.7);
      l2.y += fract(t * (0.035 + r2 * 0.050) + r2) - 0.5;
      float d2 = length(l2);
      float ring2 = smoothstep(0.13, 0.10, d2) - smoothstep(0.10, 0.072, d2);
      b += ring2 * step(0.90, r2) * 0.55;

      return b * body;
    }

    float verticalGlare(float x, float center, float width, float softness) {
      return exp(-pow((x - center) / width, 2.0)) * softness;
    }

    void main() {
      vec2 uv = gl_FragCoord.xy / uResolution;
      float t = uTime;

      float surface = surfaceHeight(uv.x, t);
      float body = poolMaskFromSurface(uv, surface);
      vec2 droplet = dropletFields(uv, t);
      float drops = droplet.x;
      float dropHi = droplet.y;
      float mask = clamp(max(body, drops), 0.0, 1.0);

      vec3 bgTop = vec3(0.052, 0.038, 0.051);
      vec3 bgBottom = vec3(0.006, 0.005, 0.007);
      float bgGlow = exp(-length(vec2((uv.x - 0.50) * 1.25, (uv.y - 0.58) * 0.75)) * 3.0);
      vec3 bg = mix(bgBottom, bgTop, uv.y * 0.78 + 0.08);
      bg += vec3(0.070, 0.014, 0.027) * bgGlow * 0.34;

      float depth = clamp((surface - uv.y) * 2.35, 0.0, 1.0);
      float sideDepth = pow(abs(uv.x - 0.5) * 1.72, 2.0);
      float opticalDepth = clamp(depth + sideDepth * 0.28 + body * 0.10, 0.0, 1.0);

      float q1 = fbm(vec2(uv.x * 2.2 + t * 0.025, uv.y * 2.9 - t * 0.016));
      float q2 = fbm(vec2(uv.x * 6.4 - t * 0.020, uv.y * 5.8 + t * 0.013));
      float fine = noise(vec2(uv.x * 24.0 + t * 0.075, uv.y * 27.0 - t * 0.050));

      vec3 redClear = vec3(0.92, 0.018, 0.036);
      vec3 redBody = vec3(0.48, 0.003, 0.022);
      vec3 redDeep = vec3(0.085, 0.001, 0.007);

      vec3 liquid = mix(redClear, redBody, smoothstep(0.0, 0.45, opticalDepth));
      liquid = mix(liquid, redDeep, smoothstep(0.32, 1.0, opticalDepth));
      liquid *= 0.78 + q1 * 0.18 + q2 * 0.22;
      liquid += vec3(fine * 0.012);

      vec2 n2 = fieldNormal(uv, t);
      vec3 N = normalize(vec3(n2.x * 1.55, n2.y * 1.55, 0.48));
      vec3 L = normalize(vec3(-0.46, 0.70, 0.82));
      vec3 V = vec3(0.0, 0.0, 1.0);
      vec3 H = normalize(L + V);

      float diffuse = max(dot(N, L), 0.0);
      float specTight = pow(max(dot(N, H), 0.0), 74.0);
      float specWide = pow(max(dot(N, H), 0.0), 18.0);
      float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.5);

      float glareA = verticalGlare(uv.x, 0.245 + sin(t * 0.045) * 0.010, 0.040, 1.0);
      float glareB = verticalGlare(uv.x, 0.765 + sin(t * 0.039 + 1.7) * 0.008, 0.027, 1.0);
      float glareMask = smoothstep(0.06, 0.72, uv.y) * (1.0 - smoothstep(0.96, 1.04, uv.y));

      float meniscus = exp(-abs(uv.y - surface) * 360.0) * body;
      float topTransparency = smoothstep(surface - 0.065, surface + 0.010, uv.y);
      float bubbles = bubbleRings(uv, t, body) * (0.35 + depth * 0.65);
      float dropSpark = drops * (0.35 + 0.65 * specTight);

      liquid += vec3(1.0, 0.28, 0.24) * specTight * 1.10;
      liquid += vec3(1.0, 0.18, 0.14) * specWide * 0.16;
      liquid += vec3(1.0, 0.12, 0.11) * diffuse * 0.08;
      liquid += vec3(1.0, 0.08, 0.08) * fresnel * 0.11;
      liquid += vec3(1.0, 0.31, 0.25) * (glareA * 0.090 + glareB * 0.070) * glareMask * mask;
      liquid += vec3(1.0, 0.52, 0.44) * bubbles * 0.34;
      liquid += vec3(1.0, 0.30, 0.24) * meniscus * 0.30;
      liquid += vec3(1.0, 0.36, 0.30) * dropSpark * 0.22;
      liquid += vec3(1.0, 0.68, 0.54) * dropHi * 0.52;

      liquid *= mix(1.0, 0.70, sideDepth * body);
      liquid = mix(liquid, redClear * 0.86, drops * 0.16);
      liquid = mix(liquid, redClear * 0.74, topTransparency * body * 0.10);

      float alpha = smoothstep(0.01, 0.86, mask);
      vec3 color = mix(bg, liquid, alpha);

      vec2 centered = uv - 0.5;
      float vignette = smoothstep(0.78, 0.18, dot(centered, centered));
      color *= 0.84 + vignette * 0.16;

      color = color / (color + vec3(0.70));
      color = pow(color, vec3(0.92));

      gl_FragColor = vec4(color, 1.0);
    }
  `;

  function compileShader(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(shader) || 'Shader compile error';
      gl.deleteShader(shader);
      throw new Error(message);
    }

    return shader;
  }

  function createProgram(vertex, fragment) {
    const program = gl.createProgram();
    const vs = compileShader(gl.VERTEX_SHADER, vertex);
    const fs = compileShader(gl.FRAGMENT_SHADER, fragment);

    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);

    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const message = gl.getProgramInfoLog(program) || 'Program link error';
      gl.deleteProgram(program);
      throw new Error(message);
    }

    return program;
  }

  let program;

  try {
    program = createProgram(vertexSource, fragmentSource);
  } catch (error) {
    console.error(error);
    fallback.hidden = false;
    canvas.hidden = true;
    return;
  }

  const positionLocation = gl.getAttribLocation(program, 'aPosition');
  const resolutionLocation = gl.getUniformLocation(program, 'uResolution');
  const timeLocation = gl.getUniformLocation(program, 'uTime');
  const fillLocation = gl.getUniformLocation(program, 'uFill');

  const positionBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([
      -1, -1,
       1, -1,
      -1,  1,
      -1,  1,
       1, -1,
       1,  1
    ]),
    gl.STATIC_DRAW
  );

  gl.useProgram(program);
  gl.enableVertexAttribArray(positionLocation);
  gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);

  const MAX_FILL = 0.955;
  const START_FILL = 0.018;
  const TAU_SECONDS = 54.0;

  let watchedMs = 0;
  let visibleSince = document.hidden ? null : performance.now();

  function visibleTimeMs(now) {
    if (document.hidden || visibleSince === null) return watchedMs;
    return watchedMs + (now - visibleSince);
  }

  document.addEventListener('visibilitychange', () => {
    const now = performance.now();

    if (document.hidden) {
      if (visibleSince !== null) {
        watchedMs += now - visibleSince;
        visibleSince = null;
      }
    } else {
      visibleSince = now;
    }
  });

  function choosePixelRatio() {
    const dpr = window.devicePixelRatio || 1;
    const cssPixels = window.innerWidth * window.innerHeight;
    const nativePixels = cssPixels * dpr * dpr;
    const cores = navigator.hardwareConcurrency || 4;
    const memory = navigator.deviceMemory || 4;
    const lowPowerDevice = cores <= 4 || memory <= 3;
    const renderPixelBudget = lowPowerDevice ? 360_000 : 720_000;
    const budgetDpr = Math.max(
      1,
      Math.sqrt(renderPixelBudget / Math.max(1, cssPixels))
    );

    if (nativePixels > 4_500_000) return Math.min(dpr, budgetDpr, 1.05);
    if (nativePixels > 2_800_000) return Math.min(dpr, budgetDpr, 1.18);
    if (nativePixels > 1_700_000) return Math.min(dpr, budgetDpr, 1.30);

    return Math.min(dpr, Math.max(1, budgetDpr), 1.45);
  }

  function resize() {
    const cssWidth = Math.max(1, window.innerWidth);
    const cssHeight = Math.max(1, window.innerHeight);
    const dpr = choosePixelRatio();
    const width = Math.max(1, Math.round(cssWidth * dpr));
    const height = Math.max(1, Math.round(cssHeight * dpr));

    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }
  }

  let resizeQueued = false;

  function scheduleResize() {
    if (resizeQueued) {
      return;
    }

    resizeQueued = true;

    requestAnimationFrame(() => {
      resizeQueued = false;
      resize();
    });
  }

  resize();
  window.addEventListener('resize', scheduleResize, { passive: true });
  window.addEventListener('orientationchange', scheduleResize, { passive: true });

  const FRAME_BUDGETS_MS = [
    1000 / 60,
    1000 / 45,
    1000 / 30
  ];

  let frameBudgetIndex = 0;
  let targetFrameMs = FRAME_BUDGETS_MS[frameBudgetIndex];
  let lastDrawAt = 0;
  let nextDrawAt = 0;
  let sampledFrames = 0;
  let slowFrames = 0;
  let fastFrames = 0;

  function updateFrameBudget(frameGapMs, drawCostMs) {
    sampledFrames++;

    if (
      frameGapMs > targetFrameMs * 1.55 ||
      drawCostMs > targetFrameMs * 0.70
    ) {
      slowFrames++;
    } else if (
      frameGapMs < targetFrameMs * 1.20 &&
      drawCostMs < targetFrameMs * 0.45
    ) {
      fastFrames++;
    }

    if (sampledFrames < 90) {
      return;
    }

    if (
      slowFrames > 24 &&
      frameBudgetIndex < FRAME_BUDGETS_MS.length - 1
    ) {
      frameBudgetIndex++;
    } else if (
      fastFrames > 82 &&
      frameBudgetIndex > 0
    ) {
      frameBudgetIndex--;
    }

    targetFrameMs = FRAME_BUDGETS_MS[frameBudgetIndex];
    nextDrawAt = 0;
    sampledFrames = 0;
    slowFrames = 0;
    fastFrames = 0;
  }

  function render(now) {
    requestAnimationFrame(render);

    if (document.hidden) {
      lastDrawAt = 0;
      nextDrawAt = 0;
      return;
    }

    if (
      nextDrawAt &&
      now < nextDrawAt - 1
    ) {
      return;
    }

    const frameGapMs =
      lastDrawAt
        ? now - lastDrawAt
        : targetFrameMs;

    lastDrawAt = now;

    if (
      !nextDrawAt ||
      now - nextDrawAt > targetFrameMs * 2
    ) {
      nextDrawAt = now + targetFrameMs;
    } else {
      nextDrawAt += targetFrameMs;
    }

    const drawStartedAt = performance.now();

    const seconds = visibleTimeMs(now) / 1000;
    const normalizedFill = 1 - Math.exp(-seconds / TAU_SECONDS);
    const fill = START_FILL + (MAX_FILL - START_FILL) * normalizedFill;

    gl.useProgram(program);
    gl.uniform2f(resolutionLocation, canvas.width, canvas.height);
    gl.uniform1f(timeLocation, now / 1000);
    gl.uniform1f(fillLocation, fill);

    gl.drawArrays(gl.TRIANGLES, 0, 6);

    updateFrameBudget(
      frameGapMs,
      performance.now() - drawStartedAt
    );
  }

  requestAnimationFrame(render);
})();
