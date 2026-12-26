/* ============================================================
   OUTRAGE — Simulator Logic (v6)
   - Environment sekarang beda nyata:
     * Supercell: normal storm, rain sedang, awan supercell
     * Severe Storm: gelap, rain deras, lightning auto, kabut tebal
     * Dry / Dust: tanpa hujan, langit coklat kering, debu horizontal,
       funnel kecoklatan & lebih ramping
   - Mobile: tab & panel di flow normal (tidak sticky overlap)
   - Mobile HUD tersinkron
   ============================================================ */

const canvas = document.getElementById("simulation");
const ctx = canvas.getContext("2d", { alpha: false });
const canvasFrame = document.getElementById("canvasFrame");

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
let dustMotes = [];
let dustStreaks = [];
let clouds = [];
let groundParticles = [];

let bgCanvas = null;
let bgCtx = null;
let funnelCanvas = null;
let funnelCtx = null;
let cachedFunnelKey = null;

let autoEnvTimer = 0;
let autoLightningTimer = 0;
let audioCtx = null;
let windSource = null;
let windGain = null;
let tabVisible = true;

let multiVortex = false;
let dualTornado = false;
let tornadoPos = 0.5;
let zoom = 1;
let timeOfDay = 12;
let formationState = null;
let formationProgress = 0;
let subVortices = [];
let recordedFrames = [];
let isRecording = false;
let isReplaying = false;
let replayIndex = 0;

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
   SCROLL PROGRESS + HEADER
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
   SCROLL SPY (safe untuk multi-page)
   ============================================================ */

const navLinks = document.querySelectorAll("nav a[data-nav]");

