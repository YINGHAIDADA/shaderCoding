import assert from 'node:assert/strict';
import test from 'node:test';
import { catalogFromFiles, coverSrc, demoFilesFromListing } from '../shaderCoding/library.js';

const listing = `<h1>Directory listing for /shaderCoding/demo/</h1>
<ul>
<li><a href="Liquid%20Glass.json">Liquid Glass.json</a></li>
<li><a href="covers/">covers/</a></li>
<li><a href="manifest.json">manifest.json</a></li>
<li><a href="mouse-paint.json">mouse-paint.json</a></li>
<li><a href="water.json">water.json</a></li>
</ul>`;

test('directory listings contribute shader files and skip folders', () => {
    assert.deepEqual(demoFilesFromListing(listing), [
        'Liquid Glass.json',
        'mouse-paint.json',
        'water.json'
    ]);
    assert.equal(demoFilesFromListing('<html><body>应用页面</body></html>'), null);
    assert.deepEqual(demoFilesFromListing('<h1>Directory listing for /empty/</h1><ul></ul>'), []);
});

test('generated covers keep their data URL', () => {
    const data = 'data:image/jpeg;base64,aaaa';
    assert.equal(coverSrc(data), data);
    assert.equal(coverSrc(''), '');
});

test('the catalog is the demo folder, with no stored cover', () => {
    const items = catalogFromFiles(['water.json', 'Liquid Glass.json', 'mouse-paint.json']);
    assert.deepEqual(items.map((item) => item.file), ['Liquid Glass.json', 'mouse-paint.json', 'water.json']);
    assert.equal(items[0].title, 'Liquid Glass');
    assert.equal(items[0].cover, '');
    assert.deepEqual(items[0].tags, []);
});
