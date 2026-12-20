// UNO Хаос — онлайн-сервер. Все правила и проверка ходов — здесь; клиент только показывает и шлёт нажатия.
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto'),{WebSocketServer}=require('ws');
const PORT=Number(process.env.PORT)||3000;
const HOST=process.env.HOST||'0.0.0.0';
const MAX_PLAYERS=Math.max(2,Math.min(8,Number(process.env.MAX_PLAYERS)||4));
const INDEX_PATH=path.join(__dirname,'public','index.html');
const srv=http.createServer((q,r)=>{
  const url=(q.url||'/').split('?')[0];
  if(url==='/health'){r.writeHead(200,{'Content-Type':'text/plain; charset=utf-8'});r.end('ok');return}
  if(url==='/favicon.ico'){r.writeHead(204);r.end();return}
  fs.readFile(INDEX_PATH,(e,d)=>{
    if(e){r.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});r.end('public/index.html не найден');return}
    r.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
    r.end(d);
  });
});
const wss=new WebSocketServer({server:srv,maxPayload:2048});

/* ---------- ПРАВИЛА ---------- */
const CN={R:'Красный',Y:'Жёлтый',G:'Зелёный',B:'Синий'};
const COL={R:'#ff3b5c',Y:'#ffc92b',G:'#2ee59d',B:'#3da5ff'};
const NAMES={SK:'Блок',RV:'Реверс',P2:'+2',P4:'+4',RT:'Вернуть отправителю',DB:'2 другому',RK:'Радужный король',FC:'Принуждение',IR:'Я по записи',SH:'И что?',PP:'Пан или пропал',DN:'Отказано',ST:'Слепой вор',CR:'Тайлера здесь нет'};
const RESP={P2:['P2','DB','RT','DN'],P4:['P4','DB','RT','DN'],SK:['SK','DB','RT','DN'],RK:['DB','RT','DN'],FC:['DB','RT','DN'],ST:['DB','DN'],PP:['DB','DN']};
const HR=['DN','SH','PP','ST','RK','FC','CR','IR','P4','SK','P2','RV','9','8','7','6','5','4','3','2','1','0'];
const TPL=[];{const add=(c,s,n=1)=>{for(let i=0;i<n;i++)TPL.push({c,s})};
for(const c of 'RYGB'){add(c,'0');for(let i=1;i<=9;i++)add(c,''+i,2);for(const s of['SK','RV','P2'])add(c,s,2);for(const s of['RT','DB','RK','FC','IR','SH','PP','DN','ST','CR'])add(c,s)}add('K','P4',8)}
let NID=1;const rc=()=>{const t=TPL[Math.random()*TPL.length|0];return{id:NID++,c:t.c,s:t.s}};
const isN=s=>/^\d$/.test(s),CE=['SK','RV','P2','P4'],dnT=s=>isN(s)||['RV','CR','SH','IR'].includes(s);
let G=null;
const nxt=(i,d=G.dir)=>{const n=G.P.length;do{i=(i+d+n)%n}while(G.P[i].out);return i};
const log=m=>{G.log.push(m);if(G.log.length>30)G.log.shift();if(G.history){G.history.push({text:String(m),at:Date.now()});if(G.history.length>200)G.history.shift()}};
const render=()=>G.bc();
function draw(p,n){const o=[];while(n-->0){const c=rc();p.h.push(c);o.push(c)}return o}
function fits(c){const g=G;if(c.s==='P4')return true;if(g.rs&&c.c===g.rs.c)return false;return c.c===g.col||c.s===g.sym}
function ok(c){const g=G;if(g.drawn!=null&&g.drawn!==c.id)return false;if(g.rs&&c.c===g.rs.c)return false;
  if(g.pend){const q=g.pend;if(!(RESP[q.t]||[]).includes(c.s))return false;return c.c===q.col||(c.s===q.t&&['P2','P4','SK'].includes(c.s))}
  if(c.s==='RT'||c.s==='DB')return false;return fits(c)}