function updateActiveNav() {
    const scrollPos = window.scrollY + 120;
    let currentSection = null;

    navLinks.forEach(link => {
        const href = link.getAttribute("href") || "";
        if (!href.startsWith("#")) {
            link.classList.remove("active");
            return;
        }
        const section = document.getElementById(href.slice(1));
        if (section && section.offsetTop <= scrollPos) {
            currentSection = href.slice(1);
        }
    });

    navLinks.forEach(link => {
        const href = link.getAttribute("href") || "";
        if (!href.startsWith("#")) return;
        link.classList.toggle("active", href.slice(1) === currentSection);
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
        for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;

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
   RESIZE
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
    createDust();
    createParticles();
    createGroundParticles();
}

function centerX() { return W * tornadoPos; }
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
    const isDust = settings.environment === "dust";

    funnelCanvas = document.createElement("canvas");
    funnelCanvas.width = W * dpr;
    funnelCanvas.height = H * dpr;
    funnelCtx = funnelCanvas.getContext("2d", { alpha: true });
    funnelCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const grad = funnelCtx.createLinearGradient(cx - W * 0.2, 0, cx + W * 0.2, 0);

    if (isDust) {
        /* Dust devil: coklat hangat & kotor */
        grad.addColorStop(0, "rgba(80, 65, 40, 0.04)");
        grad.addColorStop(0.3, "rgba(135, 112, 72, 0.55)");
        grad.addColorStop(0.5, "rgba(195, 168, 115, 0.65)");
        grad.addColorStop(0.7, "rgba(135, 112, 72, 0.55)");
        grad.addColorStop(1, "rgba(70, 55, 35, 0.03)");
    } else {
        grad.addColorStop(0, "rgba(30, 35, 40, 0.05)");
        grad.addColorStop(0.3, "rgba(47, 53, 58, 0.65)");
        grad.addColorStop(0.5, "rgba(180, 175, 160, 0.72)");
        grad.addColorStop(0.7, "rgba(55, 60, 62, 0.65)");
        grad.addColorStop(1, "rgba(20, 25, 30, 0.03)");
    }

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

    cachedFunnelKey = `${tornadoPos}|${settings.radius}|${W}|${H}|${settings.environment}`;
}

function ensureFunnelCache() {
    const key = `${tornadoPos}|${settings.radius}|${W}|${H}|${settings.environment}`;
    if (cachedFunnelKey !== key) buildFunnelCache();
}

function funnelWidth(y) {
    const top = H * 0.24;
    const bottom = groundY();
    const t = clamp((y - top) / (bottom - top), 0, 1);
    const topWidth = W * 0.17;
    const bottomWidth = W * 0.025;
    const width = topWidth + (bottomWidth - topWidth) * t;
    /* Dust devil sedikit lebih ramping */
    const envScale = settings.environment === "dust" ? 0.78 : 1;
    return width * (settings.radius / 120) * envScale;
}

/* ============================================================
   PARTICLE / ENVIRONMENT CREATION
   ============================================================ */

function createClouds() {
    clouds = [];
    const env = settings.environment;
    const count = env === "dark" ? 70 : env === "dust" ? 35 : 55;
    for (let i = 0; i < count; i++) {
        clouds.push({
            x: random(-30, W + 30),
            y: random(0, H * (env === "dark" ? 0.42 : 0.32)),
            size: random(env === "dark" ? 30 : 20, env === "dark" ? 85 : 65),
            speed: random(0.08, env === "dark" ? 0.6 : 0.35),
            alpha: env === "dark" ? random(0.25, 0.55)
                 : env === "dust" ? random(0.08, 0.22)
                 : random(0.12, 0.38)
        });
    }
}

function createRain() {
    rainDrops = [];
    const env = settings.environment;
    const count = env === "dark" ? 550 : 350;
    for (let i = 0; i < count; i++) {
        rainDrops.push({
            x: random(0, W),
            y: random(0, H),
            length: random(env === "dark" ? 10 : 5, env === "dark" ? 24 : 16),
            speed: random(env === "dark" ? 9 : 5, env === "dark" ? 18 : 12)
        });
    }
}

function createDust() {
    dustMotes = [];
    dustStreaks = [];
    for (let i = 0; i < 90; i++) {
        dustMotes.push({
            x: random(0, W),
            y: random(H * 0.3, H),
            r: random(1, 3.5),
            vx: random(0.4, 2.2),
            vy: random(-0.2, 0.2),
            alpha: random(0.15, 0.45)
        });
    }
    for (let i = 0; i < 12; i++) {
        dustStreaks.push({
            x: random(0, W),
            y: random(H * 0.55, groundY()),
            len: random(40, 120),
            speed: random(2, 5),
            alpha: random(0.08, 0.2)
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

function createSubVortices() {
    subVortices = [];
    if (!multiVortex) return;
    const count = 4;
    for (let i = 0; i < count; i++) {
        subVortices.push({
            angle: (Math.PI * 2 / count) * i,
            orbitRadius: 0.5 + Math.random() * 0.3,
            size: 0.3 + Math.random() * 0.2,
            speed: 0.02 + Math.random() * 0.02,
            yOffset: 0.3 + Math.random() * 0.5
        });
    }
}

/* ============================================================
   TIME OF DAY
   ============================================================ */

function getTimeOfDayColors() {
    const t = timeOfDay;
    if (t < 6) return { sky: "#0a0f18" };
    if (t < 8) return { sky: "#2a2a3a" };
    if (t < 17) return { sky: "#2c3d4a" };
    if (t < 19) return { sky: "#3a2f3a" };
    return { sky: "#0a0f18" };
}

/* ============================================================
   BACKGROUND — berbeda nyata per environment
   ============================================================ */

function background() {
    const env = settings.environment;
    const colors = getTimeOfDayColors();

    if (env === "dust") {
        /* Langit kering coklat / savanna */
        const g = ctx.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, "#8c7450");
        g.addColorStop(0.55, "#6e5c3c");
        g.addColorStop(1, "#3f3524");
        ctx.fillStyle = g;
    } else if (env === "dark") {
        /* Severe storm: langit sangat gelap, kebiruan/hijau gelap */
        const g = ctx.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, "#070c14");
        g.addColorStop(0.55, "#111c26");
        g.addColorStop(1, "#0c141a");
        ctx.fillStyle = g;
    } else {
        ctx.fillStyle = colors.sky;
    }

    ctx.fillRect(0, 0, W, H);

    if (bgCanvas) {
        ctx.save();
        if (env === "dust") {
            /* Ground lebih kering */
            ctx.globalAlpha = 0.85;
            ctx.filter = "sepia(0.5) brightness(1.05)";
        } else if (env === "dark") {
            ctx.globalAlpha = 1;
            ctx.filter = "brightness(0.55) contrast(1.15)";
        } else {
            ctx.filter = "none";
        }
        ctx.drawImage(bgCanvas, 0, 0, W, H);
        ctx.restore();
    }
}

/* ============================================================
   CLOUDS
   ============================================================ */

function drawClouds() {
    const env = settings.environment;
    const dirRad = (settings.direction * Math.PI) / 180;
    const windX = Math.cos(dirRad) * (settings.wind / 300);

    if (env === "dust") {
        ctx.fillStyle = "rgba(130, 105, 70, 0.28)";
    } else if (env === "dark") {
        ctx.fillStyle = "rgba(5, 8, 14, 0.55)";
    } else {
        ctx.fillStyle = "rgba(13, 23, 33, 0.25)";
    }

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
   FUNNEL / SUB / DUAL
   ============================================================ */

function drawFunnel() {
    if (!funnelCanvas) return;
    ensureFunnelCache();

    const cx = centerX();
    const top = H * 0.24;
    const bottom = groundY();
    const fScale = getFormationScale();
    const isDust = settings.environment === "dust";

    ctx.save();
    ctx.globalAlpha = fScale;
    ctx.drawImage(funnelCanvas, 0, 0, W, H);

    const swirlAlpha = isDust ? 0.05 + settings.intensity / 2200
                              : 0.07 + settings.intensity / 1800;
    const swirlWidth = 2 + settings.intensity / 40;
    const swirlCount = currentQuality >= 1 ? 10 : 5;
    const swirlColor = isDust ? "205, 180, 130" : "218, 211, 192";

    for (let i = 0; i < swirlCount; i++) {
        ctx.beginPath();
        for (let y = top; y < bottom; y += 8) {
            const width = funnelWidth(y);
            const angle = y * 0.035 + time * 2.3 + i * 0.65;
            const x = cx + Math.sin(angle) * width * 0.65;
            if (y === top) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = `rgba(${swirlColor}, ${swirlAlpha})`;
        ctx.lineWidth = swirlWidth;
        ctx.stroke();
    }

    ctx.restore();
}

function drawSubVortices() {
    if (!multiVortex || subVortices.length === 0) return;
    const cx = centerX();
    const top = H * 0.24;
    const bottom = groundY();
    const funnelHeight = bottom - top;
    const fScale = getFormationScale();

    ctx.save();
    ctx.globalAlpha = fScale;

    subVortices.forEach(sv => {
        sv.angle += sv.speed;
        const y = top + funnelHeight * sv.yOffset;
        const baseWidth = funnelWidth(y);
        const orbitX = cx + Math.cos(sv.angle) * baseWidth * sv.orbitRadius;
        const orbitY = y + Math.sin(sv.angle) * 10;
        const subWidth = baseWidth * sv.size * 0.5;

        const grad = ctx.createLinearGradient(orbitX - subWidth, 0, orbitX + subWidth, 0);
        grad.addColorStop(0, "rgba(50, 55, 60, 0.3)");
        grad.addColorStop(0.5, "rgba(180, 175, 160, 0.5)");
        grad.addColorStop(1, "rgba(50, 55, 60, 0.3)");

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(orbitX, orbitY, subWidth, subWidth * 2.5, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "rgba(218, 211, 192, 0.4)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
            const t = i / 8;
            const sy = orbitY - subWidth * 2.5 + t * subWidth * 5;
            const sx = orbitX + Math.sin(t * Math.PI * 4 + time * 3) * subWidth * 0.5;
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
    });

    ctx.restore();
}

function drawSecondTornado() {
    if (!dualTornado) return;
    const cx = W * 0.78;
    const top = H * 0.24;
    const bottom = groundY();
    const scale = 0.65;
    const fScale = getFormationScale();

    const grad = ctx.createLinearGradient(cx - W * 0.1 * scale, 0, cx + W * 0.1 * scale, 0);
    grad.addColorStop(0, "rgba(30, 35, 40, 0.03)");
    grad.addColorStop(0.3, "rgba(47, 53, 58, 0.5)");
    grad.addColorStop(0.5, "rgba(170, 165, 150, 0.6)");
    grad.addColorStop(0.7, "rgba(55, 60, 62, 0.5)");
    grad.addColorStop(1, "rgba(20, 25, 30, 0.02)");

    ctx.save();
    ctx.globalAlpha = fScale;

    ctx.beginPath();
    ctx.moveTo(cx - funnelWidth(top) * scale, top);
    for (let y = top; y <= bottom; y += 8) {
        const w = funnelWidth(y) * scale;
        const wave = Math.sin(y * 0.05 + time * 2.5 + 2) * 3;
        ctx.lineTo(cx - w + wave, y);
    }
    for (let y = bottom; y >= top; y -= 8) {
        const w = funnelWidth(y) * scale;
        const wave = Math.sin(y * 0.05 + time * 2.5 + 2) * 3;
        ctx.lineTo(cx + w - wave, y);
    }
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        for (let y = top; y < bottom; y += 10) {
            const width = funnelWidth(y) * scale;
            const angle = y * 0.035 + time * 2.0 + i * 0.8 + 1;
            const x = cx + Math.sin(angle) * width * 0.6;
            if (y === top) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = `rgba(218, 211, 192, ${0.06 + settings.intensity / 2000})`;
        ctx.lineWidth = 1.5;
        ctx.stroke();
    }

    ctx.restore();
}

/* ============================================================
   PARTICLES
   ============================================================ */

function drawParticles() {
    const cx = centerX();
    const windFactor = settings.wind / 180;
    const intensityFactor = settings.intensity / 70;
    const dirRad = (settings.direction * Math.PI) / 180;
    const driftX = Math.cos(dirRad) * 0.5;
    const fScale = getFormationScale();
    const isDust = settings.environment === "dust";

    ctx.save();
    ctx.globalAlpha = fScale;

    if (isDust) {
        /* Partikel coklat semua */
        ctx.fillStyle = "rgba(190, 160, 110, 0.6)";
        particles.forEach(p => updateAndDrawParticle(p, cx, windFactor, intensityFactor, driftX, true));
    } else {
        ctx.fillStyle = "rgba(181, 162, 140, 0.6)";
        particles.forEach(p => {
            if (!p.isBrown) return;
            updateAndDrawParticle(p, cx, windFactor, intensityFactor, driftX, false);
        });

        ctx.fillStyle = "rgba(104, 121, 137, 0.6)";
        particles.forEach(p => {
            if (p.isBrown) return;
            updateAndDrawParticle(p, cx, windFactor, intensityFactor, driftX, false);
        });
    }

    ctx.restore();
}

function updateAndDrawParticle(p, cx, windFactor, intensityFactor, driftX, forceBrown) {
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
            const isBrown = forceBrown || p.isBrown;
            ctx.strokeStyle = isBrown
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
   RAIN — MATI TOTAL di environment dust
   ============================================================ */

function drawRain() {
    if (settings.environment === "dust") return; /* DRY: no rain */
    if (settings.rain <= 0) return;

    const isDark = settings.environment === "dark";
    const dirRad = (settings.direction * Math.PI) / 180;
    const windFactor = 2 + settings.wind / 180 + (isDark ? 2 : 0);
    const slantX = Math.cos(dirRad) * windFactor;

    ctx.strokeStyle = isDark
        ? "rgba(165, 200, 220, 0.45)"
        : "rgba(180, 208, 225, 0.3)";
    ctx.lineWidth = isDark ? 1.3 : 1;
    ctx.beginPath();

    rainDrops.forEach(drop => {
        const speedFactor = settings.rain / 60 * (isDark ? 1.6 : 1);
        drop.y += drop.speed * speedFactor * 1.2;
        drop.x += slantX * 0.3;

        if (drop.y > H) {
            drop.y = random(-50, 0);
            drop.x = random(0, W);
        }
        if (drop.x < -20) drop.x = W + 20;
        if (drop.x > W + 20) drop.x = -20;

        const length = drop.length * (1 + settings.rain / 100);
        ctx.moveTo(drop.x, drop.y);
        ctx.lineTo(drop.x - slantX * 0.4, drop.y - length);
    });

    ctx.stroke();
}

/* ============================================================
   DUST / FOG — dust environment punya partikel pasir horizontal
   ============================================================ */

function drawDust() {
    const env = settings.environment;
    const cx = centerX();

    if (env === "dust") {
        /* Awan debu hangat di kaki tornado */
        const glow = ctx.createRadialGradient(cx, groundY(), 10, cx, groundY(), W * 0.38);
        glow.addColorStop(0, `rgba(205, 170, 110, ${0.25 + settings.intensity / 300})`);
        glow.addColorStop(0.5, "rgba(165, 135, 85, 0.15)");
        glow.addColorStop(1, "rgba(120, 95, 60, 0)");
        ctx.fillStyle = glow;
        ctx.fillRect(0, H * 0.4, W, H * 0.6);

        /* Partikel pasir beterbangan */
        const dirRad = (settings.direction * Math.PI) / 180;
        const wx = Math.cos(dirRad) * (1 + settings.wind / 250);

        ctx.fillStyle = "rgba(210, 180, 125, 0.35)";
        dustMotes.forEach(m => {
            m.x += m.vx * wx;
            m.y += m.vy;
            if (m.x > W + 10) m.x = -10;
            if (m.x < -10) m.x = W + 10;
            ctx.globalAlpha = m.alpha;
            ctx.beginPath();
            ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
            ctx.fill();
        });
        ctx.globalAlpha = 1;

        /* Garis angin pasir horizontal */
        ctx.strokeStyle = "rgba(220, 195, 145, 0.12)";
        ctx.lineWidth = 1.5;
        dustStreaks.forEach(s => {
            s.x += s.speed * wx;
            if (s.x > W + s.len) s.x = -s.len;
            ctx.beginPath();
            ctx.moveTo(s.x, s.y);
            ctx.lineTo(s.x + s.len, s.y + 4);
            ctx.stroke();
        });

        /* Fog bawah */
        const fogGrad = ctx.createLinearGradient(0, groundY() - 50, 0, H);
        fogGrad.addColorStop(0, "rgba(170, 140, 90, 0)");
        fogGrad.addColorStop(1, "rgba(150, 120, 75, 0.5)");
        ctx.fillStyle = fogGrad;
        ctx.fillRect(0, groundY() - 50, W, H - groundY() + 50);
        return;
    }

    /* Normal & dark: glow debu klasik */
    const glow = ctx.createRadialGradient(cx, groundY(), 5, cx, groundY(), W * 0.27);
    glow.addColorStop(0, `rgba(168, 148, 119, ${settings.intensity / 220})`);
    glow.addColorStop(1, "rgba(120, 110, 90, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, H * 0.45, W, H * 0.55);
}

function drawFog() {
    const env = settings.environment;
    if (env === "dust") return; /* sudah ditangani drawDust */

    if (env === "dark") {
        /* Kabut badai tebal */
        const fogGrad = ctx.createLinearGradient(0, groundY() - 60, 0, H);
        fogGrad.addColorStop(0, "rgba(8, 14, 20, 0)");
        fogGrad.addColorStop(1, "rgba(8, 14, 20, 0.65)");
        ctx.fillStyle = fogGrad;
        ctx.fillRect(0, groundY() - 60, W, H - groundY() + 60);
    } else {
        /* Supercell: tipis */
        const fogGrad = ctx.createLinearGradient(0, groundY() - 25, 0, H);
        fogGrad.addColorStop(0, "rgba(30, 40, 48, 0)");
        fogGrad.addColorStop(1, "rgba(30, 40, 48, 0.25)");
        ctx.fillStyle = fogGrad;
        ctx.fillRect(0, groundY() - 25, W, H - groundY() + 25);
    }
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
    ctx.fillStyle = settings.environment === "dust"
        ? "rgba(190, 160, 110, 0.35)"
        : "rgba(165, 148, 120, 0.3)";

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
   WIND ARROW
   ============================================================ */

function drawWindArrow() {
    const cx = W - 60;
    const cy = 60;
    const dirRad = (settings.direction * Math.PI) / 180;
    const length = 30 + settings.wind / 15;

    const ex = cx + Math.cos(dirRad) * length;
    const ey = cy + Math.sin(dirRad) * length;

    ctx.strokeStyle = "rgba(200, 220, 240, 0.5)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    const headSize = 8;
    const headAngle = dirRad + Math.PI - 0.4;
    const headAngle2 = dirRad + Math.PI + 0.4;

    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex + Math.cos(headAngle) * headSize, ey + Math.sin(headAngle) * headSize);
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex + Math.cos(headAngle2) * headSize, ey + Math.sin(headAngle2) * headSize);
    ctx.stroke();

    ctx.font = "10px 'JetBrains Mono', monospace";
    ctx.fillStyle = "rgba(200, 220, 240, 0.6)";
    ctx.textAlign = "center";
    ctx.fillText(`${settings.wind} km/h`, cx, cy - 15);
}

/* ============================================================
   EF SCALE + STORM TYPE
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

function getStormTypeName(env) {
    if (env === "dark") return "Severe Storm";
    if (env === "dust") return "Dust / Dry";
    return "Supercell";
}

/* ============================================================
   TELEMETRY + MOBILE HUD
   ============================================================ */

let lastTelemetry = {};

function updateMobileHUD() {
    const mw = document.getElementById("mhudWind");
    const mi = document.getElementById("mhudIntensity");
    const me = document.getElementById("mhudEF");

    if (mw) mw.textContent = settings.wind;
    if (mi) mi.textContent = settings.intensity;
    if (me) {
        const ef = getEFScale(settings.wind);
        me.textContent = ef;
        me.style.background = getEFColor(ef);
    }
}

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
            lastTelemetry.status === status &&
            lastTelemetry.env === settings.environment
        ) return;
    }

    lastTelemetry = {
        wind: settings.wind,
        debris: settings.debris,
        intensity: settings.intensity,
        ef,
        status,
        env: settings.environment
    };

    const setTxt = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
    };

    setTxt("metricWind", settings.wind);
    setTxt("metricParticles", settings.debris);
    setTxt("metricIntensity", settings.intensity);
    setTxt("pressure", pressure);
    setTxt("canvasState", status);
    setTxt("canvasStormType", getStormTypeName(settings.environment));

    const efEl = document.getElementById("canvasEF");
    if (efEl) {
        efEl.textContent = ef;
        efEl.style.background = getEFColor(ef);
    }

    const windBar = document.getElementById("windBar");
    const intensityBar = document.getElementById("intensityBar");
    if (windBar) windBar.style.width = `${(settings.wind / 500) * 100}%`;
    if (intensityBar) intensityBar.style.width = `${settings.intensity}%`;

    updateMobileHUD();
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
   FORMATION
   ============================================================ */

function startFormation() {
    if (formationState) return;
    formationState = "forming";
    formationProgress = 0;
    paused = false;
    showToast("🌪️ Tornado forming...");
}

function startDissipation() {
    if (formationState) return;
    formationState = "dissipating";
    formationProgress = 0;
    showToast("💨 Tornado dissipating...");
}

function updateFormation(dt) {
    if (!formationState) return;
    if (formationState === "forming") {
        formationProgress = Math.min(1, formationProgress + dt * 0.4);
        if (formationProgress >= 1) {
            formationState = null;
            showToast("✅ Tornado formed!");
        }
    } else if (formationState === "dissipating") {
        formationProgress = Math.min(1, formationProgress + dt * 0.5);
        if (formationProgress >= 1) {
            formationState = null;
            settings.intensity = 10;
            updateTelemetry(true);
            showToast("✅ Tornado dissipated");
        }
    }
}

function getFormationScale() {
    if (!formationState) return 1;
    if (formationState === "forming") return formationProgress;
    if (formationState === "dissipating") return 1 - formationProgress;
    return 1;
}

/* ============================================================
   RECORD / REPLAY
   ============================================================ */

function startRecording() {
    recordedFrames = [];
    isRecording = true;
    isReplaying = false;
    showToast("⏺ Recording...");
}

function stopRecording() {
    isRecording = false;
    if (recordedFrames.length > 0) {
        showToast(`✅ Recorded ${recordedFrames.length} frames`);
    }
}

function replayRecording() {
    if (recordedFrames.length === 0) {
        showToast("❌ No recording to replay");
        return;
    }
    isReplaying = true;
    replayIndex = 0;
    showToast("▶ Replaying...");
}

function captureFrame() {
    if (!isRecording) return;
    try {
        const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
        recordedFrames.push(frame);
        if (recordedFrames.length > 300) stopRecording();
    } catch (e) {
        console.warn("Frame capture failed:", e);
        stopRecording();
    }
}

function playbackFrame() {
    if (!isReplaying || recordedFrames.length === 0) return;
    if (replayIndex >= recordedFrames.length) {
        isReplaying = false;
        showToast("✅ Replay done");
        return;
    }
    try {
        ctx.putImageData(recordedFrames[replayIndex], 0, 0);
        replayIndex++;
    } catch (e) {
        isReplaying = false;
    }
}

/* ============================================================
   TOAST
   ============================================================ */

let toastTimeout = null;

function showToast(message, duration = 2000) {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => toast.classList.remove("show"), duration);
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
        canvas.style.transform = `translate(${sx}px, ${sy}px) scale(${zoom})`;
        canvas.style.transformOrigin = `${tornadoPos * 100}% 50%`;
    } else {
        canvas.style.transform = `scale(${zoom})`;
        canvas.style.transformOrigin = `${tornadoPos * 100}% 50%`;
    }

    updateHUD(now);
    updateFormation(dt);

    if (isReplaying) {
        playbackFrame();
        return;
    }

    if (paused) return;

    const scaledDt = dt * speedMultiplier;
    time += scaledDt;
    elapsedTime += scaledDt;

    /* Severe storm: auto lightning lebih sering */
    if (settings.environment === "dark" && settings.rain > 30) {
        autoLightningTimer += scaledDt;
        if (autoLightningTimer > 4.5 + Math.random() * 3) {
            autoLightningTimer = 0;
            triggerLightning(true);
        }
    } else {
        autoLightningTimer = 0;
    }

    if (settings.autoEnv) {
        autoEnvTimer += scaledDt;
        if (autoEnvTimer > 15) {
            autoEnvTimer = 0;
            cycleEnvironment();
        }
    }

    if (isRecording) captureFrame();

    background();
    drawClouds();
    drawRain();
    drawDust();
    drawFunnel();
    drawSubVortices();
    drawSecondTornado();
    drawParticles();
    drawGroundParticles();
    drawFog();
    drawLightning();
    drawWindArrow();
}

/* ============================================================
   AUTO ENVIRONMENT
   ============================================================ */

const ENV_CYCLE = ["normal", "dark", "dust"];

function cycleEnvironment() {
    const current = settings.environment;
    const idx = ENV_CYCLE.indexOf(current);
    const next = ENV_CYCLE[(idx + 1) % ENV_CYCLE.length];
    setEnvironment(next);
}

function setEnvironment(env) {
    settings.environment = env;
    const envEl = document.getElementById("environment");
    if (envEl) envEl.value = env;

    cachedEnv = null;
    cachedFunnelKey = null;

    /* Rebuild environment-specific particles & clouds */
    createClouds();
    createRain();
    createDust();

    updateTelemetry(true);
    saveStateToHash();
    showToast(`🌤️ Environment: ${getStormTypeName(env)}`);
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
        setEnvironment(e.target.value);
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

        /* Auto switch ke tab Parameters di mobile */
        const paramsTab = document.querySelector('.mobile-tab[data-tab="params"]');
        if (paramsTab && window.innerWidth <= 900) paramsTab.click();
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
        autoLightningTimer = 0;
        speedMultiplier = 1;
        formationState = null;
        formationProgress = 0;

        document.querySelectorAll(".speed-btn").forEach(b => b.classList.remove("active"));
        const defaultSpeed = document.querySelector('.speed-btn[data-speed="1"]');
        if (defaultSpeed) defaultSpeed.classList.add("active");

        if (pauseBtn) pauseBtn.textContent = "Pause";

        cachedEnv = null;
        cachedFunnelKey = null;
        createClouds();
        createRain();
        createDust();
        createParticles();
        createGroundParticles();
        updateWindAudio();
        updateTelemetry(true);
        saveStateToHash();
    });
}

