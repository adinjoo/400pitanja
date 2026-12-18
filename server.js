
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const fs = require("fs");
const path = require("path");
const app = express();
const server = http.createServer(app);
const io = new Server(server);
const BANK = JSON.parse(fs.readFileSync(path.join(__dirname,"questions.json"),"utf8"));
const rooms = new Map();
const POINTS = {easy:5, medium:10, hard:15, elite:20};
const COUNTS = {easy:15, medium:20, hard:10, elite:5};
function norm(s){return String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");}
function makeSet(){
  const result=[];
  for(const level of ["easy","medium","hard","elite"]){
    const pool=BANK.filter(q=>q.level===level).slice().sort(()=>Math.random()-.5);
    result.push(...pool.slice(0,COUNTS[level]));
  }
  return result;
}
function publicRoom(room){
  return {code:room.code,hostId:room.hostId,status:room.status,players:[...room.players.values()].map(p=>({id:p.id,name:p.name,score:p.score,answers:p.answers})),questionIndex:room.questionIndex,total:room.questions.length,current:room.status==="playing"?{...room.questions[room.questionIndex],accepted:undefined}:null,submitted:[...room.submitted]};
}
function broadcast(room){io.to(room.code).emit("room:update",publicRoom(room));}
io.on("connection",socket=>{
  socket.on("party:create",({name},cb)=>{
    let code; do{code=Math.random().toString(36).slice(2,7).toUpperCase()}while(rooms.has(code));
    const player={id:socket.id,name:String(name||"Igrač").slice(0,18),score:0,answers:[]};
    const room={code,hostId:socket.id,players:new Map([[socket.id,player]]),status:"lobby",questions:[],questionIndex:0,submitted:new Set()};
    rooms.set(code,room);socket.join(code);cb({ok:true,room:publicRoom(room)});
  });
  socket.on("party:join",({code,name},cb)=>{
    const room=rooms.get(String(code||"").toUpperCase());
    if(!room)return cb({ok:false,error:"Party s tim kodom ne postoji."});
    if(room.status!=="lobby")return cb({ok:false,error:"Partija je već počela."});
    if(room.players.size>=10)return cb({ok:false,error:"Partija je puna (maksimalno 10 igrača)."});
    const player={id:socket.id,name:String(name||"Igrač").slice(0,18),score:0,answers:[]};
    room.players.set(socket.id,player);socket.join(room.code);broadcast(room);cb({ok:true,room:publicRoom(room)});
  });
  socket.on("party:start",()=>{
    const room=[...rooms.values()].find(r=>r.hostId===socket.id);
    if(!room||room.status!=="lobby"||room.players.size<1)return;
    room.questions=makeSet();room.status="playing";room.questionIndex=0;room.submitted.clear();
    room.players.forEach(p=>{p.score=0;p.answers=[]});broadcast(room);
  });
  socket.on("answer:submit",({answer})=>{
    const room=[...rooms.values()].find(r=>r.players.has(socket.id));
    if(!room||room.status!=="playing"||room.submitted.has(socket.id))return;
    const q=room.questions[room.questionIndex], player=room.players.get(socket.id);
    const correct=q.accepted.some(a=>norm(a)===norm(answer));
    const earned=correct?POINTS[q.level]:0;
    player.score+=earned;
    player.answers.push({question:q.question,level:q.level,given:String(answer||""),correct,points:earned,expected:q.answer});
    room.submitted.add(socket.id);
    broadcast(room);
    if(room.submitted.size===room.players.size)io.to(room.code).emit("question:allSubmitted");
  });
  socket.on("question:next",()=>{
    const room=[...rooms.values()].find(r=>r.hostId===socket.id);
    if(!room||room.status!=="playing"||room.submitted.size!==room.players.size)return;
    if(room.questionIndex+1>=room.questions.length){room.status="finished";broadcast(room);return;}
    room.questionIndex++;room.submitted.clear();broadcast(room);
  });
  socket.on("disconnect",()=>{
    for(const [code,room] of rooms){
      if(room.players.has(socket.id)){
        room.players.delete(socket.id);room.submitted.delete(socket.id);
        if(room.players.size===0){rooms.delete(code);continue;}
        if(room.hostId===socket.id)room.hostId=room.players.keys().next().value;
        broadcast(room);
      }
    }
  });
});
app.use(express.static(path.join(__dirname,"public")));
app.get("/health",(req,res)=>res.json({ok:true,questions:BANK.length}));
const PORT=process.env.PORT||3000;
server.listen(PORT,()=>console.log("Football Quiz running on "+PORT));