function comboAnalysis(cs){
  if(!cs.length)return {valid:false,first:[],top:[]};
  if(cs.length===1)return {valid:ok(cs[0]),first:ok(cs[0])?[cs[0]]:[],top:ok(cs[0])?[cs[0]]:[]};
  const sym=cs[0].s;
  if(!cs.every(c=>c.s===sym)||(!isN(sym)&&!CE.includes(sym))||cs.some(c=>G.rs&&c.c===G.rs.c))return {valid:false,first:[],top:[]};
  const first=cs.filter(ok);
  const top=cs.filter(c=>first.some(f=>f.id!==c.id));
  return {valid:first.length>0&&top.length>0,first,top};
}
function valid(cs){return comboAnalysis(cs).valid}
const combos=p=>{const m={};p.h.forEach(c=>{if(isN(c.s)||CE.includes(c.s))(m[c.s]=m[c.s]||[]).push(c)});return Object.values(m).filter(a=>a.length>1&&valid(a))};
function endCycle(i){const g=G,p=g.P[i];if(p.sh===2)p.sh=0;if(g.rs&&g.rs.by===i&&g.rs.st===2)g.rs=null}
function startTurn(){const g=G,p=g.P[g.cur];if(p.sh===1)p.sh=2;if(g.rs&&g.rs.by===g.cur&&g.rs.st===1)g.rs.st=2;g.ir=0;g.must=0;g.drawn=null;
  if(!g.pend&&p.sk>0){p.sk--;log(p.n+' пропускает ход');endCycle(g.cur);g.cur=nxt(g.cur);return startTurn()}render()}
function endTurn(){endCycle(G.cur);G.cur=nxt(G.cur);startTurn()}
function fin(){G.ir>0?render():endTurn()}
function route(tg,q,by){const g=G;if(g.anim){if(['P2','P4'].includes(q.t)){g.anim.summary='+'+q.n;log('Накопленный штраф: +'+q.n)}g.animUntil=Math.max(g.animUntil||0,Date.now()+Math.max(0,g.anim.cards.length-1)*g.anim.cardMs+3180);if(g.animTimer)clearTimeout(g.animTimer);g.animTimer=setTimeout(()=>{if(g.anim){G=g;g.anim=null;g.animUntil=0;render()}},Math.max(0,g.animUntil-Date.now()))}if(g.P[tg].out){g.pend=null;return endTurn()}
  if(g.P[tg].sh){log('🛡 '+g.P[tg].n+' защищён — атака отменена');g.pend=null;return endTurn()}
  g.pend=q;g.cur=tg;startTurn()}
function pick(title,cb,ex=[],note){G.modal={title,note:ex.length?note:undefined,btns:[...'RYGB'].map(c=>ex.includes(c)?{t:CN[c],bg:'#555',dis:true}:{t:CN[c],bg:COL[c],f:()=>cb(c)})};render()}
const banned=()=>G.rs?[G.rs.c]:[];
function uno(go){const i=G.cur;G.modal={title:'Осталась одна карта!',btns:[{t:'UNO!',bg:'#ff3b5c',f:go},{t:'Пропустить',bg:'#333',f:()=>{G.catchBy=i;G.catchUntil=Date.now()+5000;go()}}]};render()}
function peek(v,cs,cb){G.modal={title:v.n+', ты берёшь:',cards:cs.slice(-16),more:cs.length>16,btns:[{t:'Понятно',bg:'#9b5cff',f:cb}]};render()}
function canAns(c,q){const g=G,sp=g.pend,sd=g.drawn;g.pend=q;g.drawn=null;const r=ok(c);g.pend=sp;g.drawn=sd;return r}
function pull(v,q,left){const g=G;delete q.mid;let gd=0;
  while(left>0&&gd++<800){const c=draw(v,1)[0];(g.got=g.got||[]).push(c);let st=1;
    if(q.t==='RK'){q.seen=q.seen||new Set();if(c.c!=='K')q.seen.add(c.c);if(q.seen.size>=4)q.seen=new Set();else st=0}
    if(st)left--;
    if(canAns(c,q)){q.left=left;q.mid=true;g.pend=q;
      g.modal={title:'Выпала ответная карта: '+NAMES[c.s],cards:[c],btns:[{t:'Ответить',bg:'#9b5cff',f:()=>{g.drawn=c.id;render()}},{t:'Оставить',bg:'#333',f:()=>{g.pend=null;delete q.mid;pull(v,q,left)}}]};return render()}}
  const gt=g.got||[];g.got=null;log(v.n+' набрал штраф');return gt.length?peek(v,gt,endTurn):endTurn()}