function triggerLightning(silent = false) {
    flash = 1;
    if (settings.shakeEnabled) shake = 8;
    playThunder();
    if (!silent) {
        /* manual trigger tidak perlu toast */
    }
}

const lightningBtn = document.getElementById("lightningBtn");
if (lightningBtn) lightningBtn.addEventListener("click", () => triggerLightning(false));

function triggerGust() {
    gust = 40;
    flash = 0.15;
    showToast("💨 Wind gust!");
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
            showToast("📸 Screenshot saved");
        } catch (e) {
            console.warn("Screenshot failed:", e);
        }
    });
}

/* ============================================================
   TOGGLES: AUTO ENV / SHAKE / PERF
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

const shakeBtn = document.getElementById("shakeBtn");
if (shakeBtn) {
    shakeBtn.addEventListener("click", () => {
        settings.shakeEnabled = !settings.shakeEnabled;
        shakeBtn.textContent = `Shake: ${settings.shakeEnabled ? "On" : "Off"}`;
        shakeBtn.classList.toggle("active", !settings.shakeEnabled);
    });
}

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
   ADVANCED CONTROLS
   ============================================================ */

const formBtn = document.getElementById("formBtn");
if (formBtn) formBtn.addEventListener("click", startFormation);

const dissipateBtn = document.getElementById("dissipateBtn");
if (dissipateBtn) dissipateBtn.addEventListener("click", startDissipation);

