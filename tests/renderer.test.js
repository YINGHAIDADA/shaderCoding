import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { WebGLRenderer, keyboardTextureData } from '../shaderCoding/renderer.js';

// Run the real pass scheduler without requiring a browser or a GPU.
function rendererForTests() {
    return Object.assign(Object.create(WebGLRenderer.prototype), {
        gl: {},
        isWebGL2: true,
        isPaused: true,
        targetFormats: new Map([['rgba8'], ['rgba16f'], ['rgba32f']]),
        renderBuffers: new Map(),
        passConfigs: new Map(),
        allocTarget: () => ({ texture: {} }),
        destroyTarget() {},
        updateFPS() {},
        uploadKeyboard() {}
    });
}

test('Himalayas consumes clouds, not the noise lookup; history cannot reorder passes', async () => {
    const renderer = rendererForTests();
    const path = new URL('../shaderCoding/demo/Himalayas.json', import.meta.url);
    const { buffers } = JSON.parse(await readFile(path, 'utf8'));
    for (const pass of buffers) {
        if (pass.isCommon) continue;
        renderer.setPassConfig(pass.id, pass.channels);
        if (pass.id === 'main') continue;
        // D stores the previous camera matrix, not just the cloud color.
        assert.equal(pass.format, pass.id === 'bufferd' ? 'rgba32f' : 'rgba16f');
        renderer.createRenderBuffer(pass.id, 512, 288, pass.format);
    }
    assert.equal(renderer.channelsFor('main')[1].id, 'bufferd');
    assert.equal(renderer.channelsFor('main')[2].id, 'bufferc');
    assert.deepEqual(renderer.channelsFor('bufferd').map(c => c.id), ['buffera', 'bufferd', 'bufferc', 'bufferb']);
    for (const id of ['bufferc', 'bufferd']) {
        const camera = renderer.channelsFor(id)[1];
        assert.equal(camera.id, 'bufferd');
        assert.equal(camera.previous, true);
    }
    for (const id of ['buffera', 'bufferb', 'bufferc']) {
        assert.deepEqual(renderer.dependenciesOf(id), []);
    }
    assert.equal(renderer.topologicalSort().at(-1), 'bufferd');
});

test('mounton caches terrain, shades at half size and resolves history at output size', async () => {
    const renderer = rendererForTests();
    renderer.program = {};
    renderer.uniforms = { iChannel0: true };
    renderer.canvas = { width: 1920, height: 1080 };
    const path = new URL('../shaderCoding/demo/mounton.json', import.meta.url);
    const { buffers } = JSON.parse(await readFile(path, 'utf8'));
    for (const pass of buffers) {
        if (pass.isCommon) continue;
        renderer.setPassConfig(pass.id, pass.channels, pass.resolution);
        if (pass.id === 'main') continue;
        renderer.createRenderBuffer(pass.id, ...renderer.resolveSize(pass.resolution), pass.format);
    }
    const plan = renderer.getPlan();
    assert.deepEqual(plan.order, ['bufferb', 'buffera', 'bufferc']);
    assert.deepEqual(renderer.dependenciesOf('main'), ['bufferc']);
    assert.deepEqual(plan.history, new Set(['bufferc']));
    assert.deepEqual(renderer.channelsFor('bufferb'), []);
    const size = id => renderer.resolveSize(renderer.passConfigs.get(id).resolution);
    assert.deepEqual(size('buffera'), [960, 540]);
    assert.deepEqual(size('bufferc'), [1920, 1080]);
    const terrainSize = size('bufferb');
    renderer.canvas = { width: 1280, height: 720 };
    assert.deepEqual(size('bufferb'), terrainSize);
    assert.deepEqual(size('buffera'), [640, 360]);
    assert.deepEqual(size('bufferc'), [1280, 720]);
});