function pickTop(cs,fc){
  const a=comboAnalysis(cs);if(!a.valid)return null;
  if(cs.length===1)return cs[0];
  const colors=[...new Set(a.top.map(c=>c.c))];
  if(fc)return a.top.find(c=>c.c===fc)||null;
  if(colors.length>1)return null;
  return a.top[a.top.length-1];
}
function doPlay(ids,lc){const g=G,p=g.P[g.cur];let cs=ids.map(i=>p.h.find(c=>c.id===i));
  if(cs.length>1){const f=cs.find(c=>c!==lc&&ok(c));cs=[f].concat(cs.filter(c=>c!==f&&c!==lc),[lc])}
  const s=cs[0].s,k=cs.length,q=g.pend,L=g.last,prevSym=g.sym,prevCol=g.col,prevCard=g.disc[g.disc.length-1],prevIr=g.ir;
  if(g.animTimer)clearTimeout(g.animTimer);
  const animId=(g.animSeq=(g.animSeq||0)+1);
  const cardMs=360,baseMs=760+Math.max(0,k-1)*cardMs;
  const earlyTotal=s==='P4'?(q&&['P2','P4'].includes(q.t)?q.n+4*k:4*k):null;
  g.anim={id:animId,by:g.cur,player:p.n,cards:cs.map(c=>({c:c.c,s:c.s})),cardMs,summary:earlyTotal?'+'+earlyTotal:null};
  g.animUntil=Date.now()+baseMs+(earlyTotal?3180:0);
  g.animTimer=setTimeout(()=>{if(g.anim&&g.anim.id===animId){G=g;g.anim=null;g.animUntil=0;render()}},Math.max(0,g.animUntil-Date.now()));
  if(g.ir>0)g.ir--;g.must=0;
  p.h=p.h.filter(c=>!ids.includes(c.id));cs.forEach(c=>g.disc.push(c));if(g.disc.length>10)g.disc.splice(0,g.disc.length-10);g.drawn=null;
  g.last={card:lc,cards:cs,k,by:g.cur,prevSym,prevCol,prevCard,prevDir:g.dir,prevRs:g.rs?{...g.rs}:null,prevSh:p.sh,prevIr,prevLast:L};g.sym=s;if(lc.c!=='K')g.col=lc.c;
  cs.forEach((c,j)=>log(p.n+' выкладывает '+(NAMES[c.s]||c.s)+' ('+(j+1)+'/'+k+')'));
  if(k>1)log('Комбо завершено: '+k+' карт одного символа');
  if(!p.h.length){g.scr='win';g.winner=p.n;return render()}
  const E=(t,x)=>route(nxt(g.cur),Object.assign({t,n:1,cols:[],col:s==='P4'?g.col:lc.c},x,{src:g.cur}));
  const go=()=>{
    if(q){g.got=null;delete q.mid;q.seen=new Set();q.col=lc.c;
      if(s==='DN'){g.pend=null;return endTurn()}
      if(s==='RT')return route(q.src,Object.assign({},q,{src:g.cur}),1);
      if(s==='DB'){q.n*=2;q.src=g.cur;if(q.t==='PP'&&q.cols.length<4)return pick('Выбери ещё один цвет',c=>{q.cols.push(c);route(nxt(g.cur),q)},q.cols);return route(nxt(g.cur),q)}
      const add=s==='P4'?4*k:s==='P2'?2*k:k;
      const st=()=>{q.n+=add;q.src=g.cur;q.col=s==='P4'?g.col:lc.c;route(nxt(g.cur),q)};
      return s==='P4'?pick('Выбери цвет',c=>{g.col=c;st()},banned(),'Этот цвет запрещён'):st()}
    switch(s){
      case 'RV':if(k%2)g.dir*=-1;g.ir=1;g.must=1;return fin();
      case 'SK':return E('SK',{n:k});
      case 'P2':return E('P2',{n:2*k});
      case 'P4':return pick('Выбери цвет',c=>{g.col=c;E('P4',{n:4*k})},banned(),'Этот цвет запрещён');
      case 'RK':case 'FC':case 'ST':return E(s);
      case 'PP':return pick('Угадай цвет, которого нет у соседа',c=>E('PP',{cols:[c]}));
      case 'CR':return pick('Запретить цвет до конца круга',c=>{g.rs={c,by:g.cur,st:1};log('🚫 Запрещён цвет: '+CN[c]);fin()});
      case 'IR':g.ir=2;g.must=0;return fin();
      case 'SH':p.sh=1;return fin();
      case 'DN':{if(L&&L.by!==g.cur){const lp=g.P[L.by];
        if(isN(L.card.s)){const cancelled=new Set(L.cards.map(c=>c.id));g.disc=g.disc.filter(c=>!cancelled.has(c.id)&&(!L.prevCard||c.id!==L.prevCard.id));g.sym=L.prevSym;g.col=L.prevCol;if(L.prevCard){g.disc.push(L.prevCard);if(g.disc.length>10)g.disc.splice(0,g.disc.length-10)}log(lp.n+': карта ушла в колоду')}
        else{
          if(L.card.s==='RV')g.dir=L.prevDir;
          if(L.card.s==='CR')g.rs=L.prevRs?{...L.prevRs}:null;
          if(L.card.s==='SH')lp.sh=L.prevSh;
          if(L.card.s==='IR')g.ir=L.prevIr;
          g.sym=L.prevSym;g.col=L.prevCol;
          if(L.prevCard){g.disc=g.disc.filter(c=>c.id!==L.prevCard.id);g.disc.push(L.prevCard);if(g.disc.length>10)g.disc.splice(0,g.disc.length-10)}
          log('Эффект карты '+(NAMES[L.card.s]||L.card.s)+' отменён')}
        g.last=L.prevLast||null}
        return fin()}
      default:return fin()}};
  p.h.length===1?uno(go):go()}
