import assert from 'node:assert/strict';
import test from 'node:test';
import { AdaptiveScale, FrameProfiler } from '../shaderCoding/performance.js';
import { buildRenderPlan } from '../shaderCoding/render-plan.js';

const sample = (id, previous = false) => ({ type: 'buffer', id, previous });
const pass = uniforms => ({ programInfo: { uniforms } });
const config = (...channels) => ({ channels });

test('only linked samplers activate passes, and inputs propagate through the graph', () => {
    const buffers = new Map([
        ['effect', pass({ iChannel0: true, iMouse: true })],
        ['base', pass({ iResolution: true })],
        ['unused', pass({ iTime: true })]
    ]);
    const configs = new Map([
        ['main', config(sample('effect'), sample('unused'))],
        ['effect', config(sample('base'))],
        ['base', config(sample('base'))]
    ]);
    const plan = buildRenderPlan(buffers, configs, { iChannel0: true });
    assert.deepEqual(plan.order, ['base', 'effect']);
    assert.equal(plan.animated, false);
    assert.equal(plan.mouse, true);
    assert.equal(plan.passes.get('base').mouse, false);
    assert.equal(plan.history.size, 0);
    buffers.set('base', pass({ iTime: true }));
    const animated = buildRenderPlan(buffers, configs, { iChannel0: true });
    assert.equal(animated.passes.get('main').animated, true);
    assert.equal(animated.passes.get('effect').animated, true);
});

test('previous-only inputs remain live and only their producers need ping-pong targets', () => {
    const uniforms = { iChannel0: true };
    const buffers = new Map([['a', pass(uniforms)], ['b', pass(uniforms)]]);
    const configs = new Map([
        ['main', config(sample('a'))],
        ['a', config(sample('b', true))],
        ['b', config(sample('main'))]
    ]);
    const plan = buildRenderPlan(buffers, configs, uniforms);
    assert.deepEqual(plan.history, new Set(['b', 'main']));
    assert.deepEqual(plan.order, ['a', 'b']);
    assert.equal(plan.animated, true);
});

test('adaptive resolution ignores isolated spikes, backs off on sustained load and recovers slowly', () => {
    const controller = new AdaptiveScale(60);
    let now = 0;
    function run(n, interval, gpu) {
        const changes = [];
        for (let i = 0; i < n; i++) {
            now += interval;
            if (controller.sample(now, gpu)) changes.push(now);
        }
        return changes;
    }
    run(65, 16.7, 9);
    run(1, 150, 80);
    run(30, 16.7, 9);
    assert.equal(controller.scale, 1);
    const changes = run(140, 40, 34);
    assert.ok(controller.scale < 1 && controller.scale >= .25);
    assert.ok(changes.length > 1);
    assert.ok(changes.slice(1).every((t, i) => t - changes[i] >= 1600));
    const previous = controller.scale;
    run(250, 16.7, 5);
    assert.ok(controller.scale > previous && controller.scale <= 1);
    controller.reset();
    assert.equal(controller.sample(now + 5000, 50), false);
});

test('GPU timing never reads a pending result and drops disjoint samples', () => {
    let available = false;
    let disjoint = false;
    let freed = 0;
    const gl = {
        getExtension: () => ({}),
        createQuery: () => ({}),
        beginQuery() {}, endQuery() {},
        QUERY_RESULT_AVAILABLE: 1, QUERY_RESULT: 2,
        getParameter: () => disjoint,
        getQueryParameter(query, type) {
            if (type === 1) return available;
            assert.ok(available);
            return 1500000;
        },
        deleteQuery() { freed++; }
    };
    const p = new FrameProfiler(gl, true);
    p.enabled = true;
    p.begin(150);
    p.startPass('main');
    p.endPass();
    p.finish();
    p.poll();
    assert.equal(p.gpu, null);
    available = true;
    p.poll();
    assert.equal(p.passTimes.get('main'), 1.5);
    p.begin(350);
    p.startPass('main');
    p.endPass();
    p.finish();
    disjoint = true;
    p.poll();
    assert.equal(freed, 2);
    assert.equal(p.gpu, null);
});