test('current and previous channels retain distinct textures after the producer swaps', () => {
    const renderer = rendererForTests();
    renderer.createRenderBuffer('a', 2, 2);
    renderer.setPassConfig('a', [{type: 'buffer', id: 'a', previous: true}]);
    renderer.getPlan();
    const buffer = renderer.renderBuffers.get('a');
    const sampled = [];
    renderer.gl = {
        TEXTURE_2D: 1, TEXTURE_CUBE_MAP: 2, TEXTURE0: 0,
        activeTexture() {},
        bindTexture(target, texture) {
            if (target === this.TEXTURE_2D && texture) sampled.push(texture);
        }
    };
    renderer.applySampler = () => {};
    const current = { type: 'buffer', id: 'a' };
    renderer.renderBuffer = () => {
        [buffer.readIndex, buffer.writeIndex] = [buffer.writeIndex, buffer.readIndex];
        renderer.bindChannelTextures([current, { ...current, previous: true }], 'main');
    };
    renderer.render();
    renderer.render();
    const [a, b] = buffer.targets.map(target => target.texture);
    assert.equal(sampled.length, 4);
    [b, a, a, b].forEach((expected, i) => assert.equal(sampled[i], expected));
});

test('resizing retains the format and program; allocation failure leaves old targets usable', () => {
    const renderer = rendererForTests();
    renderer.createRenderBuffer('a', 4, 4);
    assert.equal(renderer.renderBuffers.get('a').format, 'rgba8');
    const program = {};
    renderer.renderBuffers.get('a').program = program;
    for (const format of ['rgba16f', 'rgba32f']) {
        assert.ok(renderer.createRenderBuffer('a', 4, 4, format));
        assert.ok(renderer.resizeRenderBuffer('a', 8, 8));
        const buffer = renderer.renderBuffers.get('a');
        assert.equal(buffer.format, format);
        assert.equal(buffer.program, program);
    }
    const original = renderer.renderBuffers.get('a');
    renderer.allocTarget = () => null;
    assert.equal(renderer.resizeRenderBuffer('a', 16, 16), false);
    assert.equal(renderer.renderBuffers.get('a'), original);
});

test('static inputs are reused, mouse invalidation is selective and unused buffers never draw', () => {
    const renderer = rendererForTests();
    renderer.program = {};
    renderer.uniforms = { iChannel0: true };
    renderer.canvas = { width: 32, height: 16 };
    renderer.drawMain = () => {};
    renderer.copyScreenHistory = () => assert.fail('main history is unused');
    const draws = [];
    renderer.renderBuffer = id => draws.push(id);
    for (const id of ['background', 'effect', 'unused']) {
        renderer.createRenderBuffer(id, 32, 16);
        renderer.renderBuffers.get(id).programInfo = { uniforms: {} };
    }
    renderer.renderBuffers.get('effect').programInfo.uniforms = { iChannel0: true, iMouse: true };
    renderer.setPassConfig('effect', [{ type: 'buffer', id: 'background' }]);
    renderer.setPassConfig('main', [{ type: 'buffer', id: 'effect' }]);
    renderer.render();
    const plan = renderer.plan;
    renderer.render();
    renderer.invalidate('mouse');
    renderer.render();
    assert.equal(renderer.plan, plan);
    assert.deepEqual(draws, ['background', 'effect', 'effect']);
    renderer.setPassConfig('main', [{ type: 'buffer', id: 'unused' }]);
    renderer.render();
    assert.notEqual(renderer.plan, plan);
    assert.equal(draws.at(-1), 'unused');
});

test('keyboard texture uses Shadertoy rows: down, just pressed, toggle', () => {
    const down = new Uint8Array(256);
    const toggle = new Uint8Array(256);
    const edge = new Uint8Array(256);
    down[16] = 255;
    edge[8] = 255;
    toggle[13] = 255;
    const data = keyboardTextureData(down, toggle, edge);
    assert.equal(data[16 * 4], 255);
    assert.equal(data[(256 + 8) * 4], 255);
    assert.equal(data[(512 + 13) * 4], 255);
    assert.equal(data[(256 + 16) * 4], 0);
    assert.equal(data[(512 + 16) * 4], 0);
    assert.equal(data[16 * 4 + 3], 255);
});

test('relative pass sizes track the output, explicit sizes do not', () => {
    const renderer = rendererForTests();
    renderer.canvas = { width: 801, height: 453 };
    assert.deepEqual(renderer.resolveSize({ scale: .5 }), [400, 226]);
    assert.deepEqual(renderer.resolveSize({ width: 272, height: 136 }), [272, 136]);
    assert.deepEqual(renderer.resolveSize(null), [801, 453]);
    assert.deepEqual(renderer.resolveSize({ scale: .75 }, { width: 1920, height: 1080 }), [1440, 810]);
});
