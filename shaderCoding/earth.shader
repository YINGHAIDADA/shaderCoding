precision highp float;

#define AA 2

uniform vec3 iResolution;
uniform float iTime;
uniform int iFrame;
uniform vec4 iMouse;

#define ST smootherstep
#define MR linear_map_range

#define WIDTH 3.

#define TERRAIN_SEED 5.
#define CLOUDS_SEED 10.

#define TERRAIN_WARP_STRENGTH .2
#define CLOUDS_WARP_STRENGTH .1

#define TERRAIN_SCALE 4.
#define CLOUDS_SCALE 10.

#define CLOUDS_COVERAGE .35
#define TERRAIN_COVERAGE .48

// https://www.shadertoy.com/view/4djSRW
float hash11(float p)
{
    p = fract(p * .1031);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
}

float hash12(vec2 p)
{
	vec3 p3  = fract(vec3(p.xyx) * .1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p)
{
	vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
    p3 += dot(p3, p3.yzx+33.33);
    return fract((p3.xx+p3.yz)*p3.zy);
}

// https://www.shadertoy.com/view/MslGD8
vec2 voronoi( in vec2 x )
{
    vec2 n = floor( x );
    vec2 f = fract( x );

	vec3 m = vec3( 8.0 );
    for( int j=-1; j<=1; j++ )
    for( int i=-1; i<=1; i++ )
    {
        vec2  g = vec2( float(i), float(j) );
        vec2  o = hash22( n + g );
        vec2  r = g - f + o;
		float d = dot( r, r );
        if( d<m.x )
            m = vec3( d, o );
    }

    return vec2( sqrt(m.x), m.y+m.z );
}


float smootherstep(float edge0, float edge1, float x)
{
  x = clamp((x - edge0)/(edge1 - edge0), 0.0, 1.0);
  return x * x * x * (x * (x * 6.0 - 15.0) + 10.0);
}

float linear_map_range(float value, float fromMin, float fromMax, float toMin, float toMax)
{
  return toMin + ((value - fromMin) / (fromMax - fromMin)) * (toMax - toMin);
}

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

// https://github.com/RodZill4/material-maker/blob/master/addons/material_maker/nodes/fbm2.mmg
float value_noise_2d(vec2 coord, vec2 size, float seed) {
	vec2 o = floor(coord)+hash22(vec2(seed, 1.0-seed))+size;
	vec2 f = fract(coord);
	float p00 = hash12(mod(o, size));
	float p01 = hash12(mod(o + vec2(0.0, 1.0), size));
	float p10 = hash12(mod(o + vec2(1.0, 0.0), size));
	float p11 = hash12(mod(o + vec2(1.0, 1.0), size));
	vec2 t =  f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
	return mix(mix(p00, p10, t.x), mix(p01, p11, t.x), t.y);
}

float fbm(vec2 coord, float size, int octaves, float persistence, float seed) {
	float normalize_factor = 0.0;
	float value = 0.0;
	float scale = 1.0;
	for (int i = 0; i < octaves; i++) {
		float noise = value_noise_2d(coord*size, vec2(size), seed);
		value += noise * scale;
		normalize_factor += scale;
		size *= 2.0;
		scale *= persistence;
	}
	return value / normalize_factor;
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

float wn(vec2 p, float pp, float size, float s, float w)
{
    const int o = 5;
    vec2 q = vec2(fbm(p,size,o,pp,s),fbm(p,size,o,pp,s+2.))-0.5;
    return fbm(p+q*w,size,o,pp,s);
}

vec4 bufferA(vec2 I) {
    vec3 tot, col = vec3(0.);
    vec2 ss = WIDTH/iResolution.xy/float(AA);
    vec2 p = (2.*I - iResolution.xy) / iResolution.y * 1.3;
    
    const vec2 off = vec2(.05, .01)*.5; const vec2 dp = vec2(.7, .5);
        
    for (int x = 0; x++<AA;)
	for (int y = 0; y++<AA;)
    {   
        vec2 uv = p;
        uv += (vec2(float(x), float(y))+vec2(.5))*ss;

        // sphere coords
        float dduv = dot(uv,uv);
        vec2 sp = uv/(sqrt(1.3-dduv) + .85);
        
        float am = ST(1.32, 1.3, dduv); sp *= am;
        
        // mouse offset
        vec2 spm = (iMouse.z > 0. ? sp+(-iMouse.xy/iResolution.xy*3.) : sp);
        
        // terrain noise
        float t = floor(-.8+wn(
            fract((spm*.5+off*iTime))
            ,.75, TERRAIN_SCALE, TERRAIN_SEED, TERRAIN_WARP_STRENGTH) * 32.) / 32.;

        // clouds noise
        float c = floor(wn(
            fract((spm*.45+off*iTime))
            ,.65, CLOUDS_SCALE, CLOUDS_SEED, CLOUDS_WARP_STRENGTH) * 24.) / 24.;
            
        // clouds noise shadows
        float cs = floor(wn(
            fract(((spm+vec2(.015))*.45+off*iTime))
            ,.65, CLOUDS_SCALE, CLOUDS_SEED, CLOUDS_WARP_STRENGTH) * 24.) / 24.;
        
        float cc = MR(CLOUDS_COVERAGE,0., 1., -.25, .48);
        c += cc; cs += cc;
        
        float tc = MR(TERRAIN_COVERAGE,0., 1., -.5, .4);
        t += tc;
        
        // terrain colors
        col = mix(vec3(.06, .25, .39), vec3(0, .09, .15), ST(.5, .3, t));
        col = mix(col, vec3(0, .03, .05),ST(.32, .2, t));
        col = mix(col, vec3(.85, .43, .25), ST(.42, .5, t));
        col = mix(col, vec3(.15, .25, .04)*.8, ST(.48, .55, t));
        col = mix(col, vec3(.1, .19, .1)*.5, ST(.55, .7, t));
        
        // clouds
        col = mix(col, col*.4, ST(0.45, .6, cs));
        col = mix(col, vec3(1.), ST(0.5, .7, c));
        
        // stars
        vec2 vp = uv;
        vec2 v = voronoi(p*80.);
        float vm =  exp(MR(v.y, -.1, 1., -1.2, -5.)) - v.x;            
        vm = ST(-.02, 0.1, vm) * ST(1.3, 2., dduv);
       
        // bg color + stars
        vec3 bgs = max(vec3(0.0, 0.02, .05) , vm);
                
        // planet bg glow
        float bgf = ST(0., 2.5, distance(uv, vec2(-.8)));
        bgs = mix(bgs,bgs*2.5*vec3(1., 1.5, 1.),ST(4., -1., dduv)*bgf);
        bgs = mix(bgs,bgs*2.5*vec3(1., 2.5, 2.),ST(2.5 ,-1., dduv)*bgf);
        
        // planet
        col = mix(bgs, col, ST(1.3, 1.25,dduv));
        
        // shadows
        col = mix(col, col*.1, ST(.9, 1.5,distance(sp,dp)));
        col = mix(col, vec3(0.), ST(.5, 1.8,distance(sp,dp)));
        
        // highlights
        col = mix(col, col*2.,ST(1.2, .6,distance(sp,dp)));
        col = mix(col, col*2.8*vec3(2., 1.2, .9),ST(.8, .15,distance(sp,dp)));
        
        // atmosphere
        col = mix(col, vec3(.1, .3, .6), ST(.6, 2.6,dduv)*am*bgf*2.);
        col = mix(col, vec3(.1, .7, 1.5)*2., ST(1.1, 1.9,dduv)*am*bgf);
        
        // outer glow
        col = mix(col, vec3(.0, .3, 1.), ST(.2, -.6,abs(dduv-1.32))*bgf);
        col = mix(col, vec3(.0, .45, .8), ST(.45, -1.,abs(dduv-1.32))*bgf);
        
        tot += col;
    }
    tot = tot/float(AA*AA);
    
    return vec4(tot,0);
}

void main() {
    // 归一化坐标，并修正宽高比
    vec2 uv = gl_FragCoord.xy / iResolution.xy;
    
    vec3 color = vec3(1.0);
    
    vec2 p = (2.*gl_FragCoord.xy - iResolution.xy) / iResolution.y;
    
    vec4 t = texture(iChannel0, uv)*1.2;
    
    t += blur(iChannel0, uv, iResolution.xy, 5.)*.2;
    t += blur(iChannel0, uv, iResolution.xy, 2.)*.4;
    
    vec2 nuv = pow(uv*(1.0-uv),vec2(.3));
    t *= clamp(nuv.x*nuv.y*3., 0., 1.);
    t *= smoothstep(2.,.8,length(p));
    
    t = t*vec4(1.2, 1.2, 1.44, 1.);
    t = pow(t*t, vec4(.43));
    t = vec4(aces_tonemap(t.rgb*1.5),1.);
    
    t += texture(iChannel1,p)*.2-.1;
    
    gl_FragColor = t;
}