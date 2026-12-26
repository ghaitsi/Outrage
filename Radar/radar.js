/* ============================================================
   OUTRAGE — Radar Page Logic
   Simulated Doppler sweep + historical outbreak data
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

/* ---------- Radar canvas ---------- */
const canvas = document.getElementById("radarCanvas");
const ctx = canvas.getContext("2d", { alpha: false });

let W = 0, H = 0;
let sweepAngle = 0;
let radarPaused = false;
let sweepSpeed = 1;
let rangeKm = 200;
let clutter = 30;

let blips = [];

function resizeRadar() {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = rect.width;
    H = rect.height;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    generateBlips();
}

function generateBlips() {
    blips = [];
    const count = 8 + Math.floor(clutter / 8);
    for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const dist = 0.15 + Math.random() * 0.78;
        const strength = Math.random();
        blips.push({
            angle,
            dist,
            strength,
            type: strength > 0.8 ? "purple" : strength > 0.55 ? "red" : strength > 0.3 ? "yellow" : "green"
        });
    }
}

const BLIP_COLORS = {
    green: "60, 230, 162",
    yellow: "255, 209, 102",
    red: "255, 90, 90",
    purple: "167, 139, 250"
};

function drawRadar(now) {
    requestAnimationFrame(drawRadar);
    if (!W || !H) return;

    if (!radarPaused) {
        sweepAngle += 0.012 * sweepSpeed;
        if (sweepAngle > Math.PI * 2) sweepAngle -= Math.PI * 2;
    }

    const cx = W / 2;
    const cy = H / 2;
    const maxR = Math.min(W, H) * 0.46;

    /* Background */
    ctx.fillStyle = "#04080d";
    ctx.fillRect(0, 0, W, H);

    /* Outer ring */
    ctx.strokeStyle = "rgba(60, 160, 120, 0.25)";
    ctx.lineWidth = 1;
    for (let i = 1; i <= 4; i++) {
        ctx.beginPath();
        ctx.arc(cx, cy, maxR * (i / 4), 0, Math.PI * 2);
        ctx.stroke();
    }

    /* Crosshair */
    ctx.beginPath();
    ctx.moveTo(cx - maxR, cy);
    ctx.lineTo(cx + maxR, cy);
    ctx.moveTo(cx, cy - maxR);
    ctx.lineTo(cx, cy + maxR);
    ctx.stroke();

    /* Sweep wedge */
    const grad = ctx.createConicGradient(sweepAngle, cx, cy);
    grad.addColorStop(0, "rgba(60, 230, 162, 0)");
    grad.addColorStop(0.75, "rgba(60, 230, 162, 0.06)");
    grad.addColorStop(1, "rgba(60, 230, 162, 0.45)");

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    /* Blips */
    blips.forEach(b => {
        const distFromSweep = Math.abs(((sweepAngle - b.angle + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
        const glow = Math.max(0, 1 - distFromSweep / 0.8);
        const alpha = 0.25 + glow * 0.75;
        const r = 4 + b.strength * 6;

        const bx = cx + Math.cos(b.angle) * maxR * b.dist;
        const by = cy + Math.sin(b.angle) * maxR * b.dist;

        const col = BLIP_COLORS[b.type];
        ctx.fillStyle = `rgba(${col}, ${alpha})`;
        ctx.beginPath();
        ctx.arc(bx, by, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = `rgba(${col}, ${alpha * 0.25})`;
        ctx.beginPath();
        ctx.arc(bx, by, r * 2.2, 0, Math.PI * 2);
        ctx.fill();
    });

    /* Range text */
    ctx.fillStyle = "rgba(60, 230, 162, 0.7)";
    ctx.font = "11px 'JetBrains Mono', monospace";
    ctx.textAlign = "center";
    ctx.fillText(`${rangeKm} km`, cx, cy + maxR + 18);
}

/* ---------- Controls ---------- */
const sweepInput = document.getElementById("sweepSpeed");
if (sweepInput) {
    sweepInput.addEventListener("input", e => {
        sweepSpeed = Number(e.target.value);
        const v = document.getElementById("sweepValue");
        if (v) v.textContent = `${sweepSpeed.toFixed(1)}×`;
    });
}

const rangeInput = document.getElementById("radarRange");
if (rangeInput) {
    rangeInput.addEventListener("input", e => {
        rangeKm = Number(e.target.value);
        const v = document.getElementById("rangeValue");
        if (v) v.textContent = rangeKm;
    });
}

const clutterInput = document.getElementById("clutter");
if (clutterInput) {
    clutterInput.addEventListener("input", e => {
        clutter = Number(e.target.value);
        const v = document.getElementById("clutterValue");
        if (v) v.textContent = clutter + "%";
        generateBlips();
    });
}

const pauseRadarBtn = document.getElementById("pauseRadarBtn");
if (pauseRadarBtn) {
    pauseRadarBtn.addEventListener("click", () => {
        radarPaused = !radarPaused;
        pauseRadarBtn.textContent = radarPaused ? "Resume Sweep" : "Pause Sweep";
        pauseRadarBtn.classList.toggle("active", radarPaused);
    });
}

/* ---------- Outbreak presets ---------- */
const OUTBREAKS = [
    { name: "Tri-State Tornado", year: 1925, path: "352 km", note: "Longest tracked single tornado in history." },
    { name: "Joplin Tornado", year: 2011, path: "35 km", note: "EF5 devastating urban area in Missouri." },
    { name: "Moore Tornado", year: 2013, path: "27 km", note: "EF5 hit Moore, Oklahoma." },
    { name: "Super Outbreak", year: 2011, path: "Multiple", note: "362 tornadoes in 24 hours across US South." },
    { name: "Daulatpur–Saturia", year: 1989, path: "Unknown", note: "Deadliest tornado in Bangladesh." }
];

const outbreakList = document.getElementById("outbreakList");
if (outbreakList) {
    OUTBREAKS.forEach((o, idx) => {
        const btn = document.createElement("button");
        btn.className = "outbreak-btn" + (idx === 0 ? " active" : "");
        btn.innerHTML = `${o.name}<small>${o.year} · ${o.path}</small>`;
        btn.title = o.note;
        btn.addEventListener("click", () => {
            document.querySelectorAll(".outbreak-btn").forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            generateBlips();
        });
        outbreakList.appendChild(btn);
    });
}

/* ---------- Archive grid ---------- */
const ARCHIVE = [
    { name: "Tri-State Tornado", year: 1925, ef: 5, wind: 300, note: "Tracked for 352 km across Missouri, Illinois, and Indiana. 695 fatalities." },
    { name: "Joplin Tornado", year: 2011, ef: 5, wind: 320, note: "Struck Joplin, Missouri. 158 fatalities, over 1,000 injured." },
    { name: "Moore Tornado", year: 2013, ef: 5, wind: 340, note: "Hit Moore, Oklahoma. 24 fatalities, 377 injured." },
    { name: "Bridge Creek–Moore", year: 1999, ef: 5, wind: 486, note: "Highest recorded wind speed on Earth at the time." },
    { name: "Plainfield Tornado", year: 1990, ef: 4, wind: 300, note: "Unexpected EF4 struck during a meeting, 29 fatalities." },
    { name: "Andover Tornado", year: 1991, ef: 5, wind: 268, note: "Destroyed much of Andover, Kansas." },
    { name: "Smithville Tornado", year: 2011, ef: 5, wind: 330, note: "Part of the 2011 Super Outbreak in Mississippi." },
    { name: "El Reno Tornado", year: 2013, ef: 3, wind: 313, note: "Widest recorded tornado at 4.2 km across." }
];

const archiveGrid = document.getElementById("archiveGrid");
let archiveFilter = "all";

function renderArchive() {
    if (!archiveGrid) return;
    archiveGrid.innerHTML = "";
    ARCHIVE
        .filter(item => archiveFilter === "all" || "EF" + item.ef === archiveFilter)
        .forEach(item => {
            const card = document.createElement("article");
            card.className = "archive-card";
            card.innerHTML = `
                <div class="archive-ef ef-${item.ef}">EF${item.ef}</div>
                <h4>${item.name}</h4>
                <p>${item.note}</p>
                <div class="archive-meta">${item.year} · ${item.wind} km/h</div>
            `;
            archiveGrid.appendChild(card);
        });
}

document.querySelectorAll("[data-ef-filter]").forEach(btn => {
    btn.addEventListener("click", () => {
        document.querySelectorAll("[data-ef-filter]").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        archiveFilter = btn.dataset.efFilter;
        renderArchive();
    });
});

/* ---------- Init ---------- */
window.addEventListener("resize", resizeRadar);
resizeRadar();
renderArchive();
drawRadar(performance.now());