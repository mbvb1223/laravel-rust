const W3 = "https://www.w3schools.com/rust/";
const PLAYGROUND = "https://play.rust-lang.org/?version=stable&mode=debug&edition=2024&code=";
const STORAGE_KEY = "rust-w3-progress";

const LESSONS = [
  ["intro", "Intro", "rust_intro.php"],
  ["get-started", "Get Started", "rust_getstarted.php"],
  ["syntax", "Syntax", "rust_syntax.php"],
  ["output", "Output", "rust_output.php"],
  ["comments", "Comments", "rust_comments.php"],
  ["variables", "Variables", "rust_variables.php"],
  ["data-types", "Data Types", "rust_data_types.php"],
  ["constants", "Constants", "rust_constants.php"],
  ["operators", "Operators", "rust_operators.php"],
  ["booleans", "Booleans", "rust_booleans.php"],
  ["if-else", "If..Else", "rust_if_else.php"],
  ["match", "Match", "rust_match.php"],
  ["loops", "Loops", "rust_loops.php"],
  ["while-loops", "While Loops", "rust_loops_while.php"],
  ["for-loops", "For Loops", "rust_loops_for.php"],
  ["functions", "Functions", "rust_functions.php"],
  ["scope", "Scope", "rust_scope.php"],
  ["strings", "Strings", "rust_strings.php"],
  ["ownership", "Ownership", "rust_ownership.php"],
  ["borrowing", "Borrowing", "rust_borrowing_references.php"],
  ["data-structures", "Data Structures", "rust_data_structures.php"],
  ["arrays", "Arrays", "rust_arrays.php"],
  ["vectors", "Vectors", "rust_vectors.php"],
  ["tuples", "Tuples", "rust_tuples.php"],
  ["hashmap", "HashMap", "rust_hashmap.php"],
  ["structs", "Structs", "rust_structs.php"],
  ["enums", "Enums", "rust_enums.php"],
].map(([id, title, w3], i) => ({
  id,
  title,
  n: i + 1,
  file: `${String(i + 1).padStart(2, "0")}-${id}.html`,
  w3: W3 + w3,
  section: i < 20 ? "Rust Tutorial" : "Rust Data Structures",
}));

const Progress = {
  all() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
    } catch {
      return {};
    }
  },
  isDone(id) {
    return id in this.all();
  },
  set(id, done) {
    const data = this.all();
    if (done) data[id] = new Date().toISOString();
    else delete data[id];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  },
  count() {
    return LESSONS.filter((l) => this.isDone(l.id)).length;
  },
  nextLesson() {
    return LESSONS.find((l) => !this.isDone(l.id));
  },
};

