"use strict";
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const crypto = require("node:crypto");
const { WebSocketServer, WebSocket } = require("ws");
const QRCode = require("qrcode");

const DEFAULT_PORT = Number(process.env.LIVEVOZ_WS_PORT || 8080);
const DEFAULT_HOST = process.env.LIVEVOZ_WS_HOST || "0.0.0.0";
let activePort = DEFAULT_PORT;
let activeHost = DEFAULT_HOST;
let heartbeat = null;
const MAX_MESSAGE_BYTES = 64 * 1024;
const HEARTBEAT_MS = 15000;
const CLIENT_TIMEOUT_MS = 45000;
const ROOM_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_CLIENTS_PER_ROOM = Number(process.env.LIVEVOZ_MAX_CLIENTS_PER_ROOM || 40);
const MAX_CLIENTS_PER_IP = Number(process.env.LIVEVOZ_MAX_CLIENTS_PER_IP || 12);
const PROTOCOL_VERSION = "15.0";
const rooms = new Map();
const ipCounters = new Map();
const metrics = {connections:0,messages:0,rejected:0,roomsCreated:0,reconnectReplacements:0,resyncRequests:0,stateAcks:0,startTime:Date.now()};

const STATIC_FILES = new Map([
  ["/app", ["teleprompter-v11.html", "text/html; charset=utf-8"]],
  ["/teleprompter-v11.html", ["teleprompter-v11.html", "text/html; charset=utf-8"]],
  ["/teleprompter.html", ["teleprompter.html", "text/html; charset=utf-8"]],
  ["/livevoz-v11-runtime.js", ["livevoz-v11-runtime.js", "text/javascript; charset=utf-8"]],
  ["/livevoz-v13-bridge.js", ["livevoz-v13-bridge.js", "text/javascript; charset=utf-8"]],
  ["/livevoz-v13-2-sync.js", ["livevoz-v13-2-sync.js", "text/javascript; charset=utf-8"]],
  ["/livevoz-v14-runtime.js", ["livevoz-v14-runtime.js", "text/javascript; charset=utf-8"]],
  ["/livevoz-v14-cloud.js", ["livevoz-v14-cloud.js", "text/javascript; charset=utf-8"]],
  ["/livevoz-v14-1-polish.js", ["livevoz-v14-1-polish.js", "text/javascript; charset=utf-8"]],
  ["/livevoz-v14-2-workspace.js", ["livevoz-v14-2-workspace.js", "text/javascript; charset=utf-8"]],
  ["/livevoz-v14-3-run-order.js", ["livevoz-v14-3-run-order.js", "text/javascript; charset=utf-8"]],
  ["/livevoz-v14-4-block-run-order.js", ["livevoz-v14-4-block-run-order.js", "text/javascript; charset=utf-8"]],
  ["/livevoz-v15-professional.js", ["livevoz-v15-professional.js", "text/javascript; charset=utf-8"]],
  ["/livevoz-v15-event-program.js", ["livevoz-v15-event-program.js", "text/javascript; charset=utf-8"]],
  ["/livevoz-v15-operator-safety.js", ["livevoz-v15-operator-safety.js", "text/javascript; charset=utf-8"]],
  ["/livevoz-logo.png", ["livevoz-logo.png", "image/png"]],
  ["/manifest.webmanifest", ["manifest.webmanifest", "application/manifest+json; charset=utf-8"]],
  ["/sw.js", ["sw.js", "text/javascript; charset=utf-8"]]
]);

