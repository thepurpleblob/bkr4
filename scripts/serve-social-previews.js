import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { getPagePreview, renderPreview } from './generate-social-previews.js';

export async function createPreviewServer({ distDir, cmsEndpoint, fetchImpl = fetch }) {
    if (!cmsEndpoint) throw new Error('CMS_ENDPOINT is required');
    const endpoint = new URL(cmsEndpoint);
    if (!['http:', 'https:'].includes(endpoint.protocol)) throw new Error('Invalid CMS_ENDPOINT protocol');
    const template = await readFile(path.join(distDir, 'preview-template.html'), 'utf8');
    if (!template.includes('<!-- social-preview -->')) throw new Error('Social preview marker is missing');

    return createServer(async (request, response) => {
        response.setHeader('Cache-Control', 'no-store');
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            response.writeHead(405, { Allow: 'GET, HEAD' });
            response.end();
            return;
        }
        let pathname;
        try {
            pathname = new URL(request.url, 'http://localhost').pathname;
        } catch (error) {
            console.error('Invalid social preview request URL:', error);
            response.writeHead(400);
            response.end();
            return;
        }
        if (pathname === '/health') {
            response.writeHead(200, { 'Content-Type': 'application/json' });
            response.end(request.method === 'HEAD' ? undefined : '{"status":"ok"}');
            return;
        }
        const match = pathname.match(/^\/page\/([A-Za-z0-9_-]+)(?:\.html)?\/?$/);
        const slug = match?.[1] || (/^\/birkhill\/?$/.test(pathname) ? 'birkhill' : null);
        if (!slug) {
            response.writeHead(404);
            response.end();
            return;
        }
        try {
            const preview = await getPagePreview(cmsEndpoint, slug, fetchImpl);
            if (!preview) {
                response.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
                response.end(request.method === 'HEAD' ? undefined : template.replace('<!-- social-preview -->', ''));
                return;
            }
            const html = renderPreview(template, preview);
            response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            response.end(request.method === 'HEAD' ? undefined : html);
        } catch (error) {
            console.error(`Social preview failed for ${slug}:`, error);
            response.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
            response.end(request.method === 'HEAD' ? undefined : 'Page is temporarily unavailable.');
        }
    });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const server = await createPreviewServer({
        distDir: process.env.DIST_DIR || path.resolve('dist'),
        cmsEndpoint: process.env.CMS_ENDPOINT,
    });
    server.listen(3000, '0.0.0.0');
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close());
}
