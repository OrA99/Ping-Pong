/* Ping Pong Score. Plain JavaScript, no build step. index.html loads this file. */
(function(){
  "use strict";
  var $=function(i){return document.getElementById(i)};
  function lget(k){try{return localStorage.getItem(k);}catch(e){return null;}}
  function lset(k,v){try{localStorage.setItem(k,v);}catch(e){}}
  function lj(k,d){try{var v=JSON.parse(localStorage.getItem(k)||"null");return v==null?d:v;}catch(e){return d;}}
  function el(tag,cls,txt){var e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e;}

  /* ---------- Per-phone settings (ppset) ---------- */
  var set={pts:11,every:5,wake:true,cmd:true,bo:1,theme:"system"};
  var ss=lj("ppset",null);
  if(ss){
    if(ss.pts===21)set.pts=21;
    if([1,2,5].indexOf(ss.every)>-1)set.every=ss.every;
    if(ss.wake===false)set.wake=false;
    if(ss.cmd===false)set.cmd=false;
    if(ss.bo===3||ss.bo===5)set.bo=ss.bo;
    if(ss.theme==="dark"||ss.theme==="light")set.theme=ss.theme;
  }
  function saveSet(){lset("ppset",JSON.stringify(set));}

  /* Current game (S) and match (M). Neither is saved: only finished games are. */
  var S={a:0,b:0,first:0,over:false}, M={w:[0,0],done:false}, hist=[];

  /* ---------- Data: players and finished games ----------
     Stored in the Supabase database (tables players and games, rows tagged with
     the club). DB is what the app shows: the last copy loaded from the server
     ("base", also kept on the phone as an offline copy in ppcache) with the
     changes still waiting to be sent ("out", kept in ppout) applied on top.
     DB.players: id -> {name, wins, t}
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
    if(o.k==="addP")P[o.id]={name:o.name,wins:o.wins||0,t:o.t};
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
    addPlayer:function(name){var id=uid();act({k:"addP",id:id,name:name,wins:0,t:Date.now()});return id;},
    rename:function(id,name){act({k:"ren",id:id,name:name});},
    remove:function(id){act({k:"delP",id:id});},
    win:function(id,d){act({k:"win",id:id,d:d});},
    addGame:function(g){g.id=uid();act({k:"addG",g:{id:g.id,p1:g.p1,p2:g.p2,n1:g.n1,n2:g.n2,a:g.a,b:g.b,t:g.t}});return g.id;},
    delGame:function(id){act({k:"delG",id:id});},
    resetWins:function(){act({k:"reset"});},
    clearGames:function(){act({k:"clear"});}
  };
  function prow(id,r){return {id:id,club:club,name:r.name,wins:r.wins||0,t:r.t||Date.now()};}
  function grow(g){return {id:g.id,club:club,p1:g.p1,p2:g.p2,n1:String(g.n1||""),n2:String(g.n2||""),a:g.a,b:g.b,t:g.t};}
  /* Sends one change. Resolves to null, or the error. */
  function send(o){
    var P=sb.from("players"), G=sb.from("games"), q;
    if(o.k==="addP")q=P.upsert(prow(o.id,o));
    else if(o.k==="ren")q=P.update({name:o.name}).eq("id",o.id);
    else if(o.k==="delP")q=P.delete().eq("id",o.id);
    else if(o.k==="win")q=sb.rpc("add_win",{pid:o.id,d:o.d});
    else if(o.k==="addG")q=G.upsert(grow(o.g));
    else if(o.k==="delG")q=G.delete().eq("id",o.id);
    else if(o.k==="reset")q=P.update({wins:0}).eq("club",club);
    else if(o.k==="clear")q=G.delete().eq("club",club);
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
      sb.from("players").select("id,name,wins,t").eq("club",club),
      sb.from("games").select("id,p1,p2,n1,n2,a,b,t").eq("club",club).order("t",{ascending:false})
    ]).then(function(r){
      var e=r[0].error||r[1].error;
      if(e)throw e;
      if(flushing||out.length){needFetch=true;return;}
      var nb={players:{},games:[]};
      r[0].data.forEach(function(x){nb.players[x.id]={name:String(x.name||"?"),wins:+x.wins||0,t:+x.t||0};});
      nb.games=r[1].data.map(function(x){return {id:x.id,p1:x.p1,p2:x.p2,n1:String(x.n1||""),n2:String(x.n2||""),a:+x.a||0,b:+x.b||0,t:+x.t||0};});
      base=nb;lset("ppcache",JSON.stringify({club:club,players:nb.players,games:nb.games}));
      dbState="ready";offline=false;dbErr="";
      rebuild();status();seed();
    }).catch(function(e){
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
  var selSig="", savedSel=null, flashId=null, winTime=0, preH2h=null, overT=null;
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
    S={a:+g.S.a||0,b:+g.S.b||0,first:g.S.first?1:0,over:!!g.S.over,gid:g.S.gid,wid:g.S.wid};
    M={w:[+g.M.w[0]||0,+g.M.w[1]||0],done:!!g.M.done};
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
  function av(n,cls){return el("span","av"+(cls?" "+cls:""),initials(n));}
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
    if(!both()&&!locked()&&!S.over){
      var n=pl().length;
      return [!n?dbMsg():n<2?"Add a second player":"Choose two players",""];
    }
    if(S.over){
      if(set.bo>1&&M.done)return [nm[w]+" wins the match",M.w[w]+"–"+M.w[1-w]];
      return [nm[w]+" wins",set.bo>1?"Game "+gameNo():""];
    }
    if(S.a+S.b===0)return [nm[sv]+" serves first",set.bo>1?"Game "+gameNo()+" · best of "+set.bo:"First to "+set.pts];
    if(gp>=0)return [matchPoint(gp)?"Match point":"Game point",nm[gp],"gp"];
    if(S.a>=set.pts-1&&S.b>=set.pts-1)return ["Deuce",nm[sv]+" serves"];
    var left=servesLeft();
    return [nm[sv]+" serves",set.every===1?"":left===1?"last serve":left+" left"];
  }
  function render(){
    var nm=names(), sv=server(), w=winner(), ready=both();
    flipTo($("a"),S.a); flipTo($("b"),S.b);
    [0,1].forEach(function(i){
      var h=$("s"+(i+1));
      h.querySelector(".nt").textContent=pname(sel[i])||(dbState==="ready"?"Choose player":"…");
      h.classList.toggle("serving",ready&&!S.over&&sv===i);
      h.classList.toggle("win",w===i);
      h.setAttribute("aria-label",(S.over?"Start next game":"Point for "+nm[i])+", "+(i?"black":"red")+" side");
      var pp=$("pips"+(i+1)), k=set.bo>1?need():0;
      if(pp.children.length!==k){pp.innerHTML="";for(var j=0;j<k;j++)pp.appendChild(el("i"));}
      for(var q=0;q<k;q++)pp.children[q].classList.toggle("on",q<M.w[i]);
    });
    var st=statusParts();
    $("status").textContent=st[0];
    $("statusSub").textContent=st[1];
    $("pill").classList.toggle("gp",st[2]==="gp");
    $("offBadge").hidden=!(dbState==="ready"&&(offline||netDown));
    $("undo").disabled=hist.length===0;
    if(!$("over").hidden)fillOver(false);
    saveGame();
    micUi();
  }
  function changed(){
    validateSel();render();
    var a=document.activeElement, typing=a&&a.tagName==="INPUT";
    if(!$("setup").hidden&&!(typing&&$("setup").contains(a)))renderSetup();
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
  function toggleVoice(){
    voiceOn=!voiceOn;
    lset("ppvoice",voiceOn?"on":"off");
    if(!voiceOn&&window.speechSynthesis)speechSynthesis.cancel();
    syncVoice();syncSettings();
    if(voiceOn)say(lang==="he"?"הקול פועל":"Voice on");
  }
  function syncLang(animate){
    var seg=$("l-en").parentNode, th=seg.querySelector(".thumb");
    seg.classList.toggle("he",lang==="he");
    $("l-en").classList.toggle("on",lang==="en");$("l-he").classList.toggle("on",lang==="he");
    $("l-en").setAttribute("aria-pressed",String(lang==="en"));$("l-he").setAttribute("aria-pressed",String(lang==="he"));
    if(animate){th.classList.remove("stretch");void th.offsetWidth;th.classList.add("stretch");}
  }
  (function(){
    var seg=$("l-en").parentNode, down=false;
    function pick(e){
      var r=seg.getBoundingClientRect();
      var side=(e.clientX-r.left)<r.width/2?"en":"he";
      if(side!==lang)$("l-"+side).click();
    }
    seg.addEventListener("pointerdown",function(e){down=true;try{seg.setPointerCapture(e.pointerId);}catch(x){}pick(e);});
    seg.addEventListener("pointermove",function(e){if(down)pick(e);});
    seg.addEventListener("pointerup",function(){down=false;});
    seg.addEventListener("pointercancel",function(){down=false;});
  })();
  [["l-en","en"],["l-he","he"]].forEach(function(x){
    $(x[0]).addEventListener("click",function(){
      if(lang===x[1])return;
      lang=x[1];lset("pplang",lang);syncLang(true);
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
    hist.push(snap());
    var ps=server();
    if(p===0)S.a++; else S.b++;
    var w=winner();
    if(w>=0){
      S.over=true;winTime=Date.now();
      var nm=names(), wid=sel[w];
      preH2h=h2h();
      M.w[w]++;
      if(set.bo===1||M.w[w]>=need())M.done=true;
      flashId=wid;S.wid=wid;
      S.gid=api.addGame({p1:sel[0],p2:sel[1],n1:nm[0],n2:nm[1],a:S.a,b:S.b,t:Date.now()});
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
    render();callout(-1);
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
    if(M.done)M={w:[0,0],done:false};
    newGame();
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
  var lastFocus=null;
  /* Everything behind the open sheet or panel is inert, so Tab and screen
     readers stay inside it. The topmost one wins: panels, then sheets. */
  var LAYERS=["settings","stats","setup","menu","over"];
  function syncInert(){
    var top=null;
    for(var i=0;i<LAYERS.length;i++)if(!$(LAYERS[i]).hidden){top=LAYERS[i];break;}
    $("court").inert=!!top;
    LAYERS.forEach(function(id){$(id).inert=!!top&&id!==top;});
  }
  function show(id,focusSel){
    var o=$(id);
    if(o.hidden){lastFocus=document.activeElement;o.hidden=false;}
    syncInert();
    var f=focusSel&&o.querySelector(focusSel);
    if(f)try{f.focus({preventScroll:true});}catch(e){}
  }
  function hide(id){
    var o=$(id);
    if(o.hidden)return;
    o.hidden=true;
    syncInert();
    if(lastFocus&&document.contains(lastFocus)&&!lastFocus.closest("[hidden]"))try{lastFocus.focus({preventScroll:true});}catch(e){}
  }
  ["menu","setup","over"].forEach(function(id){
    $(id).addEventListener("click",function(e){if(e.target===$(id))(id==="setup"?closeSetup:id==="over"?closeOver:closeMenu)();});
  });
  document.querySelectorAll("[data-close]").forEach(function(b){b.addEventListener("click",function(){hide(b.closest(".panel").id);});});
  document.addEventListener("keydown",function(e){
    if(e.key!=="Escape")return;
    if(!$("settings").hidden)hide("settings");
    else if(!$("stats").hidden)hide("stats");
    else if(!$("setup").hidden)closeSetup();
    else if(!$("menu").hidden)closeMenu();
    else if(!$("over").hidden)closeOver();
  });

  /* ---------- Menu ---------- */
  function openMenu(){syncVoice();show("menu","#mNew");}
  function closeMenu(){hide("menu");}
  $("menuBtn").addEventListener("click",openMenu);
  $("mNew").addEventListener("click",function(){closeMenu();openSetup();});
  $("mStats").addEventListener("click",function(){closeMenu();openStats();});
  $("mSettings").addEventListener("click",function(){closeMenu();openSettings();});
  $("mVoice").addEventListener("click",toggleVoice);
  if(!window.speechSynthesis){$("mVoice").hidden=true;$("umpCard").hidden=true;}

  /* ---------- Game over card ---------- */
  function fillOver(fresh){
    var w=winner();
    if(w<0)return;
    var nm=names(), hi=Math.max(S.a,S.b), lo=Math.min(S.a,S.b), m0=M.w[0], m1=M.w[1], lead=m0>m1?0:1;
    var k="Game over";
    if(set.bo>1&&M.done)k="Match · "+Math.max(m0,m1)+"–"+Math.min(m0,m1);
    else if(set.bo>1)k="Game "+(m0+m1)+" · "+(m0===m1?"Match tied "+m0+"–"+m1:nm[lead]+" leads "+Math.max(m0,m1)+"–"+Math.min(m0,m1));
    $("ovK").textContent=k;
    $("ovW").textContent=nm[w]+(set.bo>1&&M.done?" wins the match":" wins");
    var s=$("ovS");s.innerHTML="";s.appendChild(el("b",null,hi));s.appendChild(document.createTextNode(" – "+lo));
    $("ovN1").textContent=nm[0];$("ovN2").textContent=nm[1];
    var hh=h2h();
    if(fresh&&preH2h){
      var p=preH2h;flipTo($("oh1"),p[0]);flipTo($("oh2"),p[1]);
      setTimeout(function(){var q=h2h();flipTo($("oh1"),q[0]);flipTo($("oh2"),q[1]);},450);
    }else if(!fresh){flipTo($("oh1"),hh[0]);flipTo($("oh2"),hh[1]);}
    else{flipTo($("oh1"),hh[0]);flipTo($("oh2"),hh[1]);}
    $("ovNext").textContent=set.bo===1?"Play again":M.done?"Rematch":"Next game";
  }
  function openOver(party){
    if(!$("menu").hidden||!$("setup").hidden||!$("stats").hidden||!$("settings").hidden)return;
    fillOver(true);show("over","#ovNext");
    if(party)confetti(set.bo>1&&M.done);
  }
  function closeOver(){hide("over");stopConfetti();}

  /* ---------- Confetti (game-over card) ----------
     A canvas over everything (no pointer events). Pieces burst up from the card,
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
    var cols=[cs.getPropertyValue("--p1").trim()||"#c8352b",cs.getPropertyValue("--ball").trim()||"#ff9f1c","#ffd27a","#ffffff",cs.getPropertyValue("--p2").trim()||"#2f3640"];
    var card=document.querySelector("#over .over"), r=card?card.getBoundingClientRect():{left:W/2,top:H/2,width:0};
    var ox=r.left+r.width/2, oy=r.top+40, n=big?220:130, sc=Math.min(1.25,Math.max(.8,W/420));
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

  /* ---------- Match setup ---------- */
  var su=null, setupSig="", snoteT=null;
  function setupNote(t){$("setupNote").textContent=t;clearTimeout(snoteT);if(t)snoteT=setTimeout(function(){$("setupNote").textContent="";},3500);}
  function openSetup(){
    su={sel:[sel[0],sel[1]],first:"coin",bo:set.bo,pts:set.pts,every:set.every,addFor:null};
    setupSig="";$("setupAdd").hidden=true;setupNote(locked()?"Starting a new game ends the current one.":"");
    renderSetup();show("setup","#start");
    [0,1].forEach(function(i){showChip($("chips"+i),true);});
  }
  /* Scrolls a side's selected chip into view (to the start when asked). */
  function showChip(box,start){
    var c=box.querySelector(".selr,.selk");if(!c)return;
    var l=c.offsetLeft-box.offsetLeft, r=l+c.offsetWidth;
    if(start||l-18<box.scrollLeft||r+36>box.scrollLeft+box.clientWidth)box.scrollLeft=Math.max(0,l-18);
  }
  function closeSetup(){hide("setup");su=null;}
  $("setupX").addEventListener("click",closeSetup);
  function setupOk(){return !!(su&&DB.players[su.sel[0]]&&DB.players[su.sel[1]]&&su.sel[0]!==su.sel[1]);}
  function pickSetup(i,id){
    if(su.sel[1-i]===id)su.sel[1-i]=su.sel[i];
    su.sel[i]=id;renderSetup();
  }
  function renderSetup(){
    if(!su)return;
    var ps=pl().sort(function(x,y){return y.wins-x.wins||x.name.localeCompare(y.name);});
    /* Keep the choice valid if a player was deleted meanwhile. */
    [0,1].forEach(function(i){if(!DB.players[su.sel[i]])su.sel[i]=DB.players[sel[i]]&&sel[i]!==su.sel[1-i]?sel[i]:null;});
    [0,1].forEach(function(i){if(!su.sel[i]){for(var j=0;j<ps.length;j++)if(ps[j].id!==su.sel[1-i]){su.sel[i]=ps[j].id;break;}}});
    var sig=JSON.stringify([ps.map(function(p){return [p.id,p.name];}),su.sel,dbState]);
    if(sig!==setupSig){
      setupSig=sig;
      [0,1].forEach(function(i){
        var box=$("chips"+i), keep=box.scrollLeft;box.innerHTML="";
        if(!ps.length){box.appendChild(el("span","note",dbState==="ready"?"No players yet.":dbMsg()));}
        ps.forEach(function(p){
          var c=el("button","chip");c.type="button";
          var me=su.sel[i]===p.id, other=su.sel[1-i]===p.id;
          if(me)c.classList.add(i?"selk":"selr");
          if(other)c.classList.add("dis");
          c.setAttribute("aria-pressed",String(me));
          c.setAttribute("aria-label",p.name+(other?" (on the other side, tap to swap)":""));
          c.appendChild(av(p.name));c.appendChild(document.createTextNode(p.name));
          c.addEventListener("click",function(){pickSetup(i,p.id);});
          box.appendChild(c);
        });
        if(dbState==="ready"){
          var ad=el("button","chip add","+ New player");ad.type="button";
          ad.addEventListener("click",function(){su.addFor=i;$("setupAdd").hidden=false;$("setupNew").focus();});
          box.appendChild(ad);
        }
        box.scrollLeft=keep;
        showChip(box);
      });
    }
    var ok=setupOk(), n0=pname(su.sel[0])||"Red", n1=pname(su.sel[1])||"Black";
    $("setupH2h").hidden=!ok;
    if(ok){
      var v=vsOf(su.sel[0],su.sel[1]);
      flipTo($("sh1"),v.r[0]);flipTo($("sh2"),v.r[1]);
      $("shT").textContent=leadText(n0,n1,v.r);
      var g=v.last;
      if(g){var gw=g.a>g.b?0:1, d=dayLabel(g.t).toLowerCase();
        $("shS").textContent="Last game: "+gname(g,gw)+" won "+Math.max(g.a,g.b)+"–"+Math.min(g.a,g.b)+" "+(/^(today|yesterday)$/.test(d)?d:"on "+dayLabel(g.t));}
      else $("shS").textContent="No games between them yet";
    }
    var sb0=$("serveSeg").children;
    sb0[0].textContent=n0;sb0[2].textContent=n1;
    Array.prototype.forEach.call(sb0,function(b){var v=b.getAttribute("data-v"), on=String(su.first)===v;b.classList.toggle("on",on);b.setAttribute("aria-pressed",String(on));});
    $("setup").querySelectorAll(".seg[data-k]").forEach(function(sg){
      var k=sg.getAttribute("data-k");
      sg.querySelectorAll("button").forEach(function(b){var on=b.getAttribute("data-v")===String(su[k]);b.classList.toggle("on",on);b.setAttribute("aria-pressed",String(on));});
    });
    $("start").disabled=!ok;
  }
  $("serveSeg").addEventListener("click",function(e){
    var b=e.target.closest("button");if(!b||!su)return;
    var v=b.getAttribute("data-v");
    su.first=v==="coin"?"coin":+v;
    if(v==="coin"){var c=b.querySelector(".coin");c.classList.remove("spin");void c.offsetWidth;c.classList.add("spin");}
    renderSetup();
  });
  $("setupAdd").addEventListener("submit",function(e){
    e.preventDefault();
    var v=$("setupNew").value.trim();
    if(!v||!su)return;
    if(nameTaken(v)){setupNote("“"+v+"” is already a player.");return;}
    if(!online()){setupNote(dbMsg()+". Players can't be added yet.");return;}
    var id=api.addPlayer(v), i=su.addFor==null?0:su.addFor;
    $("setupNew").value="";$("setupAdd").hidden=true;$("setupNew").blur();
    pickSetup(i,id);setupNote("Added "+v+".");
  });
  $("start").addEventListener("click",function(){
    if(!setupOk())return;
    var f=su.first, coin=f==="coin";
    if(coin)f=Math.random()<0.5?0:1;
    sel=[su.sel[0],su.sel[1]];saveSel();
    set.bo=su.bo;set.pts=su.pts;set.every=su.every;saveSet();
    M={w:[0,0],done:false};
    closeSetup();
    newGame(f,true);
    var n=names()[f];
    if(coin){notice("Coin flip: "+n+" serves");say(lang==="he"?"הטלת מטבע. "+n+" מגיש ראשון.":"Coin flip. "+n+" serves first.");}
    else say(lang==="he"?"משחק חדש. הגשה ל"+n+".":"New game. "+n+" to serve.");
  });

  /* ---------- Stats: ranking, versus, history, players ---------- */
  var tab="rank", vsSel=[null,null], pnote="", pnoteT=null;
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
  function renderRank(body){
    var ps=pl().map(function(p){var r=record(p.id),n=r.w+r.l;p.gw=r.w;p.gl=r.l;p.rate=n?r.w/n:0;p.n=n;return p;})
      .sort(function(x,y){return y.wins-x.wins||y.rate-x.rate||x.name.localeCompare(y.name);});
    if(!ps.length){body.appendChild(emptyCard(dbState==="ready"?"No players yet.":dbMsg()+"."));return;}
    var card=el("div","card");
    ps.forEach(function(p,i){
      var r=el("div","lr"+(i===0&&p.wins>0?" top":"")+(p.id===flashId?" flash":""));
      r.appendChild(el("span","rk",i+1));r.appendChild(av(p.name));
      var mid=el("div","mid");mid.appendChild(el("b",null,p.name));
      mid.appendChild(el("span",null,p.n?p.gw+"–"+p.gl+" · "+Math.round(p.rate*100)+"%":"No games yet"));
      var bar=el("div","bar2"),fill=el("i");fill.style.width=Math.round(p.rate*100)+"%";bar.appendChild(fill);mid.appendChild(bar);
      r.appendChild(mid);r.appendChild(el("span","w",p.wins));
      r.setAttribute("aria-label",(i+1)+". "+p.name+", "+p.wins+(p.wins===1?" win":" wins"));
      card.appendChild(r);
    });
    flashId=null;
    body.appendChild(card);
    body.appendChild(el("div","cap","Ranked by wins, then win rate. Win–loss and rate come from the game history."));
  }
  function playerSelect(i,cls){
    var box=el("div","pp "+cls), s=el("select"), ps=pl();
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
  function renderVs(body){
    var ps=pl(true);
    if(ps.length<2){body.appendChild(emptyCard(ps.length?"Add a second player to compare.":dbState==="ready"?"No players yet.":dbMsg()+"."));return;}
    [0,1].forEach(function(i){if(!DB.players[vsSel[i]]||vsSel[i]===vsSel[1-i])vsSel[i]=null;});
    if(!vsSel[0]&&!vsSel[1]&&both())vsSel=[sel[0],sel[1]];
    [0,1].forEach(function(i){if(!vsSel[i]){for(var j=0;j<ps.length;j++)if(ps[j].id!==vsSel[1-i]){vsSel[i]=ps[j].id;break;}}});
    var v=vsOf(vsSel[0],vsSel[1]), n0=pname(vsSel[0]), n1=pname(vsSel[1]), tot=v.r[0]+v.r[1];
    var card=el("div","card"), pk=el("div","pick2");
    pk.appendChild(playerSelect(0,"r"));pk.appendChild(el("span","vs","vs"));pk.appendChild(playerSelect(1,"k"));
    card.appendChild(pk);
    var big=el("div","big"), t0=el("div","tiles"), t1=el("div","tiles");
    t0.appendChild(numBox("tr",v.r[0]));t1.appendChild(numBox("tk",v.r[1]));
    big.appendChild(t0);big.appendChild(el("span","dash","–"));big.appendChild(t1);
    big.setAttribute("aria-label",n0+" "+v.r[0]+", "+n1+" "+v.r[1]);
    card.appendChild(big);
    var sp=el("div","split"),a=el("i"),b=el("i");
    a.style.background="var(--p1)";b.style.background="var(--p2)";
    a.style.width=(tot?v.r[0]/tot*100:0)+"%";b.style.width=(tot?v.r[1]/tot*100:0)+"%";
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
    var day=null, card=null;
    DB.games.slice(0,150).forEach(function(g){
      var d=dayLabel(g.t);
      if(d!==day){day=d;body.appendChild(el("div","dayh",d));card=el("div","card");body.appendChild(card);}
      card.appendChild(gameRow(g,timeLabel(g.t)));
    });
    if(DB.games.length>150)body.appendChild(el("div","cap","Showing the latest 150 of "+DB.games.length+" games."));
  }
  function pNote(t){pnote=t;var n=$("pnote");if(n)n.textContent=t;clearTimeout(pnoteT);pnoteT=setTimeout(function(){pnote="";var m=$("pnote");if(m)m.textContent="";},3000);}
  function renderPlayers(body){
    var f=el("form","addrow");f.setAttribute("autocomplete","off");
    var inp=el("input");inp.id="newp";inp.maxLength=14;inp.placeholder="New player name";inp.setAttribute("aria-label","New player name");inp.setAttribute("enterkeyhint","done");
    var ab=el("button","btn","Add");ab.type="submit";
    f.appendChild(inp);f.appendChild(ab);body.appendChild(f);
    var nt=el("div","note",pnote);nt.id="pnote";nt.setAttribute("aria-live","polite");body.appendChild(nt);
    f.addEventListener("submit",function(e){
      e.preventDefault();
      var v=inp.value.trim();
      if(!v)return;
      if(nameTaken(v)){pNote("“"+v+"” is already a player.");return;}
      if(!online()){pNote(dbMsg()+". Players can't be added yet.");return;}
      api.addPlayer(v);inp.value="";inp.blur();pNote("Added "+v+".");renderStats();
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
      r.appendChild(av(p.name));r.appendChild(mid);r.appendChild(del);
      card.appendChild(r);
    });
    body.appendChild(card);
    body.appendChild(el("div","cap","Tap a name to rename. Deleted players keep their name in past games."));
  }

  /* ---------- Settings ---------- */
  var mq=window.matchMedia?matchMedia("(prefers-color-scheme: dark)"):null;
  function applyTheme(){
    var r=document.documentElement;
    if(set.theme==="system")r.removeAttribute("data-theme");else r.setAttribute("data-theme",set.theme);
    var bg=getComputedStyle(r).getPropertyValue("--bg").trim();
    $("tc").setAttribute("content",bg||"#e8edf2");
  }
  if(mq){if(mq.addEventListener)mq.addEventListener("change",applyTheme);else if(mq.addListener)mq.addListener(applyTheme);}
  var CMD_HINT=$("cmdh").textContent;
  function syncSettings(){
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
    var tv={voice:voiceOn,cmd:set.cmd,wake:set.wake};
    document.querySelectorAll("button.tg[data-t]").forEach(function(b){var on=!!tv[b.getAttribute("data-t")];b.classList.toggle("on",on);b.setAttribute("aria-checked",String(on));});
    $("cmdh").textContent=denied?"Microphone access is blocked. Allow it for this site in your browser settings, then turn this off and on.":CMD_HINT;
    var sy=$("sync");sy.textContent=syncTxt;sy.classList.toggle("ok",syncTxt==="Synced");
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
      saveSet();syncSettings();
    });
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
     The mic listens while a game is on (and for 2 minutes after a win, for "undo" or
     "new game"). Phones only allow it to start from a tap, so any tap starts it.
     Say "ping", then one command within 5 seconds. */
  var SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  var W={
    wake:/^(ping|pings|pinged|pink|bing|pin|king)$/,
    red:/^(red|read|rad|redd)$/,
    black:/^(black|blacks|block|blocks|back|blak|blac|plaque)$/,
    point:/^(point|points|pointe|joint)$/,
    serve:/^(serve|serves|served|serving|service|server|servers|surf|surfs|serf)$/,
    undo:/^(undo|undue|undu|andu)$/, un:/^(un|on|and|an)$/, dO:/^(do|due|dew)$/,
    nw:/^(new|knew|nu)$/, game:/^(game|games|gain)$/
  };
  var rec=null, recOn=false, armed=false, denied=false, awakeUntil=0, pend=null, used={}, prevTok="", lastAct=0, fails=[];
  function wantListen(){
    return !!SR&&set.cmd&&!denied&&armed&&document.visibilityState==="visible"&&
      (!S.over||Date.now()-Math.max(lastAct,winTime)<120000);
  }
  function micUi(){var m=$("mic");m.hidden=!(recOn&&wantListen());m.classList.toggle("awake",awakeUntil>Date.now());}
  function listen(){
    if(!wantListen()||recOn)return;
    if(!rec){
      rec=new SR();rec.lang="en-US";rec.continuous=true;rec.interimResults=true;rec.maxAlternatives=1;
      rec.onstart=function(){recOn=true;used={};micUi();};
      rec.onend=function(){recOn=false;micUi();if(wantListen())setTimeout(listen,fails.length>4?3000:250);};
      rec.onerror=function(e){
        if(e.error==="not-allowed"||e.error==="service-not-allowed"){denied=true;syncSettings();micUi();return;}
        if(e.error!=="no-speech"&&e.error!=="aborted"){var t=Date.now();fails=fails.filter(function(x){return t-x<5000;});fails.push(t);}
      };
      rec.onresult=heard;
    }
    try{rec.start();recOn=true;}catch(e){recOn=e&&e.name==="InvalidStateError";}
    micUi();
  }
  function hush(){if(rec&&recOn){try{rec.abort();}catch(e){}}awakeUntil=0;pend=null;micUi();}
  function heard(e){
    for(var i=e.resultIndex;i<e.results.length;i++){
      var r=e.results[i], toks=String(r[0]&&r[0].transcript||"").toLowerCase().split(/[^a-z]+/).filter(Boolean);
      /* Interim results: skip the last word, it may still change. */
      var n=r.isFinal?toks.length:Math.max(0,toks.length-1), from=used[i]||0;
      if(n<=from)continue;
      used[i]=n;
      if(Date.now()<speakingUntil)continue;
      for(var j=from;j<n;j++)token(toks[j]);
    }
  }
  function token(w){
    var now=Date.now(), last=prevTok;
    prevTok=w;
    if(W.wake.test(w)){awakeUntil=now+5000;pend={};lastAct=now;beep();micUi();return;}
    if(!pend||now>awakeUntil)return;
    var p=pend;
    if(W.red.test(w))p.c=0;
    else if(W.black.test(w))p.c=1;
    else if(W.point.test(w))p.a="point";
    else if(W.serve.test(w))p.a="serve";
    else if(W.undo.test(w)||(W.dO.test(w)&&W.un.test(last)))p.a="undo";
    else if(W.nw.test(w))p.n=true;
    else if(W.game.test(w)&&p.n)p.a="new";
    if(p.a==="undo"||p.a==="new"||(p.a&&p.c!=null))run(p);
  }
  function run(p){
    awakeUntil=0;pend=null;lastAct=Date.now();micUi();
    if(p.a==="undo"){if(!hist.length){notice("Nothing to undo");return;}notice("Heard: undo");undo();return;}
    if(p.a==="new"){
      if(!both()){notice("Choose two players first");return;}
      notice("Heard: new game");
      if(S.over)primary();else newGame(S.first);
      return;
    }
    var cn=p.c===0?"red":"black";
    if(p.a==="point"){
      if(S.over){notice("Game over. Say “ping, new game”");return;}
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
  /* Capture phase, so taps on any control still count. */
  document.addEventListener("click",function(){armed=true;lastAct=Date.now();audioUnlock();listen();},true);
  document.addEventListener("visibilitychange",function(){if(document.visibilityState==="visible")listen();else hush();});
  setInterval(function(){
    if(awakeUntil&&Date.now()>awakeUntil){awakeUntil=0;pend=null;notice("Didn’t catch that");}
    if(recOn&&!wantListen())hush();
    micUi();
  },1000);
  if(!SR)$("cmdSec").hidden=true;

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
