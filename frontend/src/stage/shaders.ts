// Shaders carried over unchanged from the approved prototype
// (private/design/proof-of-rare.html). Change them there first, by eye.
// One change since: the torn slices move 3 times a second, not 14 or 18, so big
// letters stay under the flash limit (WCAG 2.3.1). Keep them that slow.

export const RAIN_FRAGMENT = `
varying vec2 v;uniform sampler2D uA;uniform float uT,uS,uTun,uDim,uB;uniform vec2 uR,uM;
float h(float n){return fract(sin(n*127.1)*43758.5453);}float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec2 lay(vec2 p,float n,float sp,float sd){vec2 g=p*n;float c=floor(g.x),o=h(c+sd)*90.,s=mix(.5,1.7,h(c*3.1+sd))*sp,L=mix(16.,40.,h(c*7.7+sd)),r=floor(g.y),ph=fract((r+uT*s*9.+uS*s*16.)/L+o);float b=pow(1.-ph,3.2);float id=floor(h2(vec2(c,r)+floor(uT*(1.+3.*h2(vec2(r,c)))))*64.);vec2 q=fract(g);vec2 a=(vec2(mod(id,8.),7.-floor(id/8.))+vec2(mix(.14,.86,q.x),mix(.03,.97,q.y)))/8.;float t=texture2D(uA,a).a;return vec2(t*b*step(.25,h(c*1.7+sd)),t*step(ph,1.2/L));}
void main(){vec2 p=(v-.5)*vec2(uR.x/uR.y,1.);float rr=length(p);vec2 tu=vec2(atan(p.y,p.x)/6.2832*3.2,.42/(rr+.06)+uS*.5);p=mix(p,tu,uTun);
vec2 a=lay(p+uM*.02,20.,.5,1.),b=lay(p+uM*.05+3.,34.,.75,7.),c=lay(p+uM*.09+9.,58.,.9,13.);vec3 G=vec3(.04,.95,.55),V=vec3(.5,.2,1.);
vec3 o=G*(c.x*.2+b.x*.26+a.x*.34)+V*(b.x*.26)*(.5+.5*sin(p.x*3.+uT*.3))+vec3(.6,1.,.85)*(a.y*.42+b.y*.3);float f=mix(1.,smoothstep(.03,.5,rr),uTun);gl_FragColor=vec4(o*uDim*f*(1.+uB*.9),1.);}`

export const TITLE_FRAGMENT = `
varying vec2 v;uniform sampler2D uX;uniform float uL,uT,uG,uB,uF;uniform vec2 uM;
float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);float a=fract(sin(dot(i,vec2(12.98,78.2)))*43758.5),b=fract(sin(dot(i+vec2(1,0),vec2(12.98,78.2)))*43758.5),c=fract(sin(dot(i+vec2(0,1),vec2(12.98,78.2)))*43758.5),d=fract(sin(dot(i+vec2(1,1),vec2(12.98,78.2)))*43758.5);return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}
void main(){vec2 u=v;float sl=floor(v.y*26.);float g=step(.86,fract(sin(sl*91.7+floor(uT*3.))*4375.5))*uG;u.x+=g*(fract(sin(sl*7.1+floor(uT*3.)))-.5)*.16;
vec4 t=texture2D(uX,u);float fill=t.r*(1.-t.g*.0),line=t.g;
float wv=uL+sin(v.x*9.+uT*1.9)*.022+sin(v.x*21.-uT*2.7)*.010+(v.x-.5)*uM.x*.10;float wet=smoothstep(wv+.004,wv-.004,v.y);
float q=n2(v*vec2(7.,4.)+vec2(uT*.22,-uT*.16)),q2=n2(v*vec2(15.,9.)-vec2(uT*.3,uT*.1)+q*2.4);float b=v.y*2.4+q*1.35+q2*.55+uM.y*.25;float cr=.5+.5*sin(b*6.2832);
vec3 tox=vec3(.05,1.,.55),uvi=vec3(.42,.08,1.),ice=vec3(1.,1.,1.);vec3 liq=mix(vec3(.01,.02,.03),uvi,smoothstep(.05,.45,cr));liq=mix(liq,tox,smoothstep(.45,.75,cr));liq=mix(liq,ice,smoothstep(.82,.97,cr));
float foam=smoothstep(.022,.0,abs(v.y-wv));liq+=tox*foam*1.2;vec3 col=liq*(1.02+uB*.35);float a=fill*wet;vec3 o=mix(tox*.95,col,a);a=max(a,line*.95);a*=uF;if(a<.35)discard;gl_FragColor=vec4(o,1.);}`

export const POST_FRAGMENT = `varying vec2 v;uniform sampler2D tDiffuse;uniform float uT,uV,uB;void main(){vec2 c=v-.5;float k=.0016+abs(uV)*.012+uB*.0035;vec2 o=c*k*2.2;vec2 u=v;float s=step(.965,fract(sin(floor(v.y*40.)*37.+floor(uT*3.))*999.))*min(abs(uV)*1.6,.5);u.x+=s*.05;vec3 r=vec3(texture2D(tDiffuse,u+o).r,texture2D(tDiffuse,u).g,texture2D(tDiffuse,u-o).b);r*=.94+.06*sin(v.y*1400.);r*=1.-dot(c,c)*.75;r+=(fract(sin(dot(v*uT,vec2(12.9,78.2)))*43758.)-.5)*.035;gl_FragColor=vec4(r,1.);}`
