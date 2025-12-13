precision highp float;

uniform vec3 iResolution;
uniform float iTime;
uniform int iFrame;
uniform vec4 iMouse;

// 使用Buffer作为纹理输入
uniform sampler2D iChannel0;

// https://github.com/RodZill4/material-maker/blob/master/addons/material_maker/nodes/fast_blur_shader.mmg
vec4 blur(sampler2D sampler, vec2 uv, vec2 scale, float sigma) {
    vec4 O = vec4(0.0);
	float samples = sigma * 4.0; 
	int LOD = max(0, int(log2(float(samples)))-2);
	int sLOD = 1 << LOD;
	int s = max(1, int(samples/float(sLOD)));
	float sum = 0.0;
	for (int i = 0; i < s*s; i++) {
		vec2 d = vec2(float(i%s), float(i/s))*float(sLOD) - 0.5*float(samples);
		vec2 dd = d / sigma;
		float g = exp(-.5*dot(dd,dd))/(6.28318*sigma*sigma);
		O += g * textureLod(sampler, uv + 1./scale * d, float(LOD));
		sum += g;
	}
	return O / sum;
}

vec3 aces_tonemap(vec3 color)
{	
	mat3 m1 = mat3(
        0.59719, 0.07600, 0.02840,
        0.35458, 0.90834, 0.13383,
        0.04823, 0.01566, 0.83777
	);
	mat3 m2 = mat3(
        1.60475, -0.10208, -0.00327,
        -0.53108,  1.10813, -0.07276,
        -0.07367, -0.00605,  1.07602
	);
	vec3 v = m1 * color;    
	vec3 a = v * (v + 0.0245786) - 0.000090537;
	vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
	return pow(clamp(m2 * (a / b), 0.0, 1.0), vec3(1.0 / 2.2));	
}

void main() {
    vec2 I = gl_FragCoord.xy;
    vec2 uv = gl_FragCoord.xy / iResolution.xy;
    
    vec2 p = (2.*I - iResolution.xy) / iResolution.y;
    
    vec4 t = texture(iChannel0, uv)*1.2;
    
    t += blur(iChannel0, uv, iResolution.xy, 5.)*.2;
    t += blur(iChannel0, uv, iResolution.xy, 2.)*.4;
    
    vec2 nuv = pow(uv*(1.0-uv),vec2(.3));
    t *= clamp(nuv.x*nuv.y*3., 0., 1.);
    t *= smoothstep(2.,.8,length(p));
    
    t = t*vec4(1.2, 1.2, 1.44, 1.);
    t = pow(t*t, vec4(.43));
    t = vec4(aces_tonemap(t.rgb*1.5),1.);
    
    // t += texture(iChannel1,p)*.2-.1;
    
    gl_FragColor = t;
}