const multiVortexBtn = document.getElementById("multiVortexBtn");
if (multiVortexBtn) {
    multiVortexBtn.addEventListener("click", () => {
        multiVortex = !multiVortex;
        multiVortexBtn.textContent = `Multi-Vortex: ${multiVortex ? "On" : "Off"}`;
        multiVortexBtn.classList.toggle("active", multiVortex);
        createSubVortices();
        showToast(multiVortex ? "🌀 Multi-vortex ON" : "Multi-vortex OFF");
    });
}

const dualBtn = document.getElementById("dualBtn");
if (dualBtn) {
    dualBtn.addEventListener("click", () => {
        dualTornado = !dualTornado;
        dualBtn.textContent = `Dual Tornado: ${dualTornado ? "On" : "Off"}`;
        dualBtn.classList.toggle("active", dualTornado);
        showToast(dualTornado ? "🌪️🌪️ Dual tornado ON" : "Dual tornado OFF");
    });
}

const timeOfDayInput = document.getElementById("timeOfDay");
if (timeOfDayInput) {
    timeOfDayInput.addEventListener("input", e => {
        timeOfDay = Number(e.target.value);
        const h = Math.floor(timeOfDay);
        const m = Math.floor((timeOfDay - h) * 60);
        const valEl = document.getElementById("timeOfDayValue");
        if (valEl) valEl.textContent = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    });
}