const TOKEN_RE = new RegExp(
  [
    // Rust block comments nest; one level of nesting is enough for the lessons.
    /(\/\/[^\n]*|\/\*(?:\/\*[\s\S]*?\*\/|[^*/]|\*(?!\/)|\/(?!\*))*\*\/)/,
    /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])')/,
    /\b([a-z_][a-z0-9_]*!)(?=[(\[{])/,
    /\b(as|break|const|continue|crate|dyn|else|enum|false|fn|for|if|impl|in|let|loop|match|mod|move|mut|pub|ref|return|self|Self|static|struct|super|trait|true|type|unsafe|use|where|while)\b/,
    /\b([A-Z][A-Za-z0-9_]*|[iu](?:8|16|32|64|128|size)|f32|f64|bool|char|str)\b/,
    /\b(\d[\d_]*(?:\.\d+)?(?:[iu](?:8|16|32|64|128|size)|f32|f64)?)\b/,
  ]
    .map((r) => r.source)
    .join("|"),
  "g",
);
const TOKEN_CLASSES = ["com", "str", "mac", "kw", "type", "num"];

function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function highlight(code) {
  let out = "";
  let last = 0;
  for (const m of code.matchAll(TOKEN_RE)) {
    const cls = TOKEN_CLASSES[m.slice(1).findIndex((g) => g !== undefined)];
    out += escapeHtml(code.slice(last, m.index));
    out += `<span class="tok-${cls}">${escapeHtml(m[0])}</span>`;
    last = m.index + m[0].length;
  }
  return out + escapeHtml(code.slice(last));
}

function enhanceCodeBlocks() {
  for (const codeEl of document.querySelectorAll("pre:not(.output) > code")) {
    const pre = codeEl.parentElement;
    const isRust = codeEl.classList.contains("rust");
    const code = codeEl.textContent.replace(/^\n/, "");
    if (isRust) codeEl.innerHTML = highlight(code);

    const actions = document.createElement("div");
    actions.className = "code-actions";

    if (isRust && code.includes("fn main") && !pre.classList.contains("error")) {
      const run = document.createElement("a");
      run.href = PLAYGROUND + encodeURIComponent(code);
      run.target = "_blank";
      run.rel = "noopener";
      run.textContent = "Run ▶";
      actions.append(run);
    }

    const copy = document.createElement("button");
    copy.textContent = "Copy";
    copy.onclick = async () => {
      await navigator.clipboard.writeText(code);
      copy.textContent = "Copied";
      setTimeout(() => (copy.textContent = "Copy"), 1200);
    };
    actions.append(copy);

    if (!pre.classList.contains("error")) pre.append(actions);
  }
}

function renderLessonChrome(lesson) {
  const main = document.querySelector("main");
  const prev = LESSONS[lesson.n - 2];
  const next = LESSONS[lesson.n];

  const top = document.createElement("div");
  top.className = "topbar";
  top.innerHTML = `
    <a href="index.html">← All lessons</a>
    <span>${lesson.section} · Lesson ${lesson.n}/${LESSONS.length}
      <span class="badge" id="status"></span></span>
    <a href="${lesson.w3}" target="_blank" rel="noopener">Original on w3schools ↗</a>`;
  main.prepend(top);

  const nav = document.createElement("nav");
  nav.className = "lesson-nav";
  nav.innerHTML = `
    <div>${prev ? `<a href="${prev.file}">← ${prev.n}. ${prev.title}</a>` : ""}</div>
    <button class="btn" id="toggle-done"></button>
    <div class="next">${next ? `<a href="${next.file}">${next.n}. ${next.title} →</a>` : `<a href="index.html">Back to all lessons →</a>`}</div>`;
  main.append(nav);

  const status = top.querySelector("#status");
  const btn = nav.querySelector("#toggle-done");
  const refresh = () => {
    const done = Progress.isDone(lesson.id);
    status.textContent = done ? "✓ Done" : "Not done";
    status.classList.toggle("done", done);
    btn.textContent = done ? "✓ Done — undo" : "Mark as done";
    btn.classList.toggle("done", done);
  };
  btn.onclick = () => {
    Progress.set(lesson.id, !Progress.isDone(lesson.id));
    refresh();
  };
  refresh();
}

function renderIndex(root) {
  const fmt = (iso) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

  const draw = () => {
    const done = Progress.all();
    const count = Progress.count();
    const next = Progress.nextLesson();
    const sections = [...new Set(LESSONS.map((l) => l.section))];

    root.innerHTML = `
      <div class="progress"><div style="width:${(count / LESSONS.length) * 100}%"></div></div>
      <p><strong>${count} / ${LESSONS.length}</strong> lessons done</p>
      <div class="actions">
        ${next ? `<a class="btn" href="${next.file}">Continue: ${next.n}. ${next.title} →</a>` : `<span class="badge done">All lessons done 🎉</span>`}
        <button class="btn secondary" id="reset">Reset progress</button>
      </div>
      ${sections
        .map(
          (s) => `
        <h2>${s}</h2>
        <ul class="lesson-list">
          ${LESSONS.filter((l) => l.section === s)
            .map(
              (l) => `
            <li class="${done[l.id] ? "done" : ""}">
              <input type="checkbox" data-id="${l.id}" ${done[l.id] ? "checked" : ""} aria-label="Mark ${l.title} as done">
              <span class="num">${l.n}.</span>
              <a class="title" href="${l.file}">${l.title}</a>
              <span class="date">${done[l.id] ? fmt(done[l.id]) : ""}</span>
              <a class="orig" href="${l.w3}" target="_blank" rel="noopener">w3schools ↗</a>
            </li>`,
            )
            .join("")}
        </ul>`,
        )
        .join("")}`;

    root.querySelectorAll("input[data-id]").forEach((box) => {
      box.onchange = () => {
        Progress.set(box.dataset.id, box.checked);
        draw();
      };
    });
    root.querySelector("#reset").onclick = () => {
      if (confirm("Clear all progress?")) {
        localStorage.removeItem(STORAGE_KEY);
        draw();
      }
    };
  };

  draw();
  window.addEventListener("storage", draw);
  // Back button restores the page from bfcache with stale checkboxes.
  window.addEventListener("pageshow", draw);
}

document.addEventListener("DOMContentLoaded", () => {
  const index = document.getElementById("lesson-index");
  if (index) {
    renderIndex(index);
    return;
  }
  const lesson = LESSONS.find((l) => l.id === document.body.dataset.lesson);
  if (lesson) renderLessonChrome(lesson);
  enhanceCodeBlocks();
});