function safeText(value,max=120){return typeof value==="string"?value.slice(0,max):"";}
function safeTranspose(value){return Math.max(-12,Math.min(12,Math.round(Number(value)||0)));}
function safePercent(value){const n=Number(value);return Number.isFinite(n)?Math.max(0,Math.min(100,Math.round(n))):null;}
function now(){return Date.now();}
function hashToken(token){return crypto.createHash("sha256").update(token||"").digest("hex");}
function clientIp(req){return safeText((req.headers["x-forwarded-for"]||"").split(",")[0].trim()||req.socket.remoteAddress||"unknown",128);}
function getRoom(name,token){if(!rooms.has(name)){rooms.set(name,{clients:new Set(),tokenHash:hashToken(token),lastState:null,createdAt:now(),updatedAt:now()});metrics.roomsCreated++;}return rooms.get(name);}
function incIp(ip){ipCounters.set(ip,(ipCounters.get(ip)||0)+1);}
function decIp(ip){const next=Math.max(0,(ipCounters.get(ip)||1)-1);if(next===0)ipCounters.delete(ip);else ipCounters.set(ip,next);}
function leaveRoom(ws){if(ws.livevozLeft)return;ws.livevozLeft=true;const room=ws.livevozRoom&&rooms.get(ws.livevozRoom);if(room){room.clients.delete(ws);room.updatedAt=now();}if(ws.livevozIp)decIp(ws.livevozIp);}
function send(ws,obj){if(ws.readyState===WebSocket.OPEN){try{ws.send(JSON.stringify(obj));}catch(_e){}}}
function relay(room,sender,message){const encoded=JSON.stringify(message);if(Buffer.byteLength(encoded)>MAX_MESSAGE_BYTES)return;for(const peer of room.clients){if(peer!==sender&&peer.readyState===WebSocket.OPEN)peer.send(encoded);}}
function closeWith(ws,code,reason){metrics.rejected++;try{ws.close(code,reason);}catch(_e){}}
function applyProfile(ws,payload={}){if(typeof payload.name==="string")ws.livevozName=safeText(payload.name,60);if(typeof payload.instrument==="string")ws.livevozInstrument=safeText(payload.instrument,40);if(payload.transpose!==undefined)ws.livevozTranspose=safeTranspose(payload.transpose);if(typeof payload.role==="string")ws.livevozRole=safeText(payload.role,24);}
function applyTelemetry(ws,payload={}){applyProfile(ws,payload);ws.livevozBattery=safePercent(payload.battery);ws.livevozCharging=typeof payload.charging==="boolean"?payload.charging:null;ws.livevozNetwork=safeText(payload.network,24);const d=Number(payload.downlink);ws.livevozDownlink=Number.isFinite(d)?Math.max(0,Math.min(1000,d)):null;}
function roomSummary(){return [...rooms.entries()].map(([id,r])=>({id,clients:r.clients.size,ageSeconds:Math.round((now()-r.createdAt)/1000),idleSeconds:Math.round((now()-r.updatedAt)/1000),hasState:!!r.lastState,lastRevision:Number(r.lastState?.payload?.stateRevision)||0,devices:[...r.clients].map(ws=>({device:ws.livevozDevice,name:ws.livevozName||"",role:ws.livevozRole,instrument:ws.livevozInstrument||"",transpose:safeTranspose(ws.livevozTranspose),battery:ws.livevozBattery??null,charging:ws.livevozCharging??null,network:ws.livevozNetwork||"",downlink:ws.livevozDownlink??null,lastAckRevision:Number(ws.livevozLastAckRevision)||0,lastAckAt:Number(ws.livevozLastAckAt)||0,lastSeen:ws.lastSeen,connected:true}))}));}
function serveStatic(res,route,headers){const item=STATIC_FILES.get(route);if(!item)return false;const [file,type]=item;try{const data=fs.readFileSync(path.join(__dirname,file));res.writeHead(200,{...headers,"content-type":type});res.end(data);return true;}catch(_e){res.writeHead(404,{...headers,"content-type":"text/plain; charset=utf-8"});res.end("Archivo LiveVoz no disponible");return true;}}

const server=http.createServer((req,res)=>{
  const headers={"cache-control":"no-store","access-control-allow-origin":"*","x-content-type-options":"nosniff"};
  const url=new URL(req.url||"/",`http://${req.headers.host||"localhost"}`);
  if(url.pathname==="/health"){
    res.writeHead(200,{...headers,"content-type":"application/json"});
    return res.end(JSON.stringify({ok:true,service:"livevoz-stage-network",protocol:PROTOCOL_VERSION,uptimeSeconds:Math.round(process.uptime()),rooms:rooms.size,clients:[...rooms.values()].reduce((n,r)=>n+r.clients.size,0)}));
  }
  if(url.pathname==="/metrics"){
    res.writeHead(200,{...headers,"content-type":"application/json"});
    return res.end(JSON.stringify({...metrics,uptimeSeconds:Math.round((now()-metrics.startTime)/1000),activeRooms:roomSummary()}));
  }
  if(url.pathname==="/invite-data"){
    const room=safeText(url.searchParams.get("room")||"livevoz-stage",120);
    const token=safeText(url.searchParams.get("token")||crypto.randomBytes(4).toString("hex").toUpperCase(),64);
    const host=(req.headers.host||("127.0.0.1:"+activePort)).replace(/^localhost(?=:|$)/,req.socket.localAddress||"127.0.0.1");
    const joinUrl="http://"+host+"/join?room="+encodeURIComponent(room)+"&token="+encodeURIComponent(token);
    res.writeHead(200,{...headers,"content-type":"application/json"});
    return QRCode.toDataURL(joinUrl,{margin:1,width:280,errorCorrectionLevel:"M"}).then(qrDataUrl=>res.end(JSON.stringify({url:joinUrl,room,token,wsUrl:"ws://"+host,qrDataUrl}))).catch(()=>res.end(JSON.stringify({url:joinUrl,room,token,wsUrl:"ws://"+host,qrDataUrl:""})));
  }
  if(url.pathname==="/join"){
    try{
      const html=fs.readFileSync(path.join(__dirname,"livevoz-mobile-v13-2.html"),"utf8");
      res.writeHead(200,{...headers,"content-type":"text/html; charset=utf-8","content-security-policy":"default-src 'self' 'unsafe-inline' data:; connect-src ws: wss: http: https:; img-src 'self' data:;"});
      return res.end(html);
    }catch(_e){
      res.writeHead(500,{...headers,"content-type":"text/plain; charset=utf-8"});
      return res.end("LiveVoz Mobile no está disponible. Ejecuta npm run check.");
    }
  }
  if(serveStatic(res,url.pathname,headers))return;
  res.writeHead(200,{...headers,"content-type":"text/plain; charset=utf-8"});
  res.end(`LiveVoz Stage Network v${PROTOCOL_VERSION}\nApp: /app\nJoin: /join\nHealth: /health\nMetrics: /metrics\n`);
});