const tornadoPosInput = document.getElementById("tornadoPos");
if (tornadoPosInput) {
    tornadoPosInput.addEventListener("input", e => {
        tornadoPos = Number(e.target.value) / 100;
        const valEl = document.getElementById("tornadoPosValue");
        if (valEl) valEl.textContent = `${e.target.value}%`;
        cachedFunnelKey = null;
    });
}

const zoomInput = document.getElementById("zoom");
if (zoomInput) {
    zoomInput.addEventListener("input", e => {
        zoom = Number(e.target.value);
        const valEl = document.getElementById("zoomValue");
        if (valEl) valEl.textContent = `${zoom.toFixed(1)}×`;
        canvas.style.transform = `scale(${zoom})`;
        canvas.style.transformOrigin = `${tornadoPos * 100}% 50%`;
    });
}

/* ============================================================
   ADVANCED TOGGLE (mobile collapsible)
   ============================================================ */

const advancedToggle = document.getElementById("advancedToggle");
const advancedControls = document.getElementById("advancedControls");

if (advancedToggle && advancedControls) {
    advancedToggle.addEventListener("click", () => {
        const open = advancedControls.classList.toggle("open");
        advancedToggle.classList.toggle("open", open);
    });
}

/* ============================================================
   MOBILE TABS
   ============================================================ */