function accept(){const g=G,v=g.P[g.cur],q=g.pend,src=g.P[q.src];g.pend=null;g.drawn=null;
  if(q.mid)return pull(v,q,q.left);
  if(q.t==='P2'||q.t==='P4')return pull(v,q,q.n);
  if(q.t==='RK'){q.seen=new Set();return pull(v,q,q.n)}
  if(q.t==='SK'){v.sk+=q.n-1;log(v.n+' пропускает ходов: '+q.n)}
  else if(q.t==='FC'){
    for(let r=0;r<q.n;r++){const c=v.h.filter(x=>x.s!=='RT'&&x.s!=='DB'&&fits(x)).sort((a,b)=>HR.indexOf(a.s)-HR.indexOf(b.s))[0];
      if(c){v.h=v.h.filter(x=>x.id!==c.id);g.disc.push(c);g.sym=c.s;if(c.c!=='K')g.col=c.c;
        if(c.s==='DN'){log(v.n+': Отказано отменяет Принуждение');if(!v.h.length){g.scr='win';g.winner=v.n;return render()}return endTurn()}
        log(v.n+' вынужден выложить '+(NAMES[c.s]||c.s));if(!v.h.length){g.scr='win';g.winner=v.n;return render()}}
      else{const d=draw(v,1)[0];if(fits(d)){v.h=v.h.filter(x=>x.id!==d.id);g.disc.push(d);g.sym=d.s;if(d.c!=='K')g.col=d.c;
          if(d.s==='DN'){log(v.n+': Отказано отменяет Принуждение');if(!v.h.length){g.scr='win';g.winner=v.n;return render()}return endTurn()}
          log(v.n+' берёт и выкладывает '+(NAMES[d.s]||d.s));if(!v.h.length){g.scr='win';g.winner=v.n;return render()}continue}
        log(v.n+' берёт карту');return peek(v,[d],endTurn)}}
    if(!v.h.length){g.scr='win';g.winner=v.n;return render()}}
  else if(q.t==='PP'){const has=q.cols.some(c=>v.h.some(x=>x.c===c));
    if(has){draw(src,4*q.cols.length);log(src.n+' не угадал и берёт '+4*q.cols.length)}else{q.n=2*q.cols.length;return pull(v,q,q.n)}}
  else if(q.t==='ST'){if(v.h.length>0&&!src.out){g.steal={vic:g.cur,left:q.n};g.cur=q.src;return render()}log(v.n+': красть нечего')}
  endTurn()}