const wss=new WebSocketServer({server,maxPayload:MAX_MESSAGE_BYTES,perMessageDeflate:false,clientTracking:true});
wss.on("connection",(ws,req)=>{
  const base=`http://${req.headers.host||"localhost"}`;
  const url=new URL(req.url||"/",base);
  const roomId=safeText(url.searchParams.get("room")||"livevoz-default",128);
  const token=safeText(url.searchParams.get("token")||"",64);
  const device=safeText(url.searchParams.get("device")||"unknown",120);
  const role=safeText(url.searchParams.get("role")||"unknown",24);
  const name=safeText(url.searchParams.get("name")||"",60);
  const instrument=safeText(url.searchParams.get("instrument")||"",40);
  const transpose=safeTranspose(url.searchParams.get("transpose"));
  const protocol=safeText(url.searchParams.get("protocol")||url.searchParams.get("v")||"",16);
  const ip=clientIp(req);

  if(!roomId||!device)return closeWith(ws,1008,"invalid-client");
  if((ipCounters.get(ip)||0)>=MAX_CLIENTS_PER_IP)return closeWith(ws,4003,"ip-limit");
  const room=getRoom(roomId,token);
  const incomingTokenHash=hashToken(token);
  if(room.tokenHash!==incomingTokenHash&&room.clients.size===0&&room.tokenHash===hashToken("")&&token){room.tokenHash=incomingTokenHash;room.updatedAt=now();}
  if(room.tokenHash!==incomingTokenHash)return closeWith(ws,4001,"invalid-room-token");

  for(const peer of [...room.clients]){
    if(peer.livevozDevice===device){metrics.reconnectReplacements++;leaveRoom(peer);try{peer.close(4000,"replaced-by-reconnect");}catch(_e){try{peer.terminate();}catch(_e2){}}}
  }
  if(room.clients.size>=MAX_CLIENTS_PER_ROOM)return closeWith(ws,4002,"room-full");

  ws.livevozRoom=roomId;ws.livevozDevice=device;ws.livevozRole=role;ws.livevozName=name;ws.livevozInstrument=instrument;ws.livevozTranspose=transpose;ws.livevozIp=ip;ws.isAlive=true;ws.lastSeen=now();ws.livevozLeft=false;ws.livevozLastAckRevision=0;ws.livevozLastAckAt=0;
  room.clients.add(ws);room.updatedAt=now();incIp(ip);metrics.connections++;

  send(ws,{type:"WELCOME",payload:{protocol:PROTOCOL_VERSION,roomId,serverTime:now(),compatible:!protocol||protocol.startsWith("15")||protocol.startsWith("14")||protocol.startsWith("13")||protocol.startsWith("12")||protocol.startsWith("11")},timestamp:now(),messageId:`server:${crypto.randomUUID()}`,senderId:"server",senderRole:"server",roomId});
  if(room.lastState)send(ws,room.lastState);

  ws.on("pong",()=>{ws.isAlive=true;ws.lastSeen=now();});
  ws.on("message",raw=>{
    ws.lastSeen=now();room.updatedAt=now();metrics.messages++;
    if(raw.length>MAX_MESSAGE_BYTES)return closeWith(ws,1009,"message-too-large");
    let msg;try{msg=JSON.parse(raw.toString("utf8"));}catch(_e){return;}
    if(!msg||typeof msg!=="object")return;
    if(msg.roomId!==roomId)return;
    if(msg.senderId!==device||msg.senderRole!==ws.livevozRole)return;
    const allowed=new Set(["STATE","STATE_ACK","COMMAND","PING","PONG","DEVICE_JOIN","DEVICE_LEAVE","DEVICE_PROFILE","SIGNAL","COUNTDOWN","PRELOAD","LOCK_STAGE","PRIVATE_NOTE","DEVICE_TELEMETRY","STAGE_MODE","RESYNC_REQUEST"]);
    if(!allowed.has(msg.type))return;
    const operatorOnly=new Set(["STATE","COMMAND","SIGNAL","COUNTDOWN","PRELOAD","LOCK_STAGE","PRIVATE_NOTE","STAGE_MODE"]);
    if(operatorOnly.has(msg.type)&&ws.livevozRole!=="operator")return;
    if(["DEVICE_JOIN","DEVICE_PROFILE","PING","PONG"].includes(msg.type))applyProfile(ws,msg.payload||{});
    if(msg.type==="DEVICE_TELEMETRY")applyTelemetry(ws,msg.payload||{});
    if(msg.type==="STATE"&&ws.livevozRole==="operator")room.lastState=msg;
    if(msg.type==="STATE_ACK"){
      metrics.stateAcks++;
      ws.livevozLastAckRevision=Math.max(0,Number(msg.payload?.revision)||0);
      ws.livevozLastAckAt=now();
      return;
    }
    if(msg.type==="RESYNC_REQUEST"){
      metrics.resyncRequests++;
      if(room.lastState)send(ws,room.lastState);
      return;
    }
    relay(room,ws,msg);
  });
  ws.on("close",()=>leaveRoom(ws));
  ws.on("error",()=>leaveRoom(ws));
});

