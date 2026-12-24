#version 300 es
precision highp float;
precision highp int;
uniform sampler2D finish, irradiance, sunMask;
uniform vec3 eye, tint, gain;
uniform float metal, repeats, sheen;
uniform bool early;
uniform int style;
in vec3 world, axis;
in vec4 evening, midday;
in vec2 UV2;
out vec4 color;

vec3 displayColor(vec3 light) {
    // Filmic shoulder and a soft toe to keep detail in bright walls.
    vec3 x=max(light*1.30+.009,vec3(0.));
    vec3 film=(x*(x+.0245786)-.000090537)/(x*(.983729*x+.432951)+.238081);
    film=pow(clamp(film,0.,1.),vec3(.4545));
    return mix(vec3(dot(film,vec3(.27,.57,.16))),film,.90);
}
float joint(float p, float thickness){
    float size = max(fwidth(p),0.00005);
    float d = abs(fract(p+0.5)-0.5);
    return (1.0-smoothstep(thickness,thickness+size,d))*min(1.0,thickness*2.0/size);
}
// Two chevrons by seven courses, feathered over the sample's excess border.
vec3 oak(vec2 p) {
    vec2 span=vec2(920.,920.)/vec2(1122.,1125.);
    vec2 f=fract(p);
    vec2 uv=vec2(.02)+f*span;
    vec2 dx=dFdx(p)*span, dy=dFdy(p)*span;
    vec2 a=1.-smoothstep(vec2(0.),vec2(.145),f);
    vec3 c=textureGrad(finish,uv,dx,dy).rgb;
    if(a.x>0.) c=mix(c,textureGrad(finish,uv+vec2(span.x,0.),dx,dy).rgb,a.x);
    if(a.y>0.) {
        vec3 b=textureGrad(finish,uv+vec2(0.,span.y),dx,dy).rgb;
        if(a.x>0.) b=mix(b,textureGrad(finish,uv+span,dx,dy).rgb,a.x);
        c=mix(c,b,a.y);
    }
    return mix(c,vec3(.36,.24,.12),.09);
}
float hash_cell(vec2 cell) {
    vec3 t=fract(cell.xyx*vec3(.1031,.103,.0973));
    t+=dot(t,t.yzx+33.33);
    return fract((t.x+t.y)*t.z);
}
vec3 masonry(vec2 st,vec3 n,vec3 tex) {
    float u=(n.x>.5 && n.z>.5) ? (world.x+world.z)*.70710678 : st.x;
    float v=n.y>.8 ? st.y : world.y;
    vec2 pitch=vec2(.250,.072);
    if(world.y<.1999) pitch.y=.06667;
    if(n.y>.8) pitch.y=.12;
    vec2 size=max(fwidth(vec2(u,v)),vec2(.0002));
    vec2 grid=(vec2(u,v)+vec2(.028,-.200))/pitch;
    if(world.y>.99 && world.y<1.10) grid.y=(v-1.)/.070;
    if(world.y>2.2) grid.y=(v-2.222)/.078;
    grid.x+=.5*mod(floor(grid.y),2.);
    float r=hash_cell(floor(grid));
    float s=hash_cell(floor(grid)+vec2(6.7,1.8));
    vec2 border=(.5-abs(fract(grid)-.5))*pitch;
    float fleck=clamp((tex.r-.655)*7.,-.8,.8);
    vec2 uv=vec2(u,v);
    float rough=clamp((texture(finish,uv*.76).r-.655)*7.,-.8,.8);
    float tone=clamp((texture(finish,uv*.225).r-.655)*6.,-.7,.7);
    vec2 edge=border-vec2(.0048,.0046)+.0032*fleck+.0034*rough;
    vec2 mask=smoothstep(-.55*size,.55*size+.0007,edge);
    vec3 clay=mix(vec3(.215,.054,.022),vec3(.42,.131,.052),r);
    clay*=vec3(1.,.83+.28*s,.75+.42*s)*(1.+fleck*.57+rough*.49+tone*.41);
    float d=min(edge.x,edge.y);
    clay*=.77+.23*smoothstep(0.,.0035,d);
    vec3 mortar=vec3(.37,.33,.29)*(.85+.43*fleck+.15*smoothstep(-.004,0.,d));
    vec3 fired=mix(mortar,clay,mask.x*mask.y);
    // Patina inside the firebox only.
    float depth=(world.x-world.z-27.29)*.7071;
    if(world.y>=.199 && world.y<.921) {
        float patina=smoothstep(.115,.36,depth+.045*tone)*(.72+.28*smoothstep(.28,.92,world.y));
        if(n.y>.8) patina=max(patina,.67);
        fired=mix(fired,vec3(.035,.025,.018)*(1.+rough*.4),.97*patina);
    }
    return fired;
}
void main() {

    vec3 VIEW=normalize(eye-world);
    vec3 NORMAL=normalize(axis);
    if(dot(VIEW,NORMAL)<0.) NORMAL=-NORMAL;
    vec3 ALBEDO, EMISSION;
    float ROUGHNESS,SPECULAR,METALLIC;
    vec4 COLOR = evening;
    vec4 daylight = midday;
    vec3 VERTEX=world;
    if(style==60){
        vec4 leaf=texture(finish,UV2);
        if(leaf.a<.39) discard;
        color=vec4(displayColor(leaf.rgb*COLOR.rgb*vec3(2.24,2.32,2.18)),1.);
        return;
    }
    if(style>=50){
        float edge=pow(1.-clamp(dot(NORMAL,VIEW),0.,1.),3.);
        vec3 r=reflect(-VIEW,NORMAL);
        float post=abs(fract(r.x*2.6+r.z*3.2)-.5);
        float beam=smoothstep(.22,.38,post)*(1.-smoothstep(.44,.49,post));
        float spec=pow(max(0.,r.y),8.)+.7*beam;
        if(style==52) color=vec4(.072,.062,.047,.39);
        else if(style==50 || style==51) color=vec4(.7,.78,.85,style==50?.045:.28);
        else {
            vec3 highlight=mix(vec3(.39,.47,.49),vec3(1.,.965,.89),clamp(spec+edge,0.,1.));
            color=vec4(highlight,style==54?.047+.08*spec+.32*edge:.145+.34*spec+.56*edge);
        }
        return;
    }

    vec3 n=abs(axis);
    vec2 st = n.y>max(n.x,n.z) ? vec2(world.x,-world.z) : vec2((n.x>n.z ? -world.z : world.x),world.y);
    if(style==39 || (style==10 && abs(world.z+11.991982)<.00008 && world.y>.879 && world.y<=.901 && n.z>.9)) {
        st=vec2(world.x,11.991982+world.y-.900);
    }
    if(style==40 || style==41) st=n.y>.72 ? vec2(world.x,-world.z) : vec2(world.y,n.x>n.z ? -world.z : world.x);
    // Grain follows the length of the tray rails and the height of the legs.
    if(style==42) st=vec2(-world.z,n.y>.72 ? world.x : world.y);
    if(style==43) st=vec2(world.x,n.y>.72 ? -world.z : world.y);
    if(style==44) st=vec2(world.y,n.x>n.z ? -world.z : world.x);
    vec3 tex=style==1 ? oak(world.xz*repeats) : texture(finish, st*repeats).rgb;
    vec3 diffuse=tex*tint*gain;
    vec4 baked=early ? daylight : COLOR;
    if (UV2.x>0.0) baked=vec4(texture(irradiance,UV2).rgb,texture(sunMask,UV2).r);
    float sun=UV2.x>0. ? max(0.,(baked.a-.015)/.98) : baked.a;
    vec3 ambient=2.75*baked.rgb*baked.rgb;
    float intensity=dot(ambient,vec3(.27,.57,.16));
    float exposure=early ? .79 : 1.08;
    vec3 light=ambient*vec3(1.015,1.045,1.09)*exposure*(.74+.30*min(1.18,intensity));
    light+=sun*(early ? vec3(3.63,3.02,2.44) : vec3(3.45,2.78,2.06));
    float luma=dot(tex,vec3(.27,.61,.12));
    float spec_rough=sheen;
    float micro=0.;
    if (style==1) {
        float grain=dot(tex,vec3(.48,.4,.12))-.26;
        diffuse*=1.+grain*.33;
        spec_rough=clamp(.373+grain*.39,.27,.54);
        micro=grain*.00089;
    }
    if(style==39 || style==10 || style==8) {
        micro=luma*.00028;
        spec_rough=clamp(sheen+(luma-.35)*.19,.18,.43);
    }
    if(style==34) {
        diffuse=tint*gain*(.97+(luma-.66)*.35);
        micro=luma*.0005;
    }
    if(style==40 || style==41 || style==36 || style==23) micro=.0011*luma;
    if(style==37) { micro=luma*.0014; diffuse=tint*(.94+(luma-.65)*2.1); }
    if(style==0 && sheen>.8) micro=luma*.0018;
    if(style==21 || style==20 || style==22) micro=.0015*luma;
    float glaze=0.;
    if(style==16) {
        // Nominal 150 mm grid aligned to the window jambs and worktop.
        vec2 g=(st-vec2(12.4185,.90))*repeats;
        vec2 px=max(fwidth(g),vec2(.0001));
        vec2 cell=floor(g);
        vec2 p=fract(g)-.5;
        float s=hash_cell(cell);
        float t=hash_cell(cell+vec2(31.,8.));
        vec2 edge_dist=.5-abs(p);
        vec2 rim=smoothstep(vec2(.0067)-px*.5,vec2(.0067)+px*.5,edge_dist);
        glaze=rim.x*rim.y;
        vec2 roll=sign(p)*(1.-smoothstep(vec2(.0067),vec2(.028)+px*.4,edge_dist));
        // Irregular shallow undulations of the glaze. The joints stay straight.
        vec2 a=p*vec2(9.4,11.3)+6.283*vec2(s,t);
        vec2 slope=.034*vec2(cos(a.x)*sin(a.y),sin(a.x)*cos(a.y));
        slope+=.019*sin(p.yx*vec2(19.,23.)+p.xy*16.+vec2(t,s)*12.);
        slope+=.012*cos(vec2(31.,28.)*p+vec2(s,t)*8.)+.022*(vec2(t,s)-.5);
        slope+=roll*vec2(.24,.24);
        slope*=glaze*(1.-smoothstep(.06,.32,max(px.x,px.y)));
        NORMAL=normalize(NORMAL+(mat4(1.)*vec4(slope.x,slope.y,0.,0.)).xyz);
        float gloss_light=1.+.47*slope.y-.22*slope.x;
        diffuse=mix(vec3(.48,.47,.45),tint*(.946+.026*t)*gloss_light,glaze);
    }
    if (style==13) diffuse=masonry(st,n,tex);
    // Narrow exposed returns sit inside the lightmap's sample radius.
    if (style==19) light=max(light,vec3(.24,.23,.22));
    if(style==20) {
        bool endwall=world.z< -22.27;
        float pleat=endwall ? (-world.z-22.377)/.05 : (10.526-world.x)/.037;
        float front=endwall ? n.z : n.x;
        float tone=.58-.199*clamp(pleat,-1.2,1.2)+front*.18;
        light=vec3(1.,.97,.915)*tone*(.84+.16*smoothstep(.02,.56,world.y))*(.46+.76*light);
    }
    if(style==21) {
        float weft=texture(finish,st*repeats*1.73+.321).r;
        diffuse*=.76+.41*weft;
    }
    if(style==22) {
        float u=(world.z< -20.?world.z:world.x);
        float f=abs(fract(u/.044)-.5);
        diffuse*=1.-.60*(1.-smoothstep(.043,.043+fwidth(u/.044),f));
    }
    if(style==23 && n.x>.65) {
        diffuse=texture(finish,vec2(world.y,world.z)*repeats).rgb*tint;
    }
    if(style==2) diffuse*=1.-.32*max(joint(st.x/.60,.002),joint(st.y/.60,.002));
    if(style==3) {
        diffuse*=1.-.34*joint(st.x/.121,.012);
    }
    if(style==4) diffuse*=1.-.36*joint(st.x/.137,.026);
    if(style==5) {
        vec2 tile=vec2(st.x/.20,st.y/.10);
        diffuse*=1.-.32*max(joint(tile.x+floor(tile.y)*.5,.005),joint(tile.y,.01));
    }
    if(style==6) diffuse*=1.-.13*joint(st.x/.118,.004);
    if(style==7) light=vec3(1.95,1.54,1.1);
    if(style==8) diffuse*=vec3(1.,.96,.89);
    if(style==11) light=.3+.68*light;
    if(style==12) light=vec3(1.35);
    float edge=clamp(dot(NORMAL,VIEW),0.,1.);
    vec3 lit=diffuse*light;
    // The exported enamel has long, narrow triangles across each curved face.
    // Use the formed door profile for continuous highlights and a soft jamb shadow.
    if(style==38 && world.x>10.16 && world.x<11.36 && world.z< -10.90 && world.z> -10.954 && world.y<1.791 && world.y>.109 && n.z>.84) {
        float centre=(world.x<10.7592 ? 10.4606 : 11.0586);
        float dx=(world.x-centre)/.299;
        float height=smoothstep(.105,.51,world.y)*(1.-smoothstep(1.47,1.81,world.y));
        float pull=1.-.33*exp(-abs(dx-.93)*12.);
        float side=.88+.12*smoothstep(10.13,10.48,world.x);
        vec3 formed=normalize(vec3(dx*.074,0.,-1.));
        NORMAL=normalize((mat4(1.)*vec4(formed,0.)).xyz);
        vec3 colour=vec3(1.,.954,.897)*(.41+.097*height-.04*dx)*pull*side;
        float gleam=pow(max(0.,dot(NORMAL,VIEW)),6.);
        lit=diffuse*(.935*colour+.065*light)+.043*gleam;
        spec_rough=.328;
    }
    if(style==24) {
        // The opposite triple casement, seen in the smoked antireflective panel.
        vec3 r=normalize((mat4(1.)*vec4(reflect(-VIEW,NORMAL),0.)).xyz);
        vec3 w=world+r*((world.x-10.43)/max(.04,-r.x));
        float pane=abs(w.z+20.636);
        float glazing=(1.-smoothstep(.756,.925,pane))*(1.-smoothstep(.58,.725,abs(w.y-1.55)));
        float mullion=smoothstep(.006,.091,abs(pane-.292));
        lit=vec3(.008,.010,.013)+vec3(.012,.014,.017)*smoothstep(.76,1.85,world.y);
        lit+=vec3(.011,.013,.014)*glazing*(.38+.62*mullion);
    }
    if(style==25) lit=vec3(1.34,.92,.595)*(.88+.21*axis.y);
    if(style==26) lit=diffuse*(.36+.54*n.y+light*.4);
    if(style==16) {
        // Local specular detail from the opposite opening and island downlights.
        vec3 ray=(mat4(1.)*vec4(reflect(-VIEW,NORMAL),0.)).xyz;
        vec2 opening=world.xy+ray.xy*(3.78/max(.02,-ray.z));
        vec2 aperture=1.-smoothstep(vec2(.78,.68),vec2(1.02,1.04),abs(opening-vec2(12.29,1.22)));
        float bounce=aperture.x*aperture.y;
        float spots=0.;
        for(int i=0;i<3;i++) {
            vec3 to_spot=normalize(vec3(10.44,2.46,-12.34-float(i)*.695)-world);
            vec3 dr=ray-to_spot;
            spots+=exp(-dot(dr,dr)*330.);
        }
        float fresnel=pow(1.-abs(dot(NORMAL,VIEW)),3.);
        lit+=glaze*(vec3(.084,.081,.075)*bounce+vec3(.4,.33,.28)*spots)*(1.+2.*fresnel);
    }
    if(style==14) lit=vec3(3.9,1.52,.40);
    if(style==15) {
        vec3 p=world-vec3(13.75307,.2,-13.53607);
        float u=(p.x+p.z)*.7071;
        float d=(p.x-p.z)*.7071;
        float a=sin(u*37.+p.y*19.)*sin(d*44.-p.y*32.);
        lit=diffuse*(.43+.58*abs(axis.y)+.76*max(a,0.))*vec3(1.20,1.,.63);
    }
    if (style==9) {
        float variation=texture(finish,world.xz*.087).g;
        float stripe=sin(world.x*2.7+world.z*.19);
        lit=diffuse*(.84+.55*variation+.034*stripe)*vec3(.93,1.06,.87)*(.22+.26*light);
    }
    if (style==27) {
        float fleck=texture(finish,st*3.13).g;
        lit=tint*(.103+tex.g*2.04+fleck*1.59)*(.79+.33*axis.y+.20*axis.x);
        float leafmix=texture(finish,(world.xz*.87+world.y*vec2(.31,.43))*repeats).g;
        lit*=.48+2.86*leafmix;
        lit*=vec3(1.,.98,.86)*(.82+.21*smoothstep(-1.6,1.3,world.y));
    }
    if(style==31) {
        vec2 grain=vec2(world.y,(n.x>n.z ? -world.z : world.x));
        if(n.y>.72) grain=world.xz;
        vec3 timber=texture(finish,grain*vec2(.88,1.38)*repeats).rgb;
        float fibre=dot(timber,vec3(.5,.4,.1));
        diffuse=tint*gain*(.016+timber*vec3(1.,1.02,1.04))*(.83+.39*fibre);
        micro=.00136*fibre;
        spec_rough=.36+.16*fibre;
        lit=diffuse*light;
    }
    if(style==41) {
            float led_beam=exp(-3.3*abs(1.53-world.y));
            lit=diffuse*(.7*light+vec3(1.05,.75,.44)*(.36+.62*led_beam));
    }
    if(style==33) {
        // Viennese cane. Paired warp/weft strands interlace with two diagonals.
        vec2 cell=world.xz/.0115;
        vec2 footprint=fwidth(cell);
        float px=clamp(max(footprint.x,footprint.y)*.52,.012,.49);
        vec2 q=fract(cell)-.5;
        vec2 reed=abs(abs(q)-.415);
        vec2 band=1.-smoothstep(vec2(.056-px),vec2(.066+px),reed);
        vec2 diag=abs(fract(vec2(q.x+q.y,q.x-q.y))-.5);
        vec2 braid=1.-smoothstep(vec2(.079-px),vec2(.086+px),diag);
        float weave=max(max(band.x,band.y),max(braid.x,braid.y));
        float crown=max(max(band.x*.86,band.y),max(braid.x*.94,braid.y*.77));
        vec3 fibre=tint*(.85+.52*crown+.14*sin(3.14159*(cell.x+cell.y)));
        float far_mix=smoothstep(.15,.55,px);
        lit=mix(mix(vec3(.037,.016,.006),fibre,weave),tint*.92,far_mix)*gain*(.26+.78*light);
    }
    if (style==30) {
        float run=n.x>n.z ? -world.z : world.x;
        float rows=n.x>n.z ? world.x : -world.z;
        lit*=.86-.15*joint(run/.215,.039)-.19*joint(rows/.26,.024)+.07*sin(run*29.23);
    }
    if (style==28) {
        float grain=hash_cell(floor(world.xz*78.));
        float near_weight=1.-smoothstep(.006,.026,length(fwidth(world.xz)));
        lit=tint*vec3(1.,.993,.968)*(.76+4.9*(tex.r-.685)+near_weight*(grain-.5)*.78)*(.21+.264*light);
    }
    if (style==29) {
        bool high=world.z< -13.;
        float height=high ? (world.y-.691)/.397 : (world.y-.924)/.225;
        float strip=pow(fract(height+.002),3.);
        vec3 amber=vec3(1.03,.754,.485);
        lit=diffuse*amber*(.52+.49*light+.35*strip+.07*axis.y);
    }
    if(style==1 && world.x>9.38 && world.x<11.06 && abs(world.y)<.02) {
        vec2 q=abs(world.xz-vec2(10.218,-11.9987))-vec2(.7,.006);
        float contact=length(max(q,vec2(0.)));
        lit*=1.-.56*exp(-contact*35.);
    }
    if(metal>0.0) lit*=.28+.28*edge;
    // Surface-gradient bump in view space, using the filtered material grain.
    vec3 px=dFdx(VERTEX),py=dFdy(VERTEX);
    vec3 a=cross(py,NORMAL),b=cross(NORMAL,px);
    float determinant=dot(px,a);
    vec3 slope=sign(determinant)*(a*dFdx(micro)+b*dFdy(micro))/max(abs(determinant),1.e-10);
    NORMAL=normalize(NORMAL-slope/(1.+3.*length(slope)));
    vec3 dir=normalize((mat4(1.)*vec4(reflect(-VIEW,NORMAL),0.)).xyz);
    float grazing=pow(1.-clamp(dot(NORMAL,VIEW),0.,1.),4.);
    if(style==1 || style==39 || style==10 || style==11 || style==35 || style==34 || style==31 || style==24) {
        // Soft, parallax-correct window highlights from the garden sliders and kitchen casement.
        float blur=spec_rough*spec_rough*2.4+.015;
        vec3 hit=world+dir*((5.09-world.x)/min(-.0001,dir.x));
        float distance_x=min(abs(hit.z+12.2265),abs(hit.z+15.5278));
        float grid=abs(abs(hit.z+13.877)-1.65);
        float garden=(1.-smoothstep(.59-blur,.65+blur,distance_x))*(1.-smoothstep(.88-blur,.98+blur,abs(hit.y-1.09)));
        garden*=smoothstep(.0,.038+blur,grid)*step(dir.x,-.01);
        vec3 hit2=world+dir*((10.25+world.z)*-1./max(.0001,dir.z));
        float pane=(1.-smoothstep(.72-blur,.82+blur,abs(hit2.x-12.418)))*(1.-smoothstep(.4-blur,.49+blur,abs(hit2.y-1.56)));
        pane*=smoothstep(.0,.045+blur,abs(abs(hit2.x-12.418)-.285))*step(.01,dir.z);
        vec3 hit3=world+dir*((-22.66-world.z)/min(-.0001,dir.z));
        float lounge=(1.-smoothstep(.81-blur,1.+blur,abs(hit3.x-12.56)))*(1.-smoothstep(.5-blur,.69+blur,abs(hit3.y-1.45)))*step(dir.z,-.01);
        float reflection=mix(.077,.39,grazing)*(1.-.84*spec_rough)*(style==35 ? .36 : 1.);
        if(style==35 || style==11 || style==24) reflection*=1.32;
        float windows=(garden+pane+float(world.z< -17.)*lounge)*(style==24 ? .19 : 1.);
        lit+=windows*vec3(.81,.914,1.)*reflection;
    }
    if(style==20 || style==21 || style==22) lit+=diffuse*grazing*.14;
    if(style==1 || style==31 || style==34 || style==40 || style==41 || style==36 || style==10) {
        float flare=max(0.,dot(dir,normalize(early ? vec3(-.78,.45,.57) : vec3(-1.,.94,3.1))));
        lit+=vec3(1.,.86,.66)*sun*pow(flare,48.)*(.44+grazing);
    }
    ALBEDO=diffuse;
    float exterior=max(1.-smoothstep(4.96,5.2,world.x),max(smoothstep(-10.2,-9.96,world.z),smoothstep(22.54,22.94,-world.z)));
    if(style==3 || style==30 || style==9 || style==28) exterior=1.;
    if(style!=27) lit*=1.-.37*exterior;
    float haze=1.-exp(-.00215*max(distance(eye,world)-12.,0.));
    float peak=max(max(lit.r,lit.g),lit.b);
    if(peak>1.0 && style!=7) lit*=(1.+(peak-1.)/(1.+.42*(peak-1.)))/peak;
    EMISSION=mix(max(lit,vec3(0.)),vec3(.48,.57,.67),haze);
    ROUGHNESS=spec_rough;
    SPECULAR=.43;
    if(style==16) {
        ROUGHNESS=mix(.82,sheen,glaze);
        SPECULAR=mix(.16,.64,glaze);
    }
    if (style==11 || style==12) SPECULAR=.46;
    METALLIC=metal;
    if(style==17 || style==18) {
        vec3 r=normalize((mat4(1.)*vec4(reflect(-VIEW,NORMAL),0.)).xyz);
        float ao=clamp(dot(light,vec3(.31,.53,.16)),.14,1.1);
        if(style==17) {
            // Polished chrome. Supplement the local probe with the window immediately behind the tap.
            vec3 env=mix(vec3(.245,.241,.234),vec3(.39,.405,.42),smoothstep(-.40,-.22,r.y));
            env+=vec3(.31,.33,.35)*smoothstep(.06,.32,abs(r.x+.07))*(1.-smoothstep(.34,.59,abs(r.x+.07)));
            env*=.12+.88*smoothstep(.02,.07,abs(r.y-.035));
            env*=.22+.78*smoothstep(.045,.125,abs(r.x+.46));
            env*=.34+.66*smoothstep(.04,.12,abs(r.z+.64));
            vec2 win=world.xy+r.xy*(-10.08-world.z)/max(r.z,.0001);
            vec2 opening=1.-smoothstep(vec2(.78,.418),vec2(.82,.46),abs(win-vec2(12.4185,1.56)));
            float frame=smoothstep(.034,.061,abs(abs(win.x-12.4185)-.286));
            env+=vec3(1.48,1.52,1.55)*opening.x*opening.y*frame*step(.0,r.z);
            env+=vec3(.91,.92,.95)*(1.-smoothstep(.013,.072,abs(r.x-.46)));
            env+=vec3(.45,.44,.42)*smoothstep(.48,.65,r.y);
            ALBEDO=tint*.62;
            EMISSION=env*(.53+.32*ao);
        } else {
            // Fine linear hairline finish on the pan, divider and lip.
            vec3 an=abs(normalize(axis));
            float across=an.y>.66 ? world.z : world.y;
            float along=an.z>.66 ? world.x : world.z;
            if(an.y>.66) along=world.x;
            vec2 uv=vec2(along*6.,across*1850.);
            vec2 p=floor(uv);
            float v=fract(uv.x);
            float grainline=mix(hash_cell(p),hash_cell(p+vec2(1.,0.)),v)-.5;
            grainline*=1.-smoothstep(.72,4.,fwidth(across)*1850.);
            float stripe=exp(-5.*pow(abs(r.x-.18),2.))+.55*exp(-20.*pow(abs(r.x+.65),2.));
            float glint=.145+.28*stripe+.095*r.y+.11*grainline;
            ALBEDO=tint*(.61+.12*grainline);
            EMISSION=vec3(.96,.985,1.)*glint*(.27+.79*ao);
            ROUGHNESS=.35+.095*grainline;
        }
    }

    if (metal>.0 && style!=17 && style!=18) {
        float highlights=.14+.36*smoothstep(-.4,.48,dir.y)+.54*exp(-abs(dir.y-.22)*10.);
        EMISSION+=metal*tint*highlights*(.24+.55*min(1.,intensity));
    }
    color=vec4(displayColor(EMISSION),1.);
}
