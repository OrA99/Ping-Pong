/* Runs in <head> before first paint (a file, not inline, so the Content-Security-Policy can forbid inline scripts). */
/* Right after a hub switch, show the "Switching to …" screen from the first paint (app.js fades it out). */
/* The hub name is shown from that first paint too (through --swn, before app.js fills the element), and the
   ball keeps its bounce phase across the reload (--swd), so nothing on that screen jumps. */
try{var sw=sessionStorage.getItem("ppsw");if(sw!=null){var de=document.documentElement;de.classList.add("hubsw");
  de.style.setProperty("--swn",JSON.stringify(sw.replace(/[\\"\n\r]/g,"")));de.style.setProperty("--swd",-(Date.now()%1400)+"ms");}}catch(e){}
/* Apply the saved theme before first paint. */
try{var t=JSON.parse(localStorage.getItem("ppset")||"{}").theme;if(t==="dark"||t==="light")document.documentElement.setAttribute("data-theme",t);}catch(e){}
/* Home Screen app on iPhone: iOS can report a page height shorter than the screen (by the status
   bar height), leaving a black strip at the bottom. Then the full-screen layers take the screen height. */
(function(){
  var r=document.documentElement;
  /* iPhone / iPad only: on Android the screen height includes the system bars, so taking it made the
     layers taller than the window and cut off the bottom (the New match screen couldn't reach Start). */
  var ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
  if(ios)r.classList.add("ios");
  function fit(){
    var sa=ios&&(navigator.standalone===true||(window.matchMedia&&matchMedia("(display-mode: standalone)").matches));
    var land=innerWidth>innerHeight, h=land?Math.min(screen.width,screen.height):Math.max(screen.width,screen.height), gap=h-innerHeight;
    var on=sa&&gap>1&&gap<120;
    r.classList.toggle("fullh",on);
    /* Screen corner radius (points) so the gold frame on the court follows the rounded screen. */
    var H=Math.max(screen.width,screen.height), R={812:39,844:47,852:55,874:62,896:41,926:53,932:55,956:62,440:0}[H];
    if(R==null)R=H>=800?47:0;
    r.classList.toggle("app",sa&&R>0);
    if(sa)r.style.setProperty("--scr-r",R+"px");
    if(on)r.style.setProperty("--app-h",h+"px");
  }
  fit();addEventListener("resize",fit);addEventListener("orientationchange",function(){setTimeout(fit,300);});
})();
