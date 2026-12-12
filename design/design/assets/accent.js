/* Culoarea evenimentului: implicit ultraviolet, sau cea salvată pentru evenimentul ales. */
(function(){
  var DEF='#7B5CFF', q=new URLSearchParams(location.search), acc=q.get('accent'), ev=null;
  try{ev=JSON.parse(localStorage.getItem('hubstage.event')||'null')}catch(e){}
  if(acc&&!acc.startsWith('#'))acc='#'+acc;
  acc=acc||(ev&&ev.accent)||DEF;
  document.documentElement.style.setProperty('--accent',acc);
  window.HUBSTAGE={accent:acc,event:ev,setEvent:function(e){localStorage.setItem('hubstage.event',JSON.stringify(e))}};
  document.addEventListener('DOMContentLoaded',function(){
    if(!ev)return;
    var p=document.querySelector('header .ev');
    if(p&&ev.name){var b=p.querySelector('b');if(b)b.textContent=ev.name;
      var t=[].slice.call(p.childNodes).find(function(n){return n.nodeType===3&&n.textContent.trim()});
      if(t&&ev.meta)t.textContent=ev.meta;}
  });
})();