const mobileTabs = document.querySelectorAll(".mobile-tab");
const tabPanels = document.querySelectorAll(".tab-panel");

mobileTabs.forEach(tab => {
    tab.addEventListener("click", () => {
        const target = tab.dataset.tab;
        mobileTabs.forEach(t => {
            t.classList.remove("active");
            t.setAttribute("aria-selected", "false");
        });
        tab.classList.add("active");
        tab.setAttribute("aria-selected", "true");

        tabPanels.forEach(panel => {
            panel.classList.toggle("active", panel.dataset.panel === target);
        });
    });
});

/* ============================================================
   PRESET SAVE / LOAD
   ============================================================ */

function savePreset() {
    const preset = {
        wind: settings.wind,
        direction: settings.direction,
        radius: settings.radius,
        intensity: settings.intensity,
        debris: settings.debris,
        rain: settings.rain,
        environment: settings.environment,
        multiVortex,
        dualTornado
    };
    try {
        localStorage.setItem("outrage-preset", JSON.stringify(preset));
        showToast("💾 Preset saved");
    } catch (e) {
        showToast("❌ Save failed");
    }
}

function loadPreset() {
    try {
        const saved = localStorage.getItem("outrage-preset");
        if (!saved) {
            showToast("❌ No saved preset");
            return;
        }
        const preset = JSON.parse(saved);
        Object.assign(settings, preset);

        ["wind", "direction", "radius", "intensity", "debris", "rain"].forEach(key => {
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

        const envEl = document.getElementById("environment");
        if (envEl) envEl.value = preset.environment;

        multiVortex = !!preset.multiVortex;
        dualTornado = !!preset.dualTornado;

        if (multiVortexBtn) {
            multiVortexBtn.textContent = `Multi-Vortex: ${multiVortex ? "On" : "Off"}`;
            multiVortexBtn.classList.toggle("active", multiVortex);
        }
        if (dualBtn) {
            dualBtn.textContent = `Dual Tornado: ${dualTornado ? "On" : "Off"}`;
            dualBtn.classList.toggle("active", dualTornado);
        }

        cachedEnv = null;
        cachedFunnelKey = null;
        createClouds();
        createRain();
        createDust();
        createSubVortices();
        createParticles();
        updateWindAudio();
        updateTelemetry(true);
        showToast("📂 Preset loaded");
    } catch (e) {
        showToast("❌ Load failed");
    }
}

const savePresetBtn = document.getElementById("savePresetBtn");
if (savePresetBtn) savePresetBtn.addEventListener("click", savePreset);

const loadPresetBtn = document.getElementById("loadPresetBtn");
if (loadPresetBtn) loadPresetBtn.addEventListener("click", loadPreset);

/* ============================================================
   RECORD BUTTON
   ============================================================ */

const recordBtn = document.getElementById("recordBtn");
if (recordBtn) {
    recordBtn.addEventListener("click", () => {
        if (isRecording) {
            stopRecording();
            recordBtn.textContent = "⏺ Record";
            recordBtn.classList.remove("active");
        } else if (isReplaying) {
            isReplaying = false;
            replayRecording();
        } else {
            startRecording();
            recordBtn.textContent = "⏹ Stop";
            recordBtn.classList.add("active");
        }
    });
}

/* ============================================================
   HELP OVERLAY
   ============================================================ */

const helpOverlay = document.getElementById("helpOverlay");
const helpBtn = document.getElementById("helpBtn");
const helpClose = document.getElementById("helpClose");

if (helpBtn && helpOverlay) {
    helpBtn.addEventListener("click", () => {
        helpOverlay.hidden = false;
    });
}

if (helpClose && helpOverlay) {
    helpClose.addEventListener("click", () => {
        helpOverlay.hidden = true;
    });

    helpOverlay.addEventListener("click", e => {
        if (e.target === helpOverlay) helpOverlay.hidden = true;
    });
}

/* ============================================================
   SCROLL WHEEL ZOOM
   ============================================================ */

canvas.addEventListener("wheel", e => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.1 : 0.1;
    zoom = clamp(zoom + delta, 0.7, 1.8);
    if (zoomInput) zoomInput.value = zoom;
    const valEl = document.getElementById("zoomValue");
    if (valEl) valEl.textContent = `${zoom.toFixed(1)}×`;
    canvas.style.transform = `scale(${zoom})`;
    canvas.style.transformOrigin = `${tornadoPos * 100}% 50%`;
}, { passive: false });

/* ============================================================
   DRAG CANVAS
   ============================================================ */

let isDragging = false;
let dragStartX = 0;
let dragStartPos = 0;

canvas.addEventListener("mousedown", e => {
    isDragging = true;
    dragStartX = e.clientX;
    dragStartPos = tornadoPos;
});

window.addEventListener("mousemove", e => {
    if (!isDragging) return;
    const rect = canvas.getBoundingClientRect();
    const deltaX = e.clientX - dragStartX;
    tornadoPos = clamp(dragStartPos + deltaX / rect.width, 0.2, 0.8);
    if (tornadoPosInput) tornadoPosInput.value = Math.round(tornadoPos * 100);
    const valEl = document.getElementById("tornadoPosValue");
    if (valEl) valEl.textContent = `${Math.round(tornadoPos * 100)}%`;
    cachedFunnelKey = null;
});

window.addEventListener("mouseup", () => {
    isDragging = false;
});

/* ============================================================
   KEYBOARD SHORTCUTS
   ============================================================ */

document.addEventListener("keydown", e => {
    if (["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)) return;
    const key = e.key.toLowerCase();

    if (e.code === "Space") {
        e.preventDefault();
        togglePause();
    } else if (key === "r") {
        if (resetBtn) resetBtn.click();
    } else if (key === "l") {
        triggerLightning(false);
    } else if (key === "g") {
        triggerGust();
    } else if (key === "s") {
        toggleSound();
    } else if (key === "f") {
        if (fullscreenBtn) fullscreenBtn.click();
    } else if (key === "p") {
        if (screenshotBtn) screenshotBtn.click();
    } else if (key === "t") {
        if (themeToggle) themeToggle.click();
    } else if (key === "m") {
        if (multiVortexBtn) multiVortexBtn.click();
    } else if (key === "d") {
        if (dualBtn) dualBtn.click();
    } else if (key === "?" || (e.shiftKey && key === "/")) {
        if (helpOverlay) helpOverlay.hidden = !helpOverlay.hidden;
    } else if (key >= "1" && key <= "5") {
        const preset = PRESETS["ef" + key];
        if (preset) {
            Object.assign(settings, preset);
            Object.keys(preset).forEach(k => {
                const el = document.getElementById(k);
                const val = document.getElementById(k + "Value");
                if (el) el.value = preset[k];
                if (val) {
                    const suffix = k === "wind" ? " km/h"
                                  : k === "radius" ? " m"
                                  : k === "debris" ? ""
                                  : "%";
                    val.textContent = preset[k] + suffix;
                }
            });
            createParticles();
            updateWindAudio();
            updateTelemetry(true);
            showToast(`EF${key} preset loaded`);
        }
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
    history.replaceState(null, "", `#${params.toString()}`);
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
   MOBILE DETECTION
   ============================================================ */

function detectMobile() {
    return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)
        || window.innerWidth < 768;
}

if (detectMobile()) {
    perfMode = true;
    currentQuality = 0.5;
    const pb = document.getElementById("perfBtn");
    if (pb) {
        pb.classList.add("active");
        pb.textContent = "Perf Mode: On";
    }

    if (settings.debris > 600) {
        settings.debris = 500;
        const debrisEl = document.getElementById("debris");
        const debrisVal = document.getElementById("debrisValue");
        if (debrisEl) debrisEl.value = 500;
        if (debrisVal) debrisVal.textContent = "500";
    }
}

/* ============================================================
   ORIENTATION CHANGE
   ============================================================ */

window.addEventListener("orientationchange", () => {
    setTimeout(resize, 200);
    if (mainNav) mainNav.classList.remove("open");
    if (menuToggle) menuToggle.setAttribute("aria-expanded", "false");
});

/* ============================================================
   TOUCH GESTURES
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
    if (dt < 300 && dx < 10 && dy < 10) {
        togglePause();
    }
}, { passive: true });

/* ============================================================
   INIT
   ============================================================ */

window.addEventListener("resize", handleResize);

loadStateFromHash();
resize();
updateScrollState();
updateTelemetry(true);
createSubVortices();
animate(performance.now());