const pt=q=>({P2:'+'+q.n+' карт',P4:'+'+q.n+' карт',SK:'блок ходов: '+q.n,RK:'Радужный король ×'+q.n,FC:'Принуждение: выложить '+q.n,PP:'Пан или пропал, цветов: '+(q.cols||[]).length,ST:'слепой вор, украсть карт: '+q.n}[q.t]);

/* ---------- КОМНАТЫ ---------- */
const rooms=new Map();
const send=(ws,o)=>{if(ws.readyState===1)ws.send(JSON.stringify(o))};
function newGame(room){
  const g=room.g={P:room.players.map(p=>({n:p.n,h:[],sk:0,sh:false,out:false})),disc:[],cur:0,dir:1,pend:null,rs:null,drawn:null,ir:0,last:null,log:[],history:[],anim:null,animUntil:0,animSeq:0,animTimer:null,modal:null,steal:null,catchBy:null,scr:'game',winner:null,bc:()=>broadcast(room)};
  G=g;g.P.forEach(p=>draw(p,room.hs));let c;do{c=rc()}while(!isN(c.s));g.disc=[c];g.sym=c.s;g.col=c.c;g.cur=Math.random()*g.P.length|0;room.state='game';startTurn()}
function view(room,i){
  if(room.state==='lobby')return{t:'s',st:'lobby',code:room.code,token:room.players[i].token,you:i,host:room.host,hs:room.hs,names:room.players.map(p=>p.n),bots:room.players.map(p=>!!p.bot)};
  const g=room.g;G=g;const mine=i===g.cur&&g.scr==='game',p=g.P[i];
  const act=mine&&!g.modal&&!g.steal;
  const dr=mine&&g.drawn!=null?p.h.find(c=>c.id===g.drawn):null;
  return{t:'s',st:g.scr==='win'?'win':'game',code:room.code,token:room.players[i].token,you:i,host:room.host,cur:g.cur,dir:g.dir,winner:g.winner,
    pl:g.P.map((x,k)=>({n:x.n,sh:x.sh,sk:x.sk>0,out:x.out,bot:!!room.players[k].bot,dc:room.players[k].dc?Math.max(1,60000-(Date.now()-room.players[k].dc)):0})),col:g.col,pile:g.disc.slice(-4),
    pend:g.pend?{text:pt(g.pend),src:g.P[g.pend.src].n}:null,rs:g.rs?g.rs.c:null,ir:g.ir,
    drawn:dr?{id:dr.id,ok:ok(dr)}:null,log:g.log,history:g.history||[],anim:g.anim,animating:!!(g.anim&&Date.now()<(g.animUntil||0)),
    hand:p.out?[]:p.h.map(c=>({id:c.id,c:c.c,s:c.s,pl:act&&ok(c)})),
    combos:act&&g.drawn==null?combos(p).map(a=>({s:a[0].s,n:a.length})):[],
    canDraw:act&&!g.pend&&g.drawn==null,canAccept:act&&!!g.pend,canPass:act&&!g.pend&&(g.drawn!=null||(g.ir>0&&!g.must)),must:!!g.must,
    modal:mine&&g.modal?{title:g.modal.title,cards:g.modal.cards,more:g.modal.more,note:g.modal.note,btns:g.modal.btns.map(b=>({t:b.t,bg:b.bg,dis:!!b.dis}))}:null,
    steal:mine&&g.steal?{vic:g.P[g.steal.vic].n,n:g.P[g.steal.vic].h.length}:null,
    wait:!mine&&g.scr==='game'?g.P[g.cur].n:null,
    catchMs:g.catchBy!=null&&g.catchBy!==i&&Date.now()<g.catchUntil&&g.P[g.catchBy].h.length===1?g.catchUntil-Date.now():0,
    catchName:g.catchBy!=null?g.P[g.catchBy].n:''}}
