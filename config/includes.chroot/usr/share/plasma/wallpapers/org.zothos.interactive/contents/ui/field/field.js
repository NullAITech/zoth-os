/* Hermetic field: generated loop as the picture, Three.js plasma on top.
   Rainbow noise, ordered pixels, ASCII, and braille follow the pointer.
   Optimized: single-active-workstation pause/resume, 24fps video-synced texture
   uploads, 30fps shader cap, and zero-quality-loss glyph rendering. */
(function () {
  var ROOMS = {
    orrery: { tint: [0.83, 0.69, 0.42] },
    eclipse: { tint: [0.79, 0.82, 0.86] },
    vault: { tint: [0.56, 0.64, 1.0] },
    marble: { tint: [0.91, 0.84, 0.76] },
    comet: { tint: [0.62, 0.91, 1.0] },
    temple: { tint: [0.91, 0.93, 0.96] },
    abyss: { tint: [0.24, 0.86, 0.59] },
    zodiac: { tint: [0.83, 0.54, 0.42] }
  };

  var mode = "comet";
  var pointer = { x: 0.62, y: 0.42 };
  var isActive = true;
  var rafId = 0;
  var lastFrame = 0;
  var lastGlyph = 0;
  var lastVideoTime = -1;
  var video = document.getElementById("plate");
  var glyphs = document.getElementById("glyphs");
  var gctx = glyphs.getContext("2d");
  var renderer, material, quad;

  // Cap active frame pacing to ~30fps (source room videos are 24fps).
  var MIN_FRAME_MS = 32;
  var MIN_GLYPH_MS = 85;

  function room() {
    return ROOMS[mode] || ROOMS.comet;
  }

  function kick() {
    if (!isActive) return;
    if (!video.paused) return;
    var play = video.play();
    if (play && play.catch) play.catch(function () {});
  }

  function renderOnce(now) {
    var t = (now || performance.now()) * 0.001;
    material.uniforms.uTime.value = t;
    material.uniforms.uPointer.value.set(pointer.x, pointer.y);
    if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
      lastVideoTime = video.currentTime;
      tex.needsUpdate = true;
    }
    renderer.render(scene, camera);
    if (document.title !== "zoth-field-live") document.title = "zoth-field-live";
  }

  function scheduleLoop() {
    if (!isActive || rafId) return;
    rafId = requestAnimationFrame(frame);
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  window.zothSetActive = function (next) {
    var want = Boolean(next);
    if (want === isActive) return;
    isActive = want;
    if (!isActive) {
      stopLoop();
      video.pause();
    } else {
      lastFrame = 0;
      kick();
      scheduleLoop();
    }
  };

  window.zothSetMode = function (next) {
    if (!ROOMS[next]) return;
    var changed = next !== mode;
    mode = next;
    var src = "videos/" + next + ".mp4";
    if (video.getAttribute("src") !== src) {
      video.src = src;
      lastVideoTime = -1;
      video.load();
      if (isActive) kick();
    }
    if (material) {
      var tint = room().tint;
      material.uniforms.uTint.value.setRGB(tint[0], tint[1], tint[2]);
    }
    // Draw a fresh crisp frame on mode switch even when this monitor is paused.
    if (changed && !isActive) {
      var onReady = function () {
        video.removeEventListener("loadeddata", onReady);
        renderOnce(performance.now());
        paintGlyphs(performance.now());
      };
      video.addEventListener("loadeddata", onReady);
    }
  };

  window.zothPointer = function (nx, ny) {
    pointer.x = Math.max(0, Math.min(1, nx));
    pointer.y = Math.max(0, Math.min(1, ny));
  };

  video.addEventListener("loadeddata", function () {
    lastVideoTime = -1;
    if (isActive) kick();
    else renderOnce(performance.now());
  });
  document.addEventListener("pointermove", function (ev) {
    if (!isActive) return;
    window.zothPointer(ev.clientX / window.innerWidth, ev.clientY / window.innerHeight);
  });

  var params = new URLSearchParams(location.search);
  if (ROOMS[params.get("mode")]) mode = params.get("mode");
  video.src = "videos/" + mode + ".mp4";
  video.muted = true;
  video.loop = true;
  kick();

  var canvas = document.getElementById("gl");
  renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: false, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setClearColor(0x000000, 0);

  var camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  var scene = new THREE.Scene();
  var tex = new THREE.VideoTexture(video);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;

  var tint = room().tint;
  material = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    uniforms: {
      tVideo: { value: tex },
      uTime: { value: 0 },
      uPointer: { value: new THREE.Vector2(pointer.x, pointer.y) },
      uTint: { value: new THREE.Color(tint[0], tint[1], tint[2]) },
      uResolution: { value: new THREE.Vector2(1, 1) }
    },
    vertexShader: [
      "varying vec2 vUv;",
      "void main() {",
      "  vUv = uv;",
      "  gl_Position = vec4(position.xy, 0.0, 1.0);",
      "}"
    ].join("\n"),
    fragmentShader: [
      "uniform sampler2D tVideo;",
      "uniform float uTime;",
      "uniform vec2 uPointer;",
      "uniform vec3 uTint;",
      "uniform vec2 uResolution;",
      "varying vec2 vUv;",
      "float bayer(vec2 p) {",
      "  vec2 f = floor(mod(p, 4.0));",
      "  float i = f.x + f.y * 4.0;",
      "  return fract(sin(i * 12.9898) * 78.233);",
      "}",
      "void main() {",
      "  vec2 uv = vUv;",
      "  vec2 from = uv - vec2(uPointer.x, 1.0 - uPointer.y);",
      "  float dist = length(from);",
      "  float pull = exp(-dist * 5.5);",
      "  float n1 = sin(uv.x * 14.0 + uTime * 1.3);",
      "  float n2 = cos(uv.y * 11.0 - uTime * 0.9);",
      "  float n3 = sin((uv.x + uv.y) * 9.0 + uTime * 0.6);",
      "  vec2 warp = vec2(n1 * n2, n3) * (0.008 + pull * 0.045);",
      "  vec3 vid = texture2D(tVideo, clamp(uv + warp, 0.0, 1.0)).rgb;",
      "  float hue = fract(uv.x * 0.45 + uv.y * 0.25 + uTime * 0.04 + n1 * 0.08);",
      "  vec3 rain = clamp(abs(mod(hue * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);",
      "  float plasma = 0.5 + 0.5 * sin(uv.x * 22.0 + uTime * 1.6 + n2 * 2.4);",
      "  plasma *= 0.5 + 0.5 * sin(uv.y * 16.0 - uTime * 1.1 + pull * 5.0);",
      "  vec3 glow = mix(uTint, rain, 0.72) * plasma;",
      "  float pix = mix(2.0, 18.0, pull);",
      "  vec2 cell = floor(uv * uResolution / pix);",
      "  float grain = bayer(cell) - 0.5;",
      "  vec3 col = vid + glow * (0.16 + pull * 0.7);",
      "  col += grain * (0.06 + pull * 0.12);",
      "  float split = pull * 0.004;",
      "  col.r += texture2D(tVideo, clamp(uv + warp + vec2(split, 0.0), 0.0, 1.0)).r * pull * 0.25;",
      "  col.b += texture2D(tVideo, clamp(uv + warp - vec2(split, 0.0), 0.0, 1.0)).b * pull * 0.25;",
      "  gl_FragColor = vec4(col, 1.0);",
      "}"
    ].join("\n")
  });
  quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  scene.add(quad);

  var ascii = " .:-=+*#%@";
  var BITS = [1, 2, 4, 64, 8, 16, 32, 128];

  function resize() {
    var w = window.innerWidth;
    var h = window.innerHeight;
    renderer.setSize(w, h, false);
    glyphs.width = w;
    glyphs.height = h;
    material.uniforms.uResolution.value.set(w, h);
    if (!isActive) {
      renderOnce(performance.now());
      paintGlyphs(performance.now());
    }
  }
  window.addEventListener("resize", resize);
  resize();

  function paintGlyphs(time) {
    var w = glyphs.width;
    var h = glyphs.height;
    gctx.clearRect(0, 0, w, h);
    var cell = 16;
    var cols = Math.ceil(w / cell);
    var rows = Math.ceil(h / cell);
    var tint = room().tint;
    var rgbPrefix = "rgba(" + Math.round(tint[0] * 255) + "," + Math.round(tint[1] * 255) + "," + Math.round(tint[2] * 255) + ",";
    var px = pointer.x * w;
    var py = pointer.y * h;
    var t1 = time * 0.0017;
    var t2 = time * 0.0011;
    gctx.font = "11px monospace";
    gctx.textBaseline = "top";
    var lastFill = "";
    for (var y = 0; y < rows; y++) {
      var cy = y * cell + cell * 0.5;
      var dy = cy - py;
      var dySq = dy * dy;
      var cosY = Math.cos(y * 0.29 - t2);
      for (var x = 0; x < cols; x++) {
        var n = Math.abs(Math.sin(x * 0.37 + t1) * cosY);
        var cx = x * cell + cell * 0.5;
        var dx = cx - px;
        var distSq = dx * dx + dySq;
        // Skip Math.exp/sqrt completely outside influence radius when base noise is too low.
        var pull = distSq < 640000 ? Math.exp(-Math.sqrt(distSq) / 180) : 0;
        var gate = n * 0.55 + pull;
        if (gate < 0.62) continue;
        var alpha = ((0.18 + pull * 0.75) * (gate > 0.8 ? 1 : 0.65)).toFixed(2);
        var fill = rgbPrefix + alpha + ")";
        if (fill !== lastFill) {
          gctx.fillStyle = fill;
          lastFill = fill;
        }
        if ((x + y) % 3 === 0) {
          gctx.fillText(ascii[Math.floor(n * (ascii.length - 1))], x * cell + 2, y * cell + 2);
        } else {
          var mask = Math.floor(n * 255) ^ (pull > 0.4 ? 0xFF : 0x24);
          var ox = x * cell + 4;
          var oy = y * cell + 2;
          for (var b = 0; b < 8; b++) {
            if (mask & BITS[b]) {
              gctx.fillRect(ox + (b < 4 ? 0 : 5), oy + (b % 4) * 3.2, 1.6, 1.6);
            }
          }
        }
      }
    }
  }

  function frame(now) {
    rafId = 0;
    if (!isActive) return;
    rafId = requestAnimationFrame(frame);
    if (now - lastFrame < MIN_FRAME_MS) return;
    lastFrame = now;
    renderOnce(now);
    if (now - lastGlyph >= MIN_GLYPH_MS) {
      paintGlyphs(now);
      lastGlyph = now;
    }
  }

  scheduleLoop();
  // Only recover playback on the active workstation; never wake paused monitors.
  setInterval(kick, 4000);
})();
