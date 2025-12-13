precision highp float;

uniform vec3 iResolution;
uniform float iTime;
uniform int iFrame;
uniform vec4 iMouse;

void main() {
    // 归一化坐标，并修正宽高比
    vec2 uv = gl_FragCoord.xy / iResolution.xy;
    
    // 修正宽高比，使圆形在任何比例下都是正圆
    vec2 aspectRatio = vec2(iResolution.x / iResolution.y, 1.0);
    vec2 correctedUV = (uv - 0.5) * aspectRatio + 0.5;
    
    // 创建渐变色
    vec3 color = vec3(0.0);
    
    // 时间动画
    float t = iTime * 0.5;
    
    // 彩虹渐变
    color.r = 0.5 + 0.5 * sin(uv.x * 3.14159 + t);
    color.g = 0.5 + 0.5 * sin(uv.y * 3.14159 + t + 2.0);
    color.b = 0.5 + 0.5 * sin((uv.x + uv.y) * 3.14159 + t + 4.0);
    
    // 鼠标位置高亮效果
    if (iMouse.z >= 0.0) {  // 鼠标按下时生效
        // 将鼠标坐标转换为归一化坐标
        vec2 mousePos = vec2(iMouse.x, iMouse.y) / iResolution.xy;
        
        // 修正鼠标坐标的宽高比
        vec2 correctedMousePos = (mousePos - 0.5) * aspectRatio + 0.5;
        
        // 计算当前像素到鼠标位置的距离
        float mouseDist = length(correctedUV - correctedMousePos);
        
        // 创建圆形高亮区域
        float highlightRadius = 0.2;  // 高亮半径
        float highlightFalloff = 0.1; // 衰减范围
        
        // 使用smoothstep创建平滑的高亮效果
        float highlight = smoothstep(highlightRadius + highlightFalloff, 
                                   highlightRadius, mouseDist);
        
        // 添加脉冲动画效果（随时间变化）
        float pulse = 0.5 + 0.5 * sin(iTime * 3.0);
        highlight *= pulse;
        
        // 高亮颜色（金色）
        vec3 highlightColor = vec3(1.0, 0.8, 0.2);
        
        // 混合高亮效果
        color = mix(color, highlightColor, highlight * 0.8);
        
        // 添加边缘光晕效果
        float glow = smoothstep(highlightRadius + highlightFalloff * 2.0, 
                              highlightRadius + highlightFalloff, mouseDist);
        color = mix(color, vec3(1.0), glow * 0.3);
    }
    
    // 添加固定的圆形图案（使用修正后的坐标）
    vec2 center = vec2(0.5, 0.5);
    float dist = length(correctedUV - center);
    float circle = smoothstep(0.300, 0.298, dist);
    
    // 混合固定圆形
    color = mix(color, vec3(1.0), circle * 0.5);
    
    gl_FragColor = vec4(color, 1.0);
}