"""Build index.html from lessons.json, vi/*.md, en/*.md and vendor/. Run: python3 -I learning/laravel-rust/build.py"""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[1]
DOCS = REPO / "docs"
DOCS_SITE = "https://laravel.com/rust/docs/"
LANGS = ("vi", "en")
LINK = re.compile(r"\]\(([^)\s]+)\)")


def rewrite_links(markdown: str, source: Path, lang: str) -> str:
    def replace(match: re.Match) -> str:
        target = match.group(1)
        if re.match(r"^[a-z]+:|^#", target):
            return match.group(0)

        path, _, anchor = target.partition("#")
        resolved = (source.parent / path).resolve()

        try:
            lesson = resolved.relative_to(ROOT / lang)
            return f"](#/{lesson.with_suffix('').as_posix()})"
        except ValueError:
            pass

        if resolved.parent == DOCS and resolved.suffix == ".md":
            page = "installation" if resolved.stem == "README" else resolved.stem
            return f"]({DOCS_SITE}{page}{'#' + anchor if anchor else ''})"

        try:
            return f"]({resolved.relative_to(ROOT).as_posix()}{'#' + anchor if anchor else ''})"
        except ValueError:
            return f"](../{resolved.relative_to(REPO).as_posix()}{'#' + anchor if anchor else ''})"

    return LINK.sub(replace, markdown)


def main() -> None:
    manifest = json.loads((ROOT / "lessons.json").read_text())
    content = {lang: {} for lang in LANGS}
    missing = []

    for section in manifest["sections"]:
        for lesson in section["lessons"]:
            for lang in LANGS:
                source = ROOT / lang / f"{lesson['id']}.md"
                if source.exists():
                    content[lang][lesson["id"]] = rewrite_links(source.read_text(), source, lang)
                else:
                    missing.append(f"{lang}/{lesson['id']}.md")

    data = json.dumps({"manifest": manifest, "content": content}, ensure_ascii=False).replace("</", "<\\/")
    vendor = ROOT / "vendor"
    light = (vendor / "hljs-github.min.css").read_text()
    dark = (vendor / "hljs-github-dark.min.css").read_text()
    scripts = "\n".join(
        (vendor / name).read_text().replace("</script", "<\\/script")
        for name in ("marked.min.js", "highlight.min.js", "hljs-dockerfile.min.js")
    )

    html = (
        TEMPLATE.replace("/*HLJS_LIGHT*/", light)
        .replace("/*HLJS_DARK*/", dark)
        .replace("/*VENDOR*/", scripts)
        .replace("/*DATA*/", data)
    )
    (ROOT / "index.html").write_text(html)

    print(f"Wrote {ROOT / 'index.html'} ({len(html) // 1024} KB)")
    if missing:
        print(f"Missing {len(missing)} files (shown in the other language):", ", ".join(missing))


