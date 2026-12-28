/* What’s the Score? (ping pong for now). Plain JavaScript, no build step. index.html loads this file. */
(function(){
  "use strict";
  var $=function(i){return document.getElementById(i)};
  function lget(k){try{return localStorage.getItem(k);}catch(e){return null;}}
  function lset(k,v){try{localStorage.setItem(k,v);}catch(e){}}
  function lj(k,d){try{var v=JSON.parse(localStorage.getItem(k)||"null");return v==null?d:v;}catch(e){return d;}}
  function el(tag,cls,txt){var e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e;}

  /* ---------- Per-phone settings (ppset) ---------- */
  /* set.ping ("Say “ping” first") was removed at the user's request (Dec 2026): it stays false, so
     commands work alone; a spoken "ping" before them is still understood. */
  var set={pts:11,every:5,wake:true,cmd:true,ping:false,one:true,hear:false,bo:1,theme:"system",eng:"vosk",flip:false,fmt:1,dec:"none",nbo:1,hw:"HORSE",hbo:1};
  var ss=lj("ppset",null);
  if(ss){
    if(ss.pts===21)set.pts=21;
    if([1,2,5].indexOf(ss.every)>-1)set.every=ss.every;
    if(ss.wake===false)set.wake=false;
    if(ss.cmd===false)set.cmd=false;
    if(ss.hear===true)set.hear=true;
    if(ss.one===false)set.one=false;
    if(ss.bo===3||ss.bo===5)set.bo=ss.bo;
    if(ss.theme==="dark"||ss.theme==="light")set.theme=ss.theme;
    /* The voice engine setting was removed (Dec 2026): Vosk always, the phone's engine only where Vosk can't run. */
    if(ss.flip===true)set.flip=true;
    /* FC: format (1 single match, 3 best of 3, 2 two legs) and what happens when it ends level. */
    if([1,2,3].indexOf(ss.fmt)>-1)set.fmt=ss.fmt;
    if(["none","etp","pen"].indexOf(ss.dec)>-1)set.dec=ss.dec;
    /* NBA 2K: a single game or a best of 3/5/7 series. */
    if([1,3,5,7].indexOf(ss.nbo)>-1)set.nbo=ss.nbo;
    /* HORSE: the word (HORSE, or PIG for a short game) and a single game or best of 3/5. */
    if(ss.hw==="PIG")set.hw="PIG";
    if([1,3,5].indexOf(ss.hbo)>-1)set.hbo=ss.hbo;
  }
  function saveSet(){lset("ppset",JSON.stringify(set));}

  /* Current game (S) and match (M). Neither is saved: only finished games are. */
  var S={a:0,b:0,first:0,over:false}, M=newM(), hist=[];
  /* A match has an id; games of best of 3/5 carry it in their own id ("<uid>-m<match id>-<3|5>"),
     so History can group them without a database change. */
  function newM(){return {w:[0,0],done:false,agg:[0,0],n:0,id:Date.now().toString(36)+Math.random().toString(36).slice(2,6)};}
  /* FC uses the same tag: "-3" best of 3, "-2" two legs. */
  function mOf(g){var m=/-m([a-z0-9]+)-([2357])$/.exec(g.id||"");return m?{id:m[1],bo:+m[2]}:null;}

  /* ---------- Data: players and finished games ----------
     Stored in the Supabase database (tables players and games, rows tagged with
     the hub). DB is what the app shows: the last copy loaded from the server
     ("base", also kept on the phone as an offline copy in ppcache) with the
     changes still waiting to be sent ("out", kept in ppout) applied on top.
     DB.players: id -> {name, wins, t, color}
     DB.games:   newest first, {id, p1, p2, n1, n2, a, b, t, kind, x}
     kind is the game: "pp" ping pong (older rows have none), "fc" FC, "nba" NBA 2K, "horse" HORSE (a/b letters taken); x holds an
     FC or NBA game's details: {pa, pb} penalties, et extra time, ot overtimes, c1/c2 clubs or teams. */
  /* The publishable key is meant to be public: what it can read and write is decided by the
     database's row level security (supabase/hubs.sql), per signed-in user and hub. */
  var cfg={
    url:"https://rckddekokaoxlxksnxus.supabase.co",
    key:"sb_publishable_WN666Ct3cvnS2ik2VjtFBg_ftEhgHgd",
    /* Sign-in providers turned on in Supabase › Authentication › Providers, besides email codes. */
    providers:[]
  };
  /* The current hub (playing group). Its data on this phone is kept under keys ending in ":<hub id>". */
  var sb=null, hub=String(lget("pphub")||"");
  function K(k){return k+":"+hub;}
  /* The game being played (per hub): "pp" ping pong or "fc" FC 27. Stats and New match can look at
     the other game for a moment (VK, or su.kind while New match is open): kind() is the one to count. */
  var KINDS=["pp","fc","nba","horse"], KNAME={pp:"Ping pong",fc:"FC 27",nba:"NBA 2K",horse:"HORSE"};
  function okKind(k){return KINDS.indexOf(k)>-1?k:"pp";}
  var GK=hub?okKind(lget(K("ppkind"))):"pp", VK=null, SK="pp";
  function FC(){return GK==="fc";}
  function NB(){return GK==="nba";}
  /* HORSE (Dec 2026): a shooting game; each half counts the letters that player has taken. */
  function HS(){return GK==="horse";}
  /* A console game (FC or NBA): scored live, ended with the Full time / Final button. */
  function SP(){return GK!=="pp";}
  function kind(){return VK||(su?su.kind:GK);}
  /* Basketball groups NBA 2K and HORSE (Dec 2026, at the user's request): the game switches show
     Ping pong / FC 27 / Basketball, and Basketball shows a second row with the two. BB is the
     basketball game picked last, which choosing Basketball goes back to. */
  function isBB(k){return k==="nba"||k==="horse";}
  var BB=isBB(GK)?GK:(isBB(lget("ppbb"))?lget("ppbb"):"nba");
  function setBB(k){if(isBB(k)){BB=k;lset("ppbb",k);}}
  /* Game switch rows: [[kind, label], ...] for the main row, with "bb" for Basketball. */
  var KROW=[["pp","Ping pong"],["fc","FC 27"],["bb","Basketball"]], BROW=[["nba","NBA 2K"],["horse","HORSE"]];
  var gMemo={r:null,k:"",v:[]};
  function G(){
    var k=kind();
    if(gMemo.r!==DB.games||gMemo.k!==k)gMemo={r:DB.games,k:k,v:DB.games.filter(function(g){return (g.kind||"pp")===k;})};
    return gMemo.v;
  }
  /* Who won a saved game: 0 first player, 1 second, -1 a draw (FC). Level after extra time: the penalties. */
  function gw(g){
    /* HORSE: a and b are letters taken, so the fewer wins. */
    if(g.kind==="horse")return g.a===g.b?-1:g.a<g.b?0:1;
    if(g.a!==g.b)return g.a>g.b?0:1;
    var x=g.x;if(x&&x.pa!=null&&x.pa!==x.pb)return x.pa>x.pb?0:1;
    return -1;
  }
  function wid(g){var w=gw(g);return w<0?null:w?g.p2:g.p1;}
  var dbState="connecting", dbErr="";
  var DB={players:{},games:[]}, sel=[null,null];
  var base={players:{},games:[]}, out=hub?lj(K("ppout"),[]):[], flushing=false, needFetch=false, seeded=false;
  if(!Array.isArray(out))out=[];
  function uid(){return Date.now().toString(36)+Math.random().toString(36).slice(2,8);}
  function clone(x){return JSON.parse(JSON.stringify(x));}
  function commit(){changed();}
  function online(){return dbState==="ready";}
  /* Why there are no players to show yet. */
  function dbMsg(){
    if(dbState==="none")return "Database not set up";
    if(dbState==="nohub")return "Create or join a hub first";
    if(dbState==="error")return "Can't reach the database"+(dbErr?" ("+dbErr+")":"");
    return "Connecting to the database…";
  }
  /* A change, applied to a copy of the data. The same objects are queued and sent. */
  function apply(o,D){
    var P=D.players;
    if(o.k==="addP")P[o.id]={name:o.name,wins:o.wins||0,t:o.t,color:o.color||""};
    else if(o.k==="col"){if(P[o.id])P[o.id].color=o.color;}
    else if(o.k==="ren"){if(P[o.id])P[o.id].name=o.name;}
    else if(o.k==="delP")delete P[o.id];
    else if(o.k==="win"){if(P[o.id])P[o.id].wins=Math.max(0,(P[o.id].wins||0)+o.d);}
    else if(o.k==="addG"){D.games=D.games.filter(function(g){return g.id!==o.g.id;});D.games.unshift(clone(o.g));D.games.sort(function(x,y){return y.t-x.t;});}
    else if(o.k==="delG")D.games=D.games.filter(function(g){return g.id!==o.id;});
    else if(o.k==="reset")Object.keys(P).forEach(function(id){P[id].wins=0;});
    else if(o.k==="clear")D.games=[];
    else if(o.k==="bulk"){
      o.players.forEach(function(r){P[r.id]={name:r.name,wins:r.wins||0,t:r.t};});
      o.wins.forEach(function(w){if(P[w[0]])P[w[0]].wins=(P[w[0]].wins||0)+w[1];});
      o.games.forEach(function(g){apply({k:"addG",g:g},D);});
    }
  }
  function rebuild(){DB=clone(base);out.forEach(function(o){apply(o,DB);});commit();}
  function saveOut(){if(hub)lset(K("ppout"),JSON.stringify(out));}
  function act(o){out.push(o);saveOut();apply(o,DB);commit();flush();}
  var api={
    addPlayer:function(name,color){var id=uid();act({k:"addP",id:id,name:name,wins:0,t:Date.now(),color:color||""});return id;},
    color:function(id,c){act({k:"col",id:id,color:c});},
    rename:function(id,name){act({k:"ren",id:id,name:name});},
    remove:function(id){act({k:"delP",id:id});},
    win:function(id,d){act({k:"win",id:id,d:d});},
    addGame:function(g,tag){g.id=uid()+(tag||"");act({k:"addG",g:{id:g.id,p1:g.p1,p2:g.p2,n1:g.n1,n2:g.n2,a:g.a,b:g.b,t:g.t,kind:g.kind||"pp",x:g.x||null}});return g.id;},
    delGame:function(id){act({k:"delG",id:id});},
    resetWins:function(){act({k:"reset"});},
    clearGames:function(){act({k:"clear"});}
  };
  function prow(id,r){var o={id:id,hub_id:hub,name:r.name,wins:r.wins||0,t:r.t||Date.now()};if(hasCol&&r.color)o.color=r.color;return o;}
  /* Player colors without a players.color column: one row per player in the games table, id
     "col-<player id>", color in n1, a = b = t = 0. They are read into the players and never
     shown as games. With the column (supabase.sql), the column is used instead. */
  var CROW="col-";
  function crow(id,c){return {id:CROW+id,hub_id:hub,p1:id,p2:id,n1:c,n2:"",a:0,b:0,t:0};}
  function grow(g){return {id:g.id,hub_id:hub,p1:g.p1,p2:g.p2,n1:String(g.n1||""),n2:String(g.n2||""),a:g.a,b:g.b,t:g.t,kind:okKind(g.kind),x:g.x||null};}
  /* Sends one change. Resolves to null, or the error. */
  function send(o){
    var P=sb.from("players"), G=sb.from("games"), q;
    if(o.k==="addP")q=P.upsert(prow(o.id,o));
    else if(o.k==="ren")q=P.update({name:o.name}).eq("id",o.id);
    else if(o.k==="mvc"){
      /* Move one hidden color row into players.color, then delete the row. */
      return Promise.resolve(o.color&&HEX[o.color]?P.update({color:o.color}).eq("id",o.id):{error:null})
        .then(function(r){return r.error?r.error:G.delete().eq("id",CROW+o.id).then(function(x){return x.error||null;});},function(e){return e||{message:"network"};});
    }
    else if(o.k==="col")q=hasCol?P.update({color:o.color}).eq("id",o.id):G.upsert(crow(o.id,o.color));
    else if(o.k==="delP")q=P.delete().eq("id",o.id).then(function(r){return r.error?r:G.delete().eq("id",CROW+o.id);});
    else if(o.k==="win")q=sb.rpc("add_win",{pid:o.id,d:o.d});
    else if(o.k==="addG")q=G.upsert(grow(o.g));
    else if(o.k==="delG")q=G.delete().eq("id",o.id);
    else if(o.k==="reset")q=P.update({wins:0}).eq("hub_id",hub);
    else if(o.k==="clear")q=G.delete().eq("hub_id",hub).not("id","like",CROW+"%");
    else if(o.k==="bulk"){
      return Promise.resolve(o.players.length?P.upsert(o.players.map(function(r){return prow(r.id,r);})):{error:null})
        .then(function(r){if(r.error)return r.error;return o.games.length?G.upsert(o.games.map(grow)):{error:null};})
        .then(function(r){
          if(r&&r.error)return r.error;
          var chain=Promise.resolve(null);
          o.wins.forEach(function(w){chain=chain.then(function(e){return e||sb.rpc("add_win",{pid:w[0],d:w[1]}).then(function(x){return x.error;});});});
          return chain;
        });
    }
    else return Promise.resolve(null);
    return Promise.resolve(q).then(function(r){return r.error||null;},function(e){return e||{message:"network"};});
  }
  function isNet(e){return !e.code||/fetch|network|load failed|timed? ?out|offline/i.test(String(e.message||""));}
  /* Sends waiting changes in order. Stops on a network error and retries later. */
  function flush(){
    if(flushing||!sb||!hub||!me||!out.length)return;
    flushing=true;
    send(out[0]).then(function(e){
      flushing=false;
      if(e&&isNet(e)){netDown=true;status();render();setTimeout(flush,5000);return;}
      if(netDown){netDown=false;render();}
      /* No color column yet (supabase.sql not updated): keep colors on this phone, send the rest. */
      if(e&&e.code==="42703"&&hasCol){noColorCol();flush();return;}
      var o=out.shift();saveOut();
      if(e){dbErr=String(e.code||"");setSync("A change was refused by the database ("+(e.message||e.code)+").");needFetch=true;}
      else apply(o,base);
      if(out.length)flush();
      else if(needFetch)fetchAll();
      status();
    });
  }
  function status(){
    if(dbState==="none")return setSync("Not set up. Add the Supabase URL and key to index.html.");
    if(out.length)return setSync("Offline. "+out.length+(out.length===1?" change":" changes")+" will sync when back online.");
    if(dbState==="ready")setSync(offline?"Offline. Showing the last saved copy.":"Synced");
  }
  var offline=false, netDown=false;
  /* Loads both tables. Skipped while changes are being sent, then done after. */
  function fetchAll(){
    if(!sb||!hub||!me)return;
    if(flushing||out.length){needFetch=true;flush();return;}
    needFetch=false;
    Promise.all([
      sb.from("players").select(hasCol?"id,name,wins,t,color":"id,name,wins,t").eq("hub_id",hub),
      sb.from("games").select("id,p1,p2,n1,n2,a,b,t,kind,x").eq("hub_id",hub).order("t",{ascending:false})
    ]).then(function(r){
      var e=r[0].error||r[1].error;
      if(e)throw e;
      if(flushing||out.length){needFetch=true;return;}
      var nb={players:{},games:[]};
      r[0].data.forEach(function(x){nb.players[x.id]={name:String(x.name||"?"),wins:+x.wins||0,t:+x.t||0,color:x.color?String(x.color):""};});
      var crs={}, mv=[];
      nb.games=r[1].data.filter(function(x){if(String(x.id).indexOf(CROW)===0){crs[x.p1]=String(x.n1||"");return false;}return true;})
        .map(function(x){return {id:x.id,p1:x.p1,p2:x.p2,n1:String(x.n1||""),n2:String(x.n2||""),a:+x.a||0,b:+x.b||0,t:+x.t||0,kind:okKind(x.kind),x:x.x&&typeof x.x==="object"?x.x:null};});
      Object.keys(nb.players).forEach(function(id){if(!nb.players[id].color&&crs[id])nb.players[id].color=crs[id];});
      /* Once the players.color column exists, colors stored as hidden rows move into it. */
      if(hasCol)Object.keys(crs).forEach(function(id){mv.push([id,nb.players[id]?nb.players[id].color:""]);});
      base=nb;lset(K("ppcache"),JSON.stringify({players:nb.players,games:nb.games}));
      dbState="ready";offline=false;dbErr="";
      rebuild();status();upColors();
      mv.forEach(function(x){act({k:"mvc",id:x[0],color:x[1]});});
    }).catch(function(e){
      if(e&&e.code==="42703"&&hasCol){noColorCol();fetchAll();return;}
      dbErr=e&&e.code?String(e.code):"";
      offline=true;
      if(dbState!=="ready"){dbState="error";selSig="";render();setSync("Can't reach the database"+(dbErr?" ("+dbErr+")":"")+".");}
      else status();
    });
  }
  /* ---------- Accounts and hubs ----------
     Sign-in is Supabase Auth: a one-time code sent by email, or Apple / Google (cfg.providers).
     The session is kept by supabase-js in localStorage and refreshed by it. Each user belongs to
     hubs (playing groups); the database lets them see only their hubs' players and games.
     Switching hub reloads the page, so every per-hub variable starts clean. */
  var me=null, prof={name:""}, hubs=lj("pphubs",[]), people=[], myRole="", dataOn=false;
  if(!Array.isArray(hubs))hubs=[];
  var AUTH_KEY="sb-"+cfg.url.replace(/^https:\/\//,"").split(".")[0]+"-auth-token";
  function hasSession(){return !!lget(AUTH_KEY);}
  function curHub(){for(var i=0;i<hubs.length;i++)if(hubs[i].id===hub)return hubs[i];return null;}
  function hubName(){var h=curHub();return h?h.name:"";}
  function isOwner(){return myRole==="owner";}
  /* An invite link is <app>#join=<code>: the code stays in the fragment, so it never reaches a server log. */
  (function(){
    var m=/(?:^#|&)join=([A-Za-z0-9_-]{16,64})/.exec(location.hash||"");
    if(m){lset("ppjoin",JSON.stringify({c:m[1],t:Date.now()}));try{history.replaceState(null,"",location.pathname+location.search);}catch(e){}}
    /* The sign-in email and the Google return carry the invite as ?join= (see joinParam): sign-in can
       finish in another browser than the one that opened the invite (a messenger's in-app browser, then Safari). */
    var q=/[?&]join=([A-Za-z0-9_-]{16,64})/.exec(location.search||"");
    if(q){
      if(!lj("ppjoin",null))lset("ppjoin",JSON.stringify({c:q[1],t:Date.now()}));
      try{var sp=new URLSearchParams(location.search);sp.delete("join");var qs=sp.toString();history.replaceState(null,"",location.pathname+(qs?"?"+qs:"")+location.hash);}catch(e){}
    }
  })();
  /* The pending invite as "?join=<code>" for a sign-in return address, or "". */
  function joinParam(){var j=lj("ppjoin",null);return j&&j.c&&/^[A-Za-z0-9_-]{16,64}$/.test(j.c)?"?join="+j.c:"";}
  function joinCode(v){var m=/join=([A-Za-z0-9_-]{16,64})/.exec(v||"")||/^\s*([A-Za-z0-9_-]{16,64})\s*$/.exec(v||"");return m?m[1]:"";}
  /* After sign-in the URL may carry ?code= (Apple / Google) or #error=…: tidy it away. */
  function cleanUrl(){
    if(/[?&](code|error)=/.test(location.search)||/(^#|&)(error|access_token)=/.test(location.hash)){
      try{history.replaceState(null,"",location.pathname);}catch(e){}
    }
  }
  /* Opens another hub (or none: the app then asks to create or join one). */
  function goHub(id,name){
    lset("pphub",id||"");
    try{sessionStorage.setItem("ppquick","1");}catch(e){}
    /* Switching to a named hub: a short "Switching to Family" screen fades in over the app, stays
       through the reload (boot.js shows it before first paint) and fades out once the hub has loaded. */
    if(name){
      try{sessionStorage.setItem("ppsw",name);}catch(e){}
      document.documentElement.style.setProperty("--swd",-(Date.now()%1400)+"ms");
      $("hubSwN").textContent=name;
      var sc=$("setup").querySelector(".scr");if(sc&&!$("setup").hidden)sc.classList.add("leaving");
      $("hubSw").classList.add("on");
      setTimeout(function(){location.reload();},calm?0:260);
      return;
    }
    location.reload();
  }
  /* Everything this phone kept for the signed-in user (phone settings such as theme and voice stay). */
  function wipeLocal(){
    var ks=[];
    try{for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(/^pp(cache|out|sel|game):/.test(k)||k==="pphub"||k==="pphubs"||k==="ppjoin")ks.push(k);}}catch(e){}
    ks.forEach(function(k){try{localStorage.removeItem(k);}catch(e){}});
  }
  function startDb(){
    /* Show the offline copy at once, if this phone has one for this hub and is signed in. */
    var c=hub&&hasSession()?lj(K("ppcache"),null):null;
    if(c&&c.players){base={players:c.players,games:Array.isArray(c.games)?c.games:[]};dbState="ready";offline=true;rebuild();status();}
    else if(out.length){rebuild();}
    hubUi();
    /* A sign-in link tapped in the email opens the app with #access_token=…: keep it and clear the address bar. */
    var hashSes=null;
    if(/(^#|&)access_token=/.test(location.hash||"")){
      var hp=new URLSearchParams(location.hash.slice(1));
      if(hp.get("access_token")&&hp.get("refresh_token"))hashSes={access_token:hp.get("access_token"),refresh_token:hp.get("refresh_token")};
      try{history.replaceState(null,"",location.pathname+location.search);}catch(e){}
    }
    /* Apple / Google send people back with ?error_description=… when they cancel or something fails. */
    var oErr=null;
    var em=/[?&#]error_description=([^&#]*)/.exec(location.search+location.hash);
    if(em){try{oErr=decodeURIComponent(em[1].replace(/\+/g," "));}catch(e){oErr="Sign-in didn't finish.";}}
    loadProv();
    var sc=document.createElement("script");
    /* supabase-js 2.119.2, served from this site (no third-party script; see lib/README.md). */
    sc.src="lib/supabase.js";
    sc.onload=function(){
      try{sb=window.supabase.createClient(cfg.url,cfg.key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:"pkce",storageKey:AUTH_KEY}});}
      catch(e){dbErr="client";if(dbState!=="ready"){dbState="error";render();}setSync("Can't start the database client.");return;}
      sb.auth.onAuthStateChange(function(ev){
        /* Signed out here or in another tab, or the session could not be renewed. */
        if(ev==="SIGNED_OUT"&&me){me=null;wipeLocal();goHub("");}
      });
      /* Sends the sign-in emails. Its links carry a plain token, so the link can be pasted into the
         app (Home Screen app on iPhone) as well as tapped (opens Safari). Keeps no session itself. */
      try{mailer=window.supabase.createClient(cfg.url,cfg.key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,flowType:"implicit",storageKey:"pp-mailer"}});}catch(e){mailer=sb;}
      (hashSes?sb.auth.setSession(hashSes):sb.auth.getSession()).then(function(r){
        cleanUrl();
        var ses=r&&r.data&&r.data.session;
        if(!ses){showAuth(r&&r.error?authErr(r.error):oErr?"Sign-in didn't finish: "+oErr.slice(0,120)+". Try again.":"");return;}
        signedIn(ses.user);
      },function(){cleanUrl();if(hasSession()&&hub){offline=true;status();}else showAuth("No connection. Try again when you're online.");});
    };
    sc.onerror=function(){dbErr="offline";offline=true;if(dbState!=="ready"){dbState="error";render();setSync("Can't reach the database.");}else status();if(!hasSession())showAuth("No connection. Try again when you're online.");};
    document.head.appendChild(sc);
    /* Live updates can drop; also check every 20 seconds and when coming back. */
    setInterval(function(){if(document.visibilityState==="visible"){flush();fetchAll();}},20000);
    window.addEventListener("online",function(){flush();fetchAll();if(me&&!dataOn)loadHubs();});
    document.addEventListener("visibilitychange",function(){if(document.visibilityState==="visible"){flush();fetchAll();}});
  }
  function signedIn(u){
    me=u;
    hide("auth");
    loadHubs();
  }
  /* The user's hubs and name. Picks the hub to show; with none, asks to create or join one. */
  function loadHubs(){
    return Promise.all([sb.rpc("my_hubs"),sb.from("profiles").select("name").eq("id",me.id).maybeSingle()]).then(function(r){
      if(r[0].error)throw r[0].error;
      hubs=(r[0].data||[]).map(function(h){return {id:h.id,name:String(h.name),role:h.role,members:+h.members||1,player_id:h.player_id||null};});
      lset("pphubs",JSON.stringify(hubs));
      prof.name=r[1]&&r[1].data&&r[1].data.name?String(r[1].data.name):"";
      var cur=curHub();
      if(!cur){
        if(hub){wipeHub(hub);}
        if(hubs.length){goHub(hubs[0].id);return;}
        hub="";lset("pphub","");dbState="nohub";render();hubUi();openHub();checkJoin();return;
      }
      myRole=cur.role;hubUi();startData();loadPeople();checkJoin();
    }).catch(function(e){
      /* Offline: carry on with this phone's copy of the hub. */
      if(hub&&isNet(e)){offline=true;status();startData();return;}
      setSync("Can't load your hubs ("+(e&&(e.message||e.code)||"error")+").");
      if(!hub){dbState="error";dbErr=e&&e.code?String(e.code):"";render();}
    });
  }
  function wipeHub(id){["ppcache","ppout","ppsel","ppgame"].forEach(function(k){try{localStorage.removeItem(k+":"+id);}catch(e){}});}
  function startData(){
    if(dataOn||!hub)return;
    dataOn=true;
    var kick=null;
    function soon(){clearTimeout(kick);kick=setTimeout(fetchAll,300);}
    try{
      var f="hub_id=eq."+hub;
      sb.channel("pp-"+hub)
        .on("postgres_changes",{event:"*",schema:"public",table:"players",filter:f},soon)
        .on("postgres_changes",{event:"*",schema:"public",table:"games",filter:f},soon)
        .subscribe();
    }catch(e){}
    flush();fetchAll();
  }
  /* Members of the current hub (names, roles, which player each one is). */
  function loadPeople(){
    if(!sb||!hub||!me)return;
    sb.rpc("hub_people",{h:hub}).then(function(r){
      if(r.error)return;
      people=(r.data||[]).map(function(x){return {id:x.user_id,name:String(x.name||"Player"),role:x.role,pid:x.player_id||null,me:!!x.me};});
      people.forEach(function(x){if(x.me)myRole=x.role;});
      if(!$("hubP").hidden)renderHub();
      if(!$("stats").hidden&&tab==="players")renderStats();
      if(!$("settings").hidden)syncSettings();
    });
  }
  function personOf(pid){for(var i=0;i<people.length;i++)if(people[i].pid===pid)return people[i];return null;}
  /* Hub name in the menu and on the New match screen. */
  function hubUi(){
    var n=hubName();
    $("mHubN").textContent=n||"None yet";
    $("setupHub").textContent=n?n:"";
    $("setupHub").hidden=!n;
    $("setupHub").setAttribute("aria-label","Hub: "+n+". Change hub");
  }

  /* ---------- Sign-in screen ---------- */
  var aEmail="", aNext=0, aBusy=false, mailer=null;
  function aMsg(t,good){var m=$("aMsg");m.textContent=t||"";m.classList.toggle("good",!!good);}
  function aStep(n){$("aStep1").hidden=n!==1;$("aStep2").hidden=n!==2;}
  /* Apple / Google buttons show by themselves once a provider is turned on in Supabase:
     the project's public auth settings say which are on (cached for the next open). */
  var prov=lj("ppauthp",null)||cfg.providers, emailOpen=false;
  function authOpts(){
    var ap=prov.indexOf("apple")>-1, gg=prov.indexOf("google")>-1, any=ap||gg;
    $("aApple").hidden=!ap;$("aGoogle").hidden=!gg;
    /* With Apple or Google on, email is a fallback behind "Use email instead". */
    var em=!any||emailOpen;
    $("aEmailF").hidden=!em;$("aOr").hidden=!(any&&em);$("aUseEmail").hidden=em;
    $("aFine").textContent=any?(gg&&ap?"Sign in with your Apple or Google account.":"Sign in with your "+(ap?"Apple":"Google")+" account."):"No password: we email you a one-time sign-in link.";
  }
  function loadProv(){
    fetch(cfg.url+"/auth/v1/settings",{headers:{apikey:cfg.key}}).then(function(r){return r.ok?r.json():null;}).then(function(j){
      if(!j||!j.external)return;
      prov=["apple","google"].filter(function(p){return j.external[p]===true;});
      try{localStorage.setItem("ppauthp",JSON.stringify(prov));}catch(e){}
      authOpts();
    },function(){});
  }
  function standalone(){try{return navigator.standalone===true||matchMedia("(display-mode: standalone)").matches;}catch(e){return false;}}
  $("authInvCopy").addEventListener("click",function(){
    var j=lj("ppjoin",null);if(!j||!j.c)return;
    var v=location.origin+location.pathname+"#join="+j.c;
    function ok(){aMsg("Invite copied. Open the app from your Home Screen: Menu › Hub › Paste an invite link.",true);}
    function fb(){var t=el("textarea");t.value=v;t.setAttribute("readonly","");t.style.position="fixed";t.style.opacity="0";document.body.appendChild(t);
      try{t.select();t.setSelectionRange(0,v.length);document.execCommand("copy");ok();}catch(e){aMsg("Couldn’t copy. Use the link you were sent.");}t.remove();}
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(v).then(ok,fb);else fb();
  });
  $("aUseEmail").addEventListener("click",function(){emailOpen=true;authOpts();try{$("aEmail").focus();}catch(e){}});
  function showAuth(msg){
    authOpts();
    var j=lj("ppjoin",null);
    $("authLead").textContent=j?"You have an invite. Sign in to join the hub.":"Sign in to keep score with your groups.";
    /* An invite link opens in the browser, which has its own sign-in, never in the Home Screen app (iPhone).
       Someone already signed in there can copy the invite and paste it in the app instead. */
    $("authInv").hidden=!(j&&j.c&&!standalone());
    aStep(1);aMsg(msg||"");
    show("auth",$("aEmailF").hidden?($("aApple").hidden?"#aGoogle":"#aApple"):"#aEmail");
  }
  /* Plain words for the errors people can act on. */
  function authErr(e){
    var m=String(e&&e.message||""), st=e&&e.status;
    if(/email rate limit|over_email_send/i.test(m)||e&&e.code==="over_email_send_rate_limit")return "Too many sign-in emails were sent in the last hour (the free email service allows only a few). Try again in an hour.";
    if(st===429||/rate limit|too many/i.test(m))return "Too many tries. Wait a minute, then try again.";
    if(/not authorized|not allowed/i.test(m))return "Email sign-in isn't open for this address yet.";
    if(/expired|invalid|otp/i.test(m))return "That link has expired or was already used. Send a new email.";
    if(/fetch|network|load failed|offline/i.test(m)||!st&&!m)return "No connection. Try again when you're online.";
    if(/provider is not enabled|unsupported provider/i.test(m))return "That sign-in option isn't set up yet.";
    return m||"Something went wrong. Try again.";
  }
  function aLock(on){aBusy=on;["aSend","aVerify","aResend","aPaste","aApple","aGoogle"].forEach(function(id){$(id).disabled=on;});}
  function sendCode(email){
    if(!sb){aMsg("No connection. Try again when you're online.");return;}
    if(Date.now()<aNext){aMsg("You can ask for a new code in "+Math.ceil((aNext-Date.now())/1000)+" s.");return;}
    aLock(true);aMsg("Sending…",true);
    (mailer||sb).auth.signInWithOtp({email:email,options:{shouldCreateUser:true,emailRedirectTo:location.origin+location.pathname+joinParam(),
      /* A new account keeps the pending invite in its own data, so it's still there wherever sign-in finishes
         (a pasted link, a tapped link in another browser); checkJoin picks it up and clears it. */
      data:joinParam()?{join:lj("ppjoin",null).c}:undefined}}).then(function(r){
      aLock(false);
      if(r.error){aMsg(authErr(r.error));return;}
      aEmail=email;aNext=Date.now()+60000;
      $("aTo").textContent=email;$("aCode").value="";aStep(2);
      aMsg("Sent. It can take a minute to arrive.",true);
    },function(e){aLock(false);aMsg(authErr(e));});
  }
  $("aEmailF").addEventListener("submit",function(e){
    e.preventDefault();if(aBusy)return;
    var v=$("aEmail").value.trim().toLowerCase();
    if(!/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(v)){aMsg("Enter a full email address, like you@example.com.");return;}
    sendCode(v);
  });
  $("aStep2").addEventListener("submit",function(e){
    e.preventDefault();if(aBusy)return;
    verifyPasted($("aCode").value);
  });
  /* Accepts the link from the email (its token) or a code, if the email shows one. */
  var LINK_TYPES=["magiclink","signup","email","invite"];
  function verifyPasted(v){
    v=String(v||"").trim();
    var q=null, m=/[?&]token=([A-Za-z0-9_-]{10,200})/.exec(v), t=/[?&]type=([a-z_]+)/.exec(v);
    if(m)q={token_hash:m[1],type:t&&LINK_TYPES.indexOf(t[1])>-1?t[1]:"email"};
    else{var c=v.replace(/\D/g,"");if(c.length>=6&&c.length<=10&&/^[\d\s-]+$/.test(v))q={email:aEmail,token:c,type:"email"};}
    if(!q){aMsg(v?"That isn't the link from the email. Press and hold Log In, tap Copy Link, then Paste link.":"Paste the link from the email.");return;}
    aLock(true);aMsg("Checking…",true);
    sb.auth.verifyOtp(q).then(function(r){
      aLock(false);
      if(r.error||!r.data||!r.data.user){aMsg(authErr(r.error||{message:"invalid"}));return;}
      aMsg("");signedIn(r.data.user);
    },function(x){aLock(false);aMsg(authErr(x));});
  }
  $("aPaste").addEventListener("click",function(){
    if(!navigator.clipboard||!navigator.clipboard.readText){aMsg("Paste the link in the box below.");try{$("aCode").focus();}catch(e){}return;}
    navigator.clipboard.readText().then(function(t){$("aCode").value=t||"";verifyPasted(t);},function(){aMsg("Paste the link in the box below.");try{$("aCode").focus();}catch(e){}});
  });
  $("aBack").addEventListener("click",function(){aStep(1);aMsg("");try{$("aEmail").focus();}catch(e){}});
  $("aResend").addEventListener("click",function(){if(!aBusy&&aEmail)sendCode(aEmail);});
  ["apple","google"].forEach(function(p){
    $(p==="apple"?"aApple":"aGoogle").addEventListener("click",function(){
      if(!sb||aBusy){aMsg("No connection. Try again when you're online.");return;}
      aLock(true);
      sb.auth.signInWithOAuth({provider:p,options:{redirectTo:location.origin+location.pathname+joinParam()}}).then(function(r){
        if(r.error){aLock(false);aMsg(authErr(r.error));}
      },function(e){aLock(false);aMsg(authErr(e));});
    });
  });
  function pl(byAge){
    return Object.keys(DB.players).map(function(id){var p=DB.players[id];return {id:id,name:String(p.name),wins:p.wins||0,t:p.t||0};})
      .sort(byAge?function(x,y){return x.t-y.t||x.id.localeCompare(y.id);}:function(x,y){return x.name.localeCompare(y.name);});
  }
  /* ---------- Player colors ----------
     Each player has a color; their court side, cards and winner screen take it. All are deep
     enough for white text (4.5:1+); gold stays for serve and game point. Stored in players.color.
     Without that column they are stored as hidden rows in the games table (see crow), so they
     are shared all the same. Colors older versions kept on one phone (ppcol) are uploaded once. */
  var COLORS=[["red","#d7261e"],["black","#1b1e24"],["blue","#1f5fd1"],["green","#12804a"],["purple","#7a3fd6"],["orange","#c2410c"],["aqua","#0d7a78"]];
  var HEX={};COLORS.forEach(function(c){HEX[c[0]]=c[1];});
  /* "teal" was renamed "aqua" (the Vosk voice model has no word "teal"). */
  function ccol(c){return c==="teal"?"aqua":c;}
  var hasCol=true, lcol=lj("ppcol",{});
  if(!lcol||typeof lcol!=="object")lcol={};
  function saveLcol(){lset("ppcol",JSON.stringify(lcol));}
  function noColorCol(){
    hasCol=false;
    var add=[];
    out.forEach(function(o){if(o.k==="addP"&&o.color)add.push({k:"col",id:o.id,color:o.color});});
    out=out.concat(add);saveOut();rebuild();
  }
  /* Colors kept on this phone go to the database once it has the column. */
  function upColors(){
    var ks=Object.keys(lcol);if(!ks.length)return;
    ks.forEach(function(id){if(DB.players[id]&&!DB.players[id].color&&HEX[lcol[id]])api.color(id,lcol[id]);});
    lcol={};saveLcol();
  }
  function pcolor(id){var p=id&&DB.players[id], c=ccol((p&&p.color)||lcol[id]);return HEX[c]?c:"";}
  /* The colors two players play in: their own, else red and black; never the same twice. */
  function sideCols(a,b){var c0=pcolor(a)||"red", c1=pcolor(b)||"black";if(c0===c1)c1=c0==="black"?"red":"black";return [c0,c1];}
  var SC=["red","black"];
  function capw(s){return s.charAt(0).toUpperCase()+s.slice(1);}
  function setColor(id,c){
    if(!DB.players[id]||!HEX[c])return;
    api.color(id,c);
  }
  /* For a new player: the color fewest players have. */
  function freeColor(){
    var n={};COLORS.forEach(function(c){n[c[0]]=0;});
    Object.keys(DB.players).forEach(function(id){var c=pcolor(id);if(c)n[c]++;});
    var best=COLORS[2][0];COLORS.slice(2).concat(COLORS.slice(0,2)).forEach(function(c){if(n[c[0]]<n[best])best=c[0];});
    return best;
  }
  /* A row of color swatches (radio buttons). */
  function swatches(cur,onPick){
    var g=el("div","sw");g.setAttribute("role","radiogroup");g.setAttribute("aria-label","Color");
    COLORS.forEach(function(c){
      var b=el("button","swb"+(cur===c[0]?" on":""));b.type="button";b.style.setProperty("--sw",c[1]);
      b.setAttribute("role","radio");b.setAttribute("aria-checked",String(cur===c[0]));b.setAttribute("aria-label",capw(c[0]));b.title=capw(c[0]);
      b.addEventListener("click",function(){
        g.querySelectorAll(".swb").forEach(function(x){var on=x===b;x.classList.toggle("on",on);x.setAttribute("aria-checked",String(on));});
        onPick(c[0]);
      });
      g.appendChild(b);
    });
    return g;
  }
  function nameTaken(n,except){n=n.toLowerCase();return Object.keys(DB.players).some(function(id){return id!==except&&String(DB.players[id].name).toLowerCase()===n;});}
  function pname(id){return id&&DB.players[id]?String(DB.players[id].name):"";}
  function both(){return !!(pname(sel[0])&&pname(sel[1])&&sel[0]!==sel[1]);}
  /* Games the two current players have won against each other, from the saved games. */
  function h2h(){
    var r=[0,0];
    if(!both())return r;
    G().forEach(function(g){
      var w=wid(g);if(!w)return;var l=w===g.p1?g.p2:g.p1;
      if(w===sel[0]&&l===sel[1])r[0]++;
      else if(w===sel[1]&&l===sel[0])r[1]++;
    });
    return r;
  }
  function saveSel(){if(hub)lset(K("ppsel"),JSON.stringify(sel));}
  function validateSel(){
    var ids=pl(true).map(function(p){return p.id;});
    if(!ids.length)return;
    var ch=false;
    [0,1].forEach(function(i){
      var o=sel[1-i];
      if(sel[i]&&DB.players[sel[i]]&&sel[i]!==o)return;
      var c=null;for(var j=0;j<ids.length;j++){if(ids[j]!==o){c=ids[j];break;}}
      if(sel[i]!==c){sel[i]=c;ch=true;}
    });
    if(ch)saveSel();
  }
  var syncTxt=dbState==="none"?"Not set up. Add the Supabase URL and key to index.html.":"Connecting…";
  function setSync(t){syncTxt=t;var e=$("sync");if(e)e.textContent=t;}


  /* ---------- Game and match ---------- */
  var selSig="", savedSel=null, flashId=null, winTime=0, overT=null;
  function names(){return [pname(sel[0])||"Player 1",pname(sel[1])||"Player 2"];}
  function need(){return (set.bo+1)/2;}
  function inMatch(){return HS()?set.hbo>1&&M.n>0&&!M.done:FC()?set.fmt>1&&M.n>0&&!M.done:NB()?set.nbo>1&&M.n>0&&!M.done:set.bo>1&&M.w[0]+M.w[1]>0&&!M.done;}
  function locked(){return (S.a+S.b>0&&!S.over)||inMatch()||(SP()&&S.per>0&&!S.over)||(HS()&&hist.length>0&&!S.over);}
  /* FC, two legs: the second leg is on (or just finished). */
  function legs2(){return FC()&&set.fmt===2&&(S.over?M.n===2:M.n===1);}
  /* FC clubs for this match (typed on New match, optional). */
  var CL=["",""];
  /* FC: the picked clubs' ids in clubs/clubs.json (empty for a typed club or none). */
  var CK=["",""];
  function gameNo(){return M.w[0]+M.w[1]+(S.over?0:1);}
  function server(){
    var t=S.a+S.b, dp=set.pts-1, dl=2*dp;
    if(S.a>=dp&&S.b>=dp) return S.first^((Math.floor(dl/set.every)+t-dl)%2);
    return S.first^(Math.floor(t/set.every)%2);
  }
  function winner(){
    /* FC: set at full time (S.r): the winner of the game or tie, -1 for a draw. */
    if(SP())return S.over&&S.r!=null?S.r:-1;
    /* A ping pong score entered by hand may not follow the rules (say 7–5): its winner is kept. */
    if(S.over&&S.r!=null)return S.r;
    var m=Math.max(S.a,S.b);
    if(m>=set.pts&&Math.abs(S.a-S.b)>=2) return S.a>S.b?0:1;
    return -1;
  }
  /* The side that wins the game with the next point, or -1. */
  function gamePoint(){
    if(S.over||SP())return -1;
    var sc=[S.a,S.b];
    for(var x=0;x<2;x++)if(sc[x]+1>=set.pts&&sc[x]+1-sc[1-x]>=2)return x;
    return -1;
  }
  function matchPoint(x){return x>=0&&set.bo>1&&M.w[x]+1>=need();}
  /* Serves left for the current server before it switches. */
  function servesLeft(){
    var t=S.a+S.b, dp=set.pts-1;
    if(S.a>=dp&&S.b>=dp)return 1;
    return set.every-(t%set.every);
  }
  function snap(){return JSON.stringify({S:S,M:M});}
  /* The game in progress is kept on this phone (ppgame), so a reload resumes it.
     Saved whenever it changes; older than 12 hours it is not resumed. */
  var gameKey="";
  function saveGame(){
    var k=JSON.stringify([S,M,hist,sel,set.pts,set.every,set.bo,GK,set.fmt,set.dec,set.nbo,CL,CK,set.hw,set.hbo]);
    if(k===gameKey)return;
    gameKey=k;
    if(hub)lset(K("ppgame"),JSON.stringify({S:S,M:M,hist:hist,sel:sel,pts:set.pts,every:set.every,bo:set.bo,kind:GK,fmt:set.fmt,dec:set.dec,nbo:set.nbo,hw:set.hw,hbo:set.hbo,cl:CL,ck:CK,t:Date.now()}));
  }
  function loadGame(){
    var g=hub?lj(K("ppgame"),null):null;
    if(!g||!g.S||!g.M||!Array.isArray(g.M.w)||!Array.isArray(g.sel)||!(Date.now()-g.t<12*3600e3))return false;
    if(!(g.S.a+g.S.b>0||g.M.w[0]+g.M.w[1]>0||g.M.n>0||g.S.per>0))return false;
    if(g.sel[0]!==sel[0]||g.sel[1]!==sel[1])return false;
    S={a:+g.S.a||0,b:+g.S.b||0,first:g.S.first?1:0,over:!!g.S.over,gid:g.S.gid,wid:g.S.wid,vol:!!g.S.vol&&!g.S.over,
      per:Math.max(0,Math.min(20,+g.S.per||0)),pa:+g.S.pa||0,pb:+g.S.pb||0,et:!!g.S.et,r:g.S.r==null?null:+g.S.r,pen:!!g.S.pen,
      st:g.S.st?1:0,ph:g.S.ph?1:0};
    var ag=Array.isArray(g.M.agg)?g.M.agg:[0,0];
    M={w:[+g.M.w[0]||0,+g.M.w[1]||0],done:!!g.M.done,agg:[+ag[0]||0,+ag[1]||0],n:+g.M.n||0,id:/^[a-z0-9]+$/.test(g.M.id||"")?g.M.id:newM().id};
    if(KINDS.indexOf(g.kind)>-1){GK=g.kind;lset(K("ppkind"),GK);}
    if([1,3,5,7].indexOf(g.nbo)>-1)set.nbo=g.nbo;
    if(g.hw==="PIG"||g.hw==="HORSE")set.hw=g.hw;
    if([1,3,5].indexOf(g.hbo)>-1)set.hbo=g.hbo;
    if([1,2,3].indexOf(g.fmt)>-1)set.fmt=g.fmt;
    if(["none","etp","pen"].indexOf(g.dec)>-1)set.dec=g.dec;
    CL=Array.isArray(g.cl)?[String(g.cl[0]||"").slice(0,24),String(g.cl[1]||"").slice(0,24)]:["",""];
    CK=Array.isArray(g.ck)?[ckOk(g.ck[0]),ckOk(g.ck[1])]:["",""];
    hist=Array.isArray(g.hist)?g.hist.filter(function(x){return typeof x==="string";}):[];
    if(g.pts===11||g.pts===21)set.pts=g.pts;
    if([1,2,5].indexOf(g.every)>-1)set.every=g.every;
    if([1,3,5].indexOf(g.bo)>-1)set.bo=g.bo;
    return true;
  }

  /* ---------- Flip-clock tiles ---------- */
  var calm=window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches;
  function half(k,d){return '<span class="h '+k+'"><b>'+d+'</b></span>';}
  /* At rest a tile draws its digit once over a two-tone background, so it can't
     split out of line at small sizes; the two halves are only used while flipping. */
  function still(c,d){c.innerHTML='<span class="whole"><b>'+d+'</b></span>';}
  function flipTo(box0,v){
    var s=String(v), box=box0.querySelector(".cards"), cards=box.children;
    /* Three digits (NBA scores) get smaller tiles so they fit the same space. */
    box0.classList.toggle("d3",s.length>2);
    box0.querySelector(".sr").textContent=s;
    if(cards.length!==s.length){
      box.innerHTML="";
      for(var i=0;i<s.length;i++){var c=el("span","flip");c.setAttribute("data-v",s[i]);still(c,s[i]);box.appendChild(c);}
      return;
    }
    for(var j=0;j<s.length;j++)flipCard(cards[j],s[j]);
  }
  function flipCard(c,d){
    var o=c.getAttribute("data-v");
    if(o===d)return;
    c.setAttribute("data-v",d);
    if(calm||document.hidden){still(c,d);return;}
    /* New top and old bottom stay still; old top folds down, then new bottom folds in. */
    c.innerHTML=half("t",d)+half("b",o)+half("t ft",o)+half("b fb",d);
    c.querySelector(".fb").addEventListener("animationend",function(){if(c.getAttribute("data-v")===d)still(c,d);});
  }
  /* A pair of small tiles (head to head) built on the fly. */
  function numBox(cls,v){var n=el("span","num "+cls);n.appendChild(el("span","cards"));n.appendChild(el("span","sr"));flipTo(n,v);return n;}

  /* ---------- Helpers ---------- */
  function initials(n){
    var w=String(n).trim().split(/\s+/).filter(Boolean);
    var a=w.length>1?[Array.from(w[0])[0],Array.from(w[1])[0]]:Array.from(w[0]||"?").slice(0,2);
    return a.join("").toUpperCase();
  }
  function av(n,cls,col){var a=el("span","av"+(cls?" "+cls:""),initials(n));if(HEX[col]){a.style.background=HEX[col];a.style.color="#fff";}return a;}
  function dayStart(t){var d=new Date(t);d.setHours(0,0,0,0);return d.getTime();}
  function dayLabel(t){
    var diff=Math.round((dayStart(Date.now())-dayStart(t))/864e5);
    if(diff<=0)return "Today";
    if(diff===1)return "Yesterday";
    if(diff<7)return new Date(t).toLocaleDateString("en-GB",{weekday:"long"});
    return new Date(t).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:diff>300?"numeric":undefined});
  }
  function timeLabel(t){return new Date(t).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"});}
  function gname(g,i){return pname(i?g.p2:g.p1)||(i?g.n2:g.n1)||"?";}
  function vsOf(x,y){
    var r=[0,0], last=null, d=0;
    if(!x||!y||x===y)return {r:r,last:null,d:0};
    G().forEach(function(g){
      if(!((g.p1===x&&g.p2===y)||(g.p1===y&&g.p2===x)))return;
      var w=wid(g);
      if(w===x)r[0]++; else if(w===y)r[1]++; else d++;
      if(!last)last=g;
    });
    return {r:r,last:last,d:d};
  }
  function record(id){
    var r={w:0,l:0,d:0,gf:0,ga:0};
    G().forEach(function(g){
      if(g.p1!==id&&g.p2!==id)return;
      var w=wid(g), me=g.p1===id;
      if(w===id)r.w++;else if(w)r.l++;else r.d++;
      r.gf+=me?g.a:g.b;r.ga+=me?g.b:g.a;
    });
    return r;
  }
  /* Hot streak: games won in a row, against anyone, up to the player's latest saved game. */
  function streak(id){
    if(!id)return 0;
    var gs=G().filter(function(g){return g.p1===id||g.p2===id;}).sort(function(x,y){return y.t-x.t;}), n=0;
    for(var i=0;i<gs.length;i++){if(wid(gs[i])===id)n++;else break;}
    return n;
  }
  /* Streak badge (2+ wins in a row): one flame and the count in a small pill, the same on the
     court, New match, the picker and the winner screen. The flame breathes gently; a longer
     streak (levels s2..s6) only warms it: glow, a gold ring from 4, hotter colors and a slow sheen from 5. */
  var FLAME='<svg class="fl" viewBox="0 0 24 30" aria-hidden="true"><path class="fo" d="M12 1.5c.6 4.2 3.4 6.6 5.3 9.4 1.6 2.3 2.7 4.6 2.7 7.6A8 8 0 0 1 4 18.5c0-3.3 1.6-5.8 3.6-7.6-.2 2.1.5 3.9 1.9 4.9C9.1 10.5 10.7 5.6 12 1.5z"/><path class="fc" d="M12.2 14.5c.4 2.2 2.6 3.6 2.6 6.4a2.8 2.8 0 1 1-5.6 0c0-1.7.8-2.9 1.7-3.8.1 1 .5 1.6 1 1.8-.2-1.6 0-3.1.3-4.4z"/></svg>';
  function fire(n){
    var f=el("span","streak s"+Math.min(n,6));
    f.innerHTML=FLAME;f.appendChild(el("b",null,String(n)));
    f.setAttribute("aria-hidden","true");
    return f;
  }
  function streakTxt(n){return n>=2?n+" wins in a row":"";}
  /* The club (FC) or team (NBA) a player used in their latest game of that kind, for New match to fill in. */
  function lastClub(id){return lastCx(id)[0];}
  /* FC: [name, club id] from that latest game (the id is empty for a typed club). */
  function lastCx(id){
    if(!id)return ["",""];
    for(var i=0;i<DB.games.length;i++){var g=DB.games[i];if((g.kind||"pp")!==kind()||!g.x)continue;
      if(g.p1===id)return [String(g.x.c1||""),ckOk(g.x.k1)];if(g.p2===id)return [String(g.x.c2||""),ckOk(g.x.k2)];}
    return ["",""];
  }
  function ckOk(k){k=String(k||"");return /^[a-z0-9]{2,12}$/.test(k)?k:"";}

  /* ---------- FC clubs: leagues, clubs and crests ----------
     clubs/clubs.json (written by hand, no outside data) lists leagues {k key, n name, s short mark,
     c color, t "clubs"/"teams"} and clubs [id, name, league key, color 1, color 2, code, other names].
     Crests aren't real logos: each is a drawn shield in the club's two colors with its code (crestUrl).
     Loaded on first need. */
  var CDB=null, cdbP=null, cdbErr=false;
  function loadClubs(){
    if(CDB||cdbP)return;
    cdbP=fetch("clubs/clubs.json").then(function(r){return r.ok?r.json():null;}).then(function(d){
      cdbP=null;
      if(!d||!Array.isArray(d.l)||!Array.isArray(d.c)){cdbErr=true;}
      else{
        CDB={l:d.l,c:[],by:{},lg:{}};
        d.l.forEach(function(l){CDB.lg[l.k]=l;});
        d.c.forEach(function(r){if(!Array.isArray(r)||!ckOk(r[0])||!CDB.lg[r[2]])return;
          var c={i:r[0],n:String(r[1]).slice(0,24),l:r[2],c1:hexOk(r[3]),c2:hexOk(r[4]),s:String(r[5]||"").slice(0,4),a:r[6]?String(r[6]):"",b:1};
          CDB.c.push(c);CDB.by[c.i]=c;});
      }
      renderSetup();renderClubP();render();
      if(!$("stats").hidden)renderStats();
    },function(){cdbP=null;cdbErr=true;renderClubP();});
  }
  function hexOk(h){return /^#[0-9a-f]{6}$/i.test(h)?h:"#8a94a6";}
  /* Dark text on light colors, white on dark ones. */
  function lightHex(h){var n=parseInt(h.slice(1),16);return (0.299*(n>>16)+0.587*(n>>8&255)+0.114*(n&255))>170;}
  var crestC={};
  function crestUrl(c){
    if(crestC[c.i])return crestC[c.i];
    var lt=lightHex(c.c1), fs=c.s.length>3?8.6:10.5, tc=lt?"#10213a":"#fff", ts=lt?"#fff":"#10213a";
    /* NBA teams: a round badge with basketball seams instead of a shield. */
    if(CDB.lg[c.l]&&CDB.lg[c.l].g==="nba"){
      var b='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">'+
        '<circle cx="20" cy="20" r="18" fill="'+c.c1+'" stroke="'+c.c2+'" stroke-width="3"/>'+
        '<path d="M2.5 20H37.5M20 2.5V37.5M8 7.5C13 12 13 28 8 32.5M32 7.5C27 12 27 28 32 32.5" fill="none" stroke="'+c.c2+'" stroke-width="1.6" opacity=".45"/>'+
        '<circle cx="20" cy="20" r="18" fill="none" stroke="rgba(0,0,0,.25)" stroke-width="1"/>'+
        '<text x="20" y="24.2" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="800" font-size="'+(fs+.5)+'" fill="'+tc+'" stroke="'+ts+'" stroke-width="2.4" paint-order="stroke">'+c.s.replace(/[^A-Z0-9]/gi,"")+'</text></svg>';
      return crestC[c.i]="data:image/svg+xml,"+encodeURIComponent(b);
    }
    var svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 45">'+
      '<path d="M20 2 L37 7 V22 C37 33 29 40 20 43 C11 40 3 33 3 22 V7 Z" fill="'+c.c1+'" stroke="'+c.c2+'" stroke-width="2.4"/>'+
      '<path d="M20 2 L37 7 V22 C37 33 29 40 20 43 Z" fill="'+c.c2+'" opacity=".9"/>'+
      '<path d="M20 2 L37 7 V22 C37 33 29 40 20 43 C11 40 3 33 3 22 V7 Z" fill="none" stroke="rgba(0,0,0,.25)" stroke-width="1"/>'+
      '<text x="20" y="27" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="800" font-size="'+fs+'" fill="'+tc+'" stroke="'+ts+'" stroke-width="2.2" paint-order="stroke">'+c.s.replace(/[^A-Z0-9]/gi,"")+'</text></svg>';
    return crestC[c.i]="data:image/svg+xml,"+encodeURIComponent(svg);
  }
  function club(k){return CDB&&k&&CDB.by[k]||null;}
  function crest(k,cls){
    var c=club(k);if(!c||!c.b)return null;
    var im=el("img",cls||"crest");im.src=crestUrl(c);im.alt="";im.draggable=false;
    return im;
  }
  /* For search: lowercase, accents dropped. */
  function fold(t){return String(t||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();}
  function leadText(n1,n2,r){
    if(!r[0]&&!r[1])return "First match-up";
    if(r[0]===r[1])return "Tied "+r[0]+"–"+r[1];
    return r[0]>r[1]?n1+" leads "+n2+" "+r[0]+"–"+r[1]:n2+" leads "+n1+" "+r[1]+"–"+r[0];
  }
  /* Two-tap confirm: the first tap shows "Sure?" for 3 seconds. */
  function confirm2(b,label,fn){
    b.addEventListener("click",function(e){
      e.stopPropagation();
      if(!b.classList.contains("sure")){
        b.classList.add("sure");b.textContent="Sure?";
        b._t=setTimeout(function(){b.classList.remove("sure");b.textContent=label;},3000);
        return;
      }
      clearTimeout(b._t);b.classList.remove("sure");b.textContent=label;
      fn();
    });
  }

  /* ---------- Court ---------- */
  var noteTxt="", noteUntil=0, noteT=null;
  function notice(t){noteTxt=t;noteUntil=Date.now()+2500;render();clearTimeout(noteT);noteT=setTimeout(render,2600);}
  function statusParts(){
    var nm=names(), sv=server(), w=winner(), gp=gamePoint();
    if(Date.now()<noteUntil)return [noteTxt,""];
    if(S.vol&&both())return ["Volley for serve","tap winner"];
    if(!both()&&!locked()&&!S.over){
      var n=pl().length;
      return [!n?dbMsg():n<2?"Add a second player":"Choose two players",""];
    }
    if(FC())return fcStatus(nm);
    if(NB())return nbStatus(nm);
    if(HS())return hsStatus(nm);
    if(S.over){
      if(set.bo>1&&M.done)return [nm[w]+" wins the match",M.w[w]+"–"+M.w[1-w]];
      return [nm[w]+" wins",""];
    }
    if(S.a+S.b===0)return [nm[sv]+" serves first",""];
    if(gp>=0)return [matchPoint(gp)?"Match point":"Game point",nm[gp],"gp"];
    if(S.a>=set.pts-1&&S.b>=set.pts-1)return ["Deuce",nm[sv]+" serves"];
    var left=servesLeft();
    return [nm[sv]+" serves",set.every===1?"":left===1?"last serve":left+" left"];
  }
  /* ---------- FC: status, result and full time ---------- */
  var DECT={none:"",etp:"ET + pens",pen:"Pens"};
  /* Score so far, the aggregate in a second leg: ["Dana leads", "2–1"] or ["Level", "1–1"]. */
  function fcLead(nm){
    var a=S.a,b=S.b;
    if(legs2()&&!S.over){a+=M.agg[0];b+=M.agg[1];}
    else if(legs2()){a=M.agg[0];b=M.agg[1];}
    return a===b?["Level",a+"–"+b]:[nm[a>b?0:1]+" leads",Math.max(a,b)+"–"+Math.min(a,b)];
  }
  function fcResult(nm){
    var w=S.r, leg1=set.fmt===2&&!M.done;
    if(w==null||w<0)return leg1?"1st leg drawn":set.fmt===2?"Tie drawn":"Draw";
    if(S.pen)return nm[w]+" wins on pens";
    if(leg1)return nm[w]+" wins the 1st leg";
    if(set.fmt===2)return nm[w]+" wins the tie";
    if(set.fmt===3&&M.done)return nm[w]+" wins the match";
    return nm[w]+" wins";
  }
  function fcScore(){
    if(S.pen)return "pens "+Math.max(S.pa,S.pb)+"–"+Math.min(S.pa,S.pb);
    if(set.fmt===2&&M.done)return "agg "+M.agg[0]+"–"+M.agg[1];
    return S.a+"–"+S.b;
  }
  function fcStatus(nm){
    if(S.over)return [fcResult(nm),fcScore()];
    if(S.per===2)return ["Penalties",S.pa+"–"+S.pb];
    var l=fcLead(nm);
    if(S.per===1)return ["Extra time",l[0]==="Level"?"level "+l[1]:l[0].replace(" leads","")+" "+l[1]];
    if(legs2())return [l[0]==="Level"?"Level on agg":l[0]+" on agg",l[1]];
    if(S.a+S.b===0)return ["Kick-off",""];
    return l;
  }
  function fcKicker(){
    var n=S.over?M.n:M.n+1;
    if(set.fmt===3)return "Game "+n+" · Best of 3";
    if(set.fmt===2)return (n>=2?"2nd leg":"1st leg")+(DECT[set.dec]?" · "+DECT[set.dec]:" · Two legs");
    return "Single match"+(DECT[set.dec]?" · "+DECT[set.dec]:"");
  }
  /* A goal (or, in a shootout, a scored penalty) for side p. */
  function fcPoint(p){
    hist.push(snap());
    if(S.per===2){if(p===0)S.pa++;else S.pb++;}
    else{if(p===0)S.a++;else S.b++;}
    render();fcCall(p);
  }
  /* Full time: level with a decider goes to extra time (ET + pens) or penalties; otherwise the game ends.
     The first leg of two always ends. Undo steps back through each of these. */
  function fullTime(){
    if(!SP()||S.over||!both())return;
    var he=lang==="he";
    /* NBA: tied at the buzzer means overtime (as often as it takes); otherwise the game is final. */
    if(NB()){
      hist.push(snap());
      if(S.a===S.b){S.per++;render();say(he?"הארכה.":S.per>1?"Overtime "+S.per+".":"Overtime.");return;}
      nbEnd();return;
    }
    if(S.per===2){
      if(S.pa===S.pb){notice("Penalties can’t end level");return;}
      hist.push(snap());fcEnd();return;
    }
    var a=S.a+(legs2()?M.agg[0]:0), b=S.b+(legs2()?M.agg[1]:0), decides=set.fmt!==2||legs2();
    hist.push(snap());
    if(a===b&&decides&&set.dec!=="none"){
      if(set.dec==="etp"&&S.per===0){S.per=1;S.et=true;render();say(he?"הארכה.":"Extra time.");return;}
      S.per=2;S.pa=0;S.pb=0;render();say(he?"פנדלים.":"Penalties.");return;
    }
    fcEnd();
  }
  function fcEnd(){
    var nm=names(), pens=S.per===2, x={};
    S.over=true;winTime=Date.now();M.n++;
    if(pens){x.pa=S.pa;x.pb=S.pb;}
    if(S.et)x.et=true;
    if(CL[0])x.c1=CL[0];
    if(CL[1])x.c2=CL[1];
    if(CL[0]&&CK[0])x.k1=CK[0];
    if(CL[1]&&CK[1])x.k2=CK[1];
    var g={p1:sel[0],p2:sel[1],n1:nm[0],n2:nm[1],a:S.a,b:S.b,t:Date.now(),kind:"fc",x:Object.keys(x).length?x:null}, gr=gw(g);
    if(set.fmt===2){
      M.agg=[M.agg[0]+S.a,M.agg[1]+S.b];
      if(M.n>=2){M.done=true;S.r=M.agg[0]!==M.agg[1]?(M.agg[0]>M.agg[1]?0:1):pens?(S.pa>S.pb?0:1):-1;}
      else S.r=gr;
    }else if(set.fmt===3){S.r=gr;if(gr>=0){M.w[gr]++;if(M.w[gr]>=2)M.done=true;}}
    else{S.r=gr;M.done=true;}
    S.pen=pens&&(set.fmt!==2||M.done)&&(set.fmt!==2||M.agg[0]===M.agg[1]);
    S.gid=api.addGame(g,set.fmt>1?"-m"+M.id+"-"+set.fmt:"");
    flashId=S.r>=0?sel[S.r]:null;
    clearTimeout(overT);
    overT=setTimeout(function(){if(S.over)openOver(S.r>=0);},650);
    render();
    say((lang==="he"?"סיום. ":"Full time. ")+fcResult(nm)+". "+fcScore().replace("–",", ").replace("agg ","aggregate ").replace("pens ","penalties ")+".");
  }
  function fcCall(i){
    var nm=names(), he=lang==="he", hi=Math.max(S.a,S.b), lo=Math.min(S.a,S.b);
    if(S.per===2){say((i<0?"":(he?"פנדל של ":"Penalty scored, ")+nm[i]+". ")+(he?"פנדלים ":"Penalties ")+num(S.pa)+", "+num(S.pb)+".");return;}
    var t=S.a===S.b?(he?"שוויון "+num(S.a):num(S.a)+" all"):nm[S.a>S.b?0:1]+(he?" מוביל ":" leads ")+num(hi)+", "+num(lo);
    say((i<0?"":(he?"גול ל":"Goal, ")+nm[i]+"! ")+t+".");
  }

  /* ---------- NBA 2K: status, result and the final buzzer ---------- */
  function nbNeed(){return (set.nbo+1)/2;}
  function nbResult(nm){
    var w=S.r;if(w==null||w<0)return "Final";
    return nm[w]+(set.nbo>1&&M.done?" wins the series":" wins")+(S.per?" in OT":"");
  }
  function nbStatus(nm){
    if(S.over)return [nbResult(nm),Math.max(S.a,S.b)+"–"+Math.min(S.a,S.b)];
    var l=S.a===S.b?["Tied",S.a+"–"+S.b]:[nm[S.a>S.b?0:1]+" leads",Math.max(S.a,S.b)+"–"+Math.min(S.a,S.b)];
    if(S.per)return [S.per>1?"Overtime "+S.per:"Overtime",l[0]==="Tied"?"tied "+l[1]:l[0].replace(" leads","")+" "+l[1]];
    if(S.a+S.b===0)return ["Tip-off",""];
    return l;
  }
  function nbKicker(){
    if(set.nbo>1)return "Game "+(S.over?M.n:M.n+1)+" · Best of "+set.nbo;
    return "Single game";
  }
  /* v points (1, 2 or 3) for side p. */
  function nbPoint(p,v){
    hist.push(snap());
    if(p===0)S.a+=v;else S.b+=v;
    render();nbCall(p,v);
  }
  function nbEnd(){
    var nm=names(), x={};
    S.over=true;winTime=Date.now();M.n++;
    if(S.per)x.ot=S.per;
    if(CL[0])x.c1=CL[0];
    if(CL[1])x.c2=CL[1];
    if(CL[0]&&CK[0])x.k1=CK[0];
    if(CL[1]&&CK[1])x.k2=CK[1];
    var g={p1:sel[0],p2:sel[1],n1:nm[0],n2:nm[1],a:S.a,b:S.b,t:Date.now(),kind:"nba",x:Object.keys(x).length?x:null}, gr=gw(g);
    S.r=gr;M.w[gr]++;
    if(set.nbo===1||M.w[gr]>=nbNeed())M.done=true;
    S.gid=api.addGame(g,set.nbo>1?"-m"+M.id+"-"+set.nbo:"");
    flashId=sel[gr];
    clearTimeout(overT);
    overT=setTimeout(function(){if(S.over)openOver(true);},650);
    render();
    say((lang==="he"?"סיום. ":"Final. ")+nbResult(nm).replace(" in OT"," in overtime")+". "+num(Math.max(S.a,S.b))+", "+num(Math.min(S.a,S.b))+".");
  }
  function nbCall(i,v){
    var nm=names(), he=lang==="he", hi=Math.max(S.a,S.b), lo=Math.min(S.a,S.b);
    var t=S.a===S.b?(he?"שוויון "+num(S.a):num(S.a)+" all"):nm[S.a>S.b?0:1]+(he?" מוביל ":" leads ")+num(hi)+", "+num(lo);
    say((i<0?"":(v===3?(he?"שלשה ל":"Three for "):v===1?(he?"נקודה ל":"One for "):(he?"סל ל":"Two for "))+nm[i]+". ")+t+".");
  }

  /* ---------- HORSE: letters, the shot and the result ----------
     S.st is who sets the shot, S.ph 0 while they shoot it and 1 while the other must match it.
     Made by the setter: the other must match. Missed by the setter: the other sets next.
     Matched: the setter sets again. Not matched: a letter, and the setter sets again.
     The whole word (HORSE or PIG) loses. S.a / S.b are the letters each player has. */
  function hWord(){return set.hw==="PIG"?"PIG":"HORSE";}
  function hNeed(){return (set.hbo+1)/2;}
  function hLet(n){return hWord().slice(0,n);}
  function shooter(){return S.ph?1-(S.st||0):(S.st||0);}
  function hsResult(nm){var w=S.r;if(w==null||w<0)return "Game over";return nm[w]+(set.hbo>1&&M.done?" wins the match":" wins");}
  function hsStatus(nm){
    if(S.over)return [hsResult(nm),nm[1-S.r]+" spelled "+hWord()];
    var st=S.st||0;
    if(S.ph)return [nm[1-st]+" to match",nm[st]+" made it"];
    return [nm[st]+" sets the shot",""];
  }
  function hsKicker(){
    if(set.hbo>1)return "Game "+(S.over?M.n:M.n+1)+" · Best of "+set.hbo;
    return "Single game · "+hWord();
  }
  /* The shooter made (true) or missed (false) the shot. */
  function hsShot(made){
    if(S.over||!both())return;
    hist.push(snap());
    var st=S.st||0, nm=names(), he=lang==="he", L=hWord();
    if(!S.ph){
      if(made){S.ph=1;render();say(he?nm[st]+" קלע. "+nm[1-st]+" צריך לחקות.":nm[st]+" makes it. "+nm[1-st]+" to match.");}
      else{S.st=1-st;render();say(he?"החטאה. "+nm[1-st]+" בוחר זריקה.":"Missed. "+nm[1-st]+" sets the shot.");}
      return;
    }
    S.ph=0;
    if(made){render();say(he?"חוקה. "+nm[st]+" בוחר שוב.":"Matched. "+nm[st]+" sets again.");return;}
    var m=1-st;
    if(m===0)S.a++;else S.b++;
    var n=m?S.b:S.a;
    if(n>=L.length){hsEnd(st);return;}
    render();
    say((he?"החטאה. ":"Missed. ")+nm[m]+(he?" מקבל ":" gets ")+L[n-1]+". "+nm[m]+(he?" עם ":" has ")+L.slice(0,n).split("").join(" ")+".");
  }
  function hsEnd(w){
    var nm=names(), x={};
    S.over=true;S.ph=0;winTime=Date.now();M.n++;
    if(set.hw==="PIG")x.w="PIG";
    var g={p1:sel[0],p2:sel[1],n1:nm[0],n2:nm[1],a:S.a,b:S.b,t:Date.now(),kind:"horse",x:Object.keys(x).length?x:null};
    S.r=w;M.w[w]++;
    if(set.hbo===1||M.w[w]>=hNeed())M.done=true;
    S.gid=api.addGame(g,set.hbo>1?"-m"+M.id+"-"+set.hbo:"");
    flashId=sel[w];
    clearTimeout(overT);
    overT=setTimeout(function(){if(S.over)openOver(true);},650);
    render();
    say(lang==="he"?nm[1-w]+" השלים "+hWord()+". "+hsResult(nm)+".":nm[1-w]+" spells "+hWord()+". "+hsResult(nm)+".");
  }
  function hsCall(){
    var nm=names(), st=S.st||0;
    if(S.over)return;
    say(S.ph?nm[1-st]+(lang==="he"?" צריך לחקות.":" to match."):nm[st]+(lang==="he"?" בוחר זריקה.":" sets the shot."));
  }
  /* Letters of a saved game for History: "HO", or "0" for none. */
  function hlTxt(g,n){var w=g.x&&g.x.w==="PIG"?"PIG":"HORSE";return n?w.slice(0,n):"0";}

  /* The small line above the status: game number and format. */
  function kicker(){
    if(!both()&&!S.over)return "";
    if(FC())return fcKicker();
    if(NB())return nbKicker();
    if(HS())return hsKicker();
    if(set.bo>1)return "Game "+(S.over?M.w[0]+M.w[1]:gameNo())+" · Best of "+set.bo;
    return "Single game · to "+set.pts;
  }
  function render(){
    if((FC()||NB())&&(CK[0]||CK[1])&&!CDB&&!cdbErr)loadClubs();
    var nm=names(), sv=server(), w=winner(), ready=both(), gp=gamePoint(), live=ready&&!S.over;
    var deuce=S.a>=set.pts-1&&S.b>=set.pts-1, left=servesLeft();
    if(S.vol)live=false;
    SC=sideCols(sel[0],sel[1]);
    var rs=document.documentElement.style;rs.setProperty("--c0",HEX[SC[0]]);rs.setProperty("--c1",HEX[SC[1]]);
    flipTo($("a"),S.a); flipTo($("b"),S.b);
    [0,1].forEach(function(i){
      var h=$("s"+(i+1)), srv=live&&sv===i&&!SP();
      h.querySelector(".nt").textContent=pname(sel[i])||(dbState==="ready"?"Choose player":"…");
      /* Streak badge next to the name (rebuilt only when the count changes, so it doesn't restart). */
      var sk=h.querySelector(".stk"), sn=both()?streak(sel[i]):0;
      if(sk.getAttribute("data-n")!==String(sn)){sk.setAttribute("data-n",String(sn));sk.innerHTML="";if(sn>=2)sk.appendChild(fire(sn));}
      h.classList.toggle("serving",srv);
      h.classList.toggle("win",w===i);
      h.classList.toggle("gp",live&&gp===i);
      h.querySelector(".tag").textContent=FC()?"Pens "+(i?S.pb:S.pa):matchPoint(gp)?"Match point":"Game point";
      h.classList.toggle("pk",FC()&&S.per===2&&!S.over);
      /* HORSE: the word's letters under the name, taken ones lit; Made / Missed on the shooter's half. */
      if(HS()){
        var hl=h.querySelector(".hl"), L=hWord(), got=i?S.b:S.a;
        if(hl.getAttribute("data-w")!==L){hl.setAttribute("data-w",L);hl.innerHTML="";for(var li=0;li<L.length;li++)hl.appendChild(el("span",null,L[li]));}
        for(var lj2=0;lj2<L.length;lj2++)hl.children[lj2].classList.toggle("on",lj2<got);
        hl.classList.toggle("last",got===L.length-1&&!S.over);
      }
      h.classList.toggle("shoot",HS()&&live&&shooter()===i);
      h.classList.toggle("dk",SC[i]==="black");
      /* During the volley both sides show a gold "Won the volley?" badge to tap. */
      h.classList.toggle("vol",!!S.vol&&ready);
      h.querySelector(".srv").lastChild.textContent=S.vol?"Won the volley?":"Serving";
      var sd=h.querySelector(".side"), sk=(FC()||NB())&&CL[i]?CK[i]:"", skey=(SP()&&CL[i]?CL[i]:capw(SC[i]))+"|"+(club(sk)?sk:"");
      if(sd.getAttribute("data-k")!==skey){
        sd.setAttribute("data-k",skey);sd.textContent="";
        var ci=sk?crest(sk):null;if(ci)sd.appendChild(ci);
        sd.appendChild(document.createTextNode(SP()&&CL[i]?CL[i]:capw(SC[i])));
        /* A big faint crest behind the score. */
        var wm=h.querySelector(".wm");wm.style.backgroundImage=ci?'url("'+ci.src+'")':"";wm.hidden=!ci;
      }
      h.setAttribute("aria-label",(S.over?"Start next game":S.vol?nm[i]+" won the volley: serves first":(HS()?nm[i]+(shooter()===i?" shoots":" waits")+", "+(i?S.b:S.a)+" letters":(FC()?(S.per===2?"Penalty scored by ":"Goal for "):NB()?"2 points for ":"Point for ")+nm[i]))+", "+SC[i]+" side"+(srv?", serving":""));
      /* Serve dots: filled = serves left before it switches (not shown from deuce or with every 1). */
      var d=$("dots"+(i+1)), k=srv&&set.every>1&&!deuce?set.every:0;
      if(d.children.length!==k){d.innerHTML="";for(var j=0;j<k;j++)d.appendChild(el("i"));}
      for(var q=0;q<k;q++)d.children[q].classList.toggle("u",q>=left);
      /* Games won in this match (best of 3/5 only). */
      var pp=$("pips"+(i+1)), n=HS()?(set.hbo>1?hNeed():0):FC()?(set.fmt===3?2:0):NB()?(set.nbo>1?nbNeed():0):set.bo>1?need():0;
      if(pp.children.length!==n||!n){pp.textContent=n?"Games":"";for(var m=0;m<n;m++)pp.appendChild(el("i"));}
      for(var z=0;z<n;z++)pp.children[z].classList.toggle("on",z<M.w[i]);
    });
    var st=statusParts();
    var kk=kicker().split(" · "), ke=$("statusK");ke.textContent=kk[0];
    if(kk[1])ke.appendChild(el("span","kb",kk[1]));
    $("status").textContent=st[0];
    $("statusSub").textContent=st[1];
    $("pill").classList.toggle("gp",st[2]==="gp");
    /* Game point: the net's status text turns gold (with the gold score tiles on that side). */
    $("pill").parentNode.classList.toggle("gp",st[2]==="gp");
    $("offBadge").hidden=!(dbState==="ready"&&(offline||netDown));
    $("undo").disabled=hist.length===0;
    document.documentElement.classList.toggle("fc",FC());
    /* HORSE is played on the same hardwood court as NBA 2K. */
    document.documentElement.classList.toggle("nba",NB()||HS());
    document.documentElement.classList.toggle("horse",HS());
    var ft=$("ftB");ft.hidden=!(SP()&&!HS()&&ready&&!S.over);ft.textContent=NB()?"Final":S.per===2?"End pens":"Full time";
    if(!$("over").hidden)fillOver();
    saveGame();
    micUi();
    fitTop();
  }
  /* Each half's top row (name, streak, Serving, serve dots) must fit its half, which stays exactly
     half the court: when it doesn't, the Serving pill shrinks to its ball (t1), then the dots hide and
     only then may the name shorten with "…" (t2). */
  function fitTop(){
    ["s1","s2"].forEach(function(id){
      var t=$(id).querySelector(".top");
      t.classList.remove("t1","t2");
      if(t.scrollWidth>t.clientWidth+1)t.classList.add("t1");
      if(t.scrollWidth>t.clientWidth+1)t.classList.add("t2");
    });
  }
  window.addEventListener("resize",fitTop);
  if(document.fonts&&document.fonts.ready)document.fonts.ready.then(fitTop);
  function changed(){
    validateSel();render();
    var a=document.activeElement, typing=a&&a.tagName==="INPUT";
    if(!$("setup").hidden)renderSetup();
    if(!$("picker").hidden&&!(typing&&$("picker").contains(a)))renderPicker();
    if(!$("stats").hidden&&!(typing&&$("stats").contains(a)))renderStats();
    if(!$("settings").hidden)syncSettings();
  }

  /* ---------- Umpire voice ---------- */
  var voiceOn=lget("ppvoice")!=="off", sayId=0, speakingUntil=0;
  var lang=lget("pplang")==="he"?"he":"en";
  function say(t){
    if(!voiceOn||!window.speechSynthesis||!t)return;
    try{
      speechSynthesis.cancel();var u=new SpeechSynthesisUtterance(t);u.lang=(lang==="he"?"he-IL":"en-US");u.rate=0.95;
      var v=pickVoice();if(v){u.voice=v;u.lang=v.lang;}
      /* Voice commands ignore what is heard while the umpire talks (plus a short tail). */
      var id=++sayId;speakingUntil=Date.now()+Math.min(8000,1200+t.length*75);
      u.onend=u.onerror=function(){if(id===sayId)speakingUntil=Math.min(speakingUntil,Date.now()+700);};
      speechSynthesis.speak(u);
    }catch(e){}
  }
  function syncVoice(){
    $("mVoice").setAttribute("aria-checked",String(voiceOn));
    $("mVoice").querySelector(".tg").classList.toggle("on",voiceOn);
  }
  /* Umpire voice: per language, the voice chosen in Settings (`ppvc` {en, he}: voiceURI, or none for
     "Best available"). Best available ranks the phone's voices: Premium, then Enhanced (iPhone: downloaded in
     Settings › Accessibility › Spoken Content › Voices), known natural voices, and never the novelty voices. */
  var vcPick=lj("ppvc",{})||{}, VOICES=[];
  var ODD=/\b(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|deranged|hysterical|pipe organ|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley)\b/i;
  function vScore(v){
    var n=v.name, s=0;
    if(ODD.test(n))return -99;
    if(/premium/i.test(n))s+=6;else if(/enhanced|neural|natural/i.test(n))s+=4;
    if(/\b(ava|zoe|evan|nathan|tom|allison|susan|samantha|serena|daniel|kate|oliver|jamie|noelle|joelle|carmit|google|siri)\b/i.test(n))s+=1;
    if(/^en[-_]US/i.test(v.lang))s+=0.5;
    if(v.localService)s+=0.3;
    return s;
  }
  function vLangOk(v){return String(v.lang||"").toLowerCase().replace("_","-").indexOf(lang==="he"?"he":"en")===0||(lang==="he"&&/^iw/i.test(v.lang));}
  function langVoices(){
    return VOICES.filter(function(v){return vLangOk(v)&&!ODD.test(v.name);}).sort(function(a,b){return vScore(b)-vScore(a)||a.name.localeCompare(b.name);});
  }
  function pickVoice(){
    var vs=langVoices(), id=vcPick[lang];
    if(id)for(var i=0;i<vs.length;i++)if(vs[i].voiceURI===id)return vs[i];
    return vs[0]||null;
  }
  function vLabel(v){
    var q=/premium/i.test(v.name)?"Premium":/enhanced/i.test(v.name)?"Enhanced":"";
    var nm=v.name.replace(/\s*\((premium|enhanced)\)/i,"").replace(/^(Microsoft|Google)\s+/,"$1 ");
    var rg=(String(v.lang).split(/[-_]/)[1]||"").toUpperCase();
    return nm+(q?" · "+q:"")+(rg&&lang!=="he"?" · "+rg:"");
  }
  function syncVoices(){
    if(!window.speechSynthesis)return;
    VOICES=speechSynthesis.getVoices()||[];
    var vs=langVoices(), sel=$("vcSel"), cur=pickVoice();
    $("vcRow").hidden=!vs.length;
    sel.textContent="";
    var o=document.createElement("option");o.value="";o.textContent="Best available"+(vs[0]?" ("+vLabel(vs[0])+")":"");sel.appendChild(o);
    vs.forEach(function(v){var o=document.createElement("option");o.value=v.voiceURI;o.textContent=vLabel(v);sel.appendChild(o);});
    sel.value=vcPick[lang]&&cur&&cur.voiceURI===vcPick[lang]?cur.voiceURI:"";
    $("vcName").textContent=cur?vLabel(cur).split(" · ")[0]+(sel.value?"":" (auto)"):"";
    var good=vs.some(function(v){return /premium|enhanced/i.test(v.name);});
    $("vch").textContent=good?"":(/iPhone|iPad|Macintosh/.test(navigator.userAgent)?"Get a Premium voice in iPhone Settings":"");
  }
  if(window.speechSynthesis){
    syncVoices();
    try{speechSynthesis.addEventListener("voiceschanged",syncVoices);}catch(e){speechSynthesis.onvoiceschanged=syncVoices;}
    /* Some phones fill the list late without the event. */
    setTimeout(syncVoices,1000);setTimeout(syncVoices,4000);
    $("vcSel").addEventListener("change",function(){
      if(this.value)vcPick[lang]=this.value;else delete vcPick[lang];
      lset("ppvc",JSON.stringify(vcPick));syncVoices();vTest();
    });
    $("vcTest").addEventListener("click",vTest);
  }
  /* A sample call, spoken even with the umpire switched off. */
  function vTest(){
    var on=voiceOn;voiceOn=true;
    say(lang==="he"?"דנה מגישה. שבע, חמש.":"Dana to serve. Seven, five.");
    voiceOn=on;
  }
  function toggleVoice(){
    voiceOn=!voiceOn;
    lset("ppvoice",voiceOn?"on":"off");
    if(!voiceOn&&window.speechSynthesis)speechSynthesis.cancel();
    syncVoice();syncSettings();
    if(voiceOn)say(lang==="he"?"הקול פועל":"Voice on");
  }
  function syncLang(){
    [["l-en","en"],["l-he","he"]].forEach(function(x){var on=lang===x[1];$(x[0]).classList.toggle("on",on);$(x[0]).setAttribute("aria-pressed",String(on));});
  }
  [["l-en","en"],["l-he","he"]].forEach(function(x){
    $(x[0]).addEventListener("click",function(){
      if(lang===x[1])return;
      lang=x[1];lset("pplang",lang);syncLang();syncVoices();
      say(lang==="he"?"הקול פועל":"Voice on");
    });
  });
  var HE=["אפס","אחת","שתיים","שלוש","ארבע","חמש","שש","שבע","שמונה","תשע","עשר","אחת עשרה","שתים עשרה","שלוש עשרה","ארבע עשרה","חמש עשרה","שש עשרה","שבע עשרה","שמונה עשרה","תשע עשרה","עשרים","עשרים ואחת","עשרים ושתיים","עשרים ושלוש","עשרים וארבע","עשרים וחמש"];
  function num(x){
    if(lang==="he")return x<HE.length?HE[x]:String(x);
    return x===0?"zero":String(x);
  }
  function callout(ps){
    if(FC()){fcCall(-1);return;}
    if(NB()){nbCall(-1);return;}
    if(HS()){hsCall();return;}
    var w=winner(), nm=names(), sv=server(), a=S.a, b=S.b, t, he=lang==="he", gp=gamePoint();
    if(w>=0){
      var sc=num(Math.max(a,b))+", "+num(Math.min(a,b))+".";
      if(set.bo>1&&M.done)say((he?"משחק ומערכה ל":"Game and match, ")+nm[w]+". "+sc);
      else if(set.bo>1)say((he?"משחק ל":"Game, ")+nm[w]+". "+sc+" "+(M.w[0]===M.w[1]?(he?"שוויון במערכה.":"Match tied."):(he?"מוביל: ":"")+nm[M.w[0]>M.w[1]?0:1]+(he?".":" leads.")));
      else say((he?"משחק ל":"Game, ")+nm[w]+". "+sc);
      return;
    }
    if(a>=set.pts-1&&b>=set.pts-1){
      t=a===b?(he?"שוויון.":"Deuce."):(he?"יתרון ל":"Advantage ")+(a>b?nm[0]:nm[1])+".";
    }else if(a===b){
      t=he?"שוויון "+num(a)+".":num(a)+" all.";
    }else{
      var s1=sv===0?a:b, s2=sv===0?b:a;
      t=num(s1)+", "+num(s2)+".";
      if(gp>=0)t+=matchPoint(gp)?(he?" נקודת מערכה.":" Match point."):(he?" נקודת משחק.":" Game point.");
    }
    if(ps!==sv)t+=he?" הגשה ל"+nm[sv]+".":" "+nm[sv]+" to serve.";
    say(t);
  }

  /* ---------- Scoring ---------- */
  function point(p,v){
    if(S.over){
      if(Date.now()-winTime<700)return;
      primary();
      return;
    }
    if(!both()){if(pl().length)openSetup();else notice(dbMsg());return;}
    if(FC()){fcPoint(p);return;}
    if(NB()){nbPoint(p,v||2);return;}
    if(HS()){notice("Tap Made or Missed");return;}
    /* Volley for serve: the side that wins the rally serves first; no point is scored. */
    if(S.vol){hist.push(snap());S.vol=false;pickServer(p);return;}
    hist.push(snap());
    var ps=server();
    if(p===0)S.a++; else S.b++;
    var w=winner();
    if(w>=0)ppEnd(w);
    render();
    callout(ps);
  }
  /* Ping pong: side w wins the game (from a point, or a score entered by hand). */
  function ppEnd(w){
    S.over=true;S.r=w;winTime=Date.now();
    var nm=names(), wid=sel[w];
    M.w[w]++;
    if(set.bo===1||M.w[w]>=need())M.done=true;
    flashId=wid;S.wid=wid;
    S.gid=api.addGame({p1:sel[0],p2:sel[1],n1:nm[0],n2:nm[1],a:S.a,b:S.b,t:Date.now()},set.bo>1?"-m"+M.id+"-"+set.bo:"");
    api.win(wid,1);
    clearTimeout(overT);
    overT=setTimeout(function(){if(S.over)openOver(true);},650);
  }
  function undo(){
    if(!hist.length)return;
    var was=S, x=JSON.parse(hist.pop());
    S=x.S;M=x.M;
    if(was.over&&!S.over&&was.gid){api.delGame(was.gid);if(was.wid)api.win(was.wid,-1);}
    clearTimeout(overT);closeOver();
    render();
    /* Undoing the volley's result goes back to the volley for serve. */
    if(S.vol){say(lang==="he"?"ראלי על ההגשה.":"Volley for serve.");return;}
    callout(-1);
  }
  /* Starts a game at 0-0 with the same players. The first serve alternates. */
  function newGame(first,silent){
    if(HS()){
      /* The first shot alternates from game to game, as the serve does in ping pong. */
      var f=first==null?1-(S.first||0):first;
      S={a:0,b:0,first:f,over:false,per:0,st:f,ph:0};hist=[];
      clearTimeout(overT);closeOver();render();
      if(silent)return;
      var gn=M.n>0?(lang==="he"?"משחק "+num(M.n+1)+". ":"Game "+(M.n+1)+". "):(lang==="he"?"משחק חדש. ":"New game. ");
      say(gn+names()[f]+(lang==="he"?" זורק ראשון.":" shoots first."));
      return;
    }
    if(SP()){
      S={a:0,b:0,first:0,over:false,per:0};hist=[];
      clearTimeout(overT);closeOver();render();
      if(silent)return;
      if(NB()){say((M.n>0?(lang==="he"?"משחק "+num(M.n+1)+". ":"Game "+(M.n+1)+". "):"")+(lang==="he"?"ניתור פתיחה.":"Tip-off."));return;}
      var he=lang==="he", k=set.fmt===2&&M.n===1?(he?"משחק גומלין. ":"Second leg. "):set.fmt===3&&M.n>0?(he?"משחק "+num(M.n+1)+". ":"Game "+(M.n+1)+". "):"";
      say(k+(he?"פתיחה.":"Kick-off."));
      return;
    }
    S={a:0,b:0,first:first==null?1-S.first:first,over:false};hist=[];
    clearTimeout(overT);closeOver();render();
    if(silent)return;
    var n=names()[S.first], g=set.bo>1?gameNo():0;
    if(lang==="he")say((g>1?"משחק "+num(g)+". ":"משחק חדש. ")+"הגשה ל"+n+".");
    else say((g>1?"Game "+g+". ":"New game. ")+n+" to serve.");
  }
  /* After a game: the next game of the match, or a new match (rematch). */
  function primary(){
    if(M.done){M=newM();startVol();return;}
    newGame();
  }
  /* A new match starts with a volley for serve. */
  function startVol(){
    if(HS()){newGame();return;}
    if(SP()){newGame(0);return;}
    S={a:0,b:0,first:0,over:false,vol:true};hist=[];
    clearTimeout(overT);closeOver();render();
    say(lang==="he"?"ראלי על ההגשה.":"Volley for serve.");
  }
  function pickServer(i){
    S.first=i;render();
    var n=names()[i];
    say(lang==="he"?"הגשה ראשונה ל"+n+".":n+" serves first.");
  }
  [["s1",0],["s2",1]].forEach(function(x){
    var h=$(x[0]);
    h.addEventListener("click",function(){point(x[1]);});
    h.addEventListener("keydown",function(e){if(e.target===h&&(e.key==="Enter"||e.key===" ")){e.preventDefault();point(x[1]);}});
  });
  $("undo").addEventListener("click",undo);
  $("ftB").addEventListener("click",function(e){e.stopPropagation();fullTime();});
  /* NBA: +1, +2 and +3 on each half (a tap anywhere else on the half is +2). */
  /* HORSE: Made / Missed on the shooter's half. */
  document.querySelectorAll(".hact button").forEach(function(b){
    b.addEventListener("click",function(e){e.stopPropagation();hsShot(b.getAttribute("data-m")==="1");});
  });
  document.querySelectorAll(".nbtn button").forEach(function(b){
    b.addEventListener("click",function(e){e.stopPropagation();point(b.closest(".half").id==="s1"?0:1,+b.getAttribute("data-v"));});
  });

  /* ---------- Overlays: shared open/close ---------- */
  /* Everything behind the open sheet or screen is inert, so Tab and screen
     readers stay inside it. The topmost one wins: panels, picker, then screens. */
  var LAYERS=["auth","hubP","settings","stats","clubP","picker","scoreE","menu","setup","over"];
  function syncInert(){
    var top=null;
    for(var i=0;i<LAYERS.length;i++)if(!$(LAYERS[i]).hidden){top=LAYERS[i];break;}
    $("court").inert=!!top;
    LAYERS.forEach(function(id){$(id).inert=!!top&&id!==top;});
    edge(top);
  }
  /* iPhone Safari shows the page's root background below the page (behind the toolbar and home bar):
     match it to whatever touches the bottom edge, so the app looks full screen. */
  function edge(top){
    var e=!top?"blk":top==="over"?"wc":top==="menu"||top==="scoreE"?"surf":"bg";
    document.documentElement.setAttribute("data-edge",e);
  }
  /* Each layer remembers what had focus before it opened and gives it back. */
  function show(id,focusSel){
    var o=$(id);
    if(o.hidden){o._last=document.activeElement;o.hidden=false;}
    syncInert();
    var f=focusSel&&o.querySelector(focusSel);
    if(f)try{f.focus({preventScroll:true});}catch(e){}
  }
  function hide(id){
    var o=$(id), lf=o._last;
    if(o.hidden)return;
    o.hidden=true;
    syncInert();
    if(lf&&document.contains(lf)&&!lf.closest("[hidden]")&&!lf.closest("[inert]"))try{lf.focus({preventScroll:true});}catch(e){}
  }
  ["menu","picker","scoreE"].forEach(function(id){
    $(id).addEventListener("click",function(e){if(e.target===$(id))(id==="picker"?closePicker:id==="scoreE"?closeScore:closeMenu)();});
  });
  document.querySelectorAll("[data-close]").forEach(function(b){b.addEventListener("click",function(){hide(b.closest(".panel").id);});});
  document.addEventListener("keydown",function(e){
    if(e.key!=="Escape")return;
    if(!$("auth").hidden)return;
    if(!$("hubP").hidden)closeHub();
    else if(!$("settings").hidden)hide("settings");
    else if(!$("stats").hidden)hide("stats");
    else if(!$("clubP").hidden)closeClubP();
    else if(!$("picker").hidden)closePicker();
    else if(!$("scoreE").hidden)closeScore();
    else if(!$("menu").hidden)closeMenu();
    else if(!$("over").hidden)closeOver();
  });

  /* ---------- Menu ---------- */
  /* Also opened from the New match screen (it has the menu button instead of a close button):
     there "New match" is hidden and "Back to game" returns to the court, if there is a game to go back to. */
  function openMenu(){
    syncVoice();
    var inSetup=!$("setup").hidden;
    $("mNew").hidden=inSetup;$("mBack").hidden=!(inSetup&&both());
    $("mScore").hidden=inSetup||!both();
    show("menu",inSetup?($("mBack").hidden?"#mFlip":"#mBack"):"#mNew");
  }
  function closeMenu(){hide("menu");}
  $("menuBtn").addEventListener("click",openMenu);
  $("mNew").addEventListener("click",function(){closeMenu();openSetup();});
  $("mScore").addEventListener("click",function(){closeMenu();openScore();});

  /* ---------- Enter score (menu): type a score instead of tapping it in, for every game ----------
     "Save result" ends the game with that score: saved and counted like any finished game, with the
     result screen, and undone with Undo. "Set live score" corrects the score and play goes on.
     After a finished game the sheet is for the next one (it starts it, as Next game would).
     The rules of the game apply: ping pong needs a winner, FC can be a draw or asks for the penalties
     when a decider is on, NBA can't end tied. */
  function seVal(i){var v=parseInt($("seIn"+i).value,10);return isNaN(v)?NaN:v;}
  /* FC: the score entered would be level where the rules want a winner, so the penalties are asked. */
  function sePens(){
    if(!FC()||set.dec==="none")return false;
    var a=seVal(0),b=seVal(1);if(isNaN(a)||isNaN(b))return false;
    var lg=set.fmt===2&&M.n===1;
    if(set.fmt===2&&!lg)return false;
    return a+(lg?M.agg[0]:0)===b+(lg?M.agg[1]:0);
  }
  function seSync(){$("sePen").hidden=!sePens();$("seNote").textContent="";}
  function openScore(){
    if(!both()){notice("Choose two players first");return;}
    if(S.over){clearTimeout(overT);primary();}
    var nm=names();
    [0,1].forEach(function(i){
      $("seN"+i).textContent=nm[i];$("seD"+i).style.background=HEX[SC[i]];
      $("seIn"+i).value=String(i?S.b:S.a);$("seIn"+i).setAttribute("aria-label",nm[i]+" score");
      $("seP"+i).value="";$("seP"+i).setAttribute("aria-label",nm[i]+" penalties");
      if(HS())$("seIn"+i).setAttribute("aria-label",nm[i]+" letters");
    });
    $("seCap").textContent=KNAME[GK]+" · "+kicker().replace(" · "," · ")+(HS()?" · letters each (0–"+hWord().length+")":"");
    $("seLive").hidden=false;
    seSync();
    show("scoreE","#seIn0");
    try{$("seIn0").select();}catch(e){}
  }
  function closeScore(){hide("scoreE");}
  [0,1].forEach(function(i){
    $("seIn"+i).addEventListener("input",seSync);
    $("seIn"+i).addEventListener("focus",function(){try{this.select();}catch(e){}});
  });
  document.querySelectorAll("#scoreE .stp button").forEach(function(b){
    b.addEventListener("click",function(){
      var inp=b.parentNode.querySelector("input"), v=parseInt(inp.value,10)||0;
      inp.value=String(Math.max(0,Math.min(HS()?hWord().length:999,v+(+b.getAttribute("data-d")))));seSync();
    });
  });
  $("seX").addEventListener("click",closeScore);
  function seRead(){
    var a=seVal(0), b=seVal(1);
    if(isNaN(a)||isNaN(b)||a<0||b<0||a>999||b>999){$("seNote").textContent="Enter both scores (0–999).";return null;}
    return [a,b];
  }
  $("seSave").addEventListener("click",function(){
    var v=seRead();if(!v)return;
    var a=v[0], b=v[1];
    if(!SP()&&a===b){$("seNote").textContent="Ping pong needs a winner: the scores can’t be equal.";return;}
    if(HS()){
      var L=hWord().length;
      if(a>L||b>L){$("seNote").textContent="Letters go from 0 to "+L+".";return;}
      if((a===L)===(b===L)){$("seNote").textContent="One player must have all of "+hWord()+" ("+L+" letters).";return;}
      closeScore();hist.push(snap());S.a=a;S.b=b;hsEnd(a===L?1:0);return;
    }
    if(NB()&&a===b){$("seNote").textContent="A tied game goes to overtime: change the score or use Set live score.";return;}
    var pens=sePens(), pa=parseInt($("seP0").value,10), pb=parseInt($("seP1").value,10);
    if(pens&&(isNaN(pa)||isNaN(pb)||pa===pb||pa<0||pb<0||pa>99||pb>99)){$("seNote").textContent="Level: enter the penalties (they can’t be level).";return;}
    closeScore();
    hist.push(snap());
    S.vol=false;S.a=a;S.b=b;
    if(FC()){if(pens){S.per=2;S.pa=pa;S.pb=pb;}else if(S.per===2)S.per=0;fcEnd();return;}
    if(NB()){nbEnd();return;}
    ppEnd(a>b?0:1);render();callout(-1);
  });
  $("seLive").addEventListener("click",function(){
    var v=seRead();if(!v)return;
    if(HS()&&(v[0]>=hWord().length||v[1]>=hWord().length)){$("seNote").textContent="With all of "+hWord()+" the game is over: use Save result.";return;}
    closeScore();
    hist.push(snap());
    S.vol=false;S.a=v[0];S.b=v[1];
    /* Ping pong: a score that finishes the game by the rules ends it. */
    var w=SP()?-1:winner();
    if(w>=0)ppEnd(w);
    render();notice("Score set to "+v[0]+"–"+v[1]);callout(-1);
  });
  $("mBack").addEventListener("click",function(){closeMenu();closeSetup();});
  $("setupMenu").addEventListener("click",openMenu);
  $("mStats").addEventListener("click",function(){closeMenu();openStats();});
  $("mSettings").addEventListener("click",function(){closeMenu();openSettings();});
  /* Switch sides: shows the second player on top (or left), to match where the players stand.
     Only the view changes; the players, scores and colors stay with them. */
  function applyFlip(){document.documentElement.classList.toggle("swap",set.flip);}
  applyFlip();
  $("mFlip").addEventListener("click",function(){set.flip=!set.flip;saveSet();applyFlip();closeMenu();notice("Sides switched");});
  $("mVoice").addEventListener("click",toggleVoice);
  if(!window.speechSynthesis){$("mVoice").hidden=true;$("umpRow").hidden=true;$("langRow").hidden=true;$("vcRow").hidden=true;}

  /* ---------- Winner screen ---------- */
  function fillOverFc(){
    var w=S.r==null?-1:S.r, nm=names(), dr=w<0, wc=dr?"#0d2440":HEX[SC[w]], leg1=set.fmt===2&&!M.done;
    $("over").classList.toggle("wk",!dr&&SC[w]==="black");
    $("over").style.setProperty("--wc",wc);document.documentElement.style.setProperty("--wc",wc);
    $("ovK").textContent=fcKicker();
    var wcr=!dr&&CL[w]?crest(CK[w],"crest ovc"):null;if(wcr)$("ovK").insertBefore(wcr,$("ovK").firstChild);
    var L=dr?(leg1?["1st leg","ends","level"]:set.fmt===2?["The tie","ends","level"]:["It’s a","","draw"])
      :[nm[w],S.pen?"wins on":"wins the",S.pen?"penalties":leg1?"1st leg":set.fmt===2?"tie":set.fmt===3&&!M.done?"game":"match"];
    var h=$("ovW");h.innerHTML="";
    h.appendChild(el("span",null,L[0]));
    if(L[1]){var e=el("span");e.appendChild(el("em",null,L[1]));h.appendChild(e);}
    h.appendChild(el("span",null,L[2]));
    heat(dr?0:streak(sel[w]));
    /* Two legs: the aggregate once the tie is over. Winner's score first, as in ping pong. */
    var sc=set.fmt===2&&M.done?M.agg:[S.a,S.b], f=w===1?[sc[1],sc[0]]:[sc[0],sc[1]], s=$("ovS");s.innerHTML="";
    s.appendChild(numBox("",f[0]));s.appendChild(el("span","dash","–"));s.appendChild(numBox("lo",f[1]));
    s.setAttribute("aria-label","Final score "+f[0]+" to "+f[1]);
    var g=$("ovG");g.innerHTML="";
    if(set.fmt===3&&!dr)for(var i=0;i<2;i++)g.appendChild(el("i",i<M.w[w]?"on":null));
    var ag=M.agg, v=vsOf(sel[0],sel[1]);
    $("ovM").textContent=S.pen?"Penalties "+Math.max(S.pa,S.pb)+"–"+Math.min(S.pa,S.pb)
      :set.fmt===2&&M.done?"Aggregate "+(dr?ag[0]+"–"+ag[1]:ag[w]+"–"+ag[1-w])
      :set.fmt===3?(M.done?"Match "+M.w[w]+"–"+M.w[1-w]:M.w[0]===M.w[1]?"Match tied "+M.w[0]+"–"+M.w[1]:nm[M.w[0]>M.w[1]?0:1]+" leads "+Math.max(M.w[0],M.w[1])+"–"+Math.min(M.w[0],M.w[1]))
      :leg1?"2nd leg next":"Head to head";
    $("ovH").textContent=nm[0]+" "+v.r[0]+"–"+v.r[1]+" "+nm[1]+(v.d?" · "+v.d+(v.d===1?" draw":" draws"):"");
    $("ovNext").textContent=M.done?(set.fmt===1?"Play again":"Rematch"):set.fmt===2?"2nd leg":"Next game";
    $("ovUndo").textContent="Undo full time";
    fitWin();
  }
  function fillOverNb(){
    var w=S.r==null?0:S.r, nm=names(), wc=HEX[SC[w]];
    $("over").classList.toggle("wk",SC[w]==="black");
    $("over").style.setProperty("--wc",wc);document.documentElement.style.setProperty("--wc",wc);
    $("ovK").textContent=nbKicker()+(S.per?" · "+(S.per>1?S.per+" OT":"OT"):"");
    var wcr=CL[w]?crest(CK[w],"crest ovc"):null;if(wcr)$("ovK").insertBefore(wcr,$("ovK").firstChild);
    var h=$("ovW");h.innerHTML="";
    h.appendChild(el("span",null,nm[w]));
    var e=el("span");e.appendChild(el("em",null,"wins the"));h.appendChild(e);
    h.appendChild(el("span",null,set.nbo>1&&M.done?"series":"game"));
    heat(streak(sel[w]));
    var hi=Math.max(S.a,S.b), lo=Math.min(S.a,S.b), s=$("ovS");s.innerHTML="";
    s.appendChild(numBox("",hi));s.appendChild(el("span","dash","–"));s.appendChild(numBox("lo",lo));
    s.setAttribute("aria-label","Final score "+hi+" to "+lo);
    var g=$("ovG");g.innerHTML="";
    if(set.nbo>1)for(var i=0;i<nbNeed();i++)g.appendChild(el("i",i<M.w[w]?"on":null));
    var m0=M.w[0], m1=M.w[1], hh=h2h();
    $("ovM").textContent=set.nbo>1?(M.done?"Series "+M.w[w]+"–"+M.w[1-w]:m0===m1?"Series tied "+m0+"–"+m1:nm[m0>m1?0:1]+" leads "+Math.max(m0,m1)+"–"+Math.min(m0,m1))
      :S.per?"After "+(S.per>1?S.per+" overtimes":"overtime"):"Head to head";
    $("ovH").textContent=set.nbo>1?"Head to head "+hh[w]+"–"+hh[1-w]:nm[w]+" "+hh[w]+"–"+hh[1-w]+" "+nm[1-w];
    $("ovNext").textContent=set.nbo===1?"Play again":M.done?"Rematch":"Next game";
    $("ovUndo").textContent="Undo final";
    fitWin();
  }
  function fillOverHs(){
    var w=S.r==null?0:S.r, nm=names(), wc=HEX[SC[w]], wl=w?S.b:S.a;
    $("over").classList.toggle("wk",SC[w]==="black");
    $("over").style.setProperty("--wc",wc);document.documentElement.style.setProperty("--wc",wc);
    $("ovK").textContent=hsKicker();
    var h=$("ovW");h.innerHTML="";
    h.appendChild(el("span",null,nm[w]));
    var e=el("span");e.appendChild(el("em",null,"wins the"));h.appendChild(e);
    h.appendChild(el("span",null,set.hbo>1&&M.done?"match":"game"));
    heat(streak(sel[w]));
    /* The loser's word in letter tiles; the winner's letters under it. */
    var s=$("ovS");s.innerHTML="";s.appendChild(numBox("lo",hWord()));
    s.setAttribute("aria-label",nm[1-w]+" spelled "+hWord()+", "+nm[w]+" had "+(wl?hLet(wl):"no letters"));
    var g=$("ovG");g.innerHTML="";
    if(set.hbo>1)for(var i=0;i<hNeed();i++)g.appendChild(el("i",i<M.w[w]?"on":null));
    var m0=M.w[0], m1=M.w[1], hh=h2h();
    $("ovM").textContent=set.hbo>1&&!M.done?(m0===m1?"Match tied "+m0+"–"+m1:nm[m0>m1?0:1]+" leads "+Math.max(m0,m1)+"–"+Math.min(m0,m1))
      :wl?nm[w]+" had "+hLet(wl):nm[w]+" had no letters";
    $("ovH").textContent=set.hbo>1?(M.done?"Match "+M.w[w]+"–"+M.w[1-w]+" · ":"")+"Head to head "+hh[w]+"–"+hh[1-w]:nm[w]+" "+hh[w]+"–"+hh[1-w]+" "+nm[1-w];
    $("ovNext").textContent=set.hbo===1?"Play again":M.done?"Rematch":"Next game";
    $("ovUndo").textContent="Undo last shot";
    fitWin();
  }
  function fillOver(){
    if(HS()){fillOverHs();return;}
    if(FC()){fillOverFc();return;}
    if(NB()){fillOverNb();return;}
    $("ovUndo").textContent="Undo point";
    var w=winner();
    if(w<0)return;
    var nm=names(), hi=Math.max(S.a,S.b), lo=Math.min(S.a,S.b), m0=M.w[0], m1=M.w[1], match=set.bo>1, done=match&&M.done;
    var wc=HEX[SC[w]];
    $("over").classList.toggle("wk",SC[w]==="black");
    $("over").style.setProperty("--wc",wc);document.documentElement.style.setProperty("--wc",wc);
    $("ovK").textContent=match?"Game "+(m0+m1)+" · Best of "+set.bo:"Single game · to "+set.pts;
    var h=$("ovW");h.innerHTML="";
    h.appendChild(el("span",null,nm[w]));
    heat(streak(sel[w]));
    var e=el("span");e.appendChild(el("em",null,"wins the"));h.appendChild(e);
    h.appendChild(el("span",null,done?"match":"game"));
    var s=$("ovS");s.innerHTML="";
    s.appendChild(numBox("",hi));s.appendChild(el("span","dash","–"));s.appendChild(numBox("lo",lo));
    s.setAttribute("aria-label","Final score "+hi+" to "+lo);
    var g=$("ovG");g.innerHTML="";
    if(match)for(var i=0;i<need();i++)g.appendChild(el("i",i<M.w[w]?"on":null));
    var hh=h2h();
    $("ovM").textContent=!match?"Head to head":done?"Match "+M.w[w]+"–"+M.w[1-w]:m0===m1?"Match tied "+m0+"–"+m1:nm[m0>m1?0:1]+" leads "+Math.max(m0,m1)+"–"+Math.min(m0,m1);
    $("ovH").textContent=match?"Head to head "+hh[w]+"–"+hh[1-w]:nm[w]+" "+hh[w]+"–"+hh[1-w]+" "+nm[1-w];
    $("ovNext").textContent=set.bo===1?"Play again":M.done?"Rematch":"Next game";
    fitWin();
  }
  /* Winner on a streak: one badge under the kicker. It pops in after the title and its number
     rolls up from the old streak to the new one; from 4 a soft warm glow sits behind the title. */
  var HEAT=["","","Hot streak","Heating up","On fire","Blazing","Unstoppable"];
  function heat(n){
    var v=$("over").querySelector(".victory"), lv=Math.min(n,6), t=$("ovFire");
    v.className="victory"+(n>=2?" hot h"+lv:"");
    /* The screen is refilled when data reloads: keep the badge (and its one-time animation) if unchanged. */
    if(t.getAttribute("data-n")===String(n)&&!t.hidden===n>=2)return;
    t.setAttribute("data-n",String(n));
    t.hidden=n<2;t.innerHTML="";t.className="hotTag s"+lv;
    if(n<2){t.removeAttribute("aria-label");return;}
    t.innerHTML=FLAME;
    var r=el("span","roll");r.appendChild(el("span",null,String(n-1)));r.appendChild(el("span",null,String(n)));
    t.appendChild(r);
    t.appendChild(el("b",null,"in a row"));
    t.appendChild(el("i",null,HEAT[lv]));
    t.setAttribute("role","img");t.setAttribute("aria-label",n+" wins in a row. "+HEAT[lv]);
  }
  /* The winner's name is as big as fits: long names shrink to the screen width. */
  function fitWin(){
    var h=$("ovW");
    if($("over").hidden)return;
    Array.prototype.forEach.call(h.children,function(c){c.style.fontSize="";});
    var max=h.clientWidth, fs=parseFloat(getComputedStyle(h).fontSize);
    Array.prototype.forEach.call(h.children,function(c){if(max&&c.scrollWidth>max)c.style.fontSize=Math.floor(fs*max/c.scrollWidth)+"px";});
  }
  window.addEventListener("resize",fitWin);
  function openOver(party){
    if(!$("menu").hidden||!$("setup").hidden||!$("picker").hidden||!$("stats").hidden||!$("settings").hidden)return;
    show("over","#ovNext");fillOver();edge("over");
    if(party)confetti(HS()?set.hbo>1&&M.done:FC()?set.fmt>1&&M.done:NB()?set.nbo>1&&M.done:set.bo>1&&M.done);
  }
  function closeOver(){hide("over");stopConfetti();$("ovFire").removeAttribute("data-n");}

  /* ---------- Confetti (winner screen) ----------
     A canvas over everything (no pointer events). Pieces burst up from the name,
     then flutter down; a match win gets a bigger burst. Off with reduced motion. */
  var cfRaf=0, cfPieces=[];
  function stopConfetti(){
    cancelAnimationFrame(cfRaf);cfRaf=0;cfPieces=[];
    var c=$("confetti");if(c){c.hidden=true;c.getContext("2d").clearRect(0,0,c.width,c.height);}
  }
  function confetti(big){
    if(calm)return;
    var c=$("confetti");
    if(!c){c=el("canvas");c.id="confetti";c.setAttribute("aria-hidden","true");document.body.appendChild(c);}
    var dpr=Math.min(window.devicePixelRatio||1,2), W=innerWidth, H=innerHeight;
    c.width=W*dpr;c.height=H*dpr;c.hidden=false;
    var x=c.getContext("2d");x.setTransform(dpr,0,0,dpr,0,0);
    var cs=getComputedStyle(document.documentElement);
    /* Gold, pale gold, white and the other side's color: all show on the winner's color. */
    var cols=[cs.getPropertyValue("--gold").trim()||"#fbbf24","#fde68a","#ffffff",HEX[SC[1-Math.max(0,winner())]],"#fca5a5"];
    var hw=$("ovW"), r=hw&&!$("over").hidden?hw.getBoundingClientRect():{left:W*.2,top:H*.3,width:W*.6,height:0};
    var ox=r.left+r.width/2, oy=r.top+r.height/2, n=big?220:130, sc=Math.min(1.25,Math.max(.8,W/420));
    cfPieces=[];
    for(var i=0;i<n;i++){
      var a=-Math.PI/2+(Math.random()-.5)*Math.PI*.95, v=(6+Math.random()*(big?11:8))*sc;
      cfPieces.push({x:ox+(Math.random()-.5)*r.width*.5,y:oy,vx:Math.cos(a)*v,vy:Math.sin(a)*v-2,
        w:(6+Math.random()*6)*sc,h:(9+Math.random()*8)*sc,rot:Math.random()*6.3,vr:(Math.random()-.5)*.35,
        tilt:Math.random()*6.3,vt:.08+Math.random()*.12,col:cols[i%cols.length],round:Math.random()<.22,d:Math.random()*30});
    }
    var t0=performance.now(), last=t0;
    cancelAnimationFrame(cfRaf);
    (function frame(now){
      var dt=Math.min(2.5,(now-last)/16.7);last=now;
      x.clearRect(0,0,W,H);
      var alive=0, fade=Math.max(0,Math.min(1,(5200-(now-t0))/900));
      cfPieces.forEach(function(p){
        if(p.d>0){p.d-=dt;alive++;return;}
        p.vy+=.22*dt;p.vx*=Math.pow(.985,dt);p.vy*=Math.pow(.985,dt);
        if(p.vy>3.2)p.vy=3.2;
        p.x+=(p.vx+Math.sin(p.tilt)*.8)*dt;p.y+=p.vy*dt;p.rot+=p.vr*dt;p.tilt+=p.vt*dt;
        if(p.y>H+20)return;
        alive++;
        x.save();x.globalAlpha=fade;x.translate(p.x,p.y);x.rotate(p.rot);x.scale(1,Math.cos(p.tilt));
        x.fillStyle=p.col;
        if(p.round){x.beginPath();x.arc(0,0,p.w*.45,0,6.3);x.fill();}
        else x.fillRect(-p.w/2,-p.h/2,p.w,p.h);
        x.restore();
      });
      if(alive&&fade>0)cfRaf=requestAnimationFrame(frame);else stopConfetti();
    })(t0);
  }
  $("ovNext").addEventListener("click",primary);
  $("ovUndo").addEventListener("click",undo);
  $("ovChange").addEventListener("click",function(){closeOver();openSetup();});
  $("ovX").addEventListener("click",closeOver);

  /* ---------- New match screen and player picker ---------- */
  var su=null, snoteT=null, pnT=null, pickSide=0, newCol="blue";
  function setupNote(t){$("setupNote").textContent=t;clearTimeout(snoteT);if(t)snoteT=setTimeout(function(){$("setupNote").textContent="";},3500);}
  function pickNote(t){$("pickNote").textContent=t;clearTimeout(pnT);if(t)pnT=setTimeout(function(){$("pickNote").textContent="";},3500);}
  function openSetup(){
    su={sel:[sel[0],sel[1]],first:"vol",bo:set.bo,pts:set.pts,every:set.every,kind:GK,fmt:set.fmt,dec:set.dec,nbo:set.nbo,hw:set.hw,hbo:set.hbo,hf:0,c:null};
    var c0=lastCx(sel[0]), c1=lastCx(sel[1]);
    su.c=SP()&&both()?[CL[0],CL[1]]:[c0[0],c1[0]];
    su.k=(FC()||NB())&&both()?[CK[0],CK[1]]:[c0[1],c1[1]];
    loadClubs();
    setupNote(locked()?"Starting a new match ends the current one.":"");
    renderSetup();show("setup","#start");$("setup").scrollTop=0;
  }
  function closeSetup(){closePicker();closeClubP();hide("setup");su=null;listen();}
  function setupOk(){return !!(su&&DB.players[su.sel[0]]&&DB.players[su.sel[1]]&&su.sel[0]!==su.sel[1]);}
  /* Picking the other side's player swaps the two sides. */
  function pickSetup(i,id){
    if(su.sel[1-i]===id){su.sel[1-i]=su.sel[i];var c=su.c[i];su.c[i]=su.c[1-i];su.c[1-i]=c;c=su.k[i];su.k[i]=su.k[1-i];su.k[1-i]=c;}
    else if(su.sel[i]!==id){var lc=lastCx(id);su.c[i]=lc[0];su.k[i]=lc[1];}
    su.sel[i]=id;renderSetup();
  }
  /* Wins in the game being looked at: ping pong keeps a lifetime count, FC counts its saved games. */
  function pw(p){return kind()!=="pp"?record(p.id).w:p.wins;}
  function byWins(){return pl().map(function(p){p.wins=pw(p);return p;}).sort(function(x,y){return y.wins-x.wins||x.name.localeCompare(y.name);});}
  function winsTxt(n){return n+(n===1?" win":" wins");}
  function pinfo(p){
    var r=record(p.id),n=r.w+r.l+r.d;
    if(kind()==="fc")return n?r.w+"W "+r.d+"D "+r.l+"L":"No games yet";
    if(kind()==="nba"||kind()==="horse")return n?r.w+"–"+r.l+" · "+Math.round(r.w/n*100)+"%":"No games yet";
    return winsTxt(p.wins)+(n?" · "+Math.round(r.w/n*100)+"%":"");
  }
  function renderSetup(){
    if(!su)return;
    var ps=byWins();
    /* Keep the choice valid if a player was deleted meanwhile. */
    [0,1].forEach(function(i){if(!DB.players[su.sel[i]])su.sel[i]=DB.players[sel[i]]&&sel[i]!==su.sel[1-i]?sel[i]:null;});
    [0,1].forEach(function(i){if(!su.sel[i]){for(var j=0;j<ps.length;j++)if(ps[j].id!==su.sel[1-i]){su.sel[i]=ps[j].id;break;}}});
    var uc=sideCols(su.sel[0],su.sel[1]);
    [0,1].forEach(function(i){
      var c=$("pc"+i), p=DB.players[su.sel[i]];
      /* Player records have no id field: give pinfo/streak the one from the selection. */
      if(p){p={id:su.sel[i],name:p.name,wins:p.wins};p.wins=pw(p);}
      c.style.setProperty("--pc",HEX[uc[i]]);c.classList.toggle("dk",uc[i]==="black");
      c.querySelector(".who small").textContent=capw(uc[i])+" side";
      c.querySelector(".av").textContent=p?initials(p.name):"+";
      var nb=c.querySelector(".who b"), st=p?streak(p.id):0;nb.textContent="";
      nb.appendChild(el("span","nm",p?p.name:dbState==="ready"?"Choose player":dbMsg()));
      if(st>=2)nb.appendChild(fire(st));
      c.querySelector(".who > span").textContent=p?pinfo(p):"";
      c.setAttribute("aria-label",capw(uc[i])+" side: "+(p?p.name+", "+pinfo(p)+(st>=2?", "+streakTxt(st):""):"no player")+". Change player");
    });
    var ok=setupOk(), n0=pname(su.sel[0])||capw(uc[0]), n1=pname(su.sel[1])||capw(uc[1]);
    var pc0=pcolor(su.sel[0]), clash=ok&&pc0&&pc0===pcolor(su.sel[1]);
    $("clashNote").textContent=clash?"Both play in "+capw(pc0)+": "+n1+" plays in "+capw(uc[1])+" this match.":"";
    $("setupH2h").hidden=!ok;
    if(ok){
      var v=vsOf(su.sel[0],su.sel[1]), tot=v.r[0]+v.r[1];
      $("shT").textContent=leadText(n0,n1,v.r);
      var g=v.last;
      if(g){var lw=gw(g), d=dayLabel(g.t).toLowerCase(), when=" "+(/^(today|yesterday)$/.test(d)?d:"on "+dayLabel(g.t));
        if(g.kind==="horse")$("shS").textContent="Last: "+gname(g,lw)+" won, "+gname(g,1-lw)+" spelled "+(g.x&&g.x.w==="PIG"?"PIG":"HORSE")+when;
        else $("shS").textContent=lw<0?"Last: drew "+g.a+"–"+g.b+when:"Last: "+gname(g,lw)+" won "+Math.max(g.a,g.b)+"–"+Math.min(g.a,g.b)+(g.x&&g.x.pa!=null&&g.a===g.b?" on pens":"")+when;}
      else $("shS").textContent="No games between them yet";
      $("shA").style.width=(tot?v.r[0]/tot*100:50)+"%";$("shB").style.width=(tot?v.r[1]/tot*100:50)+"%";
      $("shA").style.background=HEX[uc[0]];$("shB").style.background=HEX[uc[1]];
    }
    /* Rule cards: each shows its choice; dots show how many choices there are and which is on. */
    var fc=su.kind==="fc";
    $("setup").classList.toggle("fc",fc);
    $("setup").classList.toggle("nba",su.kind==="nba"||su.kind==="horse");
    $("setup").classList.toggle("horse",su.kind==="horse");
    [$("kindSeg"),$("bbSeg")].forEach(function(sg){sg.querySelectorAll("button").forEach(function(b){var k=b.getAttribute("data-kind"), on=k===su.kind||(k==="bb"&&isBB(su.kind));b.classList.toggle("on",on);b.setAttribute("aria-checked",String(on));});});
    $("bbSeg").hidden=!isBB(su.kind);
    [0,1].forEach(function(i){
      var nn=pname(su.sel[i]), wd=cWord();
      /* FC and NBA: the club or team card, which opens the picker. */
      var cb=$("cpk"+i), cr=cb.querySelector(".crs"), ci=su.c[i]?crest(su.k[i],"crest"):null;
      cr.innerHTML="";cr.classList.toggle("none",!ci);
      if(ci)cr.appendChild(ci);else cr.textContent=su.c[i]?initials(su.c[i]).slice(0,1):"+";
      cb.querySelector("small").textContent=nn||capw(wd);
      var cn=cb.querySelector("b");cn.textContent=su.c[i]||"Pick "+wd;cn.classList.toggle("ph",!su.c[i]);
      cb.setAttribute("aria-label",(nn?nn+"’s "+wd+": ":capw(wd)+": ")+(su.c[i]||"none")+". Change");
    });
    $("setupH2h").hidden=!ok;
    $("setup").querySelectorAll(".rc[data-k]").forEach(function(c){
      var k=c.getAttribute("data-k"), o=ruleOpts(k,n0,n1), ix=ruleIx(k,o), b=c.querySelector("b"), d=c.querySelector(".rd");
      if(b.textContent!==o[ix][1]){
        if(b.textContent&&c._tap){b.classList.remove("bump");void b.offsetWidth;b.classList.add("bump");}
        b.textContent=o[ix][1];
      }
      c._tap=false;
      if(d.children.length!==o.length){d.innerHTML="";o.forEach(function(){d.appendChild(el("i"));});}
      for(var q=0;q<o.length;q++)d.children[q].classList.toggle("on",q===ix);
      c.setAttribute("aria-label",c.querySelector("small").textContent+": "+o[ix][1]+". Tap to change");
    });
    $("start").disabled=!ok;
  }
  [0,1].forEach(function(i){$("pc"+i).addEventListener("click",function(){openPicker(i);});});
  function openPicker(i){
    if(!su)return;
    pickSide=i;$("pickQ").value="";$("setupAdd").hidden=$("setupSw").hidden=true;pickNote("");
    renderPicker();show("picker",".pt.selr,.pt.selk,#pickX");
  }
  function closePicker(){hide("picker");}

  /* ---------- FC club picker (sheet #clubP): leagues, then clubs; search across all ----------
     Picking the other player's club swaps the two, as the player picker does with players.
     "Type a club" keeps a free-text club (no crest), "No club" clears it. */
  var cp={side:0,lg:null,type:false};
  function openClubP(i){
    if(!su)return;
    cp={side:i,lg:null,type:false};
    var c=club(su.k[i]);if(c&&c.n===su.c[i])cp.lg=c.l;
    $("cpQ").value="";$("cpTypeIn").value="";
    loadClubs();show("clubP","#cpX");renderClubP();
    $("cpBody").scrollTop=0;
  }
  function closeClubP(){hide("clubP");}
  function pickClub(name,id){
    var i=cp.side;
    if(id&&su.k[1-i]===id&&su.c[1-i]){su.c[1-i]=su.c[i];su.k[1-i]=su.k[i];}
    su.c[i]=name;su.k[i]=id||"";
    closeClubP();renderSetup();
  }
  /* The clubs this player used most recently (newest first), for the top of the league list. */
  function recentClubs(pid){
    var out=[], seen={};
    for(var j=0;j<DB.games.length&&out.length<6;j++){
      var g=DB.games[j];if(g.kind!==cpKind()||!g.x)continue;
      var k=g.p1===pid?ckOk(g.x.k1):g.p2===pid?ckOk(g.x.k2):"";
      if(k&&!seen[k]&&club(k)){seen[k]=1;out.push(club(k));}
    }
    return out;
  }
  function crestOr(c,cls){var im=c.b?crest(c.i,cls):null;if(im)return im;var e=el("span",(cls||"crest")+" blank");e.setAttribute("aria-hidden","true");return e;}
  /* A name with the searched part highlighted (text nodes only, no HTML from data). */
  function hiName(n,q){
    var b=el("b"), f=fold(n), at=q?f.indexOf(q):-1;
    if(at<0){b.textContent=n;return b;}
    b.appendChild(document.createTextNode(n.slice(0,at)));b.appendChild(el("em",null,n.slice(at,at+q.length)));b.appendChild(document.createTextNode(n.slice(at+q.length)));
    return b;
  }
  /* The picker serves FC clubs and NBA teams: the leagues of the game on New match (a league's g, "fc" by default). */
  function cpKind(){return su&&su.kind==="nba"?"nba":"fc";}
  function cWord(){return cpKind()==="nba"?"team":"club";}
  function inKind(c){var l=CDB.lg[c.l];return !!l&&(l.g||"fc")===cpKind();}
  function renderClubP(){
    if(!su||$("clubP").hidden)return;
    var i=cp.side, nn=pname(su.sel[i]), uc=sideCols(su.sel[0],su.sel[1]), lg=CDB&&cp.lg?CDB.lg[cp.lg]:null;
    var q=fold($("cpQ").value.trim()), body=$("cpBody"), cur=su.k[i], oth=su.k[1-i]&&su.c[1-i]?su.k[1-i]:"";
    $("cpDot").style.background=HEX[uc[i]];
    var wd=cWord(), wds=wd+"s", nba=cpKind()==="nba";
    $("cpT").textContent=lg?lg.n:(nn?nn+"’s "+wd:capw(wd));
    var cnt=lg?CDB.c.filter(function(c){return c.l===lg.k;}).length:0;
    $("cpS").textContent=lg?(nn?nn+"’s "+wd+" · ":"")+cnt+" "+(lg.t||"clubs"):nba?"Choose a conference":"Choose a league";
    $("cpBack").hidden=!lg;
    $("cpBack").setAttribute("aria-label",nba?"Back to conferences":"Back to leagues");
    var all=CDB?CDB.c.filter(inKind):[];
    $("cpQ").placeholder=CDB?"Search "+all.length+(nba?" teams":" clubs and teams"):"Search "+wds;
    $("cpQ").setAttribute("aria-label","Search "+wds);
    $("cpTypeIn").placeholder=capw(wd)+" name";$("cpTypeIn").setAttribute("aria-label",capw(wd)+" name");
    $("cpTypeB").textContent="Type a "+wd;$("cpNone").textContent="No "+wd;
    $("cpType").hidden=!cp.type;$("cpTypeB").hidden=cp.type;
    body.innerHTML="";
    if(!CDB){body.appendChild(el("div","note",cdbErr?capw(wds)+" couldn’t load. Type a "+wd+" instead.":"Loading "+wds+"…"));return;}
    function tile(c){
      var t=el("button","ct"+(c.i===cur&&su.c[i]?" sel":"")+(c.i===oth?" oth":""));t.type="button";
      t.style.setProperty("--pc",HEX[uc[i]]);
      if(c.i===cur&&su.c[i]){var ck=el("span","ck");ck.innerHTML=CHECK;t.appendChild(ck);}
      if(c.i===oth){var ob=el("span","ob",pname(su.sel[1-i])||"Other");ob.style.background=HEX[uc[1-i]];t.appendChild(ob);}
      t.appendChild(crestOr(c,"crest"));t.appendChild(el("b",null,c.n));
      t.setAttribute("aria-label",c.n+(c.i===cur&&su.c[i]?", picked":c.i===oth?", "+(pname(su.sel[1-i])||"other player")+"’s "+wd+": picking it swaps":""));
      t.addEventListener("click",function(){pickClub(c.n,c.i);});
      return t;
    }
    if(q){
      var hits=all.filter(function(c){return (fold(c.n).indexOf(q)>-1||(c.a&&fold(c.a).indexOf(q)>-1));})
        .sort(function(x,y){return (fold(x.n).indexOf(q)===0?0:1)-(fold(y.n).indexOf(q)===0?0:1)||x.n.localeCompare(y.n);}).slice(0,40);
      body.appendChild(el("div","sec",hits.length?hits.length+" "+(hits.length===1?wd:wds):"No "+wd+" matches"));
      var ls=el("div","clist");
      hits.forEach(function(c){
        var r=el("button","cli"+(c.i===cur&&su.c[i]?" sel":""));r.type="button";
        r.appendChild(crestOr(c,"crest"));
        var m=el("span","m");m.appendChild(hiName(c.n,q));m.appendChild(el("span",null,CDB.lg[c.l]?CDB.lg[c.l].n:""));r.appendChild(m);
        if(c.i===oth)r.appendChild(el("span","badge",pname(su.sel[1-i])||"Other"));
        r.addEventListener("click",function(){pickClub(c.n,c.i);});
        ls.appendChild(r);
      });
      /* The typed text as a club name, so a search never ends with nothing to pick. */
      var typed=clubName($("cpQ").value);
      var u=el("button","cli type");u.type="button";
      u.appendChild(el("span","crest blank ty","Aa"));
      var um=el("span","m");um.appendChild(el("b",null,"Use “"+typed+"” as the "+wd));um.appendChild(el("span",null,"No crest · as typed"));u.appendChild(um);
      u.addEventListener("click",function(){pickClub(typed,"");});
      ls.appendChild(u);
      body.appendChild(ls);
      return;
    }
    if(lg){
      var g=el("div","cgrid");
      CDB.c.filter(function(c){return c.l===lg.k;}).forEach(function(c){g.appendChild(tile(c));});
      body.appendChild(g);
      return;
    }
    var rc=recentClubs(su.sel[i]);
    if(rc.length){
      body.appendChild(el("div","sec",(nn?nn+"’s":"Recent")+" recent"));
      var rw=el("div","recent");
      rc.forEach(function(c){var b=el("button","rch"+(c.i===cur&&su.c[i]?" sel":""));b.type="button";b.appendChild(crestOr(c,"crest"));b.appendChild(el("span",null,c.n));b.addEventListener("click",function(){pickClub(c.n,c.i);});rw.appendChild(b);});
      body.appendChild(rw);
    }
    body.appendChild(el("div","sec",nba?"Conferences":"Leagues"));
    var lgg=el("div","lgrid");
    CDB.l.forEach(function(l){
      if((l.g||"fc")!==cpKind())return;
      var n=CDB.c.filter(function(c){return c.l===l.k;}).length;if(!n)return;
      var b=el("button","lt");b.type="button";
      var m=el("span","lm");
      m.style.background=l.c||"var(--net)";m.textContent=l.s||"";
      b.appendChild(m);b.appendChild(el("b",null,l.n));b.appendChild(el("span",null,n+" "+(l.t||"clubs")));
      b.setAttribute("aria-label",l.n+", "+n+" "+(l.t||"clubs"));
      b.addEventListener("click",function(){cp.lg=l.k;$("cpQ").value="";renderClubP();$("cpBody").scrollTop=0;});
      lgg.appendChild(b);
    });
    body.appendChild(lgg);
  }
  [0,1].forEach(function(i){$("cpk"+i).addEventListener("click",function(){openClubP(i);});});
  $("cpX").addEventListener("click",closeClubP);
  $("cpBack").addEventListener("click",function(){cp.lg=null;$("cpQ").value="";renderClubP();});
  $("cpQ").addEventListener("input",renderClubP);
  $("cpNone").addEventListener("click",function(){pickClub("","");});
  $("cpTypeB").addEventListener("click",function(){cp.type=true;renderClubP();$("cpTypeIn").value=$("cpQ").value||(su.k[cp.side]?"":su.c[cp.side]||"");$("cpTypeIn").focus();});
  $("cpType").addEventListener("submit",function(e){e.preventDefault();var v=clubName($("cpTypeIn").value);if(!v)return;pickClub(v,"");});
  $("clubP").addEventListener("click",function(e){if(e.target===$("clubP"))closeClubP();});
  $("pickX").addEventListener("click",closePicker);
  $("pickQ").addEventListener("input",function(){renderPicker();});
  var CHECK='<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';
  var PLUS='<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  function renderPicker(){
    if(!su)return;
    var uc=sideCols(su.sel[0],su.sel[1]), i=pickSide, other=capw(uc[1-i]), ps=byWins(), q=$("pickQ").value.trim().toLowerCase(), g=$("pickGrid");
    $("pickT").textContent=capw(uc[i])+" side";
    $("pickSearch").hidden=ps.length<7;
    g.innerHTML="";
    if(!ps.length)g.appendChild(el("div","note",dbState==="ready"?"No players yet.":dbMsg()+"."));
    ps.forEach(function(p){
      if(q&&p.name.toLowerCase().indexOf(q)<0)return;
      var me=su.sel[i]===p.id, oth=su.sel[1-i]===p.id;
      var b=el("button","pt"+(me?(i?" selk":" selr"):"")+(oth?" oth":""));b.type="button";
      if(me){b.style.background=HEX[uc[i]];var ck=el("span","ck");ck.innerHTML=CHECK;ck.style.color=HEX[uc[i]];b.appendChild(ck);}
      if(oth){var bd=el("span","badge",other);bd.style.background=HEX[uc[1-i]];b.appendChild(bd);}
      var pst=streak(p.id);if(pst>=2)b.appendChild(fire(pst));
      b.appendChild(av(p.name,null,me?"":pcolor(p.id)));b.appendChild(el("b",null,p.name));b.appendChild(el("span",null,winsTxt(p.wins)));
      b.setAttribute("aria-pressed",String(me));
      b.setAttribute("aria-label",p.name+", "+winsTxt(p.wins)+(pst>=2?", "+streakTxt(pst):"")+(oth?", on the "+other.toLowerCase()+" side: picking swaps the sides":""));
      b.addEventListener("click",function(){pickSetup(i,p.id);closePicker();});
      g.appendChild(b);
    });
    if(dbState==="ready"){
      var ad=el("button","pt add");ad.type="button";
      var a=el("span","av");a.innerHTML=PLUS;ad.appendChild(a);ad.appendChild(el("b",null,"New player"));ad.appendChild(el("span",null,"\u00a0"));
      ad.addEventListener("click",function(){newCol=freeColor();$("setupSw").innerHTML="";$("setupSw").appendChild(swatches(newCol,function(c){newCol=c;}));$("setupAdd").hidden=$("setupSw").hidden=false;$("setupNew").focus();});
      g.appendChild(ad);
    }
    $("pickCap").textContent="Picking the "+other.toLowerCase()+" player swaps the sides.";
  }
  /* New match rules as cards (as in the mockup): a tap moves to the next choice. First serve is
     the first-side player, a volley for serve (default), or the second-side player. */
  var RULES={bo:[[1,"Single game"],[3,"Best of 3"],[5,"Best of 5"]],pts:[[11,"11 points"],[21,"21 points"]],every:[[1,"Every point"],[2,"2 points"],[5,"5 points"]],
    /* FC: format and what a level score at full time leads to. */
    fmt:[[1,"Single match"],[3,"Best of 3"],[2,"Two legs"]],dec:[["none","Draw"],["etp","ET + pens"],["pen","Pens"]],
    /* NBA 2K: a single game or a series. */
    nbo:[[1,"Single game"],[3,"Best of 3"],[5,"Best of 5"],[7,"Best of 7"]],
    /* HORSE: the word, the format, and who takes the first shot. */
    hw:[["HORSE","HORSE"],["PIG","PIG"]],hbo:[[1,"Single game"],[3,"Best of 3"],[5,"Best of 5"]]};
  function ruleOpts(k,n0,n1){return k==="first"?[[0,n0],["vol","Volley"],[1,n1]]:k==="hf"?[[0,n0||"Player 1"],[1,n1||"Player 2"]]:RULES[k];}
  function ruleIx(k,o){for(var q=0;q<o.length;q++)if(String(o[q][0])===String(su[k]))return q;return 0;}
  $("kindSeg").parentNode.querySelectorAll("#kindSeg button,#bbSeg button").forEach(function(b){
    b.addEventListener("click",function(){if(!su)return;var d=b.getAttribute("data-kind");if(d==="bb"&&isBB(su.kind))return;var k=d==="bb"?BB:okKind(d);if(k===su.kind)return;var old=su.kind;setBB(k);su.kind=k;
      /* Keep each player's pick per game while New match is open, so switching games and back keeps them. */
      su.mem=su.mem||{};var m=su.mem[old]=su.mem[old]||{};[0,1].forEach(function(i){if(su.sel[i])m[su.sel[i]]=[su.c[i]||"",su.k[i]||""];});
      var nm=su.mem[k]||{};[0,1].forEach(function(i){var v=nm[su.sel[i]]||lastCx(su.sel[i]);su.c[i]=v[0];su.k[i]=v[1];});
      renderSetup();});
  });
  $("setup").querySelectorAll(".rc[data-k]").forEach(function(c){
    c.addEventListener("click",function(){
      if(!su)return;
      var k=c.getAttribute("data-k"), o=ruleOpts(k,"",""), ix=ruleIx(k,o);
      su[k]=o[(ix+1)%o.length][0];c._tap=true;renderSetup();
    });
  });
  $("setupAdd").addEventListener("submit",function(e){
    e.preventDefault();
    var v=$("setupNew").value.trim();
    if(!v||!su)return;
    if(nameTaken(v)){pickNote("“"+v+"” is already a player.");return;}
    if(!online()){pickNote(dbMsg()+". Players can't be added yet.");return;}
    var id=api.addPlayer(v,hasCol?newCol:"");if(!hasCol)setColor(id,newCol);
    $("setupNew").value="";$("setupAdd").hidden=$("setupSw").hidden=true;$("setupNew").blur();
    pickSetup(pickSide,id);closePicker();setupNote("Added "+v+".");
  });
  function clubName(v){return String(v||"").replace(/[\u0000-\u001f\u007f]/g,"").replace(/\s+/g," ").trim().slice(0,24);}
  /* Start match: the small table on New match grows into the court. The court is drawn full size,
     then scaled down onto the small table's spot and springs open (transform only, so it stays on the
     compositor and smooth); a copy of New match fades out under it, and the names, scores and net
     contents pop in once it's open (.enter in app.css). Off with reduced motion. */
  var SPRG=null;
  function growFrom(r,ghost){
    var c=$("court"), W=c.offsetWidth, H=c.offsetHeight;
    if(ghost)ghost.animate([{opacity:1},{opacity:0}],{duration:260,delay:120,easing:"ease-out",fill:"forwards"}).onfinish=function(){ghost.remove();};
    if(!r||!W||!H||!c.animate){c.classList.remove("grow");return;}
    if(SPRG===null){var v=getComputedStyle(document.documentElement).getPropertyValue("--sprg").trim();SPRG=v||"cubic-bezier(.2,.9,.25,1)";}
    var sx=r.width/W, sy=r.height/H, rad=24;
    c.classList.add("grow","enter");
    var a=c.animate([
      {transform:"translate("+r.left+"px,"+r.top+"px) scale("+sx+","+sy+")",transformOrigin:"0 0",borderRadius:(rad/sx)+"px / "+(rad/sy)+"px"},
      {transform:"translate(0,0) scale(1,1)",transformOrigin:"0 0",borderRadius:"0px / 0px"}
    ],{duration:640,easing:SPRG});
    a.onfinish=a.oncancel=function(){c.classList.remove("grow");};
    clearTimeout(growFrom.t);growFrom.t=setTimeout(function(){c.classList.remove("enter");},1300);
  }
  function growPrep(){
    if(calm||!document.body.animate)return null;
    var t=$("pcs").getBoundingClientRect();
    if(!t.width||!t.height)return null;
    /* A still copy of New match (not reachable) to fade out while the real one is already closed. */
    var g=$("setup").cloneNode(true);
    /* Inner ids stay for its styles (#start); lookups by id still find the real screen, which comes first. */
    g.removeAttribute("id");g.classList.add("ghost");g.setAttribute("aria-hidden","true");g.inert=true;
    var st=$("setup").scrollTop;document.body.appendChild(g);g.scrollTop=st;
    return {r:t,g:g};
  }
  $("start").addEventListener("click",function(){
    if(!setupOk())return;
    var gr=growPrep();
    sel=[su.sel[0],su.sel[1]];saveSel();
    GK=okKind(su.kind);lset(K("ppkind"),GK);setBB(GK);
    set.bo=su.bo;set.pts=su.pts;set.every=su.every;
    if(FC()){set.fmt=su.fmt;set.dec=su.dec;}
    if(NB())set.nbo=su.nbo;
    if(HS()){set.hw=su.hw;set.hbo=su.hbo;}
    if(SP())CL=[clubName(su.c[0]),clubName(su.c[1])];
    CK=FC()||NB()?[CL[0]?ckOk(su.k[0]):"",CL[1]?ckOk(su.k[1]):""]:["",""];
    saveSet();
    M=newM();
    var f=su.first, su0=su;
    closeSetup();
    if(HS()){
      if(gr)growFrom(gr.r,gr.g);
      newGame(su0.hf,true);listen();
      say((lang==="he"?"משחק חדש. ":"New game. ")+names()[su0.hf]+(lang==="he"?" זורק ראשון.":" shoots first."));
      return;
    }
    if(SP()){
      if(gr)growFrom(gr.r,gr.g);
      newGame(0,true);listen();
      say(lang==="he"?(NB()?"משחק חדש. ניתור פתיחה.":"משחק חדש. פתיחה."):NB()?"New game. Tip-off.":"New match. Kick-off.");
      return;
    }
    /* Start the mic inside this tap (iPhone only lets the mic start from a tap), once the new game exists. */
    if(gr)growFrom(gr.r,gr.g);
    if(f==="vol"){startVol();listen();return;}
    newGame(f,true);listen();
    var n=names()[f];
    say(lang==="he"?"משחק חדש. הגשה ל"+n+".":"New game. "+n+" to serve.");
  });

  /* ---------- Stats: ranking, versus, history, players ---------- */
  var tab="rank", vsSel=[null,null], pnote="", pnoteT=null, addCol="", colOpen=null;
  function openStats(t){if(t)tab=t;SK=GK;renderStats();show("stats","[data-close]");$("stats").scrollTop=0;}
  function openSettings(){syncSettings();show("settings","[data-close]");$("settings").scrollTop=0;}
  document.querySelectorAll("[data-tab]").forEach(function(b){
    b.addEventListener("click",function(){tab=b.getAttribute("data-tab");renderStats();$("stats").scrollTop=0;});
  });
  function emptyCard(t){var c=el("div","card");c.appendChild(el("div","empty",t));return c;}
  function renderStats(){
    document.querySelectorAll("[data-tab]").forEach(function(b){var on=b.getAttribute("data-tab")===tab;b.classList.toggle("on",on);b.setAttribute("aria-selected",String(on));});
    var body=$("tabBody");body.innerHTML="";
    /* Ping pong / FC 27: which game the Ranking, Versus and History tabs count (once FC has been played). */
    if(tab!=="players"&&(GK!=="pp"||DB.games.some(function(g){return g.kind&&g.kind!=="pp";}))){
      var row=function(ks,cls,lbl){
        var sg=el("div","seg kseg"+(cls?" "+cls:""));sg.setAttribute("role","radiogroup");sg.setAttribute("aria-label",lbl);
        ks.forEach(function(k){
          var on=SK===k[0]||(k[0]==="bb"&&isBB(SK));
          var b=el("button",on?"on":null,k[1]);b.type="button";b.setAttribute("role","radio");b.setAttribute("aria-checked",String(on));
          b.addEventListener("click",function(){if(k[0]==="bb"&&isBB(SK))return;SK=k[0]==="bb"?BB:k[0];setBB(SK);renderStats();});sg.appendChild(b);
        });
        body.appendChild(sg);
      };
      row(KROW,"","Game");
      if(isBB(SK))row(BROW,"ksub","Basketball game");
    }
    VK=tab==="players"?null:SK;
    if(SK==="fc"||SK==="nba")loadClubs();
    try{({rank:renderRank,vs:renderVs,hist:renderHist,players:renderPlayers})[tab](body);}finally{VK=null;}
  }
  /* A player's last five games, oldest first: 1 win, 0 loss, -1 draw (FC). */
  function form(id){
    var r=[];
    var gs=G();
    for(var k=0;k<gs.length&&r.length<5;k++){var g=gs[k];if(g.p1!==id&&g.p2!==id)continue;var w=wid(g);r.push(w===id?1:w?0:-1);}
    return r.reverse();
  }
  var CROWN='<svg class="i crown" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8l4 4 5-7 5 7 4-4-2 11H5z"/></svg>';
  function renderRank(body){
    /* FC is a league table: 3 points a win, 1 a draw, then goal difference and goals scored. */
    /* NBA: wins counted from its games, then win rate, then point difference. */
    /* HORSE: as NBA, then letters given minus letters taken. */
    var fc=kind()==="fc", hs=kind()==="horse", nb=kind()==="nba"||hs;
    var ps=pl().map(function(p){var r=record(p.id),n=r.w+r.l+r.d;p.gw=r.w;p.gl=r.l;p.gd=r.d;p.rate=n?r.w/n:0;p.n=n;p.dif=hs?r.ga-r.gf:r.gf-r.ga;p.gf=r.gf;if(fc)p.wins=3*r.w+r.d;if(nb)p.wins=r.w;return p;})
      .sort(fc?function(x,y){return y.wins-x.wins||y.dif-x.dif||y.gf-x.gf||x.name.localeCompare(y.name);}
        :function(x,y){return y.wins-x.wins||y.rate-x.rate||(nb?y.dif-x.dif:0)||x.name.localeCompare(y.name);});
    if(!ps.length){body.appendChild(emptyCard(dbState==="ready"?"No players yet.":dbMsg()+"."));return;}
    if(ps.length>1){
      var pod=el("div","podium");pod.setAttribute("aria-hidden","true");
      [1,0,2].forEach(function(k){
        var p=ps[k], d=el("div","pod p"+(k+1)+(p?"":" none"));
        if(p){
          if(!k){var cw=el("span");cw.innerHTML=CROWN;d.appendChild(cw.firstChild);}
          d.appendChild(av(p.name,null,pcolor(p.id)));d.appendChild(el("b",null,p.name));
          var bk=el("div","blk");bk.appendChild(el("strong",null,p.wins));bk.appendChild(el("span",null,fc?(p.wins===1?"point":"pts"):p.wins===1?"win":"wins"));d.appendChild(bk);
        }
        pod.appendChild(d);
      });
      body.appendChild(pod);
    }
    var list=el("div","list");
    ps.forEach(function(p,i){
      var r=el("div","li"+(i===0&&p.wins>0?" top":"")+(p.id===flashId?" flash":""));
      r.appendChild(el("span","rk",i+1));r.appendChild(av(p.name,null,pcolor(p.id)));
      var m=el("div","m");m.appendChild(el("b",null,p.name));
      m.appendChild(el("span",null,!p.n?"No games yet":fc?p.n+" played · "+p.gw+"W "+p.gd+"D "+p.gl+"L · GD "+(p.dif>0?"+":"")+p.dif:nb?p.gw+"–"+p.gl+" · "+Math.round(p.rate*100)+"% · "+(p.dif>0?"+":"")+p.dif:p.gw+"–"+p.gl+" · "+Math.round(p.rate*100)+"%"));
      var f=form(p.id);
      if(f.length){var fm=el("div","form");f.forEach(function(x){fm.appendChild(el("i",x>0?null:x<0?"d":"l"));});m.appendChild(fm);}
      r.appendChild(m);r.appendChild(el("span","w",p.wins));
      var fw=f.filter(function(x){return x>0;}).length;
      r.setAttribute("aria-label",(i+1)+". "+p.name+", "+(fc?p.wins+" points":winsTxt(p.wins))+(f.length?", won "+fw+" of the last "+f.length:""));
      list.appendChild(r);
    });
    flashId=null;
    body.appendChild(list);
    body.appendChild(el("div","cap",hs?"Ranked by wins, then win rate and letters given minus letters taken. Bars show the last 5 games: green is a win.":nb?"Ranked by wins, then win rate and point difference. Bars show the last 5 games: green is a win.":fc?"3 points for a win, 1 for a draw, then goal difference. Bars show the last 5 games: green a win, gray a draw.":"Ranked by wins, then win rate. Bars show the last 5 games: green is a win."));
  }
  function playerSelect(i,cls){
    var box=el("div","pp "+cls), s=el("select"), ps=pl();
    box.style.background=HEX[sideCols(vsSel[0],vsSel[1])[i]];
    s.setAttribute("aria-label",i?"Second player":"First player");
    /* The player picked on the other side is left out of this list. */
    ps.forEach(function(p){if(p.id===vsSel[1-i])return;var o=el("option",null,p.name);o.value=p.id;s.appendChild(o);});
    s.value=vsSel[i];
    box.appendChild(el("span",null,(pname(vsSel[i])||"?")+" ▾"));
    box.appendChild(s);
    s.addEventListener("change",function(){if(vsSel[1-i]===s.value)vsSel[1-i]=vsSel[i];vsSel[i]=s.value;renderStats();});
    return box;
  }
  function gameRow(g,label){
    var r=el("div","gl"), w=gw(g), s=el("span","s"), x=g.x||{};
    r.appendChild(el("span","d",label));
    var a=el("span",w===1?"lo":null,gname(g,0)), b=el("span",w===0?"lo":null,gname(g,1));
    s.appendChild(a);s.appendChild(el("b",null,g.kind==="horse"?hlTxt(g,g.a)+" – "+hlTxt(g,g.b):g.a+" – "+g.b));s.appendChild(b);
    r.appendChild(s);
    /* FC: penalties, extra time and the clubs under the score. */
    var ex=[];
    if(x.c1||x.c2)ex.push((x.c1||"?")+" v "+(x.c2||"?"));
    if(x.pa!=null)ex.push("pens "+x.pa+"–"+x.pb);else if(x.et)ex.push("after extra time");
    if(x.ot)ex.push(x.ot>1?x.ot+" overtimes":"overtime");
    if(ex.length){
      var box=el("div","gx"), gc=el("div","gc");box.appendChild(r);
      /* FC clubs with their crests. */
      ex.forEach(function(t,j){
        if(j)gc.appendChild(document.createTextNode(" · "));
        if(j===0&&(x.c1||x.c2)&&(club(x.k1)||club(x.k2))){
          var a1=crest(x.k1,"crest");if(a1)gc.appendChild(a1);gc.appendChild(document.createTextNode((x.c1||"?")+" v "));
          var a2=crest(x.k2,"crest");if(a2)gc.appendChild(a2);gc.appendChild(document.createTextNode(x.c2||"?"));
        }else gc.appendChild(document.createTextNode(t));
      });
      box.appendChild(gc);return box;
    }
    return r;
  }
  /* One match in History: match score, then each game in order. gs is oldest first. */
  function matchRow(m,gs){
    /* FC two legs (bo 2): aggregate goals, then the second leg's penalties. */
    var w=[0,0], ag=[0,0];gs.forEach(function(g){var x=gw(g);if(x>=0)w[x]++;ag[0]+=g.a;ag[1]+=g.b;});
    var need=(m.bo+1)/2, done=w[0]>=need||w[1]>=need, mw=w[0]>w[1]?0:1, g0=gs[gs.length-1], two=m.bo===2;
    if(two){var lx=g0.x||{};done=gs.length>=2;mw=ag[0]!==ag[1]?(ag[0]>ag[1]?0:1):lx.pa!=null&&lx.pa!==lx.pb?(lx.pa>lx.pb?0:1):-1;w=ag;}
    var live=!done&&m.id===M.id&&!M.done;
    var box=el("div","gm"), r=el("div","gl"), s=el("span","s");
    r.appendChild(el("span","d",timeLabel(g0.t)));
    s.appendChild(el("span",done&&mw===1?"lo":null,gname(g0,0)));
    s.appendChild(el("b",null,w[0]+" – "+w[1]));
    s.appendChild(el("span",done&&mw===0?"lo":null,gname(g0,1)));
    r.appendChild(s);box.appendChild(r);
    var sub=el("div","mg");
    var lp=g0.x&&g0.x.pa!=null&&two&&ag[0]===ag[1]?" · pens "+g0.x.pa+"–"+g0.x.pb:"";
    var mk=el("span","mk",two?"Two legs, aggregate"+lp:"Best of "+m.bo);if(!done)mk.appendChild(el("i",null,live?"Playing":"Not finished"));sub.appendChild(mk);
    var ul=el("span","ms");
    gs.forEach(function(g,i){
      var c=el("span",null);c.setAttribute("aria-label","Game "+(i+1)+": "+g.a+" to "+g.b);
      var gx=gw(g), hz=g.kind==="horse";c.appendChild(el(gx===0?"b":"i",null,hz?hlTxt(g,g.a):String(g.a)));c.appendChild(document.createTextNode("–"));c.appendChild(el(gx===1?"b":"i",null,hz?hlTxt(g,g.b):String(g.b)));
      ul.appendChild(c);
    });
    sub.appendChild(ul);box.appendChild(sub);
    return box;
  }
  function renderVs(body){
    var ps=pl(true);
    if(ps.length<2){body.appendChild(emptyCard(ps.length?"Add a second player to compare.":dbState==="ready"?"No players yet.":dbMsg()+"."));return;}
    [0,1].forEach(function(i){if(!DB.players[vsSel[i]]||vsSel[i]===vsSel[1-i])vsSel[i]=null;});
    if(!vsSel[0]&&!vsSel[1]&&both())vsSel=[sel[0],sel[1]];
    [0,1].forEach(function(i){if(!vsSel[i]){for(var j=0;j<ps.length;j++)if(ps[j].id!==vsSel[1-i]){vsSel[i]=ps[j].id;break;}}});
    var v=vsOf(vsSel[0],vsSel[1]), n0=pname(vsSel[0]), n1=pname(vsSel[1]), tot=v.r[0]+v.r[1];
    var card=el("div","card"), pk=el("div","pick2");
    pk.appendChild(playerSelect(0,"r"));pk.appendChild(el("span","vs","VS"));pk.appendChild(playerSelect(1,"k"));
    card.appendChild(pk);
    var big=el("div","bigvs"), t0=el("div","tiles"), t1=el("div","tiles");
    var vc=sideCols(vsSel[0],vsSel[1]), nb0=numBox("tr",v.r[0]), nb1=numBox("tk",v.r[1]);
    nb0.style.setProperty("--c",HEX[vc[0]]);nb1.style.setProperty("--c",HEX[vc[1]]);
    t0.appendChild(nb0);t1.appendChild(nb1);
    big.appendChild(t0);big.appendChild(el("span","dash","–"));big.appendChild(t1);
    big.setAttribute("aria-label",n0+" "+v.r[0]+", "+n1+" "+v.r[1]);
    card.appendChild(big);
    var sp=el("div","split"),a=el("i"),b=el("i");
    a.style.width=(tot?v.r[0]/tot*100:0)+"%";b.style.width=(tot?v.r[1]/tot*100:0)+"%";
    a.style.background=HEX[vc[0]];b.style.background=HEX[vc[1]];
    sp.appendChild(a);sp.appendChild(b);card.appendChild(sp);
    var all=tot+v.d;
    card.appendChild(el("div","vsum",all?leadText(n0,n1,v.r)+(v.d?" · "+v.d+(v.d===1?" draw":" draws"):"")+" · "+all+(all===1?" game":" games"):"No games between them yet"));
    body.appendChild(card);
    var gs=G().filter(function(g){return (g.p1===vsSel[0]&&g.p2===vsSel[1])||(g.p1===vsSel[1]&&g.p2===vsSel[0]);}).slice(0,20);
    if(gs.length){
      body.appendChild(el("div","dayh","Recent games"));
      var c2=el("div","card");gs.forEach(function(g){c2.appendChild(gameRow(g,dayLabel(g.t).replace("Yesterday","Yest.")));});
      body.appendChild(c2);
    }
  }
  function renderHist(body){
    var GS=G();
    if(!GS.length){body.appendChild(emptyCard("Finished games appear here."));return;}
    /* Games of one best-of-3/5 match (same match id and players, next to each other) form one entry. */
    var items=[], last=null;
    GS.slice(0,150).forEach(function(g){
      var m=mOf(g);
      if(m&&last&&last.m&&last.m.id===m.id&&last.gs[0].p1===g.p1&&last.gs[0].p2===g.p2)last.gs.push(g);
      else{last={m:m,gs:[g]};items.push(last);}
    });
    var day=null, card=null;
    items.forEach(function(it){
      var g=it.gs[0], d=dayLabel(g.t);
      if(d!==day){day=d;body.appendChild(el("div","dayh",d));card=el("div","card");body.appendChild(card);}
      card.appendChild(it.m?matchRow(it.m,it.gs.slice().reverse()):gameRow(g,timeLabel(g.t)));
    });
    if(GS.length>150)body.appendChild(el("div","cap","Showing the latest 150 of "+GS.length+" games."));
  }
  function pNote(t){pnote=t;var n=$("pnote");if(n)n.textContent=t;clearTimeout(pnoteT);pnoteT=setTimeout(function(){pnote="";var m=$("pnote");if(m)m.textContent="";},3000);}
  var pInv=null;
  function renderPlayers(body){
    var f=el("form","addrow");f.setAttribute("autocomplete","off");
    var inp=el("input");inp.id="newp";inp.maxLength=14;inp.placeholder="New player name";inp.setAttribute("aria-label","New player name");inp.setAttribute("enterkeyhint","done");
    var ab=el("button","btn","Add");ab.type="submit";
    f.appendChild(inp);f.appendChild(ab);body.appendChild(f);
    if(!HEX[addCol])addCol=freeColor();
    var asw=swatches(addCol,function(c){addCol=c;});asw.classList.add("addsw");body.appendChild(asw);
    var nt=el("div","note",pnote);nt.id="pnote";nt.setAttribute("aria-live","polite");body.appendChild(nt);
    f.addEventListener("submit",function(e){
      e.preventDefault();
      var v=inp.value.trim();
      if(!v)return;
      if(nameTaken(v)){pNote("“"+v+"” is already a player.");return;}
      if(!online()){pNote(dbMsg()+". Players can't be added yet.");return;}
      var nid=api.addPlayer(v,hasCol?addCol:"");if(!hasCol)setColor(nid,addCol);
      addCol="";inp.value="";inp.blur();pNote("Added "+v+".");renderStats();
    });
    var ps=pl(), lk=locked();
    if(!ps.length){body.appendChild(emptyCard(dbState==="ready"?"No players yet. Add one above.":dbMsg()+"."));return;}
    var card=el("div","card");
    ps.forEach(function(p){
      var r=el("div","pmr"), rc=record(p.id), mid=el("div","nm2");
      var ni=el("input");ni.value=p.name;ni.maxLength=14;ni.setAttribute("aria-label","Rename "+p.name);ni.setAttribute("enterkeyhint","done");
      ni.addEventListener("keydown",function(e){if(e.key==="Enter"){e.preventDefault();ni.blur();}});
      ni.addEventListener("blur",function(){setTimeout(function(){if(!$("stats").hidden&&tab==="players"&&!(document.activeElement&&document.activeElement.tagName==="INPUT"))renderStats();},0);});
      ni.addEventListener("change",function(){
        var v=ni.value.trim();
        if(v===p.name)return;
        if(!v){ni.value=p.name;return;}
        if(nameTaken(v,p.id)){pNote("“"+v+"” is already a player.");ni.value=p.name;return;}
        api.rename(p.id,v);p.name=v;pNote("Renamed to "+v+".");
      });
      mid.appendChild(ni);
      var n=rc.w+rc.l;
      var who=personOf(p.id);
      mid.appendChild(el("div","meta",n+(n===1?" game":" games")+" · "+p.wins+(p.wins===1?" win":" wins")+(who?" · "+(who.me?"you":who.name):"")));
      var del=el("button","btn soft","Delete");del.type="button";
      var playing=lk&&(p.id===sel[0]||p.id===sel[1]);
      if(ps.length<=2||playing||who){del.disabled=true;del.title=who?"Has an account in this hub":playing?"Playing now":"Keep at least two players";}
      /* Players without an account can be invited: the person who opens the link becomes this player. */
      var inv=null;
      if(!who&&me&&people.length){
        inv=el("button","btn soft","Invite");inv.type="button";inv.setAttribute("aria-label","Invite "+p.name+" to join the hub");
        inv.addEventListener("click",function(){
          if(!sb){pNote("No connection. Try again when you're online.");return;}
          inv.disabled=true;
          sb.rpc("create_invite",{h:hub,p_player:p.id}).then(function(r){
            inv.disabled=false;
            if(r.error){pNote(rpcErr(r.error));return;}
            pInv={id:p.id,link:inviteLink(r.data)};renderStats();
          },function(e){inv.disabled=false;pNote(rpcErr(e));});
        });
      }
      confirm2(del,"Delete",function(){api.remove(p.id);pNote("Deleted "+p.name+".");});
      /* The avatar shows the player's color; tapping it opens the colors. */
      var cb=el("button","avb");cb.type="button";cb.appendChild(av(p.name,null,pcolor(p.id)||"black"));
      cb.setAttribute("aria-label","Color of "+p.name+": "+(pcolor(p.id)||"none")+". Change");cb.setAttribute("aria-expanded",String(colOpen===p.id));
      cb.addEventListener("click",function(){colOpen=colOpen===p.id?null:p.id;renderStats();});
      r.appendChild(cb);r.appendChild(mid);if(inv)r.appendChild(inv);r.appendChild(del);
      card.appendChild(r);
      if(pInv&&pInv.id===p.id&&!who){
        var lb=el("div","row linkbox pinv"), li=el("input");li.readOnly=true;li.value=pInv.link;li.setAttribute("aria-label","Invite link for "+p.name);
        var cp=el("button","btn soft","Copy");cp.type="button";
        cp.addEventListener("click",function(){copyText(li,function(ok){pNote(ok?"Link copied. It works once, for 7 days.":"Select the link and copy it.");});});
        lb.appendChild(li);lb.appendChild(cp);
        if(navigator.share){var sh=el("button","btn soft","Share");sh.type="button";sh.addEventListener("click",function(){shareLink(li.value,"Join “"+hubName()+"” as "+p.name);});lb.appendChild(sh);}
        card.appendChild(lb);
        card.appendChild(el("div","cap","Whoever opens this link and signs in plays as "+p.name+". It works once, for 7 days."));
      }
      if(colOpen===p.id){
        var cr=el("div","colrow");
        cr.appendChild(swatches(pcolor(p.id),function(c){setColor(p.id,c);pNote(p.name+" plays in "+c+".");}));
        card.appendChild(cr);
      }
    });
    body.appendChild(card);
    body.appendChild(el("div","cap","Tap a name to rename, a circle to change the color. Deleted players keep their name in past games."));
  }

  /* ---------- Hub panel: this hub, your hubs, account ---------- */
  var hubBusy=false;
  function hNote(t){$("hubNote").textContent=t||"";}
  function rpcErr(e){
    var m=String(e&&e.message||"");
    if(isNet(e||{}))return "No connection. Try again when you're online.";
    return m||"Something went wrong.";
  }
  /* Runs a database call from the panel: one at a time, errors shown in the panel. */
  function hubCall(name,args,done){
    if(hubBusy)return;
    if(!sb||!me){hNote("No connection. Try again when you're online.");return;}
    hubBusy=true;hNote("");
    sb.rpc(name,args).then(function(r){
      hubBusy=false;
      if(r.error){hNote(rpcErr(r.error));return;}
      done(r.data);
    },function(e){hubBusy=false;hNote(rpcErr(e));});
  }
  function openHub(){
    renderHub();
    show("hubP",hub?"#hubX":(prof.name?"#newHub":"#firstName"));
    $("hubP").scrollTop=0;
    if(hub)loadPeople();
  }
  function closeHub(){if(hub)hide("hubP");}
  $("hubX").addEventListener("click",closeHub);
  $("mHub").addEventListener("click",function(){closeMenu();openHub();});
  /* The hub chip on New match opens a small hub switcher right under it (at the user's request,
     instead of the full Hubs panel). Tap a hub to switch; "Manage hubs" opens the panel. */
  var CHECK='<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>';
  function hubPopOpen(){
    var pop=$("hubPop"), l=$("hubPopL"), chip=$("setupHub"), scr=$("setup");
    l.textContent="";
    hubs.forEach(function(h){
      var b=el("button","hpi"), t=el("span","t2");
      b.type="button";
      t.appendChild(el("span","nm",h.name));
      t.appendChild(el("small",null,(h.role==="owner"?"Owner":"Member")+" · "+h.members+(h.members===1?" member":" members")));
      b.appendChild(t);
      if(h.id===hub){var k=el("span","hk");k.innerHTML=CHECK;b.appendChild(k);b.setAttribute("aria-current","true");}
      b.addEventListener("click",function(){hubPopClose();if(h.id!==hub)goHub(h.id,h.name);});
      l.appendChild(b);
    });
    pop.hidden=false;
    var op=pop.offsetParent||scr, r=chip.getBoundingClientRect(), sr=op.getBoundingClientRect();
    pop.style.top=(r.bottom-sr.top+op.scrollTop+8)+"px";
    pop.style.left=(r.left-sr.left+op.scrollLeft)+"px";
    chip.setAttribute("aria-expanded","true");
    var f=l.querySelector("[aria-current]")||l.firstChild||$("hubPopM");
    try{f.focus({preventScroll:true});}catch(e){}
  }
  function hubPopClose(back){
    if($("hubPop").hidden)return;
    $("hubPop").hidden=true;
    $("setupHub").setAttribute("aria-expanded","false");
    if(back)try{$("setupHub").focus({preventScroll:true});}catch(e){}
  }
  $("setupHub").addEventListener("click",function(e){e.stopPropagation();if($("hubPop").hidden)hubPopOpen();else hubPopClose(true);});
  $("hubPopM").addEventListener("click",function(){hubPopClose();openHub();});
  /* A tap outside closes it (a tap on the chip itself is left to the chip, which toggles it). */
  document.addEventListener("click",function(e){if(!$("hubPop").hidden&&!$("hubPop").contains(e.target)&&!$("setupHub").contains(e.target))hubPopClose();},true);
  document.addEventListener("keydown",function(e){if(e.key==="Escape"&&!$("hubPop").hidden){e.stopImmediatePropagation();hubPopClose(true);}},true);
  $("setup").addEventListener("scroll",function(){hubPopClose();},{passive:true});
  function renderHub(){
    var first=!hub, cur=curHub();
    $("hubX").hidden=first;
    $("hubT").textContent=first?"Welcome":"Hubs";
    $("hubCur").hidden=first;
    $("hubLead").hidden=!first;
    $("nameGrp").hidden=!!prof.name;
    if(!$("nameGrp").hidden&&!$("firstName").value)$("firstName").value="";
    $("listT").textContent=hubs.length?"Your hubs":"Start a hub, or join one";
    $("hubList").hidden=!hubs.length;
    /* This hub */
    if(cur){
      var hn=$("hubName");
      if(document.activeElement!==hn)hn.value=cur.name;
      hn.readOnly=!isOwner();hn.setAttribute("aria-label",isOwner()?"Hub name (tap to rename)":"Hub name");
      $("hubRole").textContent=isOwner()?"Owner":"Member";
      $("delHubRow").hidden=!isOwner();
      var mine=null;people.forEach(function(x){if(x.me)mine=x.pid;});
      var ms=$("meSel");ms.innerHTML="";
      var o0=el("option",null,"Nobody (just watching)");o0.value="";ms.appendChild(o0);
      pl().forEach(function(p){
        var who=personOf(p.id);
        if(who&&!who.me)return;
        var o=el("option",null,p.name);o.value=p.id;ms.appendChild(o);
      });
      ms.value=mine&&DB.players[mine]?mine:"";
      $("meName").textContent=mine&&DB.players[mine]?DB.players[mine].name:"Nobody";
      /* Members */
      var ml=$("memList");ml.innerHTML="";
      if(!people.length)ml.appendChild(el("div","empty",online()?"Loading members…":"Members show when you're online."));
      people.forEach(function(x){
        var r=el("div","row mem"), p=x.pid&&DB.players[x.pid];
        r.appendChild(av(x.name,null,p?(pcolor(x.pid)||"black"):"black"));
        var t=el("span","t2",x.name+(x.me?" (you)":""));
        t.appendChild(el("small",null,(x.role==="owner"?"Owner":"Member")+(p?" · plays as "+p.name:"")));
        r.appendChild(t);
        if(isOwner()&&!x.me){
          var pr=el("button","btn soft",x.role==="owner"?"Member":"Owner");pr.type="button";
          pr.setAttribute("aria-label",x.role==="owner"?"Make "+x.name+" a member":"Make "+x.name+" an owner");
          confirm2(pr,pr.textContent,function(){hubCall("set_role",{h:hub,u:x.id,p_role:x.role==="owner"?"member":"owner"},function(){hNote(x.name+" is now "+(x.role==="owner"?"a member.":"an owner."));loadPeople();});});
          var rm=el("button","btn soft","Remove");rm.type="button";rm.setAttribute("aria-label","Remove "+x.name+" from the hub");
          confirm2(rm,"Remove",function(){hubCall("remove_member",{h:hub,u:x.id},function(){hNote(x.name+" was removed.");loadPeople();});});
          r.appendChild(pr);r.appendChild(rm);
        }
        ml.appendChild(r);
      });
      var owners=people.filter(function(x){return x.role==="owner";}).length;
      $("leaveH").textContent=people.length<=1?"You're the only member: the hub and its games are deleted":
        (isOwner()&&owners<=1?"The longest-standing member becomes the owner":"You can join again with a new invite");
    }
    /* Your hubs */
    var hl=$("hubList");hl.innerHTML="";
    hubs.forEach(function(h){
      var b=el("button","row hubi"+(h.id===hub?" on":""));b.type="button";
      b.appendChild(av(h.name,null,"black"));
      var t=el("span","t2",h.name);t.appendChild(el("small",null,(h.role==="owner"?"Owner":"Member")+" · "+h.members+(h.members===1?" member":" members")));
      b.appendChild(t);
      if(h.id===hub){var ck=el("span","ck");ck.innerHTML=CHECK;b.appendChild(ck);b.setAttribute("aria-current","true");}
      b.addEventListener("click",function(){if(h.id!==hub)goHub(h.id,h.name);else closeHub();});
      hl.appendChild(b);
    });
    /* Account */
    if(me){
      if(document.activeElement!==$("myName"))$("myName").value=prof.name;
      $("myEmail").textContent=me.email||(me.app_metadata&&me.app_metadata.provider?"with "+capw(me.app_metadata.provider):"");
    }
    var j=lj("ppjoin",null);if(!j)$("hubInv").hidden=true;
  }
  /* Name first (once per account): it labels the user for their hubmates and names their player. */
  function needName(then){
    if(prof.name){then();return;}
    var v=$("firstName").value.trim();
    if(!v){hNote("Type your name first.");try{$("firstName").focus();}catch(e){}return;}
    hubCall("set_my_name",{p_name:v},function(){prof.name=v;then();});
  }
  $("newHubF").addEventListener("submit",function(e){
    e.preventDefault();
    var n=$("newHub").value.trim();
    if(!n){hNote("Give the hub a name, like Office or Family.");$("newHub").focus();return;}
    needName(function(){hubCall("create_hub",{p_name:n,p_player:prof.name.slice(0,14)},function(id){goHub(id);});});
  });
  function doJoin(code){
    needName(function(){hubCall("join_hub",{code:code},function(id){try{localStorage.removeItem("ppjoin");}catch(x){}goHub(id);});});
  }
  $("joinF").addEventListener("submit",function(e){
    e.preventDefault();
    var c=joinCode($("joinCode").value);
    if(!c){hNote("Paste the whole invite link you were sent.");return;}
    doJoin(c);
  });
  /* A pending invite (opened from a link): show what it is for, then Join or Not now. */
  function checkJoin(){
    /* An invite carried in the account's own data (made by signing up from an invite, see the email sign-in):
       taken once, then cleared from the account. */
    var um=me&&me.user_metadata;
    if(um&&typeof um.join==="string"){
      if(!lj("ppjoin",null)&&/^[A-Za-z0-9_-]{16,64}$/.test(um.join))lset("ppjoin",JSON.stringify({c:um.join,t:Date.now()}));
      um.join=null;
      sb.auth.updateUser({data:{join:null}}).then(function(){},function(){});
    }
    var j=lj("ppjoin",null);
    if(!j||!j.c)return;
    if(Date.now()-(+j.t||0)>864e5){try{localStorage.removeItem("ppjoin");}catch(e){}return;}
    sb.rpc("invite_info",{code:j.c}).then(function(r){
      if(r.error)return;
      var d=r.data;
      if(!d){try{localStorage.removeItem("ppjoin");}catch(e){}openHub();hNote("That invite has expired or was already used. Ask for a new one.");return;}
      /* Already a member (say, someone opening their own link): go to that hub and say so, instead of nothing. */
      if(d.member){
        try{localStorage.removeItem("ppjoin");}catch(e){}
        if(d.hub_id!==hub){goHub(d.hub_id,String(d.hub||""));return;}
        var t="You’re already in "+String(d.hub||"this hub")+".";
        if(!$("setup").hidden)setupNote(t);else notice(t);
        return;
      }
      $("invHub").textContent=String(d.hub||"");
      $("invAs").textContent=d.player?"as "+d.player:"";
      $("hubInv").hidden=false;
      openHub();
    });
  }
  $("invJoin").addEventListener("click",function(){var j=lj("ppjoin",null);if(j&&j.c)doJoin(j.c);});
  $("invNo").addEventListener("click",function(){try{localStorage.removeItem("ppjoin");}catch(e){}$("hubInv").hidden=true;hNote("");});
  $("hubNameF").addEventListener("submit",function(e){e.preventDefault();$("hubName").blur();});
  $("hubName").addEventListener("change",function(){
    var v=this.value.trim(), cur=curHub();
    if(!cur||!isOwner())return;
    if(!v){this.value=cur.name;return;}
    hubCall("rename_hub",{h:hub,p_name:v},function(){cur.name=v;lset("pphubs",JSON.stringify(hubs));hubUi();renderHub();hNote("Renamed to "+v+".");});
  });
  /* Invite links: made on tap, then copied or shared with a second tap (iPhone needs a fresh tap for both). */
  function inviteLink(code){return location.origin+location.pathname+"#join="+code;}
  function copyText(inp,done){
    var v=inp.value;
    function fallback(){try{inp.focus();inp.select();inp.setSelectionRange(0,v.length);document.execCommand("copy");done(true);}catch(e){done(false);}}
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(v).then(function(){done(true);},fallback);
    else fallback();
  }
  function shareLink(url,title){if(navigator.share)navigator.share({title:"What’s the Score?",text:title,url:url}).catch(function(){});}
  $("invBtn").addEventListener("click",function(){
    hubCall("create_invite",{h:hub,p_player:null},function(code){
      $("invLink").value=inviteLink(code);$("invBox").hidden=false;$("invShare").hidden=!navigator.share;
      hNote("Anyone with this link can join "+hubName()+" for 7 days (up to 25 people). Send it only to people you know.");
    });
  });
  $("invCopy").addEventListener("click",function(){copyText($("invLink"),function(ok){hNote(ok?"Link copied.":"Select the link and copy it.");});});
  $("invShare").addEventListener("click",function(){shareLink($("invLink").value,"Join “"+hubName()+"” to keep score with us");});
  $("meSel").addEventListener("change",function(){
    var v=this.value||null;
    hubCall("link_player",{h:hub,p_player:v},function(){hNote(v?"You play as "+DB.players[v].name+".":"You're not linked to a player.");loadPeople();});
  });
  $("wkBtn").addEventListener("click",function(){
    hubCall("widget_key",{h:hub},function(k){
      $("wkKey").value=k;$("wkBox").hidden=false;$("wkBtn").textContent="New key";
      $("wkH").textContent="Paste it as the widget's Parameter. A new key stops the old one";
    });
  });
  $("wkCopy").addEventListener("click",function(){copyText($("wkKey"),function(ok){hNote(ok?"Key copied.":"Select the key and copy it.");});});
  confirm2($("leaveBtn"),"Leave",function(){var h=hub;hubCall("leave_hub",{h:h},function(){wipeHub(h);goHub("");});});
  confirm2($("delHub"),"Delete",function(){var h=hub;hubCall("delete_hub",{h:h},function(){wipeHub(h);goHub("");});});
  $("myNameF").addEventListener("submit",function(e){e.preventDefault();$("myName").blur();});
  $("myName").addEventListener("change",function(){
    var v=this.value.trim();
    if(!v){this.value=prof.name;return;}
    hubCall("set_my_name",{p_name:v},function(){prof.name=v;hNote("Name saved.");loadPeople();});
  });
  $("signOut").addEventListener("click",function(){
    if(!sb)return;
    var done=function(){me=null;wipeLocal();goHub("");};
    sb.auth.signOut({scope:"local"}).then(done,done);
  });
  confirm2($("delAcct"),"Delete",function(){
    hubCall("delete_account",{},function(){
      var done=function(){me=null;wipeLocal();goHub("");};
      sb.auth.signOut({scope:"local"}).then(done,done);
    });
  });

  /* ---------- Settings ---------- */
  var mq=window.matchMedia?matchMedia("(prefers-color-scheme: dark)"):null;
  function applyTheme(){
    var r=document.documentElement;
    if(set.theme==="system")r.removeAttribute("data-theme");else r.setAttribute("data-theme",set.theme);
    var bg=getComputedStyle(r).getPropertyValue("--bg").trim();
    $("tc").setAttribute("content",bg||"#000000");
  }
  if(mq){if(mq.addEventListener)mq.addEventListener("change",applyTheme);else if(mq.addListener)mq.addListener(applyTheme);}
  
  function syncSettings(){
    document.querySelectorAll("#cmdList .cw0").forEach(function(x){x.textContent=SC[0];});
    document.querySelectorAll("#cmdList .cw1").forEach(function(x){x.textContent=SC[1];});
    var lk=locked();
    $("settings").querySelectorAll(".seg[data-k]").forEach(function(sg){
      var k=sg.getAttribute("data-k");
      sg.classList.toggle("lock",lk&&k!=="theme");
      sg.querySelectorAll("button").forEach(function(b){
        var on=b.getAttribute("data-v")===String(set[k]);
        b.classList.toggle("on",on);b.setAttribute("aria-pressed",String(on));
        b.disabled=lk&&k!=="theme"&&!on;
      });
    });
    $("lockn").hidden=!lk;
    var tv={voice:voiceOn,cmd:set.cmd,wake:set.wake,one:set.one,hear:set.hear};
    document.querySelectorAll("button.tg[data-t]").forEach(function(b){var on=!!tv[b.getAttribute("data-t")];b.classList.toggle("on",on);b.setAttribute("aria-checked",String(on));});
    $("cmdh").textContent=denied?"Mic blocked in browser settings":useVosk()&&vk.st==="load"?"Loading voice model…":useVosk()&&vk.st==="fail"?"Voice model failed":"Say a name or color";
    var pn=[pname(sel[0])||"Player 1",pname(sel[1])||"Player 2"];
    document.querySelectorAll("#cmdList .pn0").forEach(function(x){x.textContent=pn[0];});
    document.querySelectorAll("#cmdList .pn1").forEach(function(x){x.textContent=pn[1];});
    $("cmdList").classList.toggle("noone",!set.one);
    $("oneRow").hidden=$("hearRow").hidden=!canCmd()||!set.cmd;
    var sy=$("sync");sy.textContent=syncTxt;sy.classList.toggle("ok",syncTxt==="Synced");
    /* Reset and Clear are for the hub's owners. */
    var own=isOwner();$("dangerBtn").hidden=!own;
    if(!own){$("dangerRows").hidden=$("dangerRows2").hidden=true;$("dangerBtn").setAttribute("aria-expanded","false");}
    syncLang();
  }
  document.addEventListener("click",function(e){
    var b=e.target.closest&&e.target.closest(".seg[data-k]>button");
    if(!b)return;
    var sg=b.parentNode, k=sg.getAttribute("data-k"), v=b.getAttribute("data-v");
    if($("setup").contains(sg)){if(su){su[k]=+v;renderSetup();}return;}
    if(k==="theme"){set.theme=v;applyTheme();}
    else{if(locked())return;set[k]=+v;}
    saveSet();syncSettings();render();
  });
  document.querySelectorAll("button.tg[data-t]").forEach(function(b){
    b.addEventListener("click",function(){
      var t=b.getAttribute("data-t");
      if(t==="voice"){toggleVoice();return;}
      if(t==="cmd"){set.cmd=!set.cmd;denied=false;if(set.cmd)listen();else hush();}
      if(t==="wake"){set.wake=!set.wake;if(set.wake)wake();else unwake();}
      if(t==="one")set.one=!set.one;
      if(t==="hear"){set.hear=!set.hear;if(!set.hear)$("hearDbg").hidden=true;}
      saveSet();syncSettings();
    });
  });
  $("dangerBtn").addEventListener("click",function(){
    var open=$("dangerRows").hidden;
    $("dangerRows").hidden=$("dangerRows2").hidden=!open;
    $("dangerBtn").setAttribute("aria-expanded",String(open));
  });
  confirm2($("resetRank"),"Reset",function(){api.resetWins();});
  confirm2($("clearHist"),"Clear",function(){api.clearGames();});

  /* ---------- Wake lock ---------- */
  var wl=null;
  function wake(){
    if(!set.wake||!navigator.wakeLock||document.visibilityState!=="visible")return;
    try{navigator.wakeLock.request("screen").then(function(l){wl=l;l.addEventListener("release",function(){if(wl===l)wl=null;});}).catch(function(){});}catch(e){}
  }
  function unwake(){if(wl){try{wl.release();}catch(e){}wl=null;}}
  document.addEventListener("visibilitychange",wake);
  document.addEventListener("pointerdown",function(){if(!wl)wake();},{passive:true});

  /* ---------- Voice commands ----------
     The mic listens while a game is on (and for 2 minutes after a win, for
     "new game"). Phones only allow it to start from a tap, so any tap starts it.
     Say "ping", then one command within 5 seconds. */
  var SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  /* Accepted words, with what speech engines commonly hear instead. */
  var W={
    wake:/^(ping|pings|pinged|pinging|pink|pinks|bing|pin|pins|king|being|thing|ding|ting|peng|pang|sing)$/,
    red:/^(red|reds|read|rad|redd|rid|ret|rhett|wed)$/,
    black:/^(black|blacks|block|blocks|back|blak|blac|plaque|plack|blank|flack)$/,
    point:/^(point|points|pointe|pointed|joint|pint|paint|appoint|goal|goals)$/,
    serve:/^(serve|serves|served|serving|service|server|servers|surf|surfs|serf)$/,
    nw:/^(new|knew|nu)$/, game:/^(game|games|gain)$/,
    /* Small words allowed inside a command without "ping": "point for red". */
    fill:/^(to|for|the|a|uh|um|oh)$/,
    /* One-word points without "ping": only clear forms, not words common in talk (read, back). */
    red1:/^(red|reds|redd)$/, black1:/^(black|blacks|blak|blac|block)$/
  };
  /* Color words, loose (with mishearings) and strict (for one-word points without "ping"). */
  var CW={red:[W.red,W.red1],black:[W.black,W.black1],
    blue:[/^(blue|blues|blew|blu|bloo)$/,/^(blue|blues)$/],
    green:[/^(green|greens|grin|gren|grain)$/,/^(green|greens)$/],
    purple:[/^(purple|purples|purpl|pupil)$/,/^(purple|purples)$/],
    orange:[/^(orange|oranges|orang|arrange)$/,/^(orange|oranges)$/],
    aqua:[/^(aqua|aquas|acqua|akwa|aqwa|aquia)$/,/^(aqua)$/]};
  /* The side a word names: the side's own color; "red" and "black" also still mean
     the first and second side when no side has that color. -1 if none. */
  function colorOf(w,strict){
    var k=strict?1:0;
    for(var i=0;i<2;i++)if(CW[SC[i]][k].test(w))return i;
    if(SC[0]!=="red"&&SC[1]!=="red"&&CW.red[k].test(w))return 0;
    if(SC[0]!=="black"&&SC[1]!=="black"&&CW.black[k].test(w))return 1;
    return -1;
  }
  /* Players' names work like their colors ("Dana", "point Dana", "Dana serves"): the first word of
     each name, lowercase, letters only. Skipped when both names start with the same word. */
  function nameKey(w){return String(w||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z]/g,"");}
  function pnames(){
    var a=[0,1].map(function(i){return nameKey(String(pname(sel[i])).split(/\s+/)[0]);});
    return a[0]&&a[0]===a[1]?["",""]:a;
  }
  /* The side a word names, by color or by player name; -1 if none. */
  function sideOf(w,strict){
    var c=colorOf(w,strict);if(c>=0)return c;
    var n=pnames(), k=nameKey(w);
    if(k)for(var i=0;i<2;i++)if(n[i]&&(n[i]===k||n[i]+"s"===k))return i;
    return -1;
  }
  /* Words that end a command, so they count even before the engine has settled on them. */
  var LAST=[W.red,W.black,W.game,W.serve];
  var rec=null, recOn=false, armed=false, denied=false, started=false, needTap=false,
      awakeUntil=0, done={}, lastAct=0, fails=[], beepAt=0, hearT=null;
  /* Second engine, for testing against the phone's own: Vosk (offline speech model in WebAssembly,
     vosk/ folder, lichess-org/vosk-browser). Loaded on first use; the model (40 MB) downloads once
     and is then kept on the phone by the worker. It only listens for the command words. */
  var VS=typeof WebAssembly==="object"&&typeof Worker==="function"&&!!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia)&&!!(window.AudioContext||window.webkitAudioContext);
  function useVosk(){return VS&&set.eng==="vosk";}
  function canCmd(){return !!SR||VS;}
  var vk={st:"",cl:null,rg:null,ms:null,src:null,pr:null,on:false,n:0,err:"",names:[],key:""};
  /* Command words, then everyday words that sound like them or are said at the table: with only the
     commands to pick from, Vosk forced talk onto them ("ready" -> "red").
     Only command words heard with confidence >= VCONF count ("ping" at any confidence: on its own
     it only wakes the mic); every other word becomes "~". No ping-like extras (pink, thing): they took
     "ping" away. */
  var VCMD=["ping","point","goal","serve","serves","new","game","red","black","blue","green","purple","orange","aqua","for","the","to"];
  var VWORDS=VCMD.concat(["[unk]","undo","ready","bread","head","said","bed","back","blank","do","you","no","know","and","under","into",
    "same","name","came","paint","joint","nerve","server","service","a","i","it","is","that","what",
    "was","yes","nice","shot","out","ball","net","one","two","good","go","on","come","let","score","table","great","in","of","my","your","again"]);
  var VCONF=0.75;
  function vFail(m){vk.st="fail";vk.err=m||"unknown error";vStop();syncSettings();}
  function vLoad(){
    if(vk.st==="load"||vk.st==="ready")return;
    vk.st="load";vk.err="";syncSettings();
    var u=function(f){return new URL("vosk/"+f,location.href).href;};
    import(u("vosk.wasm.js")).then(function(m){
      return m.createVoskClient({modelUrl:u("model-en.tar.gz"),workerUrl:u("vosk.worker.js"),wasmUrl:u("vosk.wasm"),logLevel:-2});
    }).then(function(cl){vk.cl=cl;vk.st="ready";syncSettings();listen();},function(e){vFail(e&&e.message||"couldn’t load the model");});
  }
  function vRecog(){
    if(vk.rg)return vk.rg;
    /* The players' names join the command words (rebuilt when the players change). */
    var nm=pnames().filter(function(x){return x&&VWORDS.indexOf(x)<0;});
    vk.names=nm;vk.key=pnames().join(",");
    var rg=vk.rg=new vk.cl.KaldiRecognizer(actx.sampleRate,JSON.stringify(VWORDS.concat(nm)));
    rg.setWords(true);
    /* Partial results only feed "Show what the mic hears": acting on them gave false points and
       undos, since Vosk changes its mind mid-phrase. Commands run on the final result of each
       phrase (about half a second after you stop talking). */
    rg.on("partialresult",function(m){var t=m&&m.result&&m.result.partial;if(t)showHeard(t.replace(/\[unk\]/g,"…"),false);});
    rg.on("result",function(m){
      var r=m&&m.result, ws=(r&&r.result)||[];
      if(!ws.length)return;
      var isC=function(x){return VCMD.indexOf(x)>-1||vk.names.indexOf(x)>-1;};
      var toks=ws.map(function(w){return isC(w.word)&&(+w.conf>=VCONF||w.word==="ping"||W.fill.test(w.word))?w.word:"~";});
      /* Shown: sure command words, unsure ones with "?", anything else as "…". */
      heardOne("v"+(vk.n++),ws.map(function(w,j){return toks[j]!=="~"?w.word:isC(w.word)?w.word+"?":"…";}).join(" ").replace(/…( …)+/g,"…"),true,toks);
    });
    return rg;
  }
  function vStart(){
    if(vk.st!=="ready"){vLoad();return;}
    if(vk.ms)return;
    audioUnlock();
    if(!actx){vFail("no audio");return;}
    recOn=true;
    navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1}}).then(function(ms){
      if(!wantListen()){ms.getTracks().forEach(function(t){t.stop();});recOn=false;micUi();return;}
      vk.ms=ms;started=true;
      var rg=vRecog();
      vk.src=actx.createMediaStreamSource(ms);
      vk.pr=actx.createScriptProcessor(4096,1,1);
      vk.pr.onaudioprocess=function(e){if(vk.on)try{rg.acceptWaveform(e.inputBuffer);}catch(x){}};
      var g=actx.createGain();g.gain.value=0;
      vk.src.connect(vk.pr);vk.pr.connect(g);g.connect(actx.destination);
      vk.on=true;
      if(actx.state!=="running"){
        try{actx.resume();}catch(x){}
        setTimeout(function(){if(vk.on&&actx.state!=="running"){needTap=true;if(both()&&!S.over)notice("Tap to turn the mic back on");vStop();micUi();}},600);
      }
      micUi();
    },function(e){
      recOn=false;
      if(e&&(e.name==="NotAllowedError"||e.name==="SecurityError")){if(started){needTap=true;}else{denied=true;syncSettings();}}
      micUi();
    });
  }
  function vStop(){
    vk.on=false;
    if(vk.pr){try{vk.pr.disconnect();vk.src.disconnect();}catch(e){}vk.pr.onaudioprocess=null;vk.pr=vk.src=null;}
    if(vk.ms){vk.ms.getTracks().forEach(function(t){t.stop();});vk.ms=null;}
    if(vk.rg){try{vk.rg.retrieveFinalResult();}catch(e){}}
    recOn=false;
  }
  function wantListen(){
    /* Only while the court is showing (not on New match or the sign-in screen), so opening the app
       and tapping around doesn't take the mic (and pause music) before a game starts. */
    return (useVosk()?vk.st!=="fail":!!SR)&&set.cmd&&!denied&&!needTap&&armed&&document.visibilityState==="visible"&&
      both()&&$("setup").hidden&&$("auth").hidden&&
      (!S.over||Date.now()-Math.max(lastAct,winTime)<120000);
  }
  function micUi(){var m=$("mic");m.hidden=!(recOn&&wantListen());m.classList.toggle("awake",awakeUntil>Date.now());}
  function listen(){
    if(!wantListen()||recOn)return;
    aSess("auto");
    if(useVosk()){vStart();micUi();return;}
    if(!rec){
      rec=new SR();rec.lang="en-US";rec.continuous=true;rec.interimResults=true;rec.maxAlternatives=1;
      rec.onstart=function(){recOn=true;started=true;done={};micUi();};
      rec.onend=function(){recOn=false;micUi();if(wantListen())setTimeout(listen,fails.length>4?3000:250);};
      rec.onerror=function(e){
        if(e.error==="not-allowed"||e.error==="service-not-allowed"){
          /* Before the first start this is the permission answer. Later it is the phone
             refusing a restart that no tap started: wait for the next tap instead. */
          if(started){needTap=true;if(both()&&!S.over)notice("Tap to turn the mic back on");}
          else{denied=true;syncSettings();}
          micUi();return;
        }
        if(e.error!=="no-speech"&&e.error!=="aborted"){var t=Date.now();fails=fails.filter(function(x){return t-x<5000;});fails.push(t);}
      };
      rec.onresult=heard;
    }
    try{rec.start();recOn=true;}catch(e){recOn=e&&e.name==="InvalidStateError";}
    micUi();
  }
  function hush(){if(vk.ms||vk.on)vStop();else if(rec&&recOn){try{rec.abort();}catch(e){}}awakeUntil=0;micUi();aSess("ambient");}
  function showHeard(t,fin){
    if(!set.hear)return;
    var d=$("hearDbg");d.textContent=(fin?"":"… ")+t;d.hidden=false;
    clearTimeout(hearT);hearT=setTimeout(function(){d.hidden=true;},4000);
  }
  /* Each result is read again in full every time it changes, from just after the last
     command it gave, so words the engine rewrites (pink -> ping) are picked up. The last
     word of a result that is still changing only counts if it finishes a command. */
  function heard(e){
    for(var i=e.resultIndex;i<e.results.length;i++){
      var r=e.results[i];
      heardOne(i,String(r[0]&&r[0].transcript||""),r.isFinal);
    }
  }
  /* One result (key i) from either engine. */
  function heardOne(i,txt,fin,toks){
    /* Vosk passes its tokens ("~" for any word that isn't a sure command word). */
    toks=toks||txt.toLowerCase().replace(/[’']/g,"").split(/[^a-z]+/).filter(Boolean);
    showHeard(txt,fin);
    if(Date.now()<speakingUntil){done[i]=toks.length;return;}
    var from=Math.min(done[i]||0,toks.length);
    /* Several commands in one breath ("red ... red") each count. */
    for(var end=parse(toks,from,fin);end>from;end=parse(toks,from,fin)){from=end;done[i]=end;}
  }
  /* Without "ping", a bare color only counts said on its own, not inside a sentence
     ("the red ball was out"): the words around it must be commands or nothing. */
  function cmdWord(w){return w==null||sideOf(w)>=0||[W.wake,W.point,W.serve,W.nw,W.game].some(function(re){return re.test(w);});}
  function alone(toks,j){return cmdWord(toks[j-1])&&cmdWord(toks[j+1]);}
  /* Finds one command in toks[from..]; runs it and returns the index after it, else from. */
  function parse(toks,from,fin){
    var now=Date.now(), woke=awakeUntil>now, p=set.ping?(woke?{}:null):{}, gap=0;
    var zero=!S.over&&S.a+S.b===0;
    for(var j=from;j<toks.length;j++){
      var w=toks[j], tail=!fin&&j===toks.length-1;
      if(tail&&!LAST.some(function(re){return re.test(w);})&&sideOf(w)<0)break;
      if(W.wake.test(w)){
        p={};gap=0;woke=true;
        if(set.ping){awakeUntil=now+5000;lastAct=now;if(now-beepAt>1500){beepAt=now;beep();}micUi();}
        continue;
      }
      if(!p)continue;
      var hit=true, ci=sideOf(w);
      if(ci>=0)p.c=ci;
      else if(W.point.test(w))p.a="point";
      else if(W.serve.test(w))p.a="serve";
      else if(W.nw.test(w))p.n=true;
      else if(W.game.test(w)&&p.n)p.a="new";
      else hit=false;
      if(p.a==="new"||(p.a&&p.c!=null)){run(p);return j+1;}
      /* One-word points: "red" or "black" alone scores. If "serves" or "point" follows,
         let that word finish the command; at 0-0 wait while the phrase is still coming,
         since "red serves" picks the server there. */
      if(set.one&&p.c!=null&&!p.a&&!p.n&&(set.ping?woke:sideOf(w,true)===p.c&&alone(toks,j))){
        var nx=toks[j+1];
        if(nx!=null){if(!(W.serve.test(nx)||W.point.test(nx))){p.a="point";run(p);return j+1;}}
        else if(fin||!zero){p.a="point";run(p);return j+1;}
        else break;
      }
      /* Without "ping", a command's words must come together (small words allowed). */
      if(!set.ping){
        if(hit||(W.fill.test(w)&&(p.c!=null||p.a||p.n)))gap=0;
        else if(++gap>0){p={};gap=0;}
      }
    }
    return from;
  }
  function run(p){
    awakeUntil=0;lastAct=Date.now();micUi();
    if(p.a==="new"){
      if(!both()){notice("Choose two players first");return;}
      notice("Heard: new game");
      if(S.over)primary();else newGame(S.first);
      return;
    }
    var cn=pname(sel[p.c])||SC[p.c];
    /* Volley for serve: "blue", "point blue" or "blue serves" gives that side the serve. */
    if(S.vol&&!S.over){if(!both())return;notice("Heard: "+cn+" serves");hist.push(snap());S.vol=false;pickServer(p.c);return;}
    if(p.a==="point"){
      if(S.over){notice(set.ping?"Game over. Say “ping, new game”":"Game over. Say “new game”");return;}
      if(!both()){notice("Choose two players first");return;}
      if(HS()){notice("Tap Made or Missed");return;}
      notice((FC()?"Heard: goal ":NB()?"Heard: 2 for ":"Heard: point ")+cn);point(p.c);return;
    }
    if(SP()){notice(FC()?"No serve in FC":HS()?"No serve in HORSE":"No serve in NBA");return;}
    if(S.over||S.a+S.b>0){
      notice("Serve can only be chosen at 0–0");
      say(lang==="he"?"את ההגשה בוחרים רק באפס אפס.":"Serve can only be chosen at zero all.");
      return;
    }
    notice("Heard: "+cn+" serves");pickServer(p.c);
  }
  var actx=null;
  /* iPhone (Safari 16.4+): the app's own sounds (intro knock, "ping" beep) mix with music playing
     in another app instead of stopping it ("ambient"). Listening for voice commands needs the mic,
     which iOS only gives in a session that pauses other audio ("auto"); back to ambient when it stops. */
  function aSess(t){
    try{var a=navigator.audioSession;if(a&&a.type!==t){a.type=t;if(actx&&actx.state!=="running")actx.resume();}}catch(e){}
  }
  function audioUnlock(){
    if(!recOn&&!vk.ms&&!wantListen())aSess("ambient");
    if(!actx){var AC=window.AudioContext||window.webkitAudioContext;if(AC){try{actx=new AC();}catch(e){}}}
    if(actx&&actx.state==="suspended"){try{actx.resume();}catch(e){}}
  }
  function beep(){
    if(!actx)return;
    try{
      var t=actx.currentTime,o=actx.createOscillator(),g=actx.createGain();
      o.type="sine";o.frequency.value=880;
      g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(0.12,t+0.02);g.gain.exponentialRampToValueAtTime(0.0001,t+0.18);
      o.connect(g);g.connect(actx.destination);o.start(t);o.stop(t+0.2);
    }catch(e){}
  }
  /* A ping pong ball hitting the table: a short bright knock (noise through a band-pass, plus a fast
     falling tone). Made in WebAudio, no sound file. Plays only if the phone lets audio run. */
  function pock(pitch){
    if(!actx||actx.state!=="running")return;
    try{
      var t=actx.currentTime, sr=actx.sampleRate, len=Math.floor(sr*0.05), buf=actx.createBuffer(1,len,sr), d=buf.getChannelData(0);
      for(var i=0;i<len;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/len,6);
      var n=actx.createBufferSource();n.buffer=buf;
      var bp=actx.createBiquadFilter();bp.type="bandpass";bp.frequency.value=3200*pitch;bp.Q.value=1.6;
      var ng=actx.createGain();ng.gain.value=0.55;
      n.connect(bp);bp.connect(ng);ng.connect(actx.destination);n.start(t);
      var o=actx.createOscillator(),g=actx.createGain();
      o.type="sine";o.frequency.setValueAtTime(1650*pitch,t);o.frequency.exponentialRampToValueAtTime(1100*pitch,t+0.06);
      g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(0.32,t+0.002);g.gain.exponentialRampToValueAtTime(0.0001,t+0.07);
      o.connect(g);g.connect(actx.destination);o.start(t);o.stop(t+0.08);
    }catch(e){}
  }
  /* Capture phase, so taps on any control still count. */
  document.addEventListener("click",function(){armed=true;needTap=false;lastAct=Date.now();if(wantListen())aSess("auto");audioUnlock();listen();},true);
  document.addEventListener("visibilitychange",function(){if(document.visibilityState==="visible")listen();else hush();});
  setInterval(function(){
    if(awakeUntil&&Date.now()>awakeUntil){awakeUntil=0;notice("Didn’t catch that");}
    if(recOn&&!wantListen())hush();
    /* New players: rebuild Vosk's word list so their names are understood. */
    if(vk.rg&&vk.key!==pnames().join(",")){var was=vk.on;vStop();try{vk.rg.remove();}catch(e){}vk.rg=null;if(was)listen();}
    micUi();
  },1000);
  if(!canCmd()){$("cmdSec").hidden=true;$("cmdList").hidden=true;}
  if(set.eng==="vosk"&&!VS)set.eng="web";
  if(!SR&&!window.speechSynthesis){$("voiceT").hidden=true;$("voiceGrp").hidden=true;}

  /* ---------- Launch splash ----------
     Flips the tiles when the ball lands on them and opens the doors at the end.
     Times follow the ball's CSS animation (delay .45s, 1.1s long): lands at 25% and 60%. */
  (function(){
    var sp=$("splash");
    if(!sp)return;
    /* Switching hub reloads the page: no intro then. */
    var quick=false;try{quick=sessionStorage.getItem("ppquick")==="1";sessionStorage.removeItem("ppquick");}catch(e){}
    if(quick){sp.parentNode.removeChild(sp);return;}
    var done=false, timers=[];
    function hit(id,pitch){pock(pitch);var n=$(id);flipTo(n,1);n.classList.remove("hit");void n.offsetWidth;n.classList.add("hit");}
    function finish(){if(sp.parentNode)sp.parentNode.removeChild(sp);}
    function out(){
      if(done)return;done=true;
      timers.forEach(clearTimeout);
      if(calm){finish();return;}
      sp.classList.add("out");setTimeout(finish,460);
    }
    if(calm){flipTo($("sp1"),1);flipTo($("sp2"),1);timers.push(setTimeout(out,900));}
    else{
      audioUnlock();
      var ball=sp.querySelector(".spy"), an=ball.getAnimations?ball.getAnimations()[0]:null;
      var now=an&&an.currentTime!=null?an.currentTime:performance.now();
      [[725,function(){hit("sp1",1);}],[1110,function(){hit("sp2",0.92);}],[1850,out]].forEach(function(x){
        timers.push(setTimeout(x[1],Math.max(0,x[0]-now)));
      });
    }
    sp.addEventListener("pointerdown",out);
    document.addEventListener("keydown",function k(e){if(!done){out();}document.removeEventListener("keydown",k);});
  })();

  /* ---------- After a hub switch: fade the "Switching to …" screen out once the hub has loaded ---------- */
  (function(){
    var n=null;try{n=sessionStorage.getItem("ppsw");sessionStorage.removeItem("ppsw");}catch(e){}
    var r=document.documentElement, o=$("hubSw");
    if(n==null){r.classList.remove("hubsw");return;}
    $("hubSwN").textContent=n;
    var t0=Date.now();
    (function wait(){
      if(dbState==="connecting"&&Date.now()-t0<4000){setTimeout(wait,80);return;}
      setTimeout(function(){
        o.classList.add("out");
        setTimeout(function(){r.classList.remove("hubsw");o.classList.remove("out","on");},calm?0:360);
      },calm?0:150);
    })();
  })();

  /* ---------- Offline copy of the app (sw.js) ---------- */
  if("serviceWorker" in navigator&&/^https?:$/.test(location.protocol)){
    addEventListener("load",function(){navigator.serviceWorker.register("sw.js").catch(function(){});});
  }

  /* ---------- Start ---------- */
  savedSel=hub?lj(K("ppsel"),null):null;
  if(Array.isArray(savedSel))sel=[savedSel[0]||null,savedSel[1]||null];
  var resumed=loadGame();
  applyTheme();syncVoice();syncLang();
  render();
  if(dbState==="connecting")startDb();
  if(!resumed)openSetup();
  else{
    notice(S.over?"Last game restored":"Game resumed");
    if(S.over)setTimeout(function(){if(S.over)openOver();},600);
  }
})();