function broadcast(room){room.players.forEach((p,i)=>{if(p.ws)send(p.ws,view(room,i))});botTick(room)}
function botTick(room){if(room.state!=='game'||room.bt)return;const g=room.g;if(!g||g.scr!=='game'||(g.anim&&Date.now()<(g.animUntil||0)))return;const p=room.players[g.cur];if(!p||!p.bot)return;
  room.bt=setTimeout(()=>{room.bt=null;if(rooms.has(room.code)&&room.state==='game'&&room.g===g)botMove(room,g.cur)},900+Math.random()*700)}
function botMove(room,i){const g=room.g;G=g;if(g.scr!=='game'||g.cur!==i)return;const p=g.P[i];let m;
  if(g.modal){const b=g.modal.btns;let k=Math.max(0,b.findIndex(x=>!x.dis));
    if(b.some(x=>Object.values(CN).includes(x.t))){const cnt={};p.h.forEach(c=>{if(c.c!=='K')cnt[c.c]=(cnt[c.c]||0)+1});let best=-1;
      b.forEach((x,j)=>{if(x.dis)return;const col=Object.keys(CN).find(c=>CN[c]===x.t);const v=cnt[col]||0;if(v>best){best=v;k=j}})}
    m={a:'mb',i:k}}
  else if(g.steal)m={a:'steal',i:Math.random()*Math.max(1,g.P[g.steal.vic].h.length)|0};
  else{const pl=p.h.filter(ok);
    if(pl.length){const c=pl[Math.random()*pl.length|0];let ids=[c.id],fc=null;
      if(isN(c.s)||CE.includes(c.s)){const arr=p.h.filter(x=>x.s===c.s);ids=arr.map(x=>x.id);const a=comboAnalysis(arr),colors=[...new Set(a.top.map(x=>x.c))];if(colors.length>1)fc=colors[Math.random()*colors.length|0]}
      m={a:'play',ids,fc}}
    else m=g.pend?{a:'accept'}:(g.drawn!=null||(g.ir>0&&!g.must))?{a:'pass'}:{a:'draw'}}
  if(act(room,i,m)==='bad'){G=g;act(room,i,g.pend?{a:'accept'}:(g.drawn!=null||(g.ir>0&&!g.must))?{a:'pass'}:{a:'draw'})}
  broadcast(room)}