function startHeartbeat(){
  if(heartbeat)return;
  heartbeat=setInterval(()=>{const t=now();for(const [roomId,room]of rooms){for(const ws of room.clients){if(!ws.isAlive||t-ws.lastSeen>CLIENT_TIMEOUT_MS){leaveRoom(ws);try{ws.terminate();}catch(_e){}continue;}ws.isAlive=false;try{ws.ping();}catch(_e){}}if(room.clients.size===0&&t-room.updatedAt>ROOM_TTL_MS)rooms.delete(roomId);}},HEARTBEAT_MS);
  heartbeat.unref();
}

function startStageServer(options={}){
  if(server.listening)return Promise.resolve({ok:true,host:activeHost,port:activePort,protocol:PROTOCOL_VERSION,alreadyRunning:true});
  activePort=Number(options.port||DEFAULT_PORT);
  activeHost=String(options.host||DEFAULT_HOST);
  startHeartbeat();
  return new Promise((resolve,reject)=>{
    const onError=error=>{server.off("listening",onListening);if(heartbeat){clearInterval(heartbeat);heartbeat=null;}reject(error);};
    const onListening=()=>{server.off("error",onError);console.log(`LiveVoz Stage Network v${PROTOCOL_VERSION} escuchando en ws://${activeHost}:${activePort}`);resolve({ok:true,host:activeHost,port:activePort,protocol:PROTOCOL_VERSION});};
    server.once("error",onError);
    server.once("listening",onListening);
    server.listen(activePort,activeHost);
  });
}

function stopStageServer(){
  if(heartbeat){clearInterval(heartbeat);heartbeat=null;}
  for(const room of rooms.values())for(const ws of room.clients){try{ws.terminate();}catch(_e){}}
  rooms.clear();ipCounters.clear();
  return new Promise(resolve=>{
    const closeHttp=()=>{if(!server.listening)return resolve();server.close(()=>resolve());};
    try{wss.close(()=>closeHttp());}catch(_e){closeHttp();}
  });
}

server.on("error",error=>{if(error?.code==="EADDRINUSE")console.error(`LiveVoz Stage Network: el puerto ${activePort} ya está en uso.`);else console.error("LiveVoz Stage Network:",error);});

if(require.main===module){
  startStageServer().catch(error=>{console.error("LiveVoz Stage Network no pudo iniciar:",error);process.exitCode=1;});
  const shutdown=()=>stopStageServer().finally(()=>process.exit(0));
  process.on("SIGINT",shutdown);
  process.on("SIGTERM",shutdown);
}

module.exports={startStageServer,stopStageServer,PROTOCOL_VERSION};