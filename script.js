/* ============================================================
   OUTRAGE — Simulator Logic (v4 — full)
   Performance: offscreen canvas, batched particles,
   delta time, adaptive quality, visibility pause
   ============================================================ */


/* ============================================================
   DOM REFERENCES
   ============================================================ */

const canvas = document.getElementById("simulation");
const ctx = canvas.getContext("2d", { alpha: false });
const canvasFrame = document.getElementById("canvasFrame");


/* ============================================================
   STATE
   ============================================================ */

let W = 0, H = 0;
let paused = false;
let time = 0;
let flash = 0;
let shake = 0;
let gust = 0;
let elapsedTime = 0;
let lastFrameTime = performance.now();
let speedMultiplier = 1;

let perfMode = false;
let currentQuality = 1;
let fpsSamples = [];
let lastFpsCheck = 0;
let lastHudUpdate = 0;

const settings = {
    wind: 180,
    direction: 270,
    radius: 120,
    intensity: 70,
    debris: 500,
    rain: 60,
    environment: "normal",
    sound: false,
    volume: 50,
    autoEnv: false,
    shakeEnabled: true
};

let particles = [];
let rainDrops = [];
let clouds = [];
let groundParticles = [];

let bgCanvas = null;
let bgCtx = null;
let funnelCanvas = null;
let funnelCtx = null;
let cachedEnv = null;

let autoEnvTimer = 0;
let audioCtx = null;
let windSource = null;
let windGain = null;
let tabVisible = true;

const random = (min, max) => Math.random() * (max - min) + min;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const root = document.documentElement;


/* ============================================================
   THEME
   ============================================================ */

const themeToggle = document.getElementById("themeToggle");

function setTheme(theme) {
    root.setAttribute("data-theme", theme);
    localStorage.setItem("outrage-theme", theme);
}

if (themeToggle) {
    themeToggle.addEventListener("click", () => {
        const current = root.getAttribute("data-theme");
        setTheme(current === "dark" ? "light" : "dark");
    });
}

const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
mediaQuery.addEventListener("change", e => {
    if (!localStorage.getItem("outrage-theme")) {
        setTheme(e.matches ? "dark" : "light");
    }
});


/* ============================================================
   MOBILE MENU
   ============================================================ */

const menuToggle = document.getElementById("menuToggle");
const mainNav = document.getElementById("mainNav");

if (menuToggle && mainNav) {
    menuToggle.addEventListener("click", () => {
        const isOpen = mainNav.classList.toggle("open");
        menuToggle.setAttribute("aria-expanded", String(isOpen));
    });

    mainNav.querySelectorAll("a").forEach(link => {
        link.addEventListener("click", () => {
            mainNav.classList.remove("open");
            menuToggle.setAttribute("aria-expanded", "false");
        });
    });

    document.addEventListener("click", e => {
        if (!mainNav.classList.contains("open")) return;
        if (mainNav.contains(e.target) || menuToggle.contains(e.target)) return;
        mainNav.classList.remove("open");
        menuToggle.setAttribute("aria-expanded", "false");
    });
}


/* ============================================================
   SCROLL PROGRESS + HEADER SCROLLED
   ============================================================ */

const scrollProgress = document.getElementById("scrollProgress");
const header = document.querySelector("header");
let ticking = false;

function updateScrollState() {
    const scrollTop = window.scrollY;
    const docHeight = document.documentElement.scrollHeight - window.innerHeight;
    const progress = docHeight > 0 ? (scrollTop / docHeight) * 100 : 0;

    if (scrollProgress) scrollProgress.style.width = `${progress}%`;
    if (header) header.classList.toggle("scrolled", scrollTop > 20);
    ticking = false;
}

window.addEventListener("scroll", () => {
    if (!ticking) {
        requestAnimationFrame(updateScrollState);
        ticking = true;
    }
}, { passive: true });


/* ============================================================
   SCROLL SPY
   ============================================================ */

const navLinks = document.querySelectorAll("nav a[data-nav]");
const sections = Array.from(navLinks).map(link => {
    const id = link.getAttribute("href").slice(1);
    return document.getElementById(id);
}).filter(Boolean);

function updateActiveNav() {
    const scrollPos = window.scrollY + 120;
    let currentSection = null;

    for (const section of sections) {
        if (section.offsetTop <= scrollPos) currentSection = section.id;
    }

    navLinks.forEach(link => {
        const id = link.getAttribute("href").slice(1);
        link.classList.toggle("active", id === currentSection);
    });
}

window.addEventListener("scroll", updateActiveNav, { passive: true });
updateActiveNav();


/* ============================================================
   PRESETS
   ============================================================ */