TEMPLATE = r"""<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Laravel for Rust</title>
<style>
@media (prefers-color-scheme: light) { /*HLJS_LIGHT*/ }
@media (prefers-color-scheme: dark) { /*HLJS_DARK*/ }
:root {
    --bg: #ffffff; --fg: #1b1b18; --muted: #706f6c; --line: #e3e3e0; --side: #fafaf9;
    --accent: #f53003; --done: #16a34a; --code: #f6f8fa; --hover: #f1f1ef;
}
@media (prefers-color-scheme: dark) {
    :root {
        --bg: #161615; --fg: #ededec; --muted: #a1a09a; --line: #3e3e3a; --side: #1d1d1b;
        --accent: #ff4433; --done: #22c55e; --code: #0d1117; --hover: #262624;
    }
}
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body {
    font: 16px/1.65 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    background: var(--bg); color: var(--fg); display: grid; grid-template-columns: 320px 1fr;
}
aside {
    position: sticky; top: 0; height: 100vh; overflow-y: auto; background: var(--side);
    border-right: 1px solid var(--line); padding: 20px 16px 40px;
}
.brand { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.brand a { color: var(--fg); text-decoration: none; font-weight: 600; font-size: 17px; }
.langs { display: flex; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
.langs button {
    border: 0; background: transparent; color: var(--muted); padding: 3px 10px; cursor: pointer; font: inherit;
    font-size: 13px;
}
.langs button.on { background: var(--fg); color: var(--bg); }
.progress { margin: 16px 0 8px; font-size: 13px; color: var(--muted); }
.bar { height: 6px; background: var(--line); border-radius: 3px; overflow: hidden; margin-top: 6px; }
.bar > div { height: 100%; background: var(--done); transition: width .2s; }
nav h3 {
    font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); margin: 22px 0 6px;
}
nav a {
    display: flex; gap: 8px; align-items: flex-start; padding: 5px 8px; border-radius: 6px; color: var(--fg);
    text-decoration: none; font-size: 14px; line-height: 1.4;
}
nav a:hover { background: var(--hover); }
nav a.current { background: var(--hover); font-weight: 600; }
nav a.done .label { color: var(--muted); }
nav input { margin: 2px 0 0; accent-color: var(--done); cursor: pointer; flex: none; }
nav .num { color: var(--muted); min-width: 20px; font-variant-numeric: tabular-nums; }
main { min-width: 0; padding: 32px 48px 80px; }
article { max-width: 860px; margin: 0 auto; }
article h1 { font-size: 30px; line-height: 1.25; margin: 0 0 16px; }
article h2 { font-size: 22px; margin: 36px 0 12px; padding-bottom: 6px; border-bottom: 1px solid var(--line); }
article h3 { font-size: 17px; margin: 28px 0 8px; }
article a { color: var(--accent); }
article code { font: 14px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
article :not(pre) > code { background: var(--code); padding: 1px 5px; border-radius: 4px; font-size: 13.5px; }
article pre { position: relative; background: var(--code); border: 1px solid var(--line); border-radius: 8px; }
article pre code.hljs, article pre code { display: block; padding: 14px 16px; overflow-x: auto; background: none; }
article table { border-collapse: collapse; width: 100%; margin: 12px 0; font-size: 14.5px; display: block; overflow-x: auto; }
article th, article td { border: 1px solid var(--line); padding: 6px 10px; text-align: left; vertical-align: top; }
article th { background: var(--side); }
article blockquote { margin: 12px 0; padding: 4px 16px; border-left: 4px solid var(--line); color: var(--muted); }
.copy {
    position: absolute; top: 8px; right: 8px; font-size: 12px; padding: 2px 8px; border-radius: 5px; cursor: pointer;
    border: 1px solid var(--line); background: var(--bg); color: var(--muted); opacity: 0; transition: opacity .15s;
}
pre:hover .copy { opacity: 1; }
.notice {
    border: 1px solid var(--line); border-left: 4px solid var(--accent); padding: 8px 14px; border-radius: 6px;
    margin-bottom: 20px; font-size: 14px; color: var(--muted);
}
.footer { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 48px;
    padding-top: 20px; border-top: 1px solid var(--line); flex-wrap: wrap; }
.btn {
    display: inline-block; padding: 8px 14px; border-radius: 8px; border: 1px solid var(--line); color: var(--fg);
    background: var(--bg); text-decoration: none; font: inherit; font-size: 14px; cursor: pointer;
}
.btn:hover { background: var(--hover); }
.btn.primary { background: var(--fg); color: var(--bg); border-color: var(--fg); }
.btn.is-done { background: var(--done); color: #fff; border-color: var(--done); }
.home-list { list-style: none; padding: 0; }
.home-list li { padding: 4px 0; }
.menu { display: none; }
@media (max-width: 900px) {
    body { grid-template-columns: 1fr; }
    aside { position: fixed; inset: 0 auto 0 0; width: 300px; z-index: 10; transform: translateX(-100%);
        transition: transform .2s; }
    body.open aside { transform: none; box-shadow: 0 0 40px rgba(0,0,0,.3); }
    main { padding: 56px 18px 60px; }
    .menu { display: block; position: fixed; top: 10px; left: 10px; z-index: 11; }
}
</style>
</head>
<body>
<button class="btn menu" id="menu">☰</button>
<aside>
    <div class="brand">
        <a href="#/" id="brand"></a>
        <div class="langs"><button data-lang="vi">VI</button><button data-lang="en">EN</button></div>
    </div>
    <div class="progress"><span id="progress-text"></span><div class="bar"><div id="progress-bar"></div></div></div>
    <nav id="nav"></nav>
</aside>
<main><article id="page"></article></main>

<script>/*VENDOR*/</script>
<script type="application/json" id="data">/*DATA*/</script>
<script>
const { manifest, content } = JSON.parse(document.getElementById('data').textContent);

const TEXT = {
    vi: {
        progress: (done, total) => `Đã học ${done}/${total} bài`,
        previous: '← Bài trước', next: 'Bài sau →', markDone: 'Đánh dấu đã học', done: '✓ Đã học',
        continue: 'Học tiếp', start: 'Bắt đầu', all: 'Tất cả bài học', copy: 'Copy', copied: 'Đã copy',
        fallback: 'Bài này chưa có bản tiếng Việt, đang hiện bản tiếng Anh.',
        notFound: 'Không tìm thấy bài này.', optional: 'tuỳ chọn',
        intro: 'Mỗi bài xây tiếp trên app posts trong <code>app/</code>. Tick ô bên trái khi học xong; tiến độ lưu trong trình duyệt này.',
    },
    en: {
        progress: (done, total) => `${done} of ${total} lessons done`,
        previous: '← Previous', next: 'Next →', markDone: 'Mark as done', done: '✓ Done',
        continue: 'Continue', start: 'Start', all: 'All lessons', copy: 'Copy', copied: 'Copied',
        fallback: 'This lesson has no English version yet; showing the Vietnamese one.',
        notFound: 'Lesson not found.', optional: 'optional',
        intro: 'Each lesson builds on the posts app in <code>app/</code>. Tick the box on the left when you finish one; progress is saved in this browser.',
    },
};

const lessons = manifest.sections.flatMap((section) =>
    section.lessons.map((lesson) => ({ ...lesson, optional: !!section.optional })),
);
const core = lessons.filter((lesson) => !lesson.optional);

const store = {
    get lang() { return localStorage.getItem(`${manifest.id}.lang`) || 'vi'; },
    set lang(value) { localStorage.setItem(`${manifest.id}.lang`, value); },
    get progress() {
        const saved = JSON.parse(localStorage.getItem(`${manifest.id}.progress`) ?? localStorage.getItem('lr.progress') ?? 'null');
        return saved ?? Object.fromEntries(lessons.filter((l) => l.done).map((l) => [l.id, true]));
    },
    set progress(value) { localStorage.setItem(`${manifest.id}.progress`, JSON.stringify(value)); },
};

const isDone = (id) => !!store.progress[id];

function setDone(id, value) {
    store.progress = { ...store.progress, [id]: value };
    render();
}

const number = (lesson) => (lesson.optional ? '' : String(parseInt(lesson.id, 10)));
const title = (lesson) => lesson.title[store.lang] ?? lesson.title.vi;
const currentId = () => decodeURIComponent(location.hash.replace(/^#\/?/, ''));

function renderNav() {
    const t = TEXT[store.lang];
    const id = currentId();

    document.documentElement.lang = store.lang;
    document.getElementById('brand').textContent = manifest.title[store.lang];
    document.querySelectorAll('.langs button').forEach((b) => b.classList.toggle('on', b.dataset.lang === store.lang));

    const done = core.filter((l) => isDone(l.id)).length;
    document.getElementById('progress-text').textContent = t.progress(done, core.length);
    document.getElementById('progress-bar').style.width = `${(done / core.length) * 100}%`;

    document.getElementById('nav').innerHTML = manifest.sections
        .map((section) => `
            <h3>${section.title[store.lang]}</h3>
            ${section.lessons.map((lesson) => {
                const l = { ...lesson, optional: !!section.optional };
                const classes = [isDone(l.id) && 'done', l.id === id && 'current'].filter(Boolean).join(' ');
                return `<a href="#/${l.id}" class="${classes}">
                    <input type="checkbox" data-id="${l.id}" ${isDone(l.id) ? 'checked' : ''}>
                    ${l.optional ? '' : `<span class="num">${number(l)}</span>`}
                    <span class="label">${title(l)}</span>
                </a>`;
            }).join('')}`)
        .join('');
}

function renderHome() {
    const t = TEXT[store.lang];
    const next = core.find((l) => !isDone(l.id)) ?? core[0];
    const started = core.some((l) => isDone(l.id));

    document.title = manifest.title[store.lang];
    return `
        <h1>${manifest.title[store.lang]}</h1>
        <p>${t.intro}</p>
        <p><a class="btn primary" href="#/${next.id}">${started ? t.continue : t.start}: ${number(next)}. ${title(next)}</a></p>
        <h2>${t.all}</h2>
        ${manifest.sections.map((section) => `
            <h3>${section.title[store.lang]}</h3>
            <ul class="home-list">${section.lessons.map((l) => `
                <li>${isDone(l.id) ? '✅' : '⬜'} <a href="#/${l.id}">${section.optional ? '' : `${parseInt(l.id, 10)}. `}${title(l)}</a></li>`).join('')}
            </ul>`).join('')}`;
}

function renderLesson(id) {
    const t = TEXT[store.lang];
    const lesson = lessons.find((l) => l.id === id);
    if (!lesson) return `<p>${t.notFound}</p>`;

    const other = store.lang === 'vi' ? 'en' : 'vi';
    const markdown = content[store.lang][id] ?? content[other][id] ?? '';
    const notice = content[store.lang][id] ? '' : `<div class="notice">${t.fallback}</div>`;

    const list = lesson.optional ? lessons.filter((l) => l.optional) : core;
    const index = list.indexOf(lesson);
    const previous = list[index - 1];
    const next = list[index + 1];

    document.title = `${title(lesson)} — Laravel for Rust`;
    return `
        ${notice}
        ${marked.parse(markdown)}
        <div class="footer">
            <span>${previous ? `<a class="btn" href="#/${previous.id}">${t.previous}</a>` : ''}</span>
            <button class="btn ${isDone(id) ? 'is-done' : 'primary'}" id="toggle-done">${isDone(id) ? t.done : t.markDone}</button>
            <span>${next ? `<a class="btn" href="#/${next.id}">${t.next}</a>` : ''}</span>
        </div>`;
}

function decorate(page) {
    page.querySelectorAll('pre code').forEach((code) => {
        const language = [...code.classList].find((c) => c.startsWith('language-'))?.slice(9);
        if (language && !hljs.getLanguage(language)) code.className = 'language-plaintext';
        hljs.highlightElement(code);

        const button = document.createElement('button');
        button.className = 'copy';
        button.textContent = TEXT[store.lang].copy;
        button.addEventListener('click', async () => {
            await navigator.clipboard.writeText(code.textContent);
            button.textContent = TEXT[store.lang].copied;
            setTimeout(() => (button.textContent = TEXT[store.lang].copy), 1200);
        });
        code.parentElement.appendChild(button);
    });

    page.querySelectorAll('a[href^="http"]').forEach((a) => {
        a.target = '_blank';
        a.rel = 'noopener';
    });
}

let lastId = null;

function render() {
    const id = currentId();
    const page = document.getElementById('page');

    renderNav();
    page.innerHTML = id ? renderLesson(id) : renderHome();
    decorate(page);

    document.getElementById('toggle-done')?.addEventListener('click', () => setDone(id, !isDone(id)));
    if (id !== lastId) window.scrollTo(0, 0);
    lastId = id;
    document.body.classList.remove('open');
}

document.getElementById('nav').addEventListener('click', (event) => {
    if (event.target.matches('input[type=checkbox]')) {
        event.stopPropagation();
        setDone(event.target.dataset.id, event.target.checked);
    }
});
document.querySelectorAll('.langs button').forEach((button) =>
    button.addEventListener('click', () => {
        store.lang = button.dataset.lang;
        render();
    }),
);
document.getElementById('menu').addEventListener('click', () => document.body.classList.toggle('open'));
window.addEventListener('hashchange', render);

marked.setOptions({ gfm: true });
render();
</script>
</body>
</html>
"""


if __name__ == "__main__":
    main()
