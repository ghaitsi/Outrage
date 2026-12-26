/* ============================================================
   OUTRAGE — Storm Lab Logic (Full)
   Dual live tornado simulations + comparison bars
   ============================================================ */

/* ---------- Shared: theme + mobile menu + scroll progress ---------- */
(function () {
    const saved = localStorage.getItem("outrage-theme");
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.setAttribute("data-theme", saved || (prefersDark ? "dark" : "light"));

    const themeToggle = document.getElementById("themeToggle");
    if (themeToggle) {
        themeToggle.addEventListener("click", () => {
            const cur = document.documentElement.getAttribute("data-theme");
            const next = cur === "dark" ? "light" : "dark";
            document.documentElement.setAttribute("data-theme", next);
            localStorage.setItem("outrage-theme", next);
        });
    }

    const menuToggle = document.getElementById("menuToggle");
    const mainNav = document.getElementById("mainNav");
    if (menuToggle && mainNav) {
        menuToggle.addEventListener("click", () => {
            const open = mainNav.classList.toggle("open");
            menuToggle.setAttribute("aria-expanded", String(open));
        });

        mainNav.querySelectorAll("a").forEach(link => {
            link.addEventListener("click", () => {
                mainNav.classList.remove("open");
                menuToggle.setAttribute("aria-expanded", "false");
            });
        });
    }

    const scrollProgress = document.getElementById("scrollProgress");
    window.addEventListener("scroll", () => {
        const h = document.documentElement.scrollHeight - window.innerHeight;
        const p = h > 0 ? (window.scrollY / h) * 100 : 0;
        if (scrollProgress) scrollProgress.style.width = p + "%";
    }, { passive: true });
})();

/* ============================================================
   STATE
   ============================================================ */

const state = {
    A: { wind: 180, radius: 120, intensity: 70 },
    B: { wind: 300, radius: 200, intensity: 90 }
};

function getEF(wind) {
    if (wind < 105) return "EF0";
    if (wind < 138) return "EF1";
    if (wind < 178) return "EF2";
    if (wind < 218) return "EF3";
    if (wind < 322) return "EF4";
    return "EF5";
}

function getEFColor(ef) {
    const root = document.documentElement;
    const varName = `--ef${ef.slice(-1)}`;
    const computed = getComputedStyle(root).getPropertyValue(varName).trim();
    return computed || "#b8a03a";
}

/* ============================================================
   MINI TORNADO SIMULATION
   ============================================================ */

