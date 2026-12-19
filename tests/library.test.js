import assert from 'node:assert/strict';
import test from 'node:test';
import { coverSrc, demoFilesFromListing, mergeCatalog } from '../shaderCoding/library.js';

const listing = `<h1>Directory listing for /shaderCoding/demo/</h1>
<ul>
<li><a href="Liquid%20Glass.json">Liquid Glass.json</a></li>
<li><a href="covers/">covers/</a></li>
<li><a href="manifest.json">manifest.json</a></li>
<li><a href="mouse-paint.json">mouse-paint.json</a></li>
<li><a href="water.json">water.json</a></li>
</ul>`;

test('directory listings contribute shader files and skip the manifest and folders', () => {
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
    assert.match(coverSrc('covers/forest.webp'), /\/covers\/forest\.webp$/);
});

test('new demo files appear after the curated manifest entries', () => {
    const curated = [{
        file: 'water.json',
        title: '海上日光',
        cover: 'covers/seascape.webp',
        tags: ['自然'],
        hint: '看海',
        source: '项目示例',
        license: 'CC'
    }, {
        file: 'missing.json',
        title: '已删除'
    }];
    const items = mergeCatalog(['water.json', 'mouse-paint.json'], curated);
    assert.deepEqual(items.map((item) => item.file), ['water.json', 'mouse-paint.json']);
    assert.equal(items[0].title, '海上日光');
    assert.equal(items[0].cover, 'covers/seascape.webp');
    assert.equal(items[1].title, 'mouse-paint');
    assert.equal(items[1].cover, '');
    assert.deepEqual(items[1].tags, ['新增']);
    assert.deepEqual(mergeCatalog(null, curated).map((item) => item.file), ['water.json', 'missing.json']);
});
