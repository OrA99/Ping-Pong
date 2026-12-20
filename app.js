/* What’s the Score? (ping pong for now). Plain JavaScript, no build step. index.html loads this file. */
(function(){
  "use strict";
  var $=function(i){return document.getElementById(i)};
  function lget(k){try{return localStorage.getItem(k);}catch(e){return null;}}
  function lset(k,v){try{localStorage.setItem(k,v);}catch(e){}}
  function lj(k,d){try{var v=JSON.parse(localStorage.getItem(k)||"null");return v==null?d:v;}catch(e){return d;}}
  function el(tag,cls,txt){var e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e;}

  /* ---------- Per-phone settings (ppset) ---------- */
  var set={pts:11,every:5,wake:true,cmd:true,ping:true,one:true,hear:false,bo:1,theme:"system",eng:"web",flip:false};
  var ss=lj("ppset",null);
  if(ss){
    if(ss.pts===21)set.pts=21;
    if([1,2,5].indexOf(ss.every)>-1)set.every=ss.every;
    if(ss.wake===false)set.wake=false;
    if(ss.cmd===false)set.cmd=false;
    if(ss.ping===false)set.ping=false;
    if(ss.hear===true)set.hear=true;
    if(ss.one===false)set.one=false;
    if(ss.bo===3||ss.bo===5)set.bo=ss.bo;
    if(ss.theme==="dark"||ss.theme==="light")set.theme=ss.theme;
    if(ss.eng==="vosk")set.eng="vosk";
    if(ss.flip===true)set.flip=true;
  }
  function saveSet(){lset("ppset",JSON.stringify(set));}

  /* Current game (S) and match (M). Neither is saved: only finished games are. */
  var S={a:0,b:0,first:0,over:false}, M=newM(), hist=[];
  /* A match has an id; games of best of 3/5 carry it in their own id ("<uid>-m<match id>-<3|5>"),
     so History can group them without a database change. */
  function newM(){return {w:[0,0],done:false,id:Date.now().toString(36)+Math.random().toString(36).slice(2,6)};}
  function mOf(g){var m=/-m([a-z0-9]+)-([35])$/.exec(g.id||"");return m?{id:m[1],bo:+m[2]}:null;}

  /* ---------- Data: players and finished games ----------
     Stored in the Supabase database (tables players and games, rows tagged with
     the club). DB is what the app shows: the last copy loaded from the server
     ("base", also kept on the phone as an offline copy in ppcache) with the
     changes still waiting to be sent ("out", kept in ppout) applied on top.
     DB.players: id -> {name, wins, t, color}
     DB.games:   newest first, {id, p1, p2, n1, n2, a, b, t} */
  var cfg=window.PP_SUPABASE, sb=null, club=String(window.PP_CLUB||"main");
  var dbState=(cfg&&cfg.url&&cfg.key)?"connecting":"none", dbErr="";
  var DB={players:{},games:[]}, sel=[null,null];
  var base={players:{},games:[]}, out=lj("ppout",[]), flushing=false, needFetch=false, seeded=false;
  if(!Array.isArray(out))out=[];
  function uid(){return Date.now().toString(36)+Math.random().toString(36).slice(2,8);}
  function clone(x){return JSON.parse(JSON.stringify(x));}
  function commit(){changed();}
  function online(){return dbState==="ready";}
  /* Why there are no players to show yet. */
  function dbMsg(){
    if(dbState==="none")return "Database not set up";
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
  function saveOut(){lset("ppout",JSON.stringify(out));}
  function act(o){out.push(o);saveOut();apply(o,DB);commit();flush();}
  var api={
    addPlayer:function(name,color){var id=uid();act({k:"addP",id:id,name:name,wins:0,t:Date.now(),color:color||""});return id;},
    color:function(id,c){act({k:"col",id:id,color:c});},
    rename:function(id,name){act({k:"ren",id:id,name:name});},
    remove:function(id){act({k:"delP",id:id});},
    win:function(id,d){act({k:"win",id:id,d:d});},
    addGame:function(g,tag){g.id=uid()+(tag||"");act({k:"addG",g:{id:g.id,p1:g.p1,p2:g.p2,n1:g.n1,n2:g.n2,a:g.a,b:g.b,t:g.t}});return g.id;},
    delGame:function(id){act({k:"delG",id:id});},
    resetWins:function(){act({k:"reset"});},
    clearGames:function(){act({k:"clear"});}
  };
  function prow(id,r){var o={id:id,club:club,name:r.name,wins:r.wins||0,t:r.t||Date.now()};if(hasCol&&r.color)o.color=r.color;return o;}
  /* Player colors without a players.color column: one row per player in the games table, id
     "col-<player id>", color in n1, a = b = t = 0. They are read into the players and never
     shown as games. With the column (supabase.sql), the column is used instead. */
  var CROW="col-";
  function crow(id,c){return {id:CROW+id,club:club,p1:id,p2:id,n1:c,n2:"",a:0,b:0,t:0};}
  function grow(g){return {id:g.id,club:club,p1:g.p1,p2:g.p2,n1:String(g.n1||""),n2:String(g.n2||""),a:g.a,b:g.b,t:g.t};}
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
    else if(o.k==="reset")q=P.update({wins:0}).eq("club",club);
    else if(o.k==="clear")q=G.delete().eq("club",club).not("id","like",CROW+"%");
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
    if(flushing||!sb||!out.length)return;
    flushing=true;
    send(out[0]).then(function(e){
      flushing=false;
      if(e&&isNet(e)){netDown=true;status();render();setTimeout(flush,5000);return;}
      if(netDown){netDown=false;render();}
      /* No color column yet (supabase.sql not updated): keep colors on this phone, send the rest. */
      if(e&&e.code==="42703"&&hasCol){noColorCol();flush();return;}
      var o=out.shift();saveOut();
      if(e){dbErr=String(e.code||"");setSync("A change was refused by the database ("+(e.message||e.code)+").");needFetch=true;}
      else{apply(o,base);if(o.old)OLD_KEYS.forEach(function(k){try{localStorage.removeItem(k);}catch(x){}});}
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
    if(!sb)return;
    if(flushing||out.length){needFetch=true;flush();return;}
    needFetch=false;
    Promise.all([
      sb.from("players").select(hasCol?"id,name,wins,t,color":"id,name,wins,t").eq("club",club),
      sb.from("games").select("id,p1,p2,n1,n2,a,b,t").eq("club",club).order("t",{ascending:false})
    ]).then(function(r){
      var e=r[0].error||r[1].error;
      if(e)throw e;
      if(flushing||out.length){needFetch=true;return;}
      var nb={players:{},games:[]};
      r[0].data.forEach(function(x){nb.players[x.id]={name:String(x.name||"?"),wins:+x.wins||0,t:+x.t||0,color:x.color?String(x.color):""};});
      var crs={}, mv=[];
      nb.games=r[1].data.filter(function(x){if(String(x.id).indexOf(CROW)===0){crs[x.p1]=String(x.n1||"");return false;}return true;})
        .map(function(x){return {id:x.id,p1:x.p1,p2:x.p2,n1:String(x.n1||""),n2:String(x.n2||""),a:+x.a||0,b:+x.b||0,t:+x.t||0};});
      Object.keys(nb.players).forEach(function(id){if(!nb.players[id].color&&crs[id])nb.players[id].color=crs[id];});
      /* Once the players.color column exists, colors stored as hidden rows move into it. */
      if(hasCol)Object.keys(crs).forEach(function(id){mv.push([id,nb.players[id]?nb.players[id].color:""]);});
      base=nb;lset("ppcache",JSON.stringify({club:club,players:nb.players,games:nb.games}));
      dbState="ready";offline=false;dbErr="";
      rebuild();status();seed();upColors();
      mv.forEach(function(x){act({k:"mvc",id:x[0],color:x[1]});});
    }).catch(function(e){
      if(e&&e.code==="42703"&&hasCol){noColorCol();fetchAll();return;}
      dbErr=e&&e.code?String(e.code):"";
      offline=true;
      if(dbState!=="ready"){dbState="error";selSig="";render();setSync("Can't reach the database"+(dbErr?" ("+dbErr+")":"")+".");}
      else status();
    });
  }
  /* Data saved on this phone by older versions (ppdb, or the name-based
     pprec/pplog/ppnames). Uploaded once, merged by name, then removed. */
  var OLD_KEYS=["ppdb","pprec","pplog","ppnames"];
  function readOld(){
    var o={players:{},games:[]}, d=lj("ppdb",null);
    if(d&&d.players&&typeof d.players==="object"){
      Object.keys(d.players).forEach(function(id){var p=d.players[id];if(p&&p.name)o.players[id]={name:String(p.name).trim().slice(0,14),wins:+p.wins||0,t:+p.t||Date.now()};});
      if(Array.isArray(d.games))o.games=d.games.filter(function(g){return g&&g.id&&g.p1&&g.p2;});
    }else{
      var rec=lj("pprec",{})||{}, log=lj("pplog",[]), nm=lj("ppnames",null), byName={}, now=Date.now(), n=0;
      var add=function(x){x=String(x||"").trim().slice(0,14);if(!x)return null;var k=x.toLowerCase();if(byName[k])return byName[k];var id=uid()+(n++);o.players[id]={name:x,wins:0,t:now+n};byName[k]=id;return id;};
      if(Array.isArray(nm))o.sel=[add(nm[0]),add(nm[1])];
      Object.keys(rec).forEach(function(x){var id=add(x);if(id)o.players[id].wins+=(+rec[x]||0);});
      if(Array.isArray(log))log.forEach(function(g,i){var p1=add(g.n1),p2=add(g.n2);if(!p1||!p2)return;o.games.push({id:uid()+"g"+i,p1:p1,p2:p2,n1:o.players[p1].name,n2:o.players[p2].name,a:+g.a||0,b:+g.b||0,t:now-i});});
    }
    return Object.keys(o.players).length?o:null;
  }
  /* After the first load from the server: bring over old on-phone data, or start an empty club. */
  function seed(){
    if(seeded)return;
    seeded=true;
    var old=readOld();
    if(old){
      var byName={}, map={}, op={k:"bulk",players:[],games:[],wins:[],old:true};
      Object.keys(DB.players).forEach(function(id){byName[String(DB.players[id].name).toLowerCase()]=id;});
      Object.keys(old.players).forEach(function(id){
        var p=old.players[id], hit=byName[p.name.toLowerCase()];
        if(hit){map[id]=hit;if(p.wins)op.wins.push([hit,p.wins]);}
        else{map[id]=id;byName[p.name.toLowerCase()]=id;op.players.push({id:id,name:p.name,wins:p.wins||0,t:p.t||Date.now()});}
      });
      old.games.forEach(function(g){
        if(!map[g.p1]||!map[g.p2])return;
        op.games.push({id:g.id,p1:map[g.p1],p2:map[g.p2],n1:String(g.n1||""),n2:String(g.n2||""),a:+g.a||0,b:+g.b||0,t:+g.t||0});
      });
      var os=old.sel||savedSel;
      act(op);
      /* Keep the players this phone had selected. */
      if(os&&(map[os[0]]||map[os[1]])){var ns=[map[os[0]]||sel[0],map[os[1]]||sel[1]];if(ns[0]!==ns[1]&&DB.players[ns[0]]&&DB.players[ns[1]]){sel=ns;saveSel();render();}}
    }else if(!Object.keys(DB.players).length){
      api.addPlayer("Player 1");api.addPlayer("Player 2");
    }
  }
  function startDb(){
    /* Show the offline copy at once, if this phone has one for this club. */
    var c=lj("ppcache",null);
    if(c&&c.club===club&&c.players){base={players:c.players,games:Array.isArray(c.games)?c.games:[]};dbState="ready";offline=true;rebuild();status();}
    else if(out.length){rebuild();}
    var sc=document.createElement("script");
    sc.src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/dist/umd/supabase.js";
    sc.onload=function(){
      try{sb=window.supabase.createClient(cfg.url,cfg.key,{auth:{persistSession:false,autoRefreshToken:false}});}
      catch(e){dbErr="client";if(dbState!=="ready"){dbState="error";render();}setSync("Can't start the database client.");return;}
      var kick=null;
      function soon(){clearTimeout(kick);kick=setTimeout(fetchAll,300);}
      try{
        sb.channel("pp-"+club)
          .on("postgres_changes",{event:"*",schema:"public",table:"players"},soon)
          .on("postgres_changes",{event:"*",schema:"public",table:"games"},soon)
          .subscribe();
      }catch(e){}
      flush();fetchAll();
    };
    sc.onerror=function(){dbErr="offline";offline=true;if(dbState!=="ready"){dbState="error";render();setSync("Can't reach the database.");}else status();};
    document.head.appendChild(sc);
    /* Live updates can drop; also check every 20 seconds and when coming back. */
    setInterval(function(){if(document.visibilityState==="visible"){flush();fetchAll();}},20000);
    window.addEventListener("online",function(){flush();fetchAll();});
    document.addEventListener("visibilitychange",function(){if(document.visibilityState==="visible"){flush();fetchAll();}});
  }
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
    DB.games.forEach(function(g){
      var w=g.a>g.b?g.p1:g.p2, l=g.a>g.b?g.p2:g.p1;
      if(w===sel[0]&&l===sel[1])r[0]++;
      else if(w===sel[1]&&l===sel[0])r[1]++;
    });
    return r;
  }
  function saveSel(){lset("ppsel",JSON.stringify(sel));}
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
  function inMatch(){return set.bo>1&&M.w[0]+M.w[1]>0&&!M.done;}
  function locked(){return (S.a+S.b>0&&!S.over)||inMatch();}
  function gameNo(){return M.w[0]+M.w[1]+(S.over?0:1);}
  function server(){
    var t=S.a+S.b, dp=set.pts-1, dl=2*dp;
    if(S.a>=dp&&S.b>=dp) return S.first^((Math.floor(dl/set.every)+t-dl)%2);
    return S.first^(Math.floor(t/set.every)%2);
  }
  function winner(){
    var m=Math.max(S.a,S.b);
    if(m>=set.pts&&Math.abs(S.a-S.b)>=2) return S.a>S.b?0:1;
    return -1;
  }
  /* The side that wins the game with the next point, or -1. */
  function gamePoint(){
    if(S.over)return -1;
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
    var k=JSON.stringify([S,M,hist,sel,set.pts,set.every,set.bo]);
    if(k===gameKey)return;
    gameKey=k;
    lset("ppgame",JSON.stringify({S:S,M:M,hist:hist,sel:sel,pts:set.pts,every:set.every,bo:set.bo,t:Date.now()}));
  }
  function loadGame(){
    var g=lj("ppgame",null);
    if(!g||!g.S||!g.M||!Array.isArray(g.M.w)||!Array.isArray(g.sel)||!(Date.now()-g.t<12*3600e3))return false;
    if(!(g.S.a+g.S.b>0||g.M.w[0]+g.M.w[1]>0))return false;
    if(g.sel[0]!==sel[0]||g.sel[1]!==sel[1])return false;
    S={a:+g.S.a||0,b:+g.S.b||0,first:g.S.first?1:0,over:!!g.S.over,gid:g.S.gid,wid:g.S.wid,vol:!!g.S.vol&&!g.S.over};
    M={w:[+g.M.w[0]||0,+g.M.w[1]||0],done:!!g.M.done,id:/^[a-z0-9]+$/.test(g.M.id||"")?g.M.id:newM().id};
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
    var r=[0,0], last=null;
    if(!x||!y||x===y)return {r:r,last:null};
    DB.games.forEach(function(g){
      var w=g.a>g.b?g.p1:g.p2, l=g.a>g.b?g.p2:g.p1;
      if(w===x&&l===y)r[0]++; else if(w===y&&l===x)r[1]++; else return;
      if(!last)last=g;
    });
    return {r:r,last:last};
  }
  function record(id){
    var r={w:0,l:0};
    DB.games.forEach(function(g){
      if(g.p1!==id&&g.p2!==id)return;
      if((g.a>g.b?g.p1:g.p2)===id)r.w++;else r.l++;
    });
    return r;
  }
  /* Hot streak: games won in a row, against anyone, up to the player's latest saved game. */
  function streak(id){
    if(!id)return 0;
    var gs=DB.games.filter(function(g){return g.p1===id||g.p2===id;}).sort(function(x,y){return y.t-x.t;}), n=0;
    for(var i=0;i<gs.length;i++){if((gs[i].a>gs[i].b?gs[i].p1:gs[i].p2)===id)n++;else break;}
    return n;
  }
  /* Animated flame (from 2 wins in a row). It grows with the streak: level f2..f6 sets the size,
     the number of tongues, the glow and the speed. withCount adds the number next to it. */
  var FLAME='<svg viewBox="0 0 24 32" aria-hidden="true"><path class="fo" d="M12 1c1 6 8 9.5 8 18a8 8 0 0 1-16 0c0-4.5 2.2-7 3.4-9 .4 3 1.8 4.6 3.1 4.8C9.6 9.2 11.6 5.2 12 1z"/><path class="fm" d="M12.4 11c.6 3.6 4.6 5.6 4.6 10.4a5 5 0 0 1-10 0c0-2.6 1.3-4 2-5.2.3 1.6 1.1 2.5 1.9 2.6-.4-3 .9-5.4 1.5-7.8z"/><path class="fc" d="M12.3 19.5c.4 2 2.6 3 2.6 5.4a2.9 2.9 0 0 1-5.8 0c0-1.6 1-2.6 1.6-3.4.2 1 .6 1.4 1 1.5-.1-1.4.3-2.5.6-3.5z"/></svg>';
  function fire(n,withCount){
    var lv=Math.min(n,6), f=el("span","fire f"+lv), k=lv<3?1:lv<5?2:3;
    for(var i=0;i<k;i++){var s=el("span","tn"+i);s.innerHTML=FLAME;f.appendChild(s);}
    if(withCount)f.appendChild(el("i",null,String(n)));
    f.setAttribute("aria-hidden","true");
    return f;
  }
  function streakTxt(n){return n>=2?n+" wins in a row":"";}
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
  /* The small line above the status: game number and format. */
  function kicker(){
    if(!both()&&!S.over)return "";
    if(set.bo>1)return "Game "+(S.over?M.w[0]+M.w[1]:gameNo())+" · Best of "+set.bo;
    return "Single game · to "+set.pts;
  }
  function render(){
    var nm=names(), sv=server(), w=winner(), ready=both(), gp=gamePoint(), live=ready&&!S.over;
    var deuce=S.a>=set.pts-1&&S.b>=set.pts-1, left=servesLeft();
    if(S.vol)live=false;
    SC=sideCols(sel[0],sel[1]);
    var rs=document.documentElement.style;rs.setProperty("--c0",HEX[SC[0]]);rs.setProperty("--c1",HEX[SC[1]]);
    flipTo($("a"),S.a); flipTo($("b"),S.b);
    [0,1].forEach(function(i){
      var h=$("s"+(i+1)), srv=live&&sv===i;
      h.querySelector(".nt").textContent=pname(sel[i])||(dbState==="ready"?"Choose player":"…");
      h.classList.toggle("serving",srv);
      h.classList.toggle("win",w===i);
      h.classList.toggle("gp",live&&gp===i);
      h.querySelector(".tag").textContent=matchPoint(gp)?"Match point":"Game point";
      h.classList.toggle("dk",SC[i]==="black");
      /* During the volley both sides show a gold "Won the volley?" badge to tap. */
      h.classList.toggle("vol",!!S.vol&&ready);
      h.querySelector(".srv").lastChild.textContent=S.vol?"Won the volley?":"Serving";
      h.querySelector(".side").textContent=capw(SC[i]);
      h.setAttribute("aria-label",(S.over?"Start next game":S.vol?nm[i]+" won the volley: serves first":"Point for "+nm[i])+", "+SC[i]+" side"+(srv?", serving":""));
      /* Serve dots: filled = serves left before it switches (not shown from deuce or with every 1). */
      var d=$("dots"+(i+1)), k=srv&&set.every>1&&!deuce?set.every:0;
      if(d.children.length!==k){d.innerHTML="";for(var j=0;j<k;j++)d.appendChild(el("i"));}
      for(var q=0;q<k;q++)d.children[q].classList.toggle("u",q>=left);
      /* Games won in this match (best of 3/5 only). */
      var pp=$("pips"+(i+1)), n=set.bo>1?need():0;
      if(pp.children.length!==n||!n){pp.textContent=n?"Games":"";for(var m=0;m<n;m++)pp.appendChild(el("i"));}
      for(var z=0;z<n;z++)pp.children[z].classList.toggle("on",z<M.w[i]);
    });
    var st=statusParts();
    var kk=kicker().split(" · "), ke=$("statusK");ke.textContent=kk[0];
    if(kk[1])ke.appendChild(el("span","kb",kk[1]));
    $("status").textContent=st[0];
    $("statusSub").textContent=st[1];
    $("pill").classList.toggle("gp",st[2]==="gp");
    $("offBadge").hidden=!(dbState==="ready"&&(offline||netDown));
    $("undo").disabled=hist.length===0;
    if(!$("over").hidden)fillOver();
    saveGame();
    micUi();
  }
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
    $("vch").textContent=good?"":(/iPhone|iPad|Macintosh/.test(navigator.userAgent)?"For a more natural voice, download an Enhanced or Premium "+(lang==="he"?"Hebrew":"English")+" voice in the phone’s Settings › Accessibility › Read & Speak › Voices (on older iOS: Spoken Content).":"");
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
  function point(p){
    if(S.over){
      if(Date.now()-winTime<700)return;
      primary();
      return;
    }
    if(!both()){if(pl().length)openSetup();else notice(dbMsg());return;}
    /* Volley for serve: the side that wins the rally serves first; no point is scored. */
    if(S.vol){hist.push(snap());S.vol=false;pickServer(p);return;}
    hist.push(snap());
    var ps=server();
    if(p===0)S.a++; else S.b++;
    var w=winner();
    if(w>=0){
      S.over=true;winTime=Date.now();
      var nm=names(), wid=sel[w];
      M.w[w]++;
      if(set.bo===1||M.w[w]>=need())M.done=true;
      flashId=wid;S.wid=wid;
      S.gid=api.addGame({p1:sel[0],p2:sel[1],n1:nm[0],n2:nm[1],a:S.a,b:S.b,t:Date.now()},set.bo>1?"-m"+M.id+"-"+set.bo:"");
      api.win(wid,1);
      clearTimeout(overT);
      overT=setTimeout(function(){if(S.over)openOver(true);},650);
    }
    render();
    callout(ps);
  }
  function undo(){
    if(!hist.length)return;
    var was=S, x=JSON.parse(hist.pop());
    S=x.S;M=x.M;
    if(was.over&&!S.over&&was.gid){api.delGame(was.gid);api.win(was.wid,-1);}
    clearTimeout(overT);closeOver();
    render();
    /* Undoing the volley's result goes back to the volley for serve. */
    if(S.vol){say(lang==="he"?"ראלי על ההגשה.":"Volley for serve.");return;}
    callout(-1);
  }
  /* Starts a game at 0-0 with the same players. The first serve alternates. */
  function newGame(first,silent){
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

  /* ---------- Overlays: shared open/close ---------- */
  /* Everything behind the open sheet or screen is inert, so Tab and screen
     readers stay inside it. The topmost one wins: panels, picker, then screens. */
  var LAYERS=["settings","stats","picker","menu","setup","over"];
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
    var e=!top?"blk":top==="over"?"wc":top==="menu"?"surf":"bg";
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
  ["menu","picker"].forEach(function(id){
    $(id).addEventListener("click",function(e){if(e.target===$(id))(id==="picker"?closePicker:closeMenu)();});
  });
  document.querySelectorAll("[data-close]").forEach(function(b){b.addEventListener("click",function(){hide(b.closest(".panel").id);});});
  document.addEventListener("keydown",function(e){
    if(e.key!=="Escape")return;
    if(!$("settings").hidden)hide("settings");
    else if(!$("stats").hidden)hide("stats");
    else if(!$("picker").hidden)closePicker();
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
    show("menu",inSetup?($("mBack").hidden?"#mFlip":"#mBack"):"#mNew");
  }
  function closeMenu(){hide("menu");}
  $("menuBtn").addEventListener("click",openMenu);
  $("mNew").addEventListener("click",function(){closeMenu();openSetup();});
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
  function fillOver(){
    var w=winner();
    if(w<0)return;
    var nm=names(), hi=Math.max(S.a,S.b), lo=Math.min(S.a,S.b), m0=M.w[0], m1=M.w[1], match=set.bo>1, done=match&&M.done;
    var wc=HEX[SC[w]];
    $("over").classList.toggle("wk",SC[w]==="black");
    $("over").style.setProperty("--wc",wc);document.documentElement.style.setProperty("--wc",wc);
    $("ovK").textContent=match?"Game "+(m0+m1)+" · Best of "+set.bo:"Single game · to "+set.pts;
    var h=$("ovW");h.innerHTML="";
    var st=streak(sel[w]), ns=el("span",null,nm[w]);
    if(st>=2){ns.appendChild(document.createTextNode(" "));ns.appendChild(fire(st,false));}
    h.appendChild(ns);
    heat(st);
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
  /* Winner on a streak: a tag ("3 wins in a row · Heating up"), sparks rising from 3 in a row,
     and from 4 a wall of flames along the bottom that grows with the streak. */
  function heat(n){
    var v=$("over").querySelector(".victory"), lv=Math.min(n,6), t=$("ovFire");
    v.querySelectorAll(".embers,.blaze").forEach(function(x){x.remove();});
    v.className="victory"+(n>=2?" hot h"+lv:"");
    t.hidden=n<2;t.innerHTML="";
    if(n<2)return;
    t.appendChild(fire(n,false));
    t.appendChild(el("b",null,n+" wins in a row"));
    t.appendChild(el("span",null,n>=6?"Unstoppable":n>=5?"On fire":n>=4?"Blazing":n>=3?"Heating up":"Hot streak"));
    if(lv>=4){
      var bz=el("div","blaze"), cnt=lv>=6?14:lv>=5?11:9;bz.setAttribute("aria-hidden","true");
      for(var i=0;i<cnt;i++){var s=el("span");s.innerHTML=FLAME;
        s.style.left=(i/(cnt-1)*100)+"%";s.style.setProperty("--fh",(0.55+((i*37)%10)/22).toFixed(2));
        s.style.animationDelay=(-(i*0.37)%1.2).toFixed(2)+"s";bz.appendChild(s);}
      v.insertBefore(bz,v.firstChild);
    }
    if(lv>=3&&!calm){
      var em=el("div","embers"), ne=lv>=6?40:lv>=5?30:lv>=4?20:12;em.setAttribute("aria-hidden","true");
      for(var j=0;j<ne;j++){var e=el("i");
        e.style.left=(Math.random()*100).toFixed(1)+"%";
        e.style.setProperty("--s",(2+Math.random()*(lv>=5?5:3)).toFixed(1)+"px");
        e.style.setProperty("--x",(Math.random()*60-30).toFixed(0)+"px");
        e.style.animationDuration=(2.6+Math.random()*3).toFixed(2)+"s";
        e.style.animationDelay=(-Math.random()*5).toFixed(2)+"s";
        em.appendChild(e);}
      v.insertBefore(em,v.firstChild);
    }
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
    if(party)confetti(set.bo>1&&M.done);
  }
  function closeOver(){hide("over");stopConfetti();}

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
    su={sel:[sel[0],sel[1]],first:"vol",bo:set.bo,pts:set.pts,every:set.every};
    setupNote(locked()?"Starting a new match ends the current one.":"");
    renderSetup();show("setup","#start");$("setup").scrollTop=0;
  }
  function closeSetup(){closePicker();hide("setup");su=null;}
  function setupOk(){return !!(su&&DB.players[su.sel[0]]&&DB.players[su.sel[1]]&&su.sel[0]!==su.sel[1]);}
  /* Picking the other side's player swaps the two sides. */
  function pickSetup(i,id){
    if(su.sel[1-i]===id)su.sel[1-i]=su.sel[i];
    su.sel[i]=id;renderSetup();
  }
  function byWins(){return pl().sort(function(x,y){return y.wins-x.wins||x.name.localeCompare(y.name);});}
  function winsTxt(n){return n+(n===1?" win":" wins");}
  function pinfo(p){var r=record(p.id),n=r.w+r.l;return winsTxt(p.wins)+(n?" · "+Math.round(r.w/n*100)+"%":"");}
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
      if(p)p={id:su.sel[i],name:p.name,wins:p.wins};
      c.style.background=HEX[uc[i]];c.classList.toggle("dk",uc[i]==="black");
      c.querySelector(".who small").textContent=capw(uc[i])+" side";
      c.querySelector(".av").textContent=p?initials(p.name):"+";
      var nb=c.querySelector(".who b"), st=p?streak(p.id):0;nb.textContent="";
      nb.appendChild(el("span","nm",p?p.name:dbState==="ready"?"Choose player":dbMsg()));
      if(st>=2)nb.appendChild(fire(st,true));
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
      if(g){var gw=g.a>g.b?0:1, d=dayLabel(g.t).toLowerCase();
        $("shS").textContent="Last: "+gname(g,gw)+" won "+Math.max(g.a,g.b)+"–"+Math.min(g.a,g.b)+" "+(/^(today|yesterday)$/.test(d)?d:"on "+dayLabel(g.t));}
      else $("shS").textContent="No games between them yet";
      $("shA").style.width=(tot?v.r[0]/tot*100:50)+"%";$("shB").style.width=(tot?v.r[1]/tot*100:50)+"%";
      $("shA").style.background=HEX[uc[0]];$("shB").style.background=HEX[uc[1]];
    }
    /* First serve: the red-side player, a volley for serve (default), or the black-side player. */
    var sb0=$("serveSeg").children;
    sb0[0].textContent=n0;sb0[2].textContent=n1;
    Array.prototype.forEach.call(sb0,function(b){var on=String(su.first)===b.getAttribute("data-v");b.classList.toggle("on",on);b.setAttribute("aria-pressed",String(on));});
    $("setup").querySelectorAll(".seg[data-k]").forEach(function(sg){
      var k=sg.getAttribute("data-k");
      sg.querySelectorAll("button").forEach(function(b){var on=b.getAttribute("data-v")===String(su[k]);b.classList.toggle("on",on);b.setAttribute("aria-pressed",String(on));});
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
      var pst=streak(p.id);if(pst>=2)b.appendChild(fire(pst,true));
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
  $("serveSeg").addEventListener("click",function(e){
    var b=e.target.closest("button");if(!b||!su)return;
    var v=b.getAttribute("data-v");su.first=v==="vol"?"vol":+v;renderSetup();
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
  $("start").addEventListener("click",function(){
    if(!setupOk())return;
    sel=[su.sel[0],su.sel[1]];saveSel();
    set.bo=su.bo;set.pts=su.pts;set.every=su.every;saveSet();
    M=newM();
    var f=su.first;
    closeSetup();
    if(f==="vol"){startVol();return;}
    newGame(f,true);
    var n=names()[f];
    say(lang==="he"?"משחק חדש. הגשה ל"+n+".":"New game. "+n+" to serve.");
  });

  /* ---------- Stats: ranking, versus, history, players ---------- */
  var tab="rank", vsSel=[null,null], pnote="", pnoteT=null, addCol="", colOpen=null;
  function openStats(t){if(t)tab=t;renderStats();show("stats","[data-close]");$("stats").scrollTop=0;}
  function openSettings(){syncSettings();show("settings","[data-close]");$("settings").scrollTop=0;}
  document.querySelectorAll("[data-tab]").forEach(function(b){
    b.addEventListener("click",function(){tab=b.getAttribute("data-tab");renderStats();$("stats").scrollTop=0;});
  });
  function emptyCard(t){var c=el("div","card");c.appendChild(el("div","empty",t));return c;}
  function renderStats(){
    document.querySelectorAll("[data-tab]").forEach(function(b){var on=b.getAttribute("data-tab")===tab;b.classList.toggle("on",on);b.setAttribute("aria-selected",String(on));});
    var body=$("tabBody");body.innerHTML="";
    ({rank:renderRank,vs:renderVs,hist:renderHist,players:renderPlayers})[tab](body);
  }
  /* Wins (true) and losses of a player's last five games, oldest first. */
  function form(id){
    var r=[];
    for(var k=0;k<DB.games.length&&r.length<5;k++){var g=DB.games[k];if(g.p1!==id&&g.p2!==id)continue;r.push((g.a>g.b?g.p1:g.p2)===id);}
    return r.reverse();
  }
  var CROWN='<svg class="i crown" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8l4 4 5-7 5 7 4-4-2 11H5z"/></svg>';
  function renderRank(body){
    var ps=pl().map(function(p){var r=record(p.id),n=r.w+r.l;p.gw=r.w;p.gl=r.l;p.rate=n?r.w/n:0;p.n=n;return p;})
      .sort(function(x,y){return y.wins-x.wins||y.rate-x.rate||x.name.localeCompare(y.name);});
    if(!ps.length){body.appendChild(emptyCard(dbState==="ready"?"No players yet.":dbMsg()+"."));return;}
    if(ps.length>1){
      var pod=el("div","podium");pod.setAttribute("aria-hidden","true");
      [1,0,2].forEach(function(k){
        var p=ps[k], d=el("div","pod p"+(k+1)+(p?"":" none"));
        if(p){
          if(!k){var cw=el("span");cw.innerHTML=CROWN;d.appendChild(cw.firstChild);}
          d.appendChild(av(p.name,null,pcolor(p.id)));d.appendChild(el("b",null,p.name));
          var bk=el("div","blk");bk.appendChild(el("strong",null,p.wins));bk.appendChild(el("span",null,p.wins===1?"win":"wins"));d.appendChild(bk);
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
      m.appendChild(el("span",null,p.n?p.gw+"–"+p.gl+" · "+Math.round(p.rate*100)+"%":"No games yet"));
      var f=form(p.id);
      if(f.length){var fm=el("div","form");f.forEach(function(x){fm.appendChild(el("i",x?null:"l"));});m.appendChild(fm);}
      r.appendChild(m);r.appendChild(el("span","w",p.wins));
      var fw=f.filter(Boolean).length;
      r.setAttribute("aria-label",(i+1)+". "+p.name+", "+winsTxt(p.wins)+(f.length?", won "+fw+" of the last "+f.length:""));
      list.appendChild(r);
    });
    flashId=null;
    body.appendChild(list);
    body.appendChild(el("div","cap","Ranked by wins, then win rate. Bars show the last 5 games: green is a win."));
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
    var r=el("div","gl"), w=g.a>g.b?0:1, s=el("span","s");
    r.appendChild(el("span","d",label));
    var a=el("span",w===0?null:"lo",gname(g,0)), b=el("span",w===1?null:"lo",gname(g,1));
    s.appendChild(a);s.appendChild(el("b",null,g.a+" – "+g.b));s.appendChild(b);
    r.appendChild(s);
    return r;
  }
  /* One match in History: match score, then each game in order. gs is oldest first. */
  function matchRow(m,gs){
    var w=[0,0];gs.forEach(function(g){w[g.a>g.b?0:1]++;});
    var need=(m.bo+1)/2, done=w[0]>=need||w[1]>=need, mw=w[0]>w[1]?0:1, g0=gs[gs.length-1];
    var live=!done&&m.id===M.id&&!M.done;
    var box=el("div","gm"), r=el("div","gl"), s=el("span","s");
    r.appendChild(el("span","d",timeLabel(g0.t)));
    s.appendChild(el("span",done&&mw!==0?"lo":null,gname(g0,0)));
    s.appendChild(el("b",null,w[0]+" – "+w[1]));
    s.appendChild(el("span",done&&mw!==1?"lo":null,gname(g0,1)));
    r.appendChild(s);box.appendChild(r);
    var sub=el("div","mg");
    var mk=el("span","mk","Best of "+m.bo);if(!done)mk.appendChild(el("i",null,live?"Playing":"Not finished"));sub.appendChild(mk);
    var ul=el("span","ms");
    gs.forEach(function(g,i){
      var c=el("span",null);c.setAttribute("aria-label","Game "+(i+1)+": "+g.a+" to "+g.b);
      c.appendChild(el(g.a>g.b?"b":"i",null,String(g.a)));c.appendChild(document.createTextNode("–"));c.appendChild(el(g.b>g.a?"b":"i",null,String(g.b)));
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
    card.appendChild(el("div","vsum",tot?leadText(n0,n1,v.r)+" · "+tot+(tot===1?" game":" games"):"No games between them yet"));
    body.appendChild(card);
    var gs=DB.games.filter(function(g){return (g.p1===vsSel[0]&&g.p2===vsSel[1])||(g.p1===vsSel[1]&&g.p2===vsSel[0]);}).slice(0,20);
    if(gs.length){
      body.appendChild(el("div","dayh","Recent games"));
      var c2=el("div","card");gs.forEach(function(g){c2.appendChild(gameRow(g,dayLabel(g.t).replace("Yesterday","Yest.")));});
      body.appendChild(c2);
    }
  }
  function renderHist(body){
    if(!DB.games.length){body.appendChild(emptyCard("Finished games appear here."));return;}
    /* Games of one best-of-3/5 match (same match id and players, next to each other) form one entry. */
    var items=[], last=null;
    DB.games.slice(0,150).forEach(function(g){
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
    if(DB.games.length>150)body.appendChild(el("div","cap","Showing the latest 150 of "+DB.games.length+" games."));
  }
  function pNote(t){pnote=t;var n=$("pnote");if(n)n.textContent=t;clearTimeout(pnoteT);pnoteT=setTimeout(function(){pnote="";var m=$("pnote");if(m)m.textContent="";},3000);}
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
      mid.appendChild(el("div","meta",n+(n===1?" game":" games")+" · "+p.wins+(p.wins===1?" win":" wins")));
      var del=el("button","btn soft","Delete");del.type="button";
      var playing=lk&&(p.id===sel[0]||p.id===sel[1]);
      if(ps.length<=2||playing){del.disabled=true;del.title=playing?"Playing now":"Keep at least two players";}
      confirm2(del,"Delete",function(){api.remove(p.id);pNote("Deleted "+p.name+".");});
      /* The avatar shows the player's color; tapping it opens the colors. */
      var cb=el("button","avb");cb.type="button";cb.appendChild(av(p.name,null,pcolor(p.id)||"black"));
      cb.setAttribute("aria-label","Color of "+p.name+": "+(pcolor(p.id)||"none")+". Change");cb.setAttribute("aria-expanded",String(colOpen===p.id));
      cb.addEventListener("click",function(){colOpen=colOpen===p.id?null:p.id;renderStats();});
      r.appendChild(cb);r.appendChild(mid);r.appendChild(del);
      card.appendChild(r);
      if(colOpen===p.id){
        var cr=el("div","colrow");
        cr.appendChild(swatches(pcolor(p.id),function(c){setColor(p.id,c);pNote(p.name+" plays in "+c+".");}));
        card.appendChild(cr);
      }
    });
    body.appendChild(card);
    body.appendChild(el("div","cap","Tap a name to rename, a circle to change the color. Deleted players keep their name in past games."));
  }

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
        b.disabled=lk&&k!=="theme"&&k!=="eng"&&!on;
      });
    });
    $("lockn").hidden=!lk;
    var tv={voice:voiceOn,cmd:set.cmd,wake:set.wake,ping:set.ping,one:set.one,hear:set.hear};
    document.querySelectorAll("button.tg[data-t]").forEach(function(b){var on=!!tv[b.getAttribute("data-t")];b.classList.toggle("on",on);b.setAttribute("aria-checked",String(on));});
    $("cmdh").textContent=denied?"Microphone access is blocked. Allow it for this site in your browser settings, then turn this off and on.":(set.ping?"Say “ping”, then a command.":"Say a command, like “point red”.")+" Starts with your first tap.";
    $("cmdList").classList.toggle("noping",!set.ping);
    $("cmdList").classList.toggle("noone",!set.one);
    $("pingRow").hidden=$("oneRow").hidden=$("hearRow").hidden=!canCmd()||!set.cmd;
    $("engRow").hidden=!VS||!set.cmd;$("engh").textContent=engTxt();
    var sy=$("sync");sy.textContent=syncTxt;sy.classList.toggle("ok",syncTxt==="Synced");
    syncLang();
  }
  document.addEventListener("click",function(e){
    var b=e.target.closest&&e.target.closest(".seg[data-k]>button");
    if(!b)return;
    var sg=b.parentNode, k=sg.getAttribute("data-k"), v=b.getAttribute("data-v");
    if($("setup").contains(sg)){if(su){su[k]=+v;renderSetup();}return;}
    if(k==="theme"){set.theme=v;applyTheme();}
    else if(k==="eng"){if(set.eng!==v){hush();set.eng=v;engReset();}}
    else{if(locked())return;set[k]=+v;}
    saveSet();syncSettings();render();
  });
  document.querySelectorAll("button.tg[data-t]").forEach(function(b){
    b.addEventListener("click",function(){
      var t=b.getAttribute("data-t");
      if(t==="voice"){toggleVoice();return;}
      if(t==="cmd"){set.cmd=!set.cmd;denied=false;if(set.cmd)listen();else hush();}
      if(t==="wake"){set.wake=!set.wake;if(set.wake)wake();else unwake();}
      if(t==="ping"){set.ping=!set.ping;awakeUntil=0;}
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
    point:/^(point|points|pointe|pointed|joint|pint|paint|appoint)$/,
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
  var vk={st:"",cl:null,rg:null,ms:null,src:null,pr:null,on:false,n:0,err:""};
  /* Command words, then everyday words that sound like them or are said at the table: with only the
     commands to pick from, Vosk forced talk onto them ("ready" -> "red").
     Only command words heard with confidence >= VCONF count ("ping" at any confidence: on its own
     it only wakes the mic); every other word becomes "~". No ping-like extras (pink, thing): they took
     "ping" away. */
  var VCMD=["ping","point","serve","serves","new","game","red","black","blue","green","purple","orange","aqua","for","the","to"];
  var VWORDS=VCMD.concat(["[unk]","undo","ready","bread","head","said","bed","back","blank","do","you","no","know","and","under","into",
    "same","name","came","paint","joint","nerve","server","service","a","i","it","is","that","what",
    "was","yes","nice","shot","out","ball","net","one","two","good","go","on","come","let","score","table","great","in","of","my","your","again"]);
  var VCONF=0.75;
  function engTxt(){
    if(!useVosk())return "Phone: the phone’s own speech engine.";
    return {"":"Vosk test: a 40 MB voice model, downloaded once on your first tap. Works offline.",
      load:"Loading the voice model…",ready:"Vosk ready.",fail:"Vosk failed: "+vk.err}[vk.st]||"";
  }
  function engReset(){awakeUntil=0;done={};if(vk.st==="fail")vk.st="";listen();}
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
    var rg=vk.rg=new vk.cl.KaldiRecognizer(actx.sampleRate,JSON.stringify(VWORDS));
    rg.setWords(true);
    /* Partial results only feed "Show what the mic hears": acting on them gave false points and
       undos, since Vosk changes its mind mid-phrase. Commands run on the final result of each
       phrase (about half a second after you stop talking). */
    rg.on("partialresult",function(m){var t=m&&m.result&&m.result.partial;if(t)showHeard(t.replace(/\[unk\]/g,"…"),false);});
    rg.on("result",function(m){
      var r=m&&m.result, ws=(r&&r.result)||[];
      if(!ws.length)return;
      var toks=ws.map(function(w){return VCMD.indexOf(w.word)>-1&&(+w.conf>=VCONF||w.word==="ping"||W.fill.test(w.word))?w.word:"~";});
      /* Shown: sure command words, unsure ones with "?", anything else as "…". */
      heardOne("v"+(vk.n++),ws.map(function(w,j){return toks[j]!=="~"?w.word:VCMD.indexOf(w.word)>-1?w.word+"?":"…";}).join(" ").replace(/…( …)+/g,"…"),true,toks);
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
      if(actx.state!=="running"){needTap=true;if(both()&&!S.over)notice("Tap to turn the mic back on");vStop();}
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
    return (useVosk()?vk.st!=="fail":!!SR)&&set.cmd&&!denied&&!needTap&&armed&&document.visibilityState==="visible"&&
      (!S.over||Date.now()-Math.max(lastAct,winTime)<120000);
  }
  function micUi(){var m=$("mic");m.hidden=!(recOn&&wantListen());m.classList.toggle("awake",awakeUntil>Date.now());}
  function listen(){
    if(!wantListen()||recOn)return;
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
  function hush(){if(vk.ms||vk.on)vStop();else if(rec&&recOn){try{rec.abort();}catch(e){}}awakeUntil=0;micUi();}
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
  function cmdWord(w){return w==null||colorOf(w)>=0||[W.wake,W.point,W.serve,W.nw,W.game].some(function(re){return re.test(w);});}
  function alone(toks,j){return cmdWord(toks[j-1])&&cmdWord(toks[j+1]);}
  /* Finds one command in toks[from..]; runs it and returns the index after it, else from. */
  function parse(toks,from,fin){
    var now=Date.now(), woke=awakeUntil>now, p=set.ping?(woke?{}:null):{}, gap=0;
    var zero=!S.over&&S.a+S.b===0;
    for(var j=from;j<toks.length;j++){
      var w=toks[j], tail=!fin&&j===toks.length-1;
      if(tail&&!LAST.some(function(re){return re.test(w);})&&colorOf(w)<0)break;
      if(W.wake.test(w)){
        p={};gap=0;woke=true;
        if(set.ping){awakeUntil=now+5000;lastAct=now;if(now-beepAt>1500){beepAt=now;beep();}micUi();}
        continue;
      }
      if(!p)continue;
      var hit=true, ci=colorOf(w);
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
      if(set.one&&p.c!=null&&!p.a&&!p.n&&(set.ping?woke:colorOf(w,true)===p.c&&alone(toks,j))){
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
    var cn=SC[p.c];
    /* Volley for serve: "blue", "point blue" or "blue serves" gives that side the serve. */
    if(S.vol&&!S.over){if(!both())return;notice("Heard: "+cn+" serves");hist.push(snap());S.vol=false;pickServer(p.c);return;}
    if(p.a==="point"){
      if(S.over){notice(set.ping?"Game over. Say “ping, new game”":"Game over. Say “new game”");return;}
      if(!both()){notice("Choose two players first");return;}
      notice("Heard: point "+cn);point(p.c);return;
    }
    if(S.over||S.a+S.b>0){
      notice("Serve can only be chosen at 0–0");
      say(lang==="he"?"את ההגשה בוחרים רק באפס אפס.":"Serve can only be chosen at zero all.");
      return;
    }
    notice("Heard: "+cn+" serves");pickServer(p.c);
  }
  var actx=null;
  function audioUnlock(){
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
  document.addEventListener("click",function(){armed=true;needTap=false;lastAct=Date.now();audioUnlock();listen();},true);
  document.addEventListener("visibilitychange",function(){if(document.visibilityState==="visible")listen();else hush();});
  setInterval(function(){
    if(awakeUntil&&Date.now()>awakeUntil){awakeUntil=0;notice("Didn’t catch that");}
    if(recOn&&!wantListen())hush();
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

  /* ---------- Offline copy of the app (sw.js) ---------- */
  if("serviceWorker" in navigator&&/^https?:$/.test(location.protocol)){
    addEventListener("load",function(){navigator.serviceWorker.register("sw.js").catch(function(){});});
  }

  /* ---------- Start ---------- */
  savedSel=lj("ppsel",null);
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
