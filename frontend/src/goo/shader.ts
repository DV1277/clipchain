// The goo shader carried over unchanged from the approved prototype
// (private/design/proof-of-rare.html). Change them there first, by eye.

export const GOO_FRAGMENT = `#version 300 es
precision highp float;out vec4 O;uniform vec2 uR,uB,uBh,uC,uCh,uM;uniform float uT,uP,uE,uK,uW,uGrip;
float hs(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+vec2(1,1)),f.x),f.y);}
float sm(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
float bx(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
float cap(vec2 p,vec2 a,vec2 b,float ra,float rm,float rb){vec2 d=b-a;float h=clamp(dot(p-a,d)/max(dot(d,d),1.),0.,1.);float r=mix(mix(ra,rm,smoothstep(0.,.5,h)),rb,smoothstep(.5,1.,h));return length(p-a-d*h)-r;}
float F(vec2 p){float w=(ns(p*.011+vec2(uT*.35,-uT*.22))-.5)*54.+(ns(p*.03-vec2(0.,uT*.6))-.5)*17.;
 float th=mix(27.,205.,uE)+uK*9.;float ring=abs(bx(p-uB,uBh*(1.-uE*.16),60.)+w*.62)-th+ (uE>.5?0.:0.);
 float dr=1e5;for(int i=0;i<6;i++){float f=float(i);float x=(hs(vec2(f,3.))-.5)*1.7*uBh.x;float L=(.35+.65*fract(uT*(.07+.05*hs(vec2(f,9.)))+hs(vec2(f,5.))))*120.;vec2 a=uB+vec2(x,-uBh.y);dr=min(dr,cap(p,a,a-vec2(sin(uT+f)*5.,L),17.,4.5,9.));}
 float d=sm(ring,dr,46.);
 if(uP>.002){vec2 dir=uC-uB;for(int i=0;i<8;i++){float f=float(i),s=(f-3.5)/3.5;vec2 pr=normalize(dir+1e-3),nn=vec2(-pr.y,pr.x);
   vec2 a=uB+pr*1200.+nn*s*uBh.y*1.5;vec2 q=a-uB;float k=min(uBh.x/max(abs(q.x),1.),uBh.y/max(abs(q.y),1.));a=uB+q*k;
   vec2 e=uC+nn*s*(uCh.x*.8)+vec2(sin(uT*3.+f*2.),cos(uT*2.6+f))*9.;vec2 c=clamp(e-uC,-uCh,uCh)+uC;e=mix(c,c-pr*uCh.x*.1,uGrip);
   float g=clamp(uP*1.5-.5*hs(vec2(f,1.)),0.,1.);vec2 m=mix(a,e,.5)+nn*sin(uT*2.2+f*1.7)*26.*g;vec2 tip=mix(a,e,g);m=mix(a,m,g);
   float tn=mix(15.,5.,smoothstep(120.,620.,length(e-a)));d=sm(d,cap(p,a,m,30.,tn*1.25,tn),30.);d=sm(d,cap(p,m,tip,tn,tn,13.+8.*uGrip),22.);}
   float cr=abs(bx(p-uC,uCh,12.)+w*.2)-mix(-16.,12.,uGrip)-uE*60.;d=sm(d,cr,34.);}
 d=sm(d,length(p-uM)-mix(-60.,26.,uW)+w*.1,90.*uW+1.);return d;}
float Hh(float d){float R=mix(30.,130.,uE),q=clamp(-d/R,0.,1.);return sqrt(1.-(1.-q)*(1.-q))*R*mix(1.,.6,uE);}
void main(){vec2 p=gl_FragCoord.xy;
 float far=min(bx(p-uB,uBh,60.)-60.-uE*215.,uP>.002?min(bx(p-uC,uCh,12.)-60.,cap(p,uB,uC,uBh.y+50.,uBh.y*.6,uCh.y+50.)):1e5);far=min(far,bx(p-uB+vec2(0.,uBh.y+80.),vec2(uBh.x,90.),10.)-30.);if(uE<.4&&uP<.002)far=max(far,-(bx(p-uB,uBh,60.)+90.));
 if(far>70.){O=vec4(0);return;}float d=F(p);if(d>3.){float gl=exp(-d*.035)*.5;O=vec4(vec3(.30,.10,.62)*gl,gl*.55);return;}
 float H0=Hh(d),hx=Hh(F(p+vec2(1.8,0.)))-H0,hy=Hh(F(p+vec2(0.,1.8)))-H0;vec2 wq=p*.009+vec2(uT*.5,-uT*.4);float w1=ns(wq+ns(wq*1.7)*2.2),w2=ns(wq.yx*1.2+4.+w1*1.6);vec2 mic=(vec2(w1,w2)-.5)*mix(.3,1.5,uE);vec3 n=normalize(vec3(-hx/1.8+mic.x,-hy/1.8+mic.y,.62));vec3 r=reflect(vec3(0,0,-1),n);
 float fr=pow(1.-n.z,2.2);vec3 c=vec3(.012,.012,.02);float s1=smoothstep(.52,.6,r.y)*smoothstep(.93,.82,r.y);float s2=smoothstep(.18,.22,r.y)*smoothstep(.33,.29,r.y);
 c+=vec3(.92,1.,.97)*s1*.95+vec3(.5,.75,.8)*s2*.22*fr;c+=vec3(.03,1.,.55)*smoothstep(.25,.95,-r.x)*fr*1.25+vec3(.55,.16,1.)*smoothstep(.2,.95,r.x)*fr*1.6+vec3(.5,.1,1.)*smoothstep(.5,1.,-r.y)*.35;c+=vec3(1.)*pow(max(dot(r,normalize(vec3(-.45,.75,.5))),0.),90.)*1.4;c*=1.+uK*.5;
 float a=smoothstep(1.2,-1.2,d);O=vec4(c*a,a);}`

export const GOO_VERTEX = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0., 1.); }`