const PRESETS = {
    ef1: { wind: 160, radius: 80, intensity: 45, debris: 300, rain: 40 },
    ef2: { wind: 195, radius: 110, intensity: 60, debris: 500, rain: 55 },
    ef3: { wind: 240, radius: 150, intensity: 75, debris: 700, rain: 70 },
    ef4: { wind: 290, radius: 200, intensity: 88, debris: 950, rain: 80 },
    ef5: { wind: 380, radius: 260, intensity: 100, debris: 1200, rain: 90 }
};


/* ============================================================
   AUDIO
   ============================================================ */

function initAudio() {
    if (audioCtx) return;

    try {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();

        const bufferSize = audioCtx.sampleRate * 2;
        const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = Math.random() * 2 - 1;
        }

        windSource = audioCtx.createBufferSource();
        windSource.buffer = buffer;
        windSource.loop = true;

        const windFilter = audioCtx.createBiquadFilter();
        windFilter.type = "bandpass";
        windFilter.frequency.value = 400;
        windFilter.Q.value = 0.7;

        windGain = audioCtx.createGain();
        windGain.gain.value = 0;

        windSource.connect(windFilter);
        windFilter.connect(windGain);
        windGain.connect(audioCtx.destination);
        windSource.start();
        windSource._filter = windFilter;
    } catch (e) {
        console.warn("Audio init failed:", e);
    }
}

function updateWindAudio() {
    if (!audioCtx || !windGain || !windSource) return;

    if (!settings.sound) {
        windGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.1);
        return;
    }

    const vol = clamp(settings.wind / 500, 0.05, 0.25) * (settings.volume / 100);
    windGain.gain.setTargetAtTime(vol, audioCtx.currentTime, 0.2);

    const freq = 200 + settings.wind * 1.5;
    windSource._filter.frequency.setTargetAtTime(freq, audioCtx.currentTime, 0.3);
}

function playThunder() {
    if (!audioCtx || !settings.sound) return;

    const bufferSize = audioCtx.sampleRate * 1.5;
    const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufferSize, 2);
    }

    const src = audioCtx.createBufferSource();
    src.buffer = buffer;

    const filter = audioCtx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 400;

    const gain = audioCtx.createGain();
    gain.gain.value = 0.4 * (settings.volume / 100);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(audioCtx.destination);
    src.start();
}


/* ============================================================
   RESIZE (debounced)
   ============================================================ */

let resizeTimeout = null;

function handleResize() {
    clearTimeout(resizeTimeout);
    resizeTimeout = setTimeout(resize, 100);
}

function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    W = rect.width;
    H = rect.height;

    canvas.width = W * dpr;
    canvas.height = H * dpr;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    buildBackgroundCache();
    buildFunnelCache();
    createClouds();
    createRain();
    createParticles();
    createGroundParticles();
}

function centerX() { return W * 0.5; }
function groundY() { return H * 0.88; }


/* ============================================================
   OFFSCREEN CACHES
   ============================================================ */

function buildBackgroundCache() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    bgCanvas = document.createElement("canvas");
    bgCanvas.width = W * dpr;
    bgCanvas.height = H * dpr;
    bgCtx = bgCanvas.getContext("2d", { alpha: false });
    bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    bgCtx.fillStyle = "#1e2a27";
    bgCtx.beginPath();
    bgCtx.moveTo(0, H * 0.77);
    bgCtx.lineTo(W * 0.15, H * 0.68);
    bgCtx.lineTo(W * 0.35, H * 0.76);
    bgCtx.lineTo(W * 0.55, H * 0.69);
    bgCtx.lineTo(W * 0.8, H * 0.75);
    bgCtx.lineTo(W, H * 0.68);
    bgCtx.lineTo(W, H);
    bgCtx.lineTo(0, H);
    bgCtx.fill();

    bgCtx.fillStyle = "#1f241f";
    bgCtx.fillRect(0, groundY(), W, H - groundY());

    bgCtx.strokeStyle = "#34403a";
    bgCtx.lineWidth = 1;
    bgCtx.beginPath();
    bgCtx.moveTo(0, groundY());
    bgCtx.lineTo(W, groundY());
    bgCtx.stroke();
}

function buildFunnelCache() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cx = centerX();
    const top = H * 0.24;
    const bottom = groundY();

    funnelCanvas = document.createElement("canvas");
    funnelCanvas.width = W * dpr;
    funnelCanvas.height = H * dpr;
    funnelCtx = funnelCanvas.getContext("2d", { alpha: true });
    funnelCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const grad = funnelCtx.createLinearGradient(cx - W * 0.2, 0, cx + W * 0.2, 0);
    grad.addColorStop(0, "rgba(30, 35, 40, 0.05)");
    grad.addColorStop(0.3, "rgba(47, 53, 58, 0.65)");
    grad.addColorStop(0.5, "rgba(180, 175, 160, 0.72)");
    grad.addColorStop(0.7, "rgba(55, 60, 62, 0.65)");
    grad.addColorStop(1, "rgba(20, 25, 30, 0.03)");

    funnelCtx.beginPath();
    funnelCtx.moveTo(cx - funnelWidth(top), top);

    for (let y = top; y <= bottom; y += 6) {
        const w = funnelWidth(y);
        const wave = Math.sin(y * 0.045) * 3;
        funnelCtx.lineTo(cx - w + wave, y);
    }

    for (let y = bottom; y >= top; y -= 6) {
        const w = funnelWidth(y);
        const wave = Math.sin(y * 0.045) * 3;
        funnelCtx.lineTo(cx + w - wave, y);
    }

    funnelCtx.closePath();
    funnelCtx.fillStyle = grad;
    funnelCtx.fill();
}

