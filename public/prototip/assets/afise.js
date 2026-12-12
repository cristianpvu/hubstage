/* Afișe demo, desenate în CSS. Fiecare are culoarea extrasă din afiș (accent) și paleta lui. */
window.AFISE = [
  { id:'vienna', name:'Best of Vienna', meta:'Sala Palatului · 16 dec', date:'16.12.2026', venue:'Sala Palatului', city:'București',
    accent:'#7B5CFF', palette:['#7B5CFF','#1B1240','#F3EEF5','#C9B8FF'], sold:78, gross:'762.440', tickets:'3.112 / 4.000', status:'vânzare', alerts:1,
    art:`<div class="ps ps-vienna"><i class="r1"></i><i class="r2"></i><i class="r3"></i>
      <small>SALA PALATULUI · 16.12</small><h3>Best of<br>Vienna</h3><p>Johann Strauss Ensemble</p></div>` },
  { id:'gala', name:'Gala de Crăciun', meta:'Ateneul Român · 22 dec', date:'22.12.2026', venue:'Ateneul Român', city:'București',
    accent:'#F2384A', palette:['#F2384A','#5C0E1A','#FFE9D6','#FFB703'], sold:94, gross:'318.600', tickets:'752 / 800', status:'vânzare', alerts:0,
    art:`<div class="ps ps-gala"><i class="s1"></i><i class="s2"></i><i class="s3"></i>
      <small>ATENEUL ROMÂN · 22.12</small><h3>Gala de<br>Crăciun</h3><p>Corul și Orchestra Lyra</p></div>` },
  { id:'jazz', name:'Jazz în Parc', meta:'Parcul Tineretului · 6 iun', date:'06.06.2027', venue:'Parcul Tineretului', city:'București',
    accent:'#12A877', palette:['#12A877','#073B2A','#F6E27A','#FFF8E7'], sold:31, gross:'214.300', tickets:'2.480 / 8.000', status:'presale', alerts:0,
    art:`<div class="ps ps-jazz"><i class="sun"></i><i class="st"></i>
      <small>PARCUL TINERETULUI · 6–8 IUN</small><h3>Jazz<br>în Parc</h3><p>3 zile · 18 trupe</p></div>` },
  { id:'nopti', name:'Nopți Albe', meta:'Romexpo · 28 feb', date:'28.02.2027', venue:'Romexpo, Pavilion B2', city:'București',
    accent:'#3D6BFF', palette:['#3D6BFF','#050A24','#9FFFF5','#FFFFFF'], sold:56, gross:'498.750', tickets:'6.650 / 12.000', status:'vânzare', alerts:2,
    art:`<div class="ps ps-nopti"><i class="grid"></i><i class="beam"></i>
      <small>ROMEXPO B2 · 28.02</small><h3>Nopți<br>Albe</h3><p>techno · 22:00 – 08:00</p></div>` },
  { id:'rapsodia', name:'Rapsodia Live', meta:'Sala Polivalentă · 14 feb', date:'14.02.2027', venue:'Sala Polivalentă', city:'Cluj-Napoca',
    accent:'#FF6B1A', palette:['#FF6B1A','#1A0B05','#FFD6B8','#FFFFFF'], sold:12, gross:'61.200', tickets:'540 / 4.500', status:'presale', alerts:0,
    art:`<div class="ps ps-rapsodia"><i class="blk"></i>
      <small>SALA POLIVALENTĂ · 14.02</small><h3>Rap&shy;sodia<br>Live</h3><p>Turneul „Acasă”</p></div>` },
];

/* stilurile afișelor, comune pentru login, listă și adăugare */
(function(){
  var css = `
  .ps{position:absolute;inset:0;padding:22px;display:flex;flex-direction:column;overflow:hidden;color:#fff;font-family:"Big Shoulders Display",sans-serif}
  .ps small{font-family:Figtree,sans-serif;font-size:10.5px;font-weight:600;letter-spacing:.06em;opacity:.85;position:relative}
  .ps h3{font-weight:900;font-size:64px;line-height:.82;margin-top:auto;position:relative;letter-spacing:-.01em}
  .ps p{font-family:Figtree,sans-serif;font-size:12.5px;font-weight:500;margin-top:10px;opacity:.85;position:relative}
  .ps i{position:absolute;display:block}
  .ps-vienna{background:radial-gradient(120% 80% at 80% 10%,#9C84FF,#7B5CFF 35%,#2A1A6E 75%,#1B1240)}
  .ps-vienna .r1,.ps-vienna .r2,.ps-vienna .r3{border-radius:50%;border:1.5px solid rgba(243,238,245,.55);right:-60px;top:-40px}
  .ps-vienna .r1{width:220px;height:220px}.ps-vienna .r2{width:300px;height:300px;right:-100px;top:-80px;opacity:.6}.ps-vienna .r3{width:380px;height:380px;right:-140px;top:-120px;opacity:.35}
  .ps-gala{background:linear-gradient(170deg,#F2384A,#B11730 60%,#5C0E1A)}
  .ps-gala .s1,.ps-gala .s2,.ps-gala .s3{width:70px;height:70px;background:#FFE9D6;clip-path:polygon(50% 0,61% 39%,100% 50%,61% 61%,50% 100%,39% 61%,0 50%,39% 39%)}
  .ps-gala .s1{right:26px;top:46px}.ps-gala .s2{width:34px;height:34px;right:110px;top:110px;background:#FFB703}.ps-gala .s3{width:22px;height:22px;right:40px;top:150px;opacity:.7}
  .ps-gala h3{color:#FFE9D6}
  .ps-jazz{background:#12A877}
  .ps-jazz .sun{width:170px;height:170px;border-radius:50%;background:#F6E27A;right:-30px;top:40px}
  .ps-jazz .st{inset:auto 0 0 0;height:46%;background:repeating-linear-gradient(0deg,#073B2A 0 6px,transparent 6px 14px);opacity:.35}
  .ps-jazz h3{color:#FFF8E7}
  .ps-nopti{background:#050A24}
  .ps-nopti .grid{inset:0;background-image:linear-gradient(rgba(61,107,255,.35) 1px,transparent 1px),linear-gradient(90deg,rgba(61,107,255,.35) 1px,transparent 1px);background-size:26px 26px;mask-image:linear-gradient(to top,#000 10%,transparent 75%);-webkit-mask-image:linear-gradient(to top,#000 10%,transparent 75%)}
  .ps-nopti .beam{width:140%;height:120px;left:-20%;top:30%;background:linear-gradient(90deg,transparent,#3D6BFF,#9FFFF5,#3D6BFF,transparent);filter:blur(26px);opacity:.75;transform:rotate(-14deg)}
  .ps-nopti h3{color:#9FFFF5}
  .ps-rapsodia{background:#FF6B1A;color:#1A0B05}
  .ps-rapsodia .blk{left:22px;right:22px;top:60px;height:38%;background:#1A0B05;border-radius:4px}
  .ps-rapsodia h3{font-size:70px}
  `;
  var s=document.createElement('style'); s.textContent=css; document.head.appendChild(s);
})();
