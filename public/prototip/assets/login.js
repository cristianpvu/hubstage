/* Ciclul de culori pentru login: trece lin prin culori de eveniment și scrie --accent la fiecare cadru.
   Animațiile citesc culoarea curentă din window.LOGIN.rgb(). */
(function(){
  /* Fiecare culoare stă HOLD ms, apoi trece în FADE ms spre următoarea. Interpolare în OKLab:
     drum direct între culori, fără nuanțe intermediare care „sar” și cu viteză percepută constantă. */
  var PAL=['#7B5CFF','#3D6BFF','#00B3C7','#12A877','#FF6B1A','#F2384A','#FF4F8B'];
  var HOLD=4000, FADE=2600, reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
  function h2r(h){return [1,3,5].map(function(i){return parseInt(h.slice(i,i+2),16)/255})}
  function lin(c){return c<=.04045?c/12.92:Math.pow((c+.055)/1.055,2.4)}
  function gam(c){c=Math.max(0,Math.min(1,c));return c<=.0031308?c*12.92:1.055*Math.pow(c,1/2.4)-.055}
  function toLab(rgb){var r=lin(rgb[0]),g=lin(rgb[1]),b=lin(rgb[2]);
    var l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b),m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b),s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
    return [.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.428592205*m+.4505937099*s,.0259040371*l+.7827717662*m-.808675766*s]}
  function fromLab(L){var l=Math.pow(L[0]+.3963377774*L[1]+.2158037573*L[2],3),m=Math.pow(L[0]-.1055613458*L[1]-.0638541728*L[2],3),s=Math.pow(L[0]-.0894841775*L[1]-1.291485548*L[2],3);
    return [gam(4.0767416621*l-3.3077115913*m+.2309699292*s)*255,gam(-1.2684380046*l+2.6097574011*m-.3413193965*s)*255,gam(-.0041960863*l-.7034186147*m+1.707614701*s)*255]}
  var LAB=PAL.map(function(h){return toLab(h2r(h))});
  var rgbNow=fromLab(LAB[0]),root=document.documentElement;
  function hex(c){return '#'+c.map(function(v){return Math.round(v).toString(16).padStart(2,'0')}).join('')}
  var t0=performance.now(),cyc=HOLD+FADE;
  function frame(now){
    var el=Math.max(0,now-t0)%(cyc*PAL.length),i=Math.min(PAL.length-1,Math.floor(el/cyc)),p=el-i*cyc;
    var t=p<HOLD?0:(p-HOLD)/FADE;t=.5-.5*Math.cos(Math.PI*t);
    var A=LAB[i],B=LAB[(i+1)%PAL.length];
    try{rgbNow=fromLab([A[0]+(B[0]-A[0])*t,A[1]+(B[1]-A[1])*t,A[2]+(B[2]-A[2])*t]);
    root.style.setProperty('--accent',hex(rgbNow));}
    finally{if(!reduce)requestAnimationFrame(frame);} /* un cadru greșit nu mai oprește ciclul */
  }
  requestAnimationFrame(frame);
  window.LOGIN={rgb:function(){return rgbNow},reduce:reduce,
    tint:function(c,k,a){var m=c.map(function(v){return v+(255-v)*k});return 'rgba('+m.map(Math.round).join(',')+','+a+')'}};
})();

/* panoul din stânga, comun tuturor variantelor */
document.addEventListener('DOMContentLoaded',function(){
  var s=document.querySelector('.side');if(!s||s.children.length)return;
  s.innerHTML='<div class="logo">HUB<span class="st">STAGE</span></div>'+
  '<form class="form" onsubmit="location.href=\'evenimente.html\';return false">'+
  '<h1>Intră în cont</h1><p class="lead">Vânzările, taxele și deconturile tuturor evenimentelor tale, într-un singur loc.</p>'+
  '<div class="fld"><label for="em">Email</label><input class="in" id="em" type="email" autocomplete="email"></div>'+
  '<div class="fld"><label for="pw">Parolă <a href="#">Ai uitat parola?</a></label><input class="in" id="pw" type="password" autocomplete="current-password"></div>'+
  '<button class="btn" type="submit">Intră în cont</button><div class="or">sau</div>'+
  '<a class="btn ghost" href="evenimente.html"><span class="g"></span>Continuă cu Google</a>'+
  '<p class="sm" style="margin-top:6px">Organizezi primul eveniment? <a href="eveniment-nou.html">Creează un cont</a></p></form>';
});

/* canvas helper: retina + resize */
function setupCanvas(cv,draw){
  var ctx=cv.getContext('2d'),W=0,H=0,dpr=Math.min(2,window.devicePixelRatio||1);
  function fit(){var r=cv.getBoundingClientRect();W=r.width;H=r.height;cv.width=W*dpr;cv.height=H*dpr;ctx.setTransform(dpr,0,0,dpr,0,0)}
  fit();addEventListener('resize',fit);
  var t0=performance.now();
  function loop(now){try{draw(ctx,W,H,Math.max(0,now-t0)/1000,window.LOGIN.rgb())}finally{if(!window.LOGIN.reduce)requestAnimationFrame(loop)}}
  requestAnimationFrame(loop);
}