function createMiniSim(canvasId, side) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return null;
    const ctx = canvas.getContext("2d", { alpha: false });

    let W = 0, H = 0;
    let time = 0;
    let lastT = performance.now();

    const particles = [];
    const DEBRIS_COUNT = 90;

    function resize() {
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        W = rect.width;
        H = rect.height;
        canvas.width = W * dpr;
        canvas.height = H * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function resetParticles() {
        particles.length = 0;
        for (let i = 0; i < DEBRIS_COUNT; i++) {
            particles.push({
                angle: Math.random() * Math.PI * 2,
                yRatio: 0.35 + Math.random() * 0.5,
                radiusFactor: 0.4 + Math.random() * 0.9,
                speed: 0.01 + Math.random() * 0.03,
                size: 0.8 + Math.random() * 2.2,
                alpha: 0.25 + Math.random() * 0.6,
                isBrown: Math.random() > 0.6
            });
        }
    }

    function funnelWidth(y) {
        const top = H * 0.18;
        const bottom = H * 0.86;
        const t = Math.max(0, Math.min(1, (y - top) / (bottom - top)));
        const topW = W * 0.16;
        const botW = W * 0.025;
        const radiusFactor = state[side].radius / 120;
        return (topW + (botW - topW) * t) * radiusFactor;
    }

    function drawBackground() {
        const sky = ctx.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, "#142230");
        sky.addColorStop(0.55, "#2c3d4a");
        sky.addColorStop(1, "#1f2b32");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, W, H);

        /* Hills */
        ctx.fillStyle = "#1e2a27";
        ctx.beginPath();
        ctx.moveTo(0, H * 0.78);
        ctx.lineTo(W * 0.2, H * 0.68);
        ctx.lineTo(W * 0.45, H * 0.76);
        ctx.lineTo(W * 0.7, H * 0.69);
        ctx.lineTo(W, H * 0.74);
        ctx.lineTo(W, H);
        ctx.lineTo(0, H);
        ctx.fill();

        /* Ground */
        ctx.fillStyle = "#1f241f";
        ctx.fillRect(0, H * 0.86, W, H * 0.14);
    }

    function drawFunnel() {
        const cx = W * 0.5;
        const top = H * 0.18;
        const bottom = H * 0.86;
        const intensity = state[side].intensity;

        const grad = ctx.createLinearGradient(cx - W * 0.22, 0, cx + W * 0.22, 0);
        grad.addColorStop(0, "rgba(30, 35, 40, 0.05)");
        grad.addColorStop(0.3, "rgba(47, 53, 58, 0.65)");
        grad.addColorStop(0.5, "rgba(180, 175, 160, 0.72)");
        grad.addColorStop(0.7, "rgba(55, 60, 62, 0.65)");
        grad.addColorStop(1, "rgba(20, 25, 30, 0.03)");

        ctx.beginPath();
        ctx.moveTo(cx - funnelWidth(top), top);
        for (let y = top; y <= bottom; y += 6) {
            const w = funnelWidth(y);
            const wave = Math.sin(y * 0.045 + time * 2) * 3;
            ctx.lineTo(cx - w + wave, y);
        }
        for (let y = bottom; y >= top; y -= 6) {
            const w = funnelWidth(y);
            const wave = Math.sin(y * 0.045 + time * 2) * 3;
            ctx.lineTo(cx + w - wave, y);
        }
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();

        const swirlAlpha = 0.07 + intensity / 1800;
        const swirlWidth = 1.5 + intensity / 50;
        for (let i = 0; i < 6; i++) {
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

    function updateAndDrawParticle(p, cx, windFactor, intensityFactor) {
        p.angle += p.speed * windFactor;
        p.yRatio -= 0.002 * intensityFactor;

        if (p.yRatio < 0.25) {
            p.yRatio = 0.86;
            p.angle = Math.random() * Math.PI * 2;
        }

        const y = H * p.yRatio;
        const maxRadius = funnelWidth(y) + 30;
        const radius = maxRadius * p.radiusFactor;

        const x = cx + Math.cos(p.angle) * radius;
        const py = y + Math.sin(p.angle) * 4;

        ctx.globalAlpha = p.alpha;
        ctx.beginPath();
        ctx.arc(x, py, p.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
    }

    function drawParticles() {
        const cx = W * 0.5;
        const windFactor = state[side].wind / 180;
        const intensityFactor = state[side].intensity / 70;

        ctx.fillStyle = "rgba(181, 162, 140, 0.6)";
        particles.forEach(p => {
            if (!p.isBrown) return;
            updateAndDrawParticle(p, cx, windFactor, intensityFactor);
        });

        ctx.fillStyle = "rgba(104, 121, 137, 0.6)";
        particles.forEach(p => {
            if (p.isBrown) return;
            updateAndDrawParticle(p, cx, windFactor, intensityFactor);
        });
    }

    function drawLabel() {
        const ef = getEF(state[side].wind);
        ctx.font = "10px 'JetBrains Mono', monospace";
        ctx.fillStyle = "rgba(200, 220, 240, 0.75)";
        ctx.textAlign = "left";
        ctx.fillText(`EF${ef.slice(2)} · ${state[side].wind} km/h`, 10, 18);
        ctx.textAlign = "right";
        ctx.fillText(`R ${state[side].radius}m · I ${state[side].intensity}%`, W - 10, 18);
    }

    function animate(now) {
        requestAnimationFrame(animate);
        const dt = Math.min((now - lastT) / 1000, 0.05);
        lastT = now;
        time += dt;

        if (!W || !H) return;

        drawBackground();
        drawFunnel();
        drawParticles();
        drawLabel();
    }

    resize();
    resetParticles();
    animate(performance.now());

    return { resize };
}

/* ============================================================
   COMPARE UI UPDATE
   ============================================================ */

function updateCompare() {
    const A = state.A;
    const B = state.B;

    /* Slider label values */
    document.getElementById("windAVal").textContent = A.wind + " km/h";
    document.getElementById("radiusAVal").textContent = A.radius + " m";
    document.getElementById("intensityAVal").textContent = A.intensity + "%";
    document.getElementById("windBVal").textContent = B.wind + " km/h";
    document.getElementById("radiusBVal").textContent = B.radius + " m";
    document.getElementById("intensityBVal").textContent = B.intensity + "%";

    /* EF + Pressure readout */
    const efA = getEF(A.wind);
    const efB = getEF(B.wind);
    document.getElementById("efA").textContent = efA;
    document.getElementById("efB").textContent = efB;
    document.getElementById("efPillA").textContent = efA;
    document.getElementById("efPillB").textContent = efB;

    const pressureA = Math.round(1008 - A.intensity * 0.65);
    const pressureB = Math.round(1008 - B.intensity * 0.65);
    document.getElementById("pressureA").textContent = pressureA + " hPa";
    document.getElementById("pressureB").textContent = pressureB + " hPa";

    /* Pill colors */
    document.getElementById("efPillA").style.background = getEFColor(efA);
    document.getElementById("efPillB").style.background = getEFColor(efB);

    /* Bars */
    const windPctA = (A.wind / 500) * 100;
    const windPctB = (B.wind / 500) * 100;
    const radiusPctA = (A.radius / 300) * 100;
    const radiusPctB = (B.radius / 300) * 100;
    const pressPctA = Math.max(0, Math.min(100, ((1008 - pressureA) / 300) * 100));
    const pressPctB = Math.max(0, Math.min(100, ((1008 - pressureB) / 300) * 100));

    document.getElementById("barWindA").style.width = windPctA + "%";
    document.getElementById("barWindB").style.width = windPctB + "%";
    document.getElementById("barRadiusA").style.width = radiusPctA + "%";
    document.getElementById("barRadiusB").style.width = radiusPctB + "%";
    document.getElementById("barIntensityA").style.width = A.intensity + "%";
    document.getElementById("barIntensityB").style.width = B.intensity + "%";
    document.getElementById("barPressureA").style.width = pressPctA + "%";
    document.getElementById("barPressureB").style.width = pressPctB + "%";

    /* Bar text values */
    document.getElementById("barWindAVal").textContent = A.wind;
    document.getElementById("barWindBVal").textContent = B.wind;
    document.getElementById("barRadiusAVal").textContent = A.radius;
    document.getElementById("barRadiusBVal").textContent = B.radius;
    document.getElementById("barIntensityAVal").textContent = A.intensity + "%";
    document.getElementById("barIntensityBVal").textContent = B.intensity + "%";
    document.getElementById("barPressureAVal").textContent = pressureA;
    document.getElementById("barPressureBVal").textContent = pressureB;
}

/* ============================================================
   BIND SLIDERS
   ============================================================ */

["A", "B"].forEach(side => {
    const windEl = document.getElementById("wind" + side);
    const radiusEl = document.getElementById("radius" + side);
    const intensityEl = document.getElementById("intensity" + side);

    if (windEl) {
        windEl.addEventListener("input", e => {
            state[side].wind = Number(e.target.value);
            updateCompare();
        });
    }

    if (radiusEl) {
        radiusEl.addEventListener("input", e => {
            state[side].radius = Number(e.target.value);
            updateCompare();
        });
    }

    if (intensityEl) {
        intensityEl.addEventListener("input", e => {
            state[side].intensity = Number(e.target.value);
            updateCompare();
        });
    }
});

/* ============================================================
   INIT
   ============================================================ */

const simA = createMiniSim("canvasA", "A");
const simB = createMiniSim("canvasB", "B");

window.addEventListener("resize", () => {
    if (simA) simA.resize();
    if (simB) simB.resize();
});

updateCompare();