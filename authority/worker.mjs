/* NEXUS Trusted Authority (pruebas): Cloudflare Worker + SQLite Durable Object.
   Código aislado de producción; se activará solo tras despliegue y migración del cliente. */
import {createMatch,projectForPlayer,applyGameAction,applyTimeout} from './game-engine.mjs';
const JWK_URL='https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const textEncoder=new TextEncoder();
let jwksCache=null,jwksCachedUntil=0;
function error(message,status=400){const e=new Error(message);e.status=status;throw e}
function decodeBase64Url(value){
  if(typeof value!=='string'||!/^[A-Za-z0-9_-]+$/.test(value))error('Token malformado',401);
  const bin=atob(value.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-value.length%4)%4));
  return Uint8Array.from(bin,c=>c.charCodeAt(0));
}
function jsonPart(value){try{return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)))}catch(_){error('Token malformado',401)}}
async function googleKeys(fetcher){
  if(jwksCache&&Date.now()<jwksCachedUntil)return jwksCache;
  const response=await fetcher(JWK_URL,{signal:AbortSignal.timeout(6000)});
  if(!response.ok)error('No se pudo validar la sesión',503);
  const data=await response.json();
  if(!Array.isArray(data.keys)||!data.keys.length)error('Claves de autenticación no disponibles',503);
  jwksCache=data.keys;jwksCachedUntil=Date.now()+5*60*1000;
  return jwksCache;
}
export async function verifyFirebaseToken(token,projectId,fetcher=fetch,now=Date.now()){
  const parts=String(token||'').split('.');
  if(parts.length!==3)error('Autenticación requerida',401);
  const header=jsonPart(parts[0]),payload=jsonPart(parts[1]);
  if(header.alg!=='RS256'||typeof header.kid!=='string'||!header.kid)error('Firma no válida',401);
  const keys=await googleKeys(fetcher);
  const publicJwk=keys.find(key=>key.kid===header.kid&&key.kty==='RSA');
  if(!publicJwk)error('Clave de autenticación desconocida',401);
  const publicKey=await crypto.subtle.importKey('jwk',publicJwk,
    {name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  const verified=await crypto.subtle.verify('RSASSA-PKCS1-v1_5',publicKey,
    decodeBase64Url(parts[2]),textEncoder.encode(parts[0]+'.'+parts[1]));
  if(!verified)error('Firma no válida',401);
  const sec=Math.floor(now/1000);
  if(payload.aud!==projectId||payload.iss!=='https://securetoken.google.com/'+projectId||
     !Number.isInteger(payload.exp)||payload.exp<=sec||
     !Number.isInteger(payload.iat)||payload.iat>sec||
     typeof payload.sub!=='string'||!payload.sub||payload.sub.length>128)
    error('Sesión caducada o no válida',401);
  return payload.sub;
}
function respond(data,status=200,origin='https://jmrb92.github.io'){
  return new Response(JSON.stringify(data),{status,headers:{
    'Content-Type':'application/json; charset=utf-8',
    'Cache-Control':'no-store',
    'Access-Control-Allow-Origin':origin,
    'Vary':'Origin'
  }});
}
const namesEqual=(a,b)=>a.normalize('NFKC').toLocaleLowerCase('es')===b.normalize('NFKC').toLocaleLowerCase('es');
const acceptableName=name=>typeof name==='string'&&name.trim().length>0&&name.length<=20&&!/[<>]/.test(name);
const allowedMode=mode=>['privada','rapida','duelo'].includes(mode);
const publicMode=mode=>mode==='rapida'||mode==='duelo';
const PUBLIC_WAIT_LIMIT_MS=15*60*1000;
const ROOM_WAIT_LIMIT_MS=48*60*60*1000;
const HEARTBEAT_GRACE_MS=30000;
function view(room,uid){
  if(!room)error('Sala no encontrada',404);
  if(!room.players.some(p=>p.uid===uid))error('No perteneces a esta partida',403);
  const basic={code:room.code,status:room.status,mode:room.mode,hostUid:room.hostUid,
    maxPlayers:room.maxPlayers,createdAt:room.createdAt,startAt:room.startAt,
    players:room.players.map(p=>({uid:p.uid,name:p.name,connected:p.connected}))};
  return room.game?{...basic,game:projectForPlayer(room.game,uid)}:basic;
}
function canStart(room,now){
  if(room.status!=='waiting'||room.players.length<2||
     !room.players.every(p=>p.connected))return false;
  if(room.mode==='duelo')return room.players.length===2;
  if(room.mode==='rapida')return room.startAt!==null&&now>=room.startAt+60000;
  return false;
}
async function parseBody(request){
  const length=Number(request.headers.get('content-length')||0);
  if(length>10000)error('Solicitud demasiado grande',413);
  let value;
  try{value=await request.json()}catch(_){error('Datos de solicitud inválidos')}
  if(!value||typeof value!=='object'||Array.isArray(value))error('Datos de solicitud inválidos');
  return value;
}
export class NexusRoom {
  constructor(ctx,env){this.ctx=ctx;this.env=env}
  async schedule(room,now=Date.now()){
    if(room.status==='waiting'){
      const limit=room.createdAt+(publicMode(room.mode)?PUBLIC_WAIT_LIMIT_MS:ROOM_WAIT_LIMIT_MS);
      const nextMarks=[limit];
      if(room.mode==='rapida'&&room.startAt!==null)nextMarks.push(room.startAt+60000);
      for(const player of room.players){
        if(player.connected&&Number.isFinite(player.lastSeenAt))
          nextMarks.push(player.lastSeenAt+HEARTBEAT_GRACE_MS);
      }
      const next=Math.max(now+100,Math.min(...nextMarks));
      await this.ctx.storage.setAlarm(next);return;
    }
    if(room.status==='playing'&&room.turnMs>0&&room.game?.status==='playing'){
      const g=room.game.game;
      const due=g.pending?.expiresAt||g.turnStartedAt+room.turnMs;
      await this.ctx.storage.setAlarm(Math.max(now+100,due));
    }
  }
  async fetch(request){
    const uid=request.headers.get('x-nexus-verified-uid');
    if(!uid)return respond({error:'Autenticación requerida'},401);
    const url=new URL(request.url),parts=url.pathname.split('/').filter(Boolean);
    const code=parts[1],action=parts[2]||'',origin=this.env.ALLOWED_ORIGIN||'https://jmrb92.github.io';
    try{
      if(parts[0]!=='rooms'||!/^[A-HJ-NP-Z2-9]{6}$/.test(code))error('Código inválido');
      let room=await this.ctx.storage.get('room'),now=Date.now(),data={};
      if(request.method!=='GET')data=await parseBody(request);
      if(request.method==='POST'&&action==='create'){
        if(room)error('La sala ya existe',409);
        const mode=data.mode||'privada',name=data.name;
        if(!allowedMode(mode)||!acceptableName(name))error('Datos de sala inválidos');
        if(Object.keys(data).some(k=>!['mode','name','targetPoints','turnMs'].includes(k)))
          error('La sala incluye opciones no permitidas');
        const targetPoints=Number(data.targetPoints??5);
        const turnMs=publicMode(mode)?60000:Number(data.turnMs??0);
        if(!Number.isInteger(targetPoints)||targetPoints<1||targetPoints>20||
           ![0,60000,120000].includes(turnMs))error('Configuración de partida inválida');
        room={code,mode,hostUid:uid,createdAt:now,startAt:null,status:'waiting',
          maxPlayers:mode==='duelo'?2:8,targetPoints,turnMs,
          players:[{uid,name:name.trim(),connected:true,lastSeenAt:now}],game:null};
        await this.ctx.storage.put('room',room);
        await this.schedule(room,now);
        return respond(view(room,uid),201,origin);
      }
      if(!room||room.code!==code)error('Sala no encontrada',404);
      if(request.method==='POST'&&action==='join'){
        if(room.status!=='waiting')error('La partida ya ha comenzado',409);
        if(now-room.createdAt>=PUBLIC_WAIT_LIMIT_MS&&publicMode(room.mode))
          error('La búsqueda pública ha caducado',410);
        if(!room.players.some(p=>p.uid===uid)){
          if(!acceptableName(data.name)||room.players.length>=room.maxPlayers)
            error('La sala está llena o el nombre es inválido',409);
          if(room.players.some(p=>namesEqual(p.name,data.name.trim())))
            error('Ese nombre ya está ocupado',409);
          room.players.push({uid,name:data.name.trim(),connected:true,lastSeenAt:now});
        }else{
          const player=room.players.find(p=>p.uid===uid);player.connected=true;player.lastSeenAt=now;
        }
        if(room.mode==='rapida'&&room.players.filter(p=>p.connected).length>=2&&room.startAt===null){
          room.startAt=now;
        }
        if(canStart(room,now)){room.game=createMatch(room.players,{
          targetPoints:room.targetPoints,turnMs:room.turnMs},undefined,now);room.status='playing';}
        await this.ctx.storage.put('room',room);
        await this.schedule(room,now);
        return respond(view(room,uid),200,origin);
      }
      if(request.method==='GET'&&!action)return respond(view(room,uid),200,origin);
      if(!room.players.some(p=>p.uid===uid))error('No perteneces a la sala',403);
      if(request.method==='POST'&&action==='start'){
        if(room.mode!=='privada'||room.hostUid!==uid)error('Solo el anfitrión privado puede iniciar',403);
        if(room.status!=='waiting'||room.players.length<2||!room.players.every(p=>p.connected))
          error('No hay suficientes jugadores conectados',409);
        room.game=createMatch(room.players,{targetPoints:room.targetPoints,turnMs:room.turnMs},undefined,now);
        room.status='playing';
      }else if(request.method==='POST'&&action==='play'){
        if(room.status!=='playing')error('La partida no está en curso',409);
        try{room.game=applyGameAction(room.game,uid,data,undefined,now);}
        catch(e){error(e.message||'La jugada es inválida',409)}
        room.status=room.game.status;
      }else if(request.method==='POST'&&action==='leave'){
        const player=room.players.find(p=>p.uid===uid);player.connected=false;
        if(room.hostUid===uid){
          const replacement=room.players.find(p=>p.uid!==uid&&p.connected);
          if(replacement)room.hostUid=replacement.uid;
          else if(room.status==='waiting')room.status='closed';
        }
      }else if(request.method==='POST'&&action==='heartbeat'){
        const player=room.players.find(p=>p.uid===uid);player.connected=true;player.lastSeenAt=now;
      }else error('Ruta no disponible',404);
      await this.ctx.storage.put('room',room);
      await this.schedule(room,now);
      return respond(view(room,uid),200,origin);
    }catch(e){return respond({error:e.message||'Operación no disponible'},e.status||500,origin)}
  }
  async alarm(){
    const room=await this.ctx.storage.get('room');
    if(!room)return;
    const now=Date.now();
    if(room.status==='waiting'){
      const waitLimit=publicMode(room.mode)?PUBLIC_WAIT_LIMIT_MS:ROOM_WAIT_LIMIT_MS;
      if(now-room.createdAt>=waitLimit){room.status='closed';await this.ctx.storage.put('room',room);return;}
      // Detectar cierres de pestañas o conexiones perdidas sin confiar en
      // el estado de presencia escrito por un navegador.
      for(const p of room.players)
        if(p.connected&&Number(p.lastSeenAt)>0&&now-Number(p.lastSeenAt)>=HEARTBEAT_GRACE_MS)
          p.connected=false;
      // Liberar plazas de participantes que no volvieron, salvo el anfitrión.
      room.players=room.players.filter(p=>p.uid===room.hostUid||p.connected);
      const host=room.players.find(p=>p.uid===room.hostUid);
      if(host&&!host.connected){
        const replacement=room.players.find(p=>p.uid!==room.hostUid&&p.connected);
        if(replacement)room.hostUid=replacement.uid;
      }
      if(canStart(room,now)){
        room.game=createMatch(room.players,{targetPoints:room.targetPoints,turnMs:room.turnMs},undefined,now);
        room.status='playing';
      }
      await this.ctx.storage.put('room',room);
      await this.schedule(room,now);
      return;
    }
    if(room.status==='playing'&&room.game?.status==='playing'&&room.turnMs>0){
      const game=room.game;
      const due=game.game.pending?.expiresAt||game.game.turnStartedAt+room.turnMs;
      if(now>=due){
        room.game=applyTimeout(game,undefined,now);
        room.status=room.game.status;
        await this.ctx.storage.put('room',room);
      }
      await this.schedule(room,now);
    }
  }
}
export default {
  async fetch(request,env){
    const origin=env.ALLOWED_ORIGIN||'https://jmrb92.github.io';
    const sentOrigin=request.headers.get('origin');
    if(sentOrigin&&sentOrigin!==origin)return respond({error:'Origen no autorizado'},403,origin);
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{
      'Access-Control-Allow-Origin':origin,
      'Access-Control-Allow-Headers':'authorization,content-type',
      'Access-Control-Allow-Methods':'GET,POST,OPTIONS',
      'Access-Control-Max-Age':'3600'
    }});
    const pathname=new URL(request.url).pathname;
    const parts=pathname.split('/').filter(Boolean);
    if(parts[0]!=='rooms'||!/^[A-HJ-NP-Z2-9]{6}$/.test(parts[1]||''))
      return respond({error:'Ruta no válida'},404,origin);
    const header=request.headers.get('authorization')||'';
    const token=header.startsWith('Bearer ')?header.slice(7):'';
    if(!token)return respond({error:'Autenticación requerida'},401,origin);
    try{
      const uid=await verifyFirebaseToken(token,env.FIREBASE_PROJECT_ID);
      const headers=new Headers(request.headers);
      headers.set('x-nexus-verified-uid',uid);
      const authorizedRequest=new Request(request,{headers});
      const roomId=env.ROOMS.idFromName(parts[1]);
      return env.ROOMS.get(roomId).fetch(authorizedRequest);
    }catch(e){return respond({error:e.message||'Autenticación no disponible'},e.status||503,origin)}
  }
};
