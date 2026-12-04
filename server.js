const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });
app.use(express.static(path.join(__dirname, 'public')));
const rooms = new Map();
const START_BALANCE = 10000;

function roomState(r) {
  return { room:r.code, hostId:r.hostId, phase:r.phase,
    players:[...r.players.values()].map(p=>({id:p.id,name:p.name,balance:p.balance,bet:p.bet})),
    result:r.result, history:r.history };
}
function broadcast(r) { io.to(r.code).emit('roomState', roomState(r)); }
function getRoom(socket) { const code=socket.data.room; return code && rooms.get(code); }
function card() { const n=Math.floor(Math.random()*13)+1; return {n,v:n===1?1:n>=10?0:n,s:['♠','♥','♦','♣'][Math.floor(Math.random()*4)]}; }
function points(cards) { return cards.reduce((s,c)=>s+c.v,0)%10; }
function draw(cards) { cards.push(card()); }
function play() {
  const p=[card(),card()], b=[card(),card()]; let ps=points(p), bs=points(b);
  if(ps<8 && bs<8) {
    let third=null;
    if(ps<=5){draw(p);third=p[2].v;ps=points(p);}
    if(bs<=5){
      let take;
      if(!third) take=bs<=5;
      else if(bs<=2) take=true;
      else if(bs===3) take=third!==8;
      else if(bs===4) take=third>=2&&third<=7;
      else if(bs===5) take=third>=4&&third<=7;
      else if(bs===6) take=third===6||third===7;
      else take=false;
      if(take){draw(b);bs=points(b);}
    }
  }
  return {playerCards:p,bankerCards:b,playerScore:ps,bankerScore:bs,winner:ps>bs?'P':bs>ps?'B':'T'};
}
function settle(r, outcome) {
  const label={P:'闲胜',B:'庄胜',T:'和局'}[outcome.winner];
  for(const p of r.players.values()){
    const side=p.bet.side, amount=p.bet.amount;
    if(!amount) continue;
    if(side===outcome.winner) p.balance += Math.round(amount*(side==='T'?8:side==='B'?0.95:1));
    else if(outcome.winner==='T'&&(side==='P'||side==='B')) p.balance += amount;
    p.bet={side:null,amount:0};
  }
  r.history.push({round:r.round,winner:outcome.winner,label,playerScore:outcome.playerScore,bankerScore:outcome.bankerScore});
  if(r.history.length>100) r.history.shift();
  r.result={...outcome,label}; r.phase='result';
}
io.on('connection',socket=>{
  socket.on('joinRoom',({name,room})=>{
    name=String(name||'Player').trim().slice(0,16)||'Player';
    const code=String(room||'JIALEN').toUpperCase().replace(/[^A-Z0-9_-]/g,'').slice(0,20)||'JIALEN';
    let r=rooms.get(code);
    if(!r){r={code,hostId:socket.id,players:new Map(),phase:'betting',result:null,history:[],round:1};rooms.set(code,r);}
    if(r.players.size>=12){socket.emit('errorMsg','房间人数已满（最多12人）');return;}
    socket.join(code);socket.data.room=code;
    r.players.set(socket.id,{id:socket.id,name,balance:START_BALANCE,bet:{side:null,amount:0}});
    socket.emit('joined',{room:code});broadcast(r);
  });
  socket.on('placeBet',({side,amount})=>{
    const r=getRoom(socket),p=r&&r.players.get(socket.id);
    if(!r||!p)return;
    amount=Number(amount);
    if(r.phase!=='betting'){socket.emit('errorMsg','当前不是下注阶段');return;}
    if(!['P','B','T'].includes(side)||![10,50,100,500].includes(amount)){socket.emit('errorMsg','下注参数无效');return;}
    if(p.balance<amount){socket.emit('errorMsg','虚拟余额不足');return;}
    p.balance-=amount;p.bet.side=side;p.bet.amount+=amount;broadcast(r);
  });
  socket.on('deal',()=>{
    const r=getRoom(socket);if(!r||r.hostId!==socket.id||r.phase!=='betting')return;
    const outcome=play();settle(r,outcome);broadcast(r);
  });
  socket.on('nextRound',()=>{
    const r=getRoom(socket);if(!r||r.phase!=='result')return;
    r.round++;r.phase='betting';r.result=null;broadcast(r);
  });
  socket.on('disconnect',()=>{
    const r=getRoom(socket);if(!r)return;
    r.players.delete(socket.id);
    if(r.hostId===socket.id)r.hostId=r.players.keys().next().value||null;
    if(r.players.size===0)rooms.delete(r.code);else broadcast(r);
  });
});
const PORT=process.env.PORT||3000;
server.listen(PORT,()=>console.log(`jialenb online baccarat running on ${PORT}`));
