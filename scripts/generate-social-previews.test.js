import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { request as httpRequest } from 'node:http';
import { generateSocialPreviews, getPagePreview } from './generate-social-previews.js';
import { createPreviewServer } from './serve-social-previews.js';

async function fixture(t) {
    const root = await mkdtemp(path.join(os.tmpdir(), 'bkr-previews-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const distDir = path.join(root, 'dist');
    await mkdir(distDir);
    await writeFile(path.join(distDir, 'index.html'), '<head><!-- social-preview --></head><script src="/app.js"></script>');
    const defaultImagePath = path.join(root, 'image.jpg');
    await writeFile(defaultImagePath, 'image');
    return { distDir, defaultImagePath, cmsEndpoint: 'https://cms.example.com' };
}

test('generates distinct crawler-visible previews and chooses page images', async t => {
    const options = await fixture(t);
    const responses = {
        Page: [
            { slug: 'santa', Title: 'Santa & Steam', carousel_items: [{ image: 'carousel-image' }] },
            { slug: 'tea', Title: 'Afternoon Tea', carousel_items: [] },
            { slug: 'terms', Title: 'Terms', carousel_items: [] },
        ],
        Events: [{ Page: 'page/tea', Image: 'event-image' }, { Page: '/page/santa', Image: 'other-image' }],
        Specials: [],
    };
    const fetchImpl = async url => {
        assert.deepEqual(JSON.parse(url.searchParams.get('filter')), { status: { _eq: 'published' } });
        assert.equal(url.searchParams.get('limit'), '-1');
        assert.equal(url.searchParams.get('deep[carousel_items][_sort]'), url.pathname.endsWith('/Page') ? 'sort,id' : null);
        return { ok: true, json: async () => ({ data: responses[url.pathname.split('/').pop()] }) };
    };

    await generateSocialPreviews({ ...options, fetchImpl });
    const santa = await readFile(path.join(options.distDir, 'page/santa.html'), 'utf8');
    const tea = await readFile(path.join(options.distDir, 'page/tea.html'), 'utf8');
    const terms = await readFile(path.join(options.distDir, 'page/terms.html'), 'utf8');
    const homepage = await readFile(path.join(options.distDir, 'index.html'), 'utf8');
    const timetable = await readFile(path.join(options.distDir, 'timetable.html'), 'utf8');
    assert.match(santa, /og:title" content="Santa &amp; Steam \| Bo&#39;ness &amp; Kinneil Railway"/);
    assert.match(santa, /og:url" content="https:\/\/www\.bkrailway\.co\.uk\/page\/santa"/);
    assert.match(santa, /og:image" content="https:\/\/cms\.example\.com\/assets\/carousel-image"/);
    assert.match(tea, /og:image" content="https:\/\/cms\.example\.com\/assets\/event-image"/);
    assert.match(terms, /og:image" content="https:\/\/www\.bkrailway\.co\.uk\/social-preview\.jpg"/);
    assert.match(homepage, /og:url" content="https:\/\/www\.bkrailway\.co\.uk\/"/);
    assert.match(timetable, /og:title" content="Timetable \|/);
    assert.match(santa, /<script src="\/app\.js"><\/script>/);
    assert.equal(await readFile(path.join(options.distDir, 'social-preview.jpg'), 'utf8'), 'image');
});

test('uses optional page social fields and falls back independently when blank or absent', async t => {
    const options = await fixture(t);
    const pages = [
        {
            slug: 'custom', Title: 'Page title', carousel_items: [{ image: 'carousel' }],
            og_title: '  A & B  ', og_description: '  Special "description"  ', og_image: 'custom-image',
        },
        {
            slug: 'fallback', Title: 'Fallback', carousel_items: [{ image: 'carousel' }],
            og_title: '  ', og_description: null, og_image: '',
        },
    ];
    const fetchImpl = async url => {
        if (url.pathname.endsWith('/Page')) {
            assert.equal(url.searchParams.get('fields'), '*,carousel_items.image');
        }
        return { ok: true, json: async () => ({ data: url.pathname.endsWith('/Page') ? pages : [] }) };
    };

    await generateSocialPreviews({ ...options, fetchImpl });
    const custom = await readFile(path.join(options.distDir, 'page/custom.html'), 'utf8');
    const fallback = await readFile(path.join(options.distDir, 'page/fallback.html'), 'utf8');
    assert.match(custom, /og:title" content="A &amp; B"/);
    assert.match(custom, /twitter:title" content="A &amp; B"/);
    assert.match(custom, /og:description" content="Special &quot;description&quot;"/);
    assert.match(custom, /twitter:description" content="Special &quot;description&quot;"/);
    assert.match(custom, /og:image" content="https:\/\/cms\.example\.com\/assets\/custom-image"/);
    assert.match(custom, /twitter:image" content="https:\/\/cms\.example\.com\/assets\/custom-image"/);
    assert.match(fallback, /og:title" content="Fallback \| Bo&#39;ness &amp; Kinneil Railway"/);
    assert.match(fallback, /og:description" content="Find out more about Fallback at the Bo&#39;ness &amp; Kinneil Railway\."/);
    assert.match(fallback, /og:image" content="https:\/\/cms\.example\.com\/assets\/carousel"/);
});

test('rejects invalid page social field values', async t => {
    const options = await fixture(t);
    const fetchImpl = async url => ({
        ok: true,
        json: async () => ({
            data: url.pathname.endsWith('/Page')
                ? [{ slug: 'invalid', Title: 'Invalid', carousel_items: [], og_image: {} }]
                : [],
        }),
    });
    await assert.rejects(generateSocialPreviews({ ...options, fetchImpl }), /Invalid og_image for published page: invalid/);
});

test('fails the build when the CMS cannot provide published pages', async t => {
    const options = await fixture(t);
    await assert.rejects(
        generateSocialPreviews({ ...options, fetchImpl: async () => ({ ok: false, status: 503 }) }),
        /CMS .* request failed: 503/,
    );
});

test('rejects unsafe page slugs rather than writing outside the preview directory', async t => {
    const options = await fixture(t);
    const fetchImpl = async url => ({
        ok: true,
        json: async () => ({
            data: url.pathname.endsWith('/Page')
                ? [{ slug: '../outside', Title: 'Invalid', carousel_items: [] }]
                : [],
        }),
    });
    await assert.rejects(generateSocialPreviews({ ...options, fetchImpl }), /Invalid published CMS page/);
});

test('static builds preserve the runtime template without contacting the CMS', async t => {
    const options = await fixture(t);
    await generateSocialPreviews({
        ...options,
        cmsEndpoint: undefined,
        staticOnly: true,
        fetchImpl: () => assert.fail('Static builds must not contact the CMS'),
    });
    const template = await readFile(path.join(options.distDir, 'preview-template.html'), 'utf8');
    assert.match(template, /<!-- social-preview -->/);
    assert.match(template, /<script src="\/app\.js"><\/script>/);
    assert.match(await readFile(path.join(options.distDir, 'index.html'), 'utf8'), /og:image/);
});

test('on-request previews filter published pages and use sorted carousel then linked images', async () => {
    const page = { slug: 'gala', Title: 'Gala', carousel_items: [{ image: 'first' }, { image: 'second' }] };
    const requests = [];
    const fetchImpl = async url => {
        requests.push(url.pathname);
        if (url.pathname.endsWith('/Page')) {
            assert.deepEqual(JSON.parse(url.searchParams.get('filter')), {
                status: { _eq: 'published' }, slug: { _eq: 'gala' },
            });
            assert.equal(url.searchParams.get('deep[carousel_items][_sort]'), 'sort,id');
        } else {
            assert.deepEqual(JSON.parse(url.searchParams.get('filter')), {
                status: { _eq: 'published' },
                Page: { _in: ['page/gala', 'page/gala/', '/page/gala', '/page/gala/'] },
            });
        }
        return {
            ok: true,
            json: async () => ({
                data: url.pathname.endsWith('/Page') ? [page]
                    : url.pathname.endsWith('/Events') ? [{ Page: '/page/gala/', Image: 'event' }]
                        : [{ Page: 'page/gala', Image: 'special' }],
            }),
        };
    };
    assert.equal((await getPagePreview('https://cms.example.com', 'gala', fetchImpl)).image, 'https://cms.example.com/assets/first');
    assert.deepEqual(requests, ['/items/Page']);
    page.carousel_items = [];
    assert.equal((await getPagePreview('https://cms.example.com', 'gala', fetchImpl)).image, 'https://cms.example.com/assets/event');
});

async function runningServer(t, fetchImpl) {
    const options = await fixture(t);
    await generateSocialPreviews({ ...options, staticOnly: true });
    const server = await createPreviewServer({ ...options, fetchImpl });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => {
        server.close(resolve);
        server.closeAllConnections();
    }));
    return `http://127.0.0.1:${server.address().port}`;
}

test('HTTP previews reflect CMS changes immediately and retain the app', async t => {
    const page = {
        slug: 'gala', Title: 'Gala', carousel_items: [],
        og_title: 'A & B', og_description: 'Special "description"', og_image: 'before',
    };
    const base = await runningServer(t, async () => ({ ok: true, json: async () => ({ data: [page] }) }));
    const first = await fetch(`${base}/page/gala`);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('cache-control'), 'no-store');
    const html = await first.text();
    assert.match(html, /og:title" content="A &amp; B"/);
    assert.match(html, /og:description" content="Special &quot;description&quot;"/);
    assert.match(html, /og:image" content="https:\/\/cms\.example\.com\/assets\/before"/);
    assert.match(html, /<script src="\/app\.js"><\/script>/);

    page.og_image = 'after';
    for (const route of ['/page/gala', '/page/gala/', '/page/gala.html']) {
        const updated = await fetch(`${base}${route}`);
        assert.equal(updated.status, 200);
        const body = await updated.text();
        assert.match(body, /og:image" content="https:\/\/cms\.example\.com\/assets\/after"/);
        assert.match(body, /twitter:image" content="https:\/\/cms\.example\.com\/assets\/after"/);
        assert.match(body, /og:url" content="https:\/\/www\.bkrailway\.co\.uk\/page\/gala"/);
    }
    const head = await fetch(`${base}/page/gala`, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
    assert.equal((await fetch(`${base}/page/gala`, { method: 'POST' })).status, 405);
});

test('HTTP previews return explicit errors for missing pages and CMS failures', async t => {
    let failure = false;
    const log = t.mock.method(console, 'error', () => {});
    const base = await runningServer(t, async () => failure
        ? { ok: false, status: 503 }
        : { ok: true, json: async () => ({ data: [] }) });
    const missing = await fetch(`${base}/page/unpublished`);
    assert.equal(missing.status, 404);
    const missingHtml = await missing.text();
    assert.match(missingHtml, /<script src="\/app\.js"><\/script>/);
    assert.doesNotMatch(missingHtml, /og:image/);
    assert.equal((await fetch(`${base}/unknown`)).status, 404);
    const invalidStatus = await new Promise((resolve, reject) => {
        const request = httpRequest(base, { path: '//[' }, response => {
            response.resume();
            response.on('end', () => resolve(response.statusCode));
        });
        request.on('error', reject);
        request.end();
    });
    assert.equal(invalidStatus, 400);
    failure = true;
    const response = await fetch(`${base}/page/gala`);
    assert.equal(response.status, 502);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(await response.text(), 'Page is temporarily unavailable.');
    assert.equal(log.mock.callCount(), 2);
    assert.match(log.mock.calls[1].arguments[1].message, /CMS Page request failed: 503/);
});

test('birkhill alias uses the canonical CMS page and default image when no image is available', async t => {
    const base = await runningServer(t, async url => ({
        ok: true,
        json: async () => ({
            data: url.pathname.endsWith('/Page')
                ? [{ slug: 'birkhill', Title: 'Birkhill', carousel_items: [] }] : [],
        }),
    }));
    const response = await fetch(`${base}/birkhill`);
    const body = await response.text();
    assert.equal(response.status, 200);
    assert.match(body, /og:url" content="https:\/\/www\.bkrailway\.co\.uk\/page\/birkhill"/);
    assert.match(body, /og:image" content="https:\/\/www\.bkrailway\.co\.uk\/social-preview\.jpg"/);
});