function act(room,i,m){const g=room.g;G=g;if(g.scr==='win')return;if(g.anim&&Date.now()<(g.animUntil||0))return 'bad';
  if(m.a==='catch'){if(g.catchBy!=null&&g.catchBy!==i&&Date.now()<g.catchUntil&&g.P[g.catchBy].h.length===1){const v=g.P[g.catchBy];draw(v,4);log('🔔 '+v.n+' пойман без UNO: +4 карты');g.catchBy=null;render()}return}
  if(i!==g.cur)return;const p=g.P[i];
  if(g.modal){if(m.a==='mb'){const b=g.modal.btns[m.i|0];if(!b||b.dis)return;g.modal=null;b.f()}return}
  if(g.steal){if(m.a==='steal'){const s=g.steal,v=g.P[s.vic];
    if(!v.h.length){g.steal=null;g.cur=s.vic;return endTurn()}
    p.h.push(v.h.splice(Math.random()*v.h.length|0,1)[0]);log(p.n+' украл карту у '+v.n);s.left--;
    if(!v.h.length){g.steal=null;g.scr='win';g.winner=v.n;return render()}
    if(s.left<=0){g.steal=null;g.cur=s.vic;return endTurn()}render()}return}
  switch(m.a){
    case 'play':{const ids=[...new Set((m.ids||[]).map(Number))].slice(0,12);if(g.drawn!=null&&ids.length!==1)return 'bad';const cs=ids.map(x=>p.h.find(c=>c.id===x));
      if(cs.some(c=>!c)||!valid(cs))return 'bad';const top=pickTop(cs,m.fc&&'RYGB'.includes(m.fc)?m.fc:null);if(!top)return 'bad';doPlay(ids,top);break}
    case 'combo':{const arr=p.h.filter(c=>c.s===m.s);if(arr.length>1&&valid(arr)){const top=pickTop(arr,null);if(top)doPlay(arr.map(c=>c.id),top)}break}
    case 'accept':if(g.pend)accept();break;
    case 'pass':if(!g.pend&&(g.drawn!=null||(g.ir>0&&!g.must)))endTurn();break;
    case 'draw':if(g.pend||g.drawn!=null)return;{const c=draw(p,1)[0];g.drawn=c.id;log(p.n+' берёт карту');render()}break}}
function leave(room,i){
  if(room.state==='lobby'){room.players.splice(i,1);if(!room.players.length){rooms.delete(room.code);return}
    const h=room.players.findIndex(p=>!p.bot);if(h<0){rooms.delete(room.code);return}room.host=h;room.players.forEach((q,k)=>{if(q.ws)q.ws.idx=k});return broadcast(room)}
  const g=room.g;G=g;const p=g.P[i];if(!p||p.out)return;p.out=true;p.h=[];log(p.n+' выбыл ✖');
  if(room.players.every(x=>x.bot||!x.ws||x.ws.readyState!==1)){rooms.delete(room.code);return}
  const alive=g.P.filter(x=>!x.out);
  if(g.scr==='win')return;
  if(alive.length<2){g.scr='win';g.winner=alive[0]?alive[0].n:'—';return render()}
  if(g.steal&&(g.steal.vic===i||g.cur===i)){const v=g.steal.vic;g.steal=null;g.modal=null;g.cur=v;return endTurn()}
  if(g.cur===i){g.pend=null;g.modal=null;g.drawn=null;g.ir=0;return endTurn()}
  render()}
