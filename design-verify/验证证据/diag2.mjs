const S = { bgBase:'#151517', cardFill:'#212123', ghostActive:'#43454a', layer3:'#353638', ghostHover:'#61666b' }
const H = { error:'#f25a5a', warn:'#f59e0b', success:'#22c55e', business:'#7aaaff', done:'#a78bfa' }
const PEER = { data:'#daf471', api:'#f5b8e6', tool:'#d2f9ec' }
const h2r=h=>{const n=parseInt(h.slice(1),16);return{r:(n>>16)&255,g:(n>>8)&255,b:n&255}}
const rl=c=>{const f=v=>{const s=v/255;return s<=0.04045?s/12.92:Math.pow((s+0.055)/1.055,2.4)};return 0.2126*f(c.r)+0.7152*f(c.g)+0.0722*f(c.b)}
const ct=(a,b)=>{const x=rl(a),y=rl(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05)}
const lin=v=>{const s=v/255;return s<=0.04045?s/12.92:Math.pow((s+0.055)/1.055,2.4)}
function lab(c){const r=lin(c.r),g=lin(c.g),b=lin(c.b);const X=(0.4124564*r+0.3575761*g+0.1804375*b)/0.95047,Y=(0.2126729*r+0.7151522*g+0.0721750*b)/1,Z=(0.0193339*r+0.1191920*g+0.9503041*b)/1.08883;const f=t=>t>0.008856?Math.cbrt(t):7.787*t+16/116;const fx=f(X),fy=f(Y),fz=f(Z);return{L:116*fy-16,a:500*(fx-fy),b:200*(fy-fz)}}
const dE=(p,q)=>{const a=lab(p),b=lab(q);return Math.sqrt((a.L-b.L)**2+(a.a-b.a)**2+(a.b-b.b)**2)}
const CVD={protan:[[0.152286,1.052583,-0.204868],[0.114503,0.786281,0.099216],[-0.003882,-0.048116,1.051998]],deutan:[[0.367322,0.860646,-0.227968],[0.280085,0.672501,0.047413],[-0.011820,0.042940,0.968881]],tritan:[[1.255528,-0.076749,-0.178779],[-0.078411,0.930809,0.147602],[0.004733,0.691367,0.303900]]}
function sim(c,k){const M=CVD[k],r=lin(c.r),g=lin(c.g),b=lin(c.b);const l=[M[0][0]*r+M[0][1]*g+M[0][2]*b,M[1][0]*r+M[1][1]*g+M[1][2]*b,M[2][0]*r+M[2][1]*g+M[2][2]*b];const e=v=>{const cl=Math.max(0,Math.min(1,v));const s=cl<=0.0031308?cl*12.92:1.055*Math.pow(cl,1/2.4)-0.055;return Math.round(s*255)};return{r:e(l[0]),g:e(l[1]),b:e(l[2])}}
const wd=(a,b)=>Math.min(dE(a,b),dE(sim(a,'protan'),sim(b,'protan')),dE(sim(a,'deutan'),sim(b,'deutan')),dE(sim(a,'tritan'),sim(b,'tritan')))
function hsl(h,s,l){s/=100;l/=100;const k=n=>(n+h/30)%12;const a=s*Math.min(l,1-l);const f=n=>l-a*Math.max(-1,Math.min(k(n)-3,Math.min(9-k(n),1)));return{r:Math.round(255*f(0)),g:Math.round(255*f(8)),b:Math.round(255*f(4))}}
const hx=c=>'#'+[c.r,c.g,c.b].map(v=>v.toString(16).padStart(2,'0')).join('')
const r2=n=>Math.round(n*100)/100
const rows=[]
for(let h=335;h<=365;h+=1){for(const s of[60,70,80,90,100]){for(let l=55;l<=95;l+=1){
 const c=hsl(h,s,l)
 const ms=Math.min(...Object.values(S).map(x=>ct(c,h2r(x))))
 const mh=Math.min(...Object.values(H).map(x=>wd(c,h2r(x))))
 const mp=Math.min(...Object.values(PEER).map(x=>wd(c,h2r(x))))
 const ch=wd(c,h2r('#adb2b8'))
 if(ms>=3&&mh>=15&&mp>=15) rows.push({hex:hx(c),h,s,l,ms,mh,mp,ch})
}}}
rows.sort((a,b)=>b.ms-a.ms)
console.log('全色相扫描(335-365) 满足 5表面≥3 + hostΔE≥15 + peerΔE≥15 的候选数 =',rows.length)
console.log('hex       H   S   L   minSurf  minHost  minPeer  chart')
for(const r of rows.slice(0,25)) console.log(`  ${r.hex} ${r.h} ${String(r.s).padStart(3)} ${String(r.l).padStart(2)}   ${String(r2(r.ms)).padStart(6)}  ${String(r2(r.mh)).padStart(6)}  ${String(r2(r.mp)).padStart(6)}  ${String(r2(r.ch)).padStart(6)}`)
