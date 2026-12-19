import { WebGLRenderer } from './renderer.js?v=20261219f';

const FAVORITES = 'shader-library-favorites';
const COVER_CACHE = 'shader-library-covers';
const demoUrl = new URL('./demo/', import.meta.url);

export function coverSrc(cover, base = demoUrl) {
    if (!cover) return '';
    if (/^(data:|blob:|https?:)/i.test(cover)) return cover;
    return new URL(cover, base).href;
}

async function readJson(path, signal) {
    const response = await fetch(new URL(path, demoUrl), { signal });
    if (!response.ok) throw new Error(`读取 ${path} 失败 (${response.status})`);
    return response.json();
}

// A static server usually prints the folder. Hosts that disable listing
// fall back to manifest.json, so curated cards keep working.
export function demoFilesFromListing(html) {
    if (!/href\s*=/i.test(html)) {
        return /directory listing|index of /i.test(html) ? [] : null;
    }
    const files = [];
    const seen = new Set();
    const pattern = /href\s*=\s*["']([^"'#]+)["']/gi;
    let match;
    while ((match = pattern.exec(html))) {
        let href = match[1].split('?')[0].split('#')[0].replace(/^\.\//, '');
        if (/^(https?:|\/\/)/i.test(href) || href.startsWith('/') || href.includes('..') || href.endsWith('/')) continue;
        let name;
        try {
            name = decodeURIComponent(href);
        } catch {
            continue;
        }
        if (name.includes('/') || !/\.json$/i.test(name) || name.toLowerCase() === 'manifest.json') continue;
        if (seen.has(name)) continue;
        seen.add(name);
        files.push(name);
    }
    if (!files.length && !/directory listing|index of /i.test(html)) return null;
    return files;
}

export function mergeCatalog(listed, curated) {
    const items = (Array.isArray(curated) ? curated : []).filter((item) => item?.file);
    if (!listed) return items.map((item) => normalizeCatalogItem(item, false));
    const present = new Set(listed);
    const known = new Set();
    const merged = [];
    for (const item of items) {
        if (!present.has(item.file) || known.has(item.file)) continue;
        known.add(item.file);
        merged.push(normalizeCatalogItem(item, false));
    }
    const extras = listed.filter((file) => !known.has(file)).sort((a, b) => a.localeCompare(b, 'zh'));
    for (const file of extras) merged.push(normalizeCatalogItem({ file }, true));
    return merged;
}

function normalizeCatalogItem(item, generated) {
    const tags = Array.isArray(item.tags) ? item.tags : [];
    return {
        file: item.file,
        title: item.title || item.file.replace(/\.json$/i, ''),
        cover: item.cover || '',
        tags: tags.length ? tags : (generated ? ['新增'] : []),
        hint: item.hint || (generated ? '封面会自动截取。标题、标签和介绍仍可写在 demo/manifest.json。' : ''),
        source: item.source || (generated ? 'demo 目录' : '项目示例'),
        license: item.license || '未注明',
        url: item.url || '',
        heavy: !!item.heavy
    };
}

async function loadCatalog(signal) {
    const listed = await fetch(demoUrl, { signal }).then(async (response) => {
        if (!response.ok) return null;
        return demoFilesFromListing(await response.text());
    }).catch((error) => {
        if (error.name === 'AbortError') throw error;
        return null;
    });
    let curated = [];
    try {
        const data = await readJson('manifest.json', signal);
        curated = Array.isArray(data.items) ? data.items : [];
    } catch (error) {
        if (error.name === 'AbortError') throw error;
        if (!listed) throw error;
    }
    return mergeCatalog(listed, curated);
}

function readCoverCache() {
    try {
        const saved = JSON.parse(sessionStorage.getItem(COVER_CACHE) || '{}');
        return saved && typeof saved === 'object' ? saved : {};
    } catch {
        return {};
    }
}

// Renders one still frame for demos that have no authored cover.
class CoverStudio {
    constructor(app) {
        this.app = app;
        this.canvas = document.createElement('canvas');
        this.canvas.width = 512;
        this.canvas.height = 288;
        this.cache = readCoverCache();
        this.failed = new Set();
        this.queued = new Set();
        this.queue = [];
    }

    hydrate(items) {
        for (const item of items) {
            if (!item.cover && this.cache[item.file]) item.cover = this.cache[item.file];
        }
    }

    schedule(items) {
        for (const item of items) {
            if (item.cover || this.failed.has(item.file) || this.queued.has(item.file)) continue;
            this.queued.add(item.file);
            this.queue.push(item);
        }
        this.pump();
    }

    async pump() {
        if (this.pumping) return;
        this.pumping = true;
        try {
            while (this.queue.length && !this.stopped) {
                const item = this.queue.shift();
                try {
                    const url = await this.capture(item);
                    if (this.stopped) break;
                    if (!url) {
                        this.failed.add(item.file);
                        continue;
                    }
                    this.cache[item.file] = url;
                    item.cover = url;
                    try {
                        sessionStorage.setItem(COVER_CACHE, JSON.stringify(this.cache));
                    } catch {
                        // The picture is still shown for this page when storage is full.
                    }
                    this.paint(item);
                } catch {
                    this.failed.add(item.file);
                }
                await new Promise((resolve) => setTimeout(resolve, 0));
            }
        } finally {
            this.pumping = false;
        }
        if (!this.stopped && this.queue.length) this.pump();
    }

    async capture(item) {
        const project = await readJson(item.file);
        if (this.stopped) return '';
        this.renderer ??= new WebGLRenderer(this.canvas, { keyboard: false });
        const renderer = this.renderer;
        if (!renderer.gl || renderer.gl.isContextLost()) return '';
        renderer.clearPasses();
        this.app.prepareExample(project, renderer);
        renderer.resetTime();
        renderer.render();
        renderer.currentTime = 0.8;
        renderer.render();
        return snapshot(renderer.gl, this.canvas);
    }

    paint(item) {
        const images = document.querySelectorAll('#libraryGrid img');
        for (const image of images) {
            if (image.dataset.file !== item.file) continue;
            image.hidden = false;
            image.src = item.cover;
            const screen = image.closest('.example-screen');
            if (!screen || screen.classList.contains('live')) continue;
            const badge = item.heavy ? '点击试玩 · 高负载' : '▶ 试玩';
            screen.dataset.badge = badge;
            screen.querySelector('span').textContent = badge;
        }
    }

    stop() {
        this.stopped = true;
        this.queue = [];
        this.queued.clear();
        this.renderer?.stop();
        this.renderer?.clearPasses();
    }
}

function snapshot(gl, canvas) {
    const width = canvas.width;
    const height = canvas.height;
    if (!width || !height) return '';
    const pixels = new Uint8Array(width * height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const copy = document.createElement('canvas');
    copy.width = width;
    copy.height = height;
    const context = copy.getContext('2d');
    const image = context.createImageData(width, height);
    for (let y = 0; y < height; y++) {
        const row = (height - 1 - y) * width * 4;
        image.data.set(pixels.subarray(row, row + width * 4), y * width * 4);
    }
    context.putImageData(image, 0, 0);
    return copy.toDataURL('image/jpeg', 0.72);
}

// A single fixed-size canvas moves between cards. Its clock and programs are
// independent of the editor, including when a demo is only being validated.
class Preview {
    constructor(app, message) {
        this.app = app;
        this.message = message;
        this.canvas = document.createElement('canvas');
        this.canvas.width = 512;
        this.canvas.height = 288;
    }

    stop() {
        clearTimeout(this.timer);
        this.request?.abort();
        this.renderer?.stop();
        this.canvas.remove();
        this.renderer?.clearPasses();
        if (this.screen) {
            this.screen.classList.remove('live');
            this.screen.querySelector('span').textContent = this.screen.dataset.badge;
            this.screen = null;
        }
    }

    async prepare(item) {
        this.request = new AbortController();
        const { signal } = this.request;
        const project = await readJson(item.file, signal);
        if (signal.aborted) return null;
        this.renderer ??= new WebGLRenderer(this.canvas, { keyboard: false });
        const renderer = this.renderer;
        if (!renderer.gl || renderer.gl.isContextLost()) throw new Error('WebGL 预览不可用');
        renderer.mouseDown = false;
        renderer.mousePos = { x: 0, y: 0, z: 0, w: 0 };
        this.app.prepareExample(project, renderer);
        renderer.resetTime();
        return project;
    }

    play(item, screen, detail) {
        if (this.screen === screen) return;
        this.stop();
        this.screen = screen;
        const badge = screen.querySelector('span');
        this.timer = setTimeout(async () => {
            badge.textContent = '载入中…';
            try {
                if (!await this.prepare(item)) return;
                screen.append(this.canvas);
                screen.classList.add('live');
                badge.textContent = '● LIVE';
                this.renderer.maxFPS = item.heavy ? 12 : detail ? 30 : 20;
                this.renderer.setErrorCallback(() => {
                    this.stop();
                    badge.textContent = '仅封面';
                });
                this.renderer.start();
            } catch (error) {
                if (error.name === 'AbortError' || this.screen !== screen) return;
                this.stop();
                badge.textContent = '仅封面';
                if (detail) this.message.textContent = error.message;
            }
        }, detail ? 0 : 160);
    }
}

export class ShaderLibrary {
    constructor(app) {
        this.app = app;
        this.dialog = document.getElementById('library');
        this.grid = document.getElementById('libraryGrid');
        this.tools = document.getElementById('libraryTools');
        this.detailBar = document.getElementById('libraryDetail');
        this.message = document.getElementById('libraryMessage');
        this.preview = new Preview(app, this.message);
        this.covers = new CoverStudio(app);
        this.search = this.tools.querySelector('input');
        this.tags = this.tools.querySelector('select');
        this.onlyStars = document.getElementById('favoritesOnly');
        this.random = document.getElementById('randomExample');
        this.back = document.getElementById('libraryBack');
        this.items = [];
        this.filtered = [];
        try {
            this.favorites = new Set(JSON.parse(localStorage.getItem(FAVORITES) || '[]'));
        } catch {
            this.favorites = new Set();
        }

        const open = document.getElementById('libraryBtn');
        open.disabled = false;
        open.onclick = () => this.open();
        document.getElementById('libraryClose').onclick = () => this.close();
        this.dialog.oncancel = (event) => {
            event.preventDefault();
            if (this.detail && !this.loading) this.showList();
            else this.close();
        };
        this.search.oninput = this.tags.onchange = () => this.showList();
        this.onlyStars.onclick = () => {
            this.onlyStars.ariaPressed = String(this.onlyStars.ariaPressed !== 'true');
            this.showList();
        };
        this.random.onclick = () => this.showDetail(this.filtered[Math.floor(Math.random() * this.filtered.length)]);
        this.back.onclick = () => this.showList();
        this.observer = new IntersectionObserver((entries) => {
            for (const entry of entries) {
                if (!entry.isIntersecting && entry.target === this.preview.screen) this.preview.stop();
            }
        }, { root: this.grid });
    }

    async open() {
        this.dialog.showModal();
        this.app.renderer.suspend('library', true);
        this.message.textContent = this.items.length ? '' : '正在读取示例…';
        this.random.disabled = true;
        this.manifestRequest?.abort();
        this.manifestRequest = new AbortController();
        try {
            const items = await loadCatalog(this.manifestRequest.signal);
            if (this.manifestRequest.signal.aborted) return;
            this.covers.stopped = false;
            this.covers.hydrate(items);
            this.items = items;
            this.fillTags();
        } catch (error) {
            if (error.name === 'AbortError') return;
            if (!this.items.length) {
                this.message.textContent = '无法读取示例库，请关闭后重试。';
                return;
            }
            this.message.textContent = '目录刷新失败，仍显示上次的列表。';
        }
        this.showList();
        this.covers.schedule(this.items);
    }

    close() {
        this.manifestRequest?.abort();
        this.preview.stop();
        this.covers.stop();
        this.observer.disconnect();
        this.dialog.close();
        this.app.renderer.suspend('library', false);
        this.detail = null;
        this.setLoading(false);
    }

    fillTags() {
        const current = this.tags.value;
        while (this.tags.options.length > 1) this.tags.remove(1);
        const tags = new Set(this.items.flatMap((item) => item.tags));
        for (const tag of tags) this.tags.add(new Option(tag, tag));
        if ([...this.tags.options].some((option) => option.value === current)) this.tags.value = current;
    }

    showList() {
        if (this.loading) return;
        this.preview.stop();
        this.observer.disconnect();
        const previous = this.detail;
        this.detail = null;
        this.tools.hidden = false;
        this.detailBar.hidden = true;
        this.grid.classList.remove('detail');
        const keyword = this.search.value.trim().toLowerCase();
        this.filtered = this.items.filter((item) =>
            (!this.tags.value || item.tags.includes(this.tags.value))
            && (this.onlyStars.ariaPressed !== 'true' || this.favorites.has(item.file))
            && [item.title, item.file, ...item.tags].join(' ').toLowerCase().includes(keyword)
        );
        this.message.textContent = this.filtered.length ? '' : '没有匹配的示例，试试其他筛选条件。';
        document.getElementById('libraryCount').textContent = `${this.filtered.length} / ${this.items.length}`;
        this.random.disabled = !this.filtered.length;
        this.grid.replaceChildren(...this.filtered.map((item) => this.card(item)));
        this.grid.scrollTop = previous ? this.scrollTop : 0;
        if (previous) {
            const index = this.filtered.indexOf(previous);
            const target = this.grid.children[index]?.querySelector('.example-screen') || this.search;
            target.focus({ preventScroll: true });
        }
    }

    showDetail(item) {
        if (this.loading) return;
        this.scrollTop = this.grid.scrollTop;
        this.preview.stop();
        this.observer.disconnect();
        this.detail = item;
        this.tools.hidden = true;
        this.detailBar.hidden = false;
        this.message.textContent = '';
        const credit = document.getElementById('libraryCredit');
        const source = document.createElement(item.url ? 'a' : 'span');
        source.textContent = item.source;
        if (item.url) {
            source.href = item.url;
            source.target = '_blank';
            source.rel = 'noopener noreferrer';
        }
        credit.replaceChildren(source, ` · ${item.license} · ${item.file}`);
        this.grid.classList.add('detail');
        const card = this.card(item);
        this.grid.replaceChildren(card);
        this.grid.scrollTop = 0;
        this.back.focus();
        this.preview.play(item, card.querySelector('.example-screen'), true);
    }

    card(item) {
        const card = document.getElementById('exampleCard').content.firstElementChild.cloneNode(true);
        const screen = card.querySelector('.example-screen');
        screen.setAttribute('aria-label', `试玩${item.title}`);
        const image = screen.querySelector('img');
        image.dataset.file = item.file;
        if (item.cover) {
            image.hidden = false;
            image.src = coverSrc(item.cover);
        } else {
            image.hidden = true;
            image.removeAttribute('src');
        }
        screen.dataset.badge = item.cover ? (item.heavy ? '点击试玩 · 高负载' : '▶ 试玩') : '生成封面…';
        screen.querySelector('span').textContent = screen.dataset.badge;
        card.querySelector('h3').textContent = item.title;
        const tags = card.querySelector('.example-tags');
        tags.textContent = (this.detail ? item.tags : item.tags.slice(-3)).join(' · ');
        tags.title = item.tags.join(' · ');
        card.querySelector('.example-hint').textContent = item.hint;
        this.observer.observe(screen);
        const play = () => {
            if (!this.loading) this.preview.play(item, screen, !!this.detail);
        };
        if (this.detail) {
            screen.onclick = play;
        } else {
            if (!item.heavy && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
                screen.onpointerenter = (event) => { if (event.pointerType === 'mouse') play(); };
                screen.onfocus = play;
                screen.onpointerleave = screen.onblur = () => {
                    if (this.preview.screen === screen) this.preview.stop();
                };
            }
            screen.onclick = () => this.showDetail(item);
        }

        const star = card.querySelector('.example-star');
        const updateStar = () => {
            const saved = this.favorites.has(item.file);
            star.ariaPressed = String(saved);
            star.textContent = saved ? '★' : '☆';
            star.setAttribute('aria-label', `收藏${item.title}`);
        };
        updateStar();
        star.onclick = () => {
            if (this.loading) return;
            if (this.favorites.has(item.file)) this.favorites.delete(item.file);
            else this.favorites.add(item.file);
            updateStar();
            if (!this.detail && this.onlyStars.ariaPressed === 'true') this.showList();
            try {
                localStorage.setItem(FAVORITES, JSON.stringify([...this.favorites]));
            } catch {
                this.message.textContent = '无法写入本地存储，收藏仅在当前页面有效。';
            }
        };
        card.querySelector('.example-load').onclick = () => this.load(item);
        return card;
    }

    setLoading(loading) {
        this.loading = loading;
        this.tools.inert = this.grid.inert = this.detailBar.inert = loading;
    }

    async load(item) {
        if (this.loading) return;
        this.preview.stop();
        this.setLoading(true);
        this.message.textContent = `正在检查${item.title}…`;
        try {
            const project = await this.preview.prepare(item);
            if (!project) return;
            if (this.app.loadExample(project, item.title)) {
                this.close();
            } else {
                this.preview.stop();
                this.message.textContent = '';
                this.setLoading(false);
            }
        } catch (error) {
            if (error.name === 'AbortError') return;
            this.preview.stop();
            this.message.textContent = `无法载入：${error.message}`;
            this.setLoading(false);
        }
    }

    dispose() {
        this.close();
        this.covers.stop();
        this.covers.renderer?.dispose();
        this.preview.renderer?.dispose();
    }
}