function funnelWidth(y) {
    const top = H * 0.24;
    const bottom = groundY();
    const t = clamp((y - top) / (bottom - top), 0, 1);
    const topWidth = W * 0.17;
    const bottomWidth = W * 0.025;
    const width = topWidth + (bottomWidth - topWidth) * t;
    return width * (settings.radius / 120);
}


/* ============================================================
   PARTICLE CREATION
   ============================================================ */

function createClouds() {
    clouds = [];
    for (let i = 0; i < 55; i++) {
        clouds.push({
            x: random(-30, W + 30),
            y: random(0, H * 0.32),
            size: random(20, 65),
            speed: random(0.08, 0.35),
            alpha: random(0.12, 0.38)
        });
    }
}

function createParticles() {
    particles = [];
    for (let i = 0; i < settings.debris; i++) {
        const y = random(H * 0.35, groundY());
        particles.push({
            angle: random(0, Math.PI * 2),
            y,
            radius: random(5, funnelWidth(y) + 45),
            speed: random(0.008, 0.025),
            size: random(0.8, 3.5),
            alpha: random(0.25, 0.85),
            lift: random(0.4, 1.8),
            isBrown: Math.random() > 0.65,
            trailX: new Float32Array(4),
            trailY: new Float32Array(4),
            trailCount: 0,
            trailHead: 0
        });
    }
}

function createGroundParticles() {
    groundParticles = [];
    for (let i = 0; i < 35; i++) {
        groundParticles.push({
            angle: random(0, Math.PI * 2),
            size: random(2, 6),
            speed: random(2.5, 3.5),
            radiusFactor: random(0.8, 1.8),
            alpha: random(0.2, 0.4)
        });
    }
}

function createRain() {
    rainDrops = [];
    for (let i = 0; i < 350; i++) {
        rainDrops.push({
            x: random(0, W),
            y: random(0, H),
            length: random(5, 16),
            speed: random(5, 12)
        });
    }
}


/* ============================================================
   BACKGROUND
   ============================================================ */

function background() {
    const env = settings.environment;
    if (env === "dust") ctx.fillStyle = "#665f50";
    else if (env === "dark") ctx.fillStyle = "#1c2632";
    else ctx.fillStyle = "#2c3d4a";
    ctx.fillRect(0, 0, W, H);
    if (bgCanvas) ctx.drawImage(bgCanvas, 0, 0, W, H);
}


/* ============================================================
   CLOUDS
   ============================================================ */

function drawClouds() {
    const dirRad = (settings.direction * Math.PI) / 180;
    const windX = Math.cos(dirRad) * (settings.wind / 300);
    ctx.fillStyle = "rgba(13, 23, 33, 0.25)";

    clouds.forEach(c => {
        c.x += c.speed + windX * 0.5;
        if (c.x > W + 100) c.x = -100;
        if (c.x < -100) c.x = W + 100;

        ctx.globalAlpha = c.alpha;
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.size, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.arc(c.x + c.size * 0.5, c.y + 5, c.size * 0.7, 0, Math.PI * 2);
        ctx.fill();
    });

    ctx.globalAlpha = 1;
}


/* ============================================================
   FUNNEL
   ============================================================ */

