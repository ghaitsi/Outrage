/* ============================================================
   OUTRAGE — Field Guide Logic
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
   ANATOMY HOTSPOTS
   ============================================================ */

const ANATOMY = {
    meso: {
        title: "Mesocyclone",
        desc: "A rotating updraft inside a supercell thunderstorm. It is the precursor to most strong tornadoes and can span several kilometers in width."
    },
    wall: {
        title: "Wall Cloud",
        desc: "A localized, often abrupt lowering of the cloud base from the rain-free part of a thunderstorm. Persistent rotation in a wall cloud is a classic sign of an impending tornado."
    },
    funnel: {
        title: "Condensation Funnel",
        desc: "The visible part of the tornado, formed by water droplets condensing in the low-pressure core. The dangerous wind field extends beyond the visible funnel."
    },
    inflow: {
        title: "Inflow Band",
        desc: "Warm, moist air feeding into the storm's updraft. Strong inflow bands can be visible as low, fast-moving cloud lines."
    }
};

const anatomyTitle = document.getElementById("anatomyTitle");
const anatomyDesc = document.getElementById("anatomyDesc");

function showAnatomy(partKey) {
    const part = ANATOMY[partKey];
    if (!part) return;
    if (anatomyTitle) anatomyTitle.textContent = part.title;
    if (anatomyDesc) anatomyDesc.textContent = part.desc;
}

document.querySelectorAll(".hotspot").forEach(h => {
    h.addEventListener("click", () => showAnatomy(h.dataset.part));
    h.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            showAnatomy(h.dataset.part);
        }
    });
});

/* ============================================================
   QUIZ
   ============================================================ */

const QUIZ = [
    {
        q: "Which EF rating corresponds to wind speeds of 178–217 km/h?",
        options: ["EF1", "EF2", "EF3", "EF4"],
        answer: "EF2"
    },
    {
        q: "What is the typical wind speed threshold for EF5?",
        options: ["Over 200 km/h", "Over 250 km/h", "Over 322 km/h", "Over 400 km/h"],
        answer: "Over 322 km/h"
    },
    {
        q: "Which storm feature is the precursor to most strong tornadoes?",
        options: ["Wall cloud", "Anvil", "Mammatus", "Inflow band"],
        answer: "Wall cloud"
    },
    {
        q: "What should you do if caught in a vehicle during a tornado?",
        options: ["Drive faster", "Hide under the car", "Lie flat in a ditch", "Stay in the car"],
        answer: "Lie flat in a ditch"
    }
];

const quizWrap = document.getElementById("quizWrap");

if (quizWrap) {
    QUIZ.forEach((item, idx) => {
        const card = document.createElement("div");
        card.className = "quiz-card";

        const title = document.createElement("h4");
        title.textContent = `${idx + 1}. ${item.q}`;
        card.appendChild(title);

        const optionsWrap = document.createElement("div");
        optionsWrap.className = "quiz-options";

        const feedback = document.createElement("div");
        feedback.className = "quiz-feedback";

        item.options.forEach(opt => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "quiz-opt";
            btn.textContent = opt;

            btn.addEventListener("click", () => {
                if (btn.disabled) return;
                const isCorrect = opt === item.answer;

                /* disable all buttons in this card */
                optionsWrap.querySelectorAll(".quiz-opt").forEach(b => {
                    b.disabled = true;
                    if (b.textContent === item.answer) {
                        b.classList.add("correct");
                    }
                });

                if (!isCorrect) {
                    btn.classList.add("wrong");
                    feedback.textContent = `Correct answer: ${item.answer}`;
                } else {
                    feedback.textContent = "Correct!";
                }
            });

            optionsWrap.appendChild(btn);
        });

        card.appendChild(optionsWrap);
        card.appendChild(feedback);
        quizWrap.appendChild(card);
    });
}

/* ============================================================
   SAFETY CHECKLIST (tersimpan di localStorage)
   ============================================================ */

const CHECKLIST = [
    "Identify a safe room or basement in your home",
    "Prepare an emergency kit (water, flashlight, radio, first aid)",
    "Sign up for local weather alerts (NOAA, apps)",
    "Know the difference between a watch and a warning",
    "Practice a tornado drill with your family",
    "Keep important documents in a waterproof container",
    "Charge backup power banks before storm season",
    "Secure outdoor furniture and loose objects"
];

const CHECKLIST_STORAGE_KEY = "outrage-checklist";
const checklistEl = document.getElementById("checklist");

function loadChecklistState() {
    try {
        const raw = localStorage.getItem(CHECKLIST_STORAGE_KEY);
        if (!raw) return [];
        const arr = JSON.parse(raw);
        return Array.isArray(arr) ? arr : [];
    } catch (e) {
        return [];
    }
}

function saveChecklistState(arr) {
    try {
        localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(arr));
    } catch (e) {
        /* ignore */
    }
}

if (checklistEl) {
    const savedState = loadChecklistState();

    CHECKLIST.forEach((text, idx) => {
        const label = document.createElement("label");
        label.className = "check-item";

        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = savedState.includes(idx);

        if (input.checked) label.classList.add("done");

        input.addEventListener("change", () => {
            const current = loadChecklistState();
            const set = new Set(current);

            if (input.checked) {
                set.add(idx);
                label.classList.add("done");
            } else {
                set.delete(idx);
                label.classList.remove("done");
            }

            saveChecklistState(Array.from(set));
        });

        const span = document.createElement("span");
        span.textContent = text;

        label.appendChild(input);
        label.appendChild(span);
        checklistEl.appendChild(label);
    });
}