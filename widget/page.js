/* Copy button for the widget install page (a file, so the Content-Security-Policy can forbid inline scripts). */
(function(){
  var code=null, b=document.getElementById("copy"), m=document.getElementById("msg");
  fetch("whats-the-score.js",{cache:"no-cache"}).then(function(r){return r.text();}).then(function(t){code=t;}).catch(function(){});
  function fallback(t){
    var a=document.createElement("textarea");a.value=t;a.setAttribute("readonly","");a.style.position="fixed";a.style.opacity="0";
    document.body.appendChild(a);a.select();a.setSelectionRange(0,t.length);var ok=false;try{ok=document.execCommand("copy");}catch(e){}
    a.remove();return ok;
  }
  b.addEventListener("click",function(){
    if(!code){m.style.color="#f87171";m.textContent="Still loading. Try again in a second.";return;}
    var done=function(){m.style.color="#4ade80";m.textContent="Copied. Now paste it in Scriptable.";};
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(code).then(done,function(){if(fallback(code))done();else{m.style.color="#f87171";m.textContent="Couldn’t copy. Use “Open the code” below.";}});
    else if(fallback(code))done();
  });
})();
