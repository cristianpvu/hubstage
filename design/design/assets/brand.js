/* HubStage: logo „Treapta” (STAGE urcat pe o treaptă în culoarea evenimentului) + favicon HS care urmează culoarea. */
(function(){
  var css='.logo{display:inline-flex;align-items:baseline;white-space:nowrap;padding-top:.2em}'+
    '.logo .st{display:inline-block;position:relative;transform:translateY(-.2em);margin-left:.03em;text-box:trim-both cap alphabetic}'+
    '.logo .st::after{content:"";position:absolute;left:-.04em;right:-.04em;top:calc(100% + .03em);height:.17em;background:var(--accent);border-radius:.02em .02em 0 0}';
  var st=document.createElement('style');st.textContent=css;document.head.appendChild(st);

  var link=document.querySelector('link[rel="icon"]');
  if(!link){link=document.createElement('link');link.rel='icon';document.head.appendChild(link)}
  var cv=document.createElement('canvas');cv.width=cv.height=64;var c=cv.getContext('2d'),last='';

  function accent(){return getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()||'#7B5CFF'}
  function draw(force){
    var a=accent();if(a===last&&!force)return;last=a;
    c.clearRect(0,0,64,64);
    c.fillStyle='#120E16';c.beginPath();c.roundRect(0,0,64,64,14);c.fill();
    c.fillStyle='#F3EEF5';c.textBaseline='alphabetic';
    c.font='900 44px "Big Shoulders Display", Impact, sans-serif';
    c.fillText('H',8,51);
    var hw=c.measureText('H').width;
    c.fillText('S',8+hw+1,43);
    var sw=c.measureText('S').width;
    c.fillStyle=a;c.fillRect(8+hw-1,45,sw+4,7);
    link.href=cv.toDataURL('image/png');
  }
  function brand(){
    document.querySelectorAll('.logo').forEach(function(l){if(!l.querySelector('.st'))l.innerHTML='HUB<span class="st">STAGE</span>'});
  }
  function start(){
    brand();
    (document.fonts?document.fonts.ready:Promise.resolve()).then(function(){draw(true)});
    setInterval(draw,250); /* la login culoarea se schimbă continuu */
  }
  document.readyState==='loading'?document.addEventListener('DOMContentLoaded',start):start();
})();
