const clockUniforms = ['iTime', 'iTimeDelta', 'iFrame', 'iFrameRate', 'iDate', 'iChannelTime'];

// Use the linked program's active uniforms. Many older projects assign all
// four channels to every pass, including samplers the compiler removed.
export function buildRenderPlan(buffers, configs, mainUniforms) {
    const passes = new Map();
    const history = new Set();
    const order = [];
    const visiting = new Set();
    const sorted = new Set();

    function collect(id) {
        if (passes.has(id)) return;
        const uniforms = id === 'main' ? mainUniforms : buffers.get(id)?.programInfo?.uniforms;
        const pass = {
            inputs: [],
            animated: !uniforms || clockUniforms.some(name => uniforms[name] != null),
            mouse: uniforms?.iMouse != null,
            keyboard: false
        };
        passes.set(id, pass);
        const channels = configs.get(id)?.channels || [];
        channels.forEach((channel, slot) => {
            if (!channel || (uniforms && uniforms[`iChannel${slot}`] == null)) return;
            if (channel.type === 'keyboard') pass.keyboard = true;
            if (channel.type !== 'buffer') return;
            const source = channel.id;
            if (source !== 'main' && !buffers.has(source)) return;
            if (source === id || source === 'main' || channel.previous) {
                history.add(source);
                pass.animated = true;
            } else {
                pass.inputs.push(source);
            }
            collect(source);
        });
    }

    function visit(id) {
        if (sorted.has(id)) return;
        const pass = passes.get(id);
        if (visiting.has(id)) {
            // Legacy implicit cycle: the first reader sees the old target.
            history.add(id);
            pass.animated = true;
            return;
        }
        visiting.add(id);
        for (const source of pass.inputs) {
            visit(source);
            const upstream = passes.get(source);
            pass.animated ||= upstream.animated;
            pass.mouse ||= upstream.mouse;
            pass.keyboard ||= upstream.keyboard;
        }
        visiting.delete(id);
        sorted.add(id);
        if (id !== 'main') order.push(id);
    }

    if (mainUniforms) collect('main');
    else for (const id of buffers.keys()) collect(id);
    for (const id of buffers.keys()) if (passes.has(id)) visit(id);
    if (mainUniforms) visit('main');
    const active = [...passes.values()];
    return {
        order, passes, history,
        animated: active.some(pass => pass.animated),
        mouse: active.some(pass => pass.mouse),
        keyboard: active.some(pass => pass.keyboard)
    };
}