const tok=()=>crypto.randomBytes(8).toString('hex');
const cname=n=>String(n||'').replace(/\s+/g,' ').trim().slice(0,14)||'Игрок';
wss.on('connection',ws=>{
  ws.alive=true;ws.room=null;ws.on('pong',()=>ws.alive=true);
  ws.on('message',raw=>{let m;try{m=JSON.parse(raw)}catch(e){return}if(!m||typeof m.a!=='string')return;
    try{
      if(m.a==='rejoin'){const room=rooms.get(String(m.code||'').toUpperCase());const i=room?room.players.findIndex(p=>!p.bot&&p.token&&p.token===m.token):-1;
        if(i<0||(room.g&&room.g.P[i]&&room.g.P[i].out&&room.state==='game'))return send(ws,{t:'norejoin'});
        const p=room.players[i];if(p.ws&&p.ws!==ws){const o=p.ws;p.ws=null;try{o.terminate()}catch(e){}}
        clearTimeout(p.tm);p.dc=0;p.ws=ws;ws.room=room;ws.idx=i;return broadcast(room)}
      if(m.a==='leave'&&ws.room){const room=ws.room,i=ws.idx;ws.room=null;const p=room.players[i];if(p){clearTimeout(p.tm);p.ws=null;p.dc=0}
        if(room.state==='lobby')leave(room,i);else leave(room,i);return}
      if(!ws.room){
        if(m.a==='create'){let code;do{code=Array.from({length:4},()=>'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.random()*24|0]).join('')}while(rooms.has(code));
          const room={code,players:[],host:0,state:'lobby',hs:7,g:null};rooms.set(code,room);ws.room=room;ws.idx=0;room.players.push({ws,n:cname(m.n),token:tok()});return broadcast(room)}
        if(m.a==='join'){const room=rooms.get(String(m.code||'').toUpperCase().trim());
          if(!room)return send(ws,{t:'err',m:'Комната не найдена'});
          if(room.state!=='lobby')return send(ws,{t:'err',m:'Игра уже идёт'});
          if(room.players.length>=MAX_PLAYERS)return send(ws,{t:'err',m:'Комната заполнена (максимум '+MAX_PLAYERS+')'});
          ws.room=room;ws.idx=room.players.length;room.players.push({ws,n:cname(m.n),token:tok()});return broadcast(room)}
        return}
      const room=ws.room,i=ws.idx;
      if(room.state==='lobby'){
        if(i!==room.host)return;
        if(m.a==='addbot'&&room.players.length<MAX_PLAYERS){room.players.push({bot:true,n:'Бот '+(room.players.filter(p=>p.bot).length+1)});return broadcast(room)}
        if(m.a==='rmbot'){const k=room.players.map(p=>!!p.bot).lastIndexOf(true);if(k>=0){room.players.splice(k,1);room.players.forEach((q,j)=>{if(q.ws)q.ws.idx=j})}return broadcast(room)}
        if(m.a==='hs'){room.hs=Math.max(4,Math.min(12,m.v|0||7));broadcast(room)}
        if(m.a==='start'&&room.players.length>=2){newGame(room)}return}
      if(m.a==='again'&&i===room.host&&room.g.scr==='win'){const keep=room.players.filter(p=>p.bot||(p.ws&&p.ws.readyState===1));
        room.players=keep;keep.forEach((p,k)=>{if(p.ws)p.ws.idx=k});room.host=keep.findIndex(p=>!p.bot);room.state='lobby';room.g=null;return broadcast(room)}
      if(act(room,i,m)==='bad'){send(ws,{t:'err',m:'Так сыграть нельзя'});send(ws,view(room,i))}
    }catch(e){console.error(e)}});
  ws.on('close',()=>{const room=ws.room;if(!room)return;const p=room.players[ws.idx];if(!p||p.ws!==ws)return;
    try{if(room.state==='lobby')return leave(room,ws.idx);
      p.dc=Date.now();broadcast(room);p.tm=setTimeout(()=>{try{const k=room.players.indexOf(p);if(k>=0&&p.dc)leave(room,k)}catch(e){console.error(e)}},60000)}catch(e){console.error(e)}});
});
setInterval(()=>wss.clients.forEach(ws=>{if(!ws.alive)return ws.terminate();ws.alive=false;ws.ping()}),25000);
srv.listen(PORT,HOST,()=>console.log('UNO Хаос запущен: http://localhost:'+PORT+' (host '+HOST+', max '+MAX_PLAYERS+' игроков)'));