function drawFunnel() {
    if (!funnelCanvas) return;

    const cx = centerX();
    const top = H * 0.24;
    const bottom = groundY();

    ctx.drawImage(funnelCanvas, 0, 0, W, H);

    const swirlAlpha = 0.07 + settings.intensity / 1800;
    const swirlWidth = 2 + settings.intensity / 40;
    const swirlCount = currentQuality >= 1 ? 10 : 5;

    for (let i = 0; i < swirlCount; i++) {
        ctx.beginPath();
        for (let y = top; y < bottom; y += 8) {
            const width = funnelWidth(y);
            const angle = y * 0.035 + time * 2.3 + i * 0.65;
            const x = cx + Math.sin(angle) * width * 0.65;
            if (y === top) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = `rgba(218, 211, 192, ${swirlAlpha})`;
        ctx.lineWidth = swirlWidth;
        ctx.stroke();
    }
}


/* ============================================================
   PARTICLES — batched
   ============================================================ */

function drawParticles() {
    const cx = centerX();
    const windFactor = settings.wind / 180;
    const intensityFactor = settings.intensity / 70;
    const dirRad = (settings.direction * Math.PI) / 180;
    const driftX = Math.cos(dirRad) * 0.5;

    ctx.fillStyle = "rgba(181, 162, 140, 0.6)";
    particles.forEach(p => {
        if (!p.isBrown) return;
        updateAndDrawParticle(p, cx, windFactor, intensityFactor, driftX);
    });

    ctx.fillStyle = "rgba(104, 121, 137, 0.6)";
    particles.forEach(p => {
        if (p.isBrown) return;
        updateAndDrawParticle(p, cx, windFactor, intensityFactor, driftX);
    });
}

function updateAndDrawParticle(p, cx, windFactor, intensityFactor, driftX) {
    p.angle += p.speed * windFactor;
    p.y -= p.lift * intensityFactor;
    p.y += gust * 0.5;

    if (p.y < H * 0.22) {
        p.y = groundY() - random(0, 40);
        p.angle = random(0, Math.PI * 2);
        p.trailCount = 0;
    }

    const maxRadius = funnelWidth(p.y) + 40;
    p.radius += (maxRadius - p.radius) * 0.003;

    const x = cx + Math.cos(p.angle) * p.radius + driftX;
    const y = p.y + Math.sin(p.angle) * 5;

    if (currentQuality >= 1) {
        p.trailX[p.trailHead] = x;
        p.trailY[p.trailHead] = y;
        p.trailHead = (p.trailHead + 1) % 4;
        if (p.trailCount < 4) p.trailCount++;

        if (p.trailCount > 1) {
            const alpha = p.alpha * 0.25;
            ctx.strokeStyle = p.isBrown
                ? `rgba(181, 162, 140, ${alpha})`
                : `rgba(104, 121, 137, ${alpha})`;
            ctx.lineWidth = p.size * 0.6;
            ctx.beginPath();
            const start = (p.trailHead - p.trailCount + 4) % 4;
            ctx.moveTo(p.trailX[start], p.trailY[start]);
            for (let i = 1; i < p.trailCount; i++) {
                const idx = (start + i) % 4;
                ctx.lineTo(p.trailX[idx], p.trailY[idx]);
            }
            ctx.stroke();
        }
    }

    ctx.beginPath();
    ctx.arc(x, y, p.size, 0, Math.PI * 2);
    ctx.fill();
}


/* ============================================================
   RAIN
   ============================================================ */

function drawRain() {
    if (settings.rain <= 0) return;

    const dirRad = (settings.direction * Math.PI) / 180;
    const slantX = Math.cos(dirRad) * (2 + settings.wind / 180);

    ctx.strokeStyle = "rgba(180, 208, 225, 0.35)";
    ctx.lineWidth = 1;
    ctx.beginPath();

    rainDrops.forEach(drop => {
        drop.y += drop.speed * (settings.rain / 60);
        drop.x += slantX * 0.3;

        if (drop.y > H) {
            drop.y = random(-50, 0);
            drop.x = random(0, W);
        }
        if (drop.x < -20) drop.x = W + 20;
        if (drop.x > W + 20) drop.x = -20;

        ctx.moveTo(drop.x, drop.y);
        ctx.lineTo(drop.x - slantX * 0.4, drop.y - drop.length);
    });

    ctx.stroke();
}


/* ============================================================
   DUST
   ============================================================ */

function drawDust() {
    const cx = centerX();
    const glow = ctx.createRadialGradient(cx, groundY(), 5, cx, groundY(), W * 0.27);
    glow.addColorStop(0, `rgba(168, 148, 119, ${settings.intensity / 220})`);
    glow.addColorStop(1, "rgba(120, 110, 90, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, H * 0.45, W, H * 0.55);
}


/* ============================================================
   LIGHTNING
   ============================================================ */

function drawLightning() {
    if (flash <= 0) return;
    ctx.fillStyle = `rgba(220, 235, 255, ${flash * 0.13})`;
    ctx.fillRect(0, 0, W, H);
}


/* ============================================================
   GROUND PARTICLES
   ============================================================ */

function drawGroundParticles() {
    const cx = centerX();
    const groundFunnelWidth = funnelWidth(groundY());
    ctx.fillStyle = "rgba(165, 148, 120, 0.3)";

    groundParticles.forEach(p => {
        p.angle += p.speed * 0.016;
        const radius = groundFunnelWidth * p.radiusFactor;
        const x = cx + Math.cos(p.angle) * radius;
        const y = groundY() - Math.abs(Math.sin(p.angle)) * 30;
        ctx.beginPath();
        ctx.arc(x, y, p.size, 0, Math.PI * 2);
        ctx.fill();
    });
}


/* ============================================================
   EF SCALE
   ============================================================ */

function getEFScale(wind) {
    if (wind < 105) return "EF0";
    if (wind < 138) return "EF1";
    if (wind < 178) return "EF2";
    if (wind < 218) return "EF3";
    if (wind < 322) return "EF4";
    return "EF5";
}

function getEFColor(ef) {
    const varName = `--ef${ef.slice(-1)}`;
    const computed = getComputedStyle(root).getPropertyValue(varName).trim();
    return computed || "#b8a03a";
}


/* ============================================================
   TELEMETRY
   ============================================================ */

let lastTelemetry = {};

function updateTelemetry(force = false) {
    const ef = getEFScale(settings.wind);
    const pressure = Math.round(1008 - settings.intensity * 0.65);
    const status = paused ? "Paused" : "Active";

    if (!force) {
        if (
            lastTelemetry.wind === settings.wind &&
            lastTelemetry.debris === settings.debris &&
            lastTelemetry.intensity === settings.intensity &&
            lastTelemetry.ef === ef &&
            lastTelemetry.status === status
        ) return;
    }

    lastTelemetry = {
        wind: settings.wind,
        debris: settings.debris,
        intensity: settings.intensity,
        ef,
        status
    };

    document.getElementById("metricWind").textContent = settings.wind;
    document.getElementById("metricParticles").textContent = settings.debris;
    document.getElementById("metricIntensity").textContent = settings.intensity;
    document.getElementById("pressure").textContent = pressure;
    document.getElementById("canvasState").textContent = status;

    const efEl = document.getElementById("canvasEF");
    efEl.textContent = ef;
    efEl.style.background = getEFColor(ef);

    const windBar = document.getElementById("windBar");
    const intensityBar = document.getElementById("intensityBar");
    if (windBar) windBar.style.width = `${(settings.wind / 500) * 100}%`;
    if (intensityBar) intensityBar.style.width = `${settings.intensity}%`;
}


/* ============================================================
   HUD
   ============================================================ */

function updateHUD(now) {
    if (now - lastHudUpdate < 250) return;
    lastHudUpdate = now;

    const fps = fpsSamples.length > 0
        ? Math.round(fpsSamples.reduce((a, b) => a + b, 0) / fpsSamples.length)
        : 60;
    const fpsEl = document.getElementById("fpsDisplay");
    if (fpsEl) fpsEl.textContent = `${fps} FPS`;

    const load = Math.min(100, (settings.debris / 1200) * 100);
    const loadFill = document.getElementById("loadFill");
    const loadText = document.getElementById("loadText");
    if (loadFill) loadFill.style.width = `${load}%`;
    if (loadText) loadText.textContent = `${Math.round(load)}%`;

    const mins = Math.floor(elapsedTime / 60);
    const secs = Math.floor(elapsedTime % 60);
    const timerEl = document.getElementById("timerDisplay");
    if (timerEl) timerEl.textContent =
        `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}


/* ============================================================
   ADAPTIVE QUALITY
   ============================================================ */

function updateAdaptiveQuality() {
    if (perfMode) {
        currentQuality = 0.5;
        return;
    }

    if (fpsSamples.length < 10) return;

    const avgFps = fpsSamples.reduce((a, b) => a + b, 0) / fpsSamples.length;
    if (avgFps < 45) currentQuality = 0.5;
    else if (avgFps > 55) currentQuality = 1;
}


/* ============================================================
   ANIMATION LOOP
   ============================================================ */

function animate(now) {
    requestAnimationFrame(animate);

    if (!tabVisible) {
        lastFrameTime = now;
        return;
    }

    const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
    lastFrameTime = now;

    const fps = dt > 0 ? 1 / dt : 60;
    fpsSamples.push(fps);
    if (fpsSamples.length > 20) fpsSamples.shift();

    if (now - lastFpsCheck > 2000) {
        lastFpsCheck = now;
        updateAdaptiveQuality();
    }

    if (flash > 0) {
        flash *= 0.88;
        if (flash < 0.01) flash = 0;
    }

    if (gust > 0) {
        gust *= 0.92;
        if (gust < 0.1) gust = 0;
    }

    if (shake > 0 && settings.shakeEnabled) {
        shake *= 0.9;
        if (shake < 0.5) shake = 0;
        const sx = (Math.random() - 0.5) * shake;
        const sy = (Math.random() - 0.5) * shake;
        canvas.style.transform = `translate(${sx}px, ${sy}px)`;
    } else if (canvas.style.transform) {
        canvas.style.transform = "";
    }

    updateHUD(now);

    if (paused) return;

    const scaledDt = dt * speedMultiplier;
    time += scaledDt * 1.0;
    elapsedTime += scaledDt;

    if (settings.autoEnv) {
        autoEnvTimer += scaledDt;
        if (autoEnvTimer > 15) {
            autoEnvTimer = 0;
            cycleEnvironment();
        }
    }

    background();
    drawClouds();
    drawRain();
    drawDust();
    drawFunnel();
    drawParticles();
    drawGroundParticles();
    drawLightning();
}


/* ============================================================
   AUTO ENVIRONMENT
   ============================================================ */

const ENV_CYCLE = ["normal", "dark", "dust"];

function cycleEnvironment() {
    const current = settings.environment;
    const idx = ENV_CYCLE.indexOf(current);
    const next = ENV_CYCLE[(idx + 1) % ENV_CYCLE.length];
    settings.environment = next;
    const envEl = document.getElementById("environment");
    if (envEl) envEl.value = next;
    updateTelemetry(true);
}


/* ============================================================
   SETTINGS BINDING
   ============================================================ */

const DEFAULT_SETTINGS = {
    wind: 180,
    direction: 270,
    radius: 120,
    intensity: 70,
    debris: 500,
    rain: 60
};

function updateSetting(id, key, suffix) {
    const element = document.getElementById(id);
    if (!element) return;
    const value = document.getElementById(id + "Value");

    element.addEventListener("input", () => {
        settings[key] = Number(element.value);
        if (value) value.textContent = element.value + suffix;
        if (key === "debris") createParticles();
        if (key === "wind") updateWindAudio();
        updateTelemetry();
        saveStateToHash();
    });

    element.addEventListener("dblclick", () => {
        const def = DEFAULT_SETTINGS[key];
        if (def === undefined) return;
        settings[key] = def;
        element.value = def;
        if (value) value.textContent = def + suffix;
        if (key === "debris") createParticles();
        if (key === "wind") updateWindAudio();
        updateTelemetry();
        saveStateToHash();
    });
}

updateSetting("wind", "wind", " km/h");
updateSetting("direction", "direction", "°");
updateSetting("radius", "radius", " m");
updateSetting("intensity", "intensity", "%");
updateSetting("debris", "debris", "");
updateSetting("rain", "rain", "%");

const envSelect = document.getElementById("environment");
if (envSelect) {
    envSelect.addEventListener("change", e => {
        settings.environment = e.target.value;
        cachedEnv = null;
        updateTelemetry(true);
        saveStateToHash();
    });
}


/* ============================================================
   PRESETS
   ============================================================ */

document.querySelectorAll(".preset-btn").forEach(btn => {
    btn.addEventListener("click", () => {
        const preset = PRESETS[btn.dataset.preset];
        if (!preset) return;

        Object.assign(settings, preset);

        Object.keys(preset).forEach(key => {
            const el = document.getElementById(key);
            const val = document.getElementById(key + "Value");
            if (el) el.value = preset[key];
            if (val) {
                const suffix = key === "wind" ? " km/h"
                              : key === "radius" ? " m"
                              : key === "debris" ? ""
                              : "%";
                val.textContent = preset[key] + suffix;
            }
        });

        createParticles();
        updateWindAudio();
        updateTelemetry(true);
        saveStateToHash();
    });
});


/* ============================================================
   SPEED CONTROL
   ============================================================ */

document.querySelectorAll(".speed-btn").forEach(btn => {
    btn.addEventListener("click", () => {
        document.querySelectorAll(".speed-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        speedMultiplier = Number(btn.dataset.speed);
    });
});


/* ============================================================
   FULLSCREEN
   ============================================================ */

const fullscreenBtn = document.getElementById("fullscreenBtn");
if (fullscreenBtn) {
    fullscreenBtn.addEventListener("click", () => {
        if (document.fullscreenElement) {
            document.exitFullscreen();
        } else if (canvasFrame) {
            canvasFrame.requestFullscreen().catch(err => {
                console.warn("Fullscreen failed:", err);
            });
        }
    });
}

document.addEventListener("fullscreenchange", () => {
    setTimeout(resize, 150);
});


/* ============================================================
   PAUSE / RESET / LIGHTNING / GUST / SOUND
   ============================================================ */

function togglePause() {
    paused = !paused;
    const btn = document.getElementById("pauseBtn");
    if (btn) btn.textContent = paused ? "Resume" : "Pause";
    updateTelemetry(true);
}

const pauseBtn = document.getElementById("pauseBtn");
if (pauseBtn) pauseBtn.addEventListener("click", togglePause);

const resetBtn = document.getElementById("resetBtn");
if (resetBtn) {
    resetBtn.addEventListener("click", () => {
        Object.assign(settings, {
            wind: 180,
            direction: 270,
            radius: 120,
            intensity: 70,
            debris: 500,
            rain: 60,
            environment: "normal"
        });

        ["wind", "direction", "radius", "intensity", "debris", "rain"].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = settings[id];
        });

        const envEl = document.getElementById("environment");
        if (envEl) envEl.value = "normal";

        const setText = (id, txt) => {
            const el = document.getElementById(id);
            if (el) el.textContent = txt;
        };
        setText("windValue", "180 km/h");
        setText("directionValue", "270°");
        setText("radiusValue", "120 m");
        setText("intensityValue", "70%");
        setText("debrisValue", "500");
        setText("rainValue", "60%");

        paused = false;
        flash = 0;
        shake = 0;
        gust = 0;
        elapsedTime = 0;
        autoEnvTimer = 0;
        speedMultiplier = 1;

        document.querySelectorAll(".speed-btn").forEach(b => b.classList.remove("active"));
        const defaultSpeed = document.querySelector('.speed-btn[data-speed="1"]');
        if (defaultSpeed) defaultSpeed.classList.add("active");

        if (pauseBtn) pauseBtn.textContent = "Pause";

        cachedEnv = null;
        createParticles();
        createGroundParticles();
        updateWindAudio();
        updateTelemetry(true);
        saveStateToHash();
    });
}

function triggerLightning() {
    flash = 1;
    if (settings.shakeEnabled) shake = 8;
    playThunder();
}

const lightningBtn = document.getElementById("lightningBtn");
if (lightningBtn) lightningBtn.addEventListener("click", triggerLightning);

function triggerGust() {
    gust = 40;
    flash = 0.15;
}

const gustBtn = document.getElementById("gustBtn");
if (gustBtn) gustBtn.addEventListener("click", triggerGust);

function toggleSound() {
    settings.sound = !settings.sound;
    const btn = document.getElementById("soundBtn");
    const volumeControl = document.getElementById("volumeControl");

    if (settings.sound) {
        initAudio();
        if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
        if (btn) btn.textContent = "Sound: On";
        if (volumeControl) volumeControl.hidden = false;
    } else {
        if (btn) btn.textContent = "Sound: Off";
        if (volumeControl) volumeControl.hidden = true;
    }

    updateWindAudio();
}

const soundBtn = document.getElementById("soundBtn");
if (soundBtn) soundBtn.addEventListener("click", toggleSound);

const volumeSlider = document.getElementById("volumeSlider");
if (volumeSlider) {
    volumeSlider.addEventListener("input", e => {
        settings.volume = Number(e.target.value);
        const val = document.getElementById("volumeValue");
        if (val) val.textContent = `${settings.volume}%`;
        updateWindAudio();
    });
}


/* ============================================================
   SCREENSHOT
   ============================================================ */

const screenshotBtn = document.getElementById("screenshotBtn");
if (screenshotBtn) {
    screenshotBtn.addEventListener("click", () => {
        try {
            const link = document.createElement("a");
            link.download = `outrage-tornado-${Date.now()}.png`;
            link.href = canvas.toDataURL("image/png");
            link.click();
        } catch (e) {
            console.warn("Screenshot failed:", e);
        }
    });
}


/* ============================================================
   AUTO ENVIRONMENT TOGGLE
   ============================================================ */

const autoEnvBtn = document.getElementById("autoEnvBtn");
if (autoEnvBtn) {
    autoEnvBtn.addEventListener("click", () => {
        settings.autoEnv = !settings.autoEnv;
        autoEnvBtn.classList.toggle("active", settings.autoEnv);
        autoEnvBtn.innerHTML = `<span class="btn-dot"></span>Auto Environment: ${settings.autoEnv ? "On" : "Off"}`;
        autoEnvTimer = 0;
    });
}


/* ============================================================
   SHAKE TOGGLE
   ============================================================ */

const shakeBtn = document.getElementById("shakeBtn");
if (shakeBtn) {
    shakeBtn.addEventListener("click", () => {
        settings.shakeEnabled = !settings.shakeEnabled;
        shakeBtn.textContent = `Shake: ${settings.shakeEnabled ? "On" : "Off"}`;
        shakeBtn.classList.toggle("active", !settings.shakeEnabled);
    });
}


/* ============================================================
   PERF MODE TOGGLE
   ============================================================ */

const perfBtn = document.getElementById("perfBtn");
if (perfBtn) {
    perfBtn.addEventListener("click", () => {
        perfMode = !perfMode;
        perfBtn.classList.toggle("active", perfMode);
        perfBtn.textContent = `Perf Mode: ${perfMode ? "On" : "Off"}`;
        updateAdaptiveQuality();
    });
}


/* ============================================================
   KEYBOARD SHORTCUTS
   ============================================================ */

document.addEventListener("keydown", e => {
    if (["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)) return;

    if (e.code === "Space") {
        e.preventDefault();
        togglePause();
    } else if (e.key.toLowerCase() === "r") {
        if (resetBtn) resetBtn.click();
    } else if (e.key.toLowerCase() === "l") {
        triggerLightning();
    } else if (e.key.toLowerCase() === "g") {
        triggerGust();
    } else if (e.key.toLowerCase() === "s") {
        toggleSound();
    } else if (e.key.toLowerCase() === "f") {
        if (fullscreenBtn) fullscreenBtn.click();
    } else if (e.key.toLowerCase() === "p") {
        if (screenshotBtn) screenshotBtn.click();
    } else if (e.key.toLowerCase() === "t") {
        if (themeToggle) themeToggle.click();
    }
});


/* ============================================================
   FILTER TABS
   ============================================================ */

const filterButtons = document.querySelectorAll(".filter-btn");
const typeCards = document.querySelectorAll(".type-card");

filterButtons.forEach(btn => {
    btn.addEventListener("click", () => {
        const filter = btn.dataset.filter;

        filterButtons.forEach(b => {
            b.classList.remove("active");
            b.setAttribute("aria-selected", "false");
        });
        btn.classList.add("active");
        btn.setAttribute("aria-selected", "true");

        typeCards.forEach(card => {
            const category = card.dataset.category;
            const show = filter === "all" || category === filter;
            card.style.display = show ? "flex" : "none";
        });
    });
});


/* ============================================================
   URL HASH STATE
   ============================================================ */

function saveStateToHash() {
    const params = new URLSearchParams();
    params.set("w", settings.wind);
    params.set("d", settings.direction);
    params.set("r", settings.radius);
    params.set("i", settings.intensity);
    params.set("p", settings.debris);
    params.set("rn", settings.rain);
    params.set("e", settings.environment);
    const hash = params.toString();
    history.replaceState(null, "", `#${hash}`);
}

function loadStateFromHash() {
    if (!window.location.hash || window.location.hash.length < 2) return false;

    try {
        const params = new URLSearchParams(window.location.hash.slice(1));
        let loaded = false;
        const keyMap = {
            w: ["wind", " km/h"],
            d: ["direction", "°"],
            r: ["radius", " m"],
            i: ["intensity", "%"],
            p: ["debris", ""],
            rn: ["rain", "%"]
        };

        Object.entries(keyMap).forEach(([shortKey, [fullKey, suffix]]) => {
            const val = params.get(shortKey);
            if (val === null) return;
            const num = Number(val);
            if (isNaN(num)) return;
            settings[fullKey] = num;
            const el = document.getElementById(fullKey);
            const valEl = document.getElementById(fullKey + "Value");
            if (el) el.value = num;
            if (valEl) valEl.textContent = num + suffix;
            loaded = true;
        });

        const env = params.get("e");
        if (env && ["normal", "dark", "dust"].includes(env)) {
            settings.environment = env;
            const envEl = document.getElementById("environment");
            if (envEl) envEl.value = env;
            loaded = true;
        }

        return loaded;
    } catch (e) {
        console.warn("Hash load failed:", e);
        return false;
    }
}


/* ============================================================
   VISIBILITY CHANGE
   ============================================================ */

document.addEventListener("visibilitychange", () => {
    tabVisible = !document.hidden;
    if (tabVisible) lastFrameTime = performance.now();
});


/* ============================================================
   INIT
   ============================================================ */

window.addEventListener("resize", handleResize);

loadStateFromHash();
resize();
updateScrollState();
updateTelemetry(true);
animate(performance.now());


/* ============================================================
   TOUCH GESTURES — tap canvas untuk pause (mobile)
   ============================================================ */

let touchStartTime = 0;
let touchStartX = 0;
let touchStartY = 0;

canvas.addEventListener("touchstart", e => {
    if (e.touches.length !== 1) return;
    touchStartTime = Date.now();
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
}, { passive: true });

canvas.addEventListener("touchend", e => {
    if (e.changedTouches.length !== 1) return;

    const dt = Date.now() - touchStartTime;
    const dx = Math.abs(e.changedTouches[0].clientX - touchStartX);
    const dy = Math.abs(e.changedTouches[0].clientY - touchStartY);

    /* Tap singkat (< 300ms) dan tidak gerak (< 10px) = toggle pause */
    if (dt < 300 && dx < 10 && dy < 10) {
        togglePause();
    }
}, { passive: true });


/* ============================================================
   ORIENTATION CHANGE — resize ulang
   ============================================================ */

window.addEventListener("orientationchange", () => {
    setTimeout(resize, 200);
});


/* ============================================================
   MOBILE: kurangi beban render otomatis
   ============================================================ */

function detectMobile() {
    return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)
        || window.innerWidth < 768;
}

if (detectMobile()) {
    /* Auto aktifkan perf mode di mobile */
    perfMode = true;
    currentQuality = 0.5;
    const perfBtn = document.getElementById("perfBtn");
    if (perfBtn) {
        perfBtn.classList.add("active");
        perfBtn.textContent = "Perf Mode: On";
    }

    /* Kurangi particle default di mobile */
    if (settings.debris > 600) {
        settings.debris = 500;
        const debrisEl = document.getElementById("debris");
        const debrisVal = document.getElementById("debrisValue");
        if (debrisEl) debrisEl.value = 500;
        if (debrisVal) debrisVal.textContent = "500";
    }
}


/* ============================================================
   CLOSE MOBILE MENU SAAT ORIENTATION CHANGE
   ============================================================ */

window.addEventListener("orientationchange", () => {
    if (mainNav) mainNav.classList.remove("open");
    if (menuToggle) menuToggle.setAttribute("aria-expanded", "false");
});