/* Auditoría aislada de confidencialidad e integridad Firebase sobre salas temporales.
   Crea salas temporales aisladas en códigos deterministas históricos.
   Prueba duelo y partida rápida con dos identidades anónimas y las elimina. */
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const cfg=await readFile('firebase-config.js','utf8');
const readCfg=k=>{
  const m=cfg.match(new RegExp(k+'\\s*:\\s*"([^"]+)"'));
  if(!m)throw Error('Falta configuración '+k);
  return m[1];
};
const apiKey=readCfg('apiKey'),base=readCfg('databaseURL').replace(/\/$/,'');
const sandbox={window:{},TextEncoder,crypto:globalThis.crypto};
vm.runInNewContext(await readFile('nexus-core.js','utf8'),sandbox);
const Core=sandbox.window.NexusCore;
const timestamp={'.sv':'timestamp'},key=n=>Buffer.from(n.normalize('NFKC').toLocaleLowerCase('es')).toString('hex');
const nameA='Nexus Publico A',nameB='Nexus Publico B';
const historic=Date.UTC(2024,5,5,11,30);
let a=null,b=null,c=null;
const created=[];
const securityFailures=[];
async function request(url,opts={}){
  const u=new URL(url);
  if(opts.token)u.searchParams.set('auth',opts.token);
  const headers={};
  if(opts.body!==undefined)headers['Content-Type']='application/json';
  if(opts.etag)headers['X-Firebase-ETag']='true';
  if(opts.match)headers['If-Match']=opts.match;
  const response=await fetch(u,{method:opts.method||'GET',headers,
    body:opts.body===undefined?undefined:JSON.stringify(opts.body),
    signal:AbortSignal.timeout(18000)});
  const raw=await response.text();
  let payload;try{payload=JSON.parse(raw)}catch{payload=raw}
  if(!response.ok)throw Error('HTTP '+response.status+': '+JSON.stringify(payload).slice(0,250));
  return {data:payload,etag:response.headers.get('etag')};
}
const authUrl=method=>'https://identitytoolkit.googleapis.com/v1/accounts:'+method+'?key='+encodeURIComponent(apiKey);
async function auth(){
  const data=(await request(authUrl('signUp'),{method:'POST',body:{returnSecureToken:true}})).data;
  if(!data.idToken||!data.localId)throw Error('No se pudo crear identidad anónima');
  return {token:data.idToken,uid:data.localId};
}
function db(code,path,who,opts={}){
  const url=base+'/salas/'+code+(path?'/'+path:'')+'.json';
  return request(url,{...opts,token:who.token});
}
function assert(ok,msg){if(!ok)throw Error(msg)}
try{
  console.log('1/8 Autenticando dos jugadores independientes');
  a=await auth();b=await auth();c=await auth();assert(new Set([a.uid,b.uid,c.uid]).size===3,'Identidades repetidas');
  const times=[...Core.publicRoomCandidates('duelo',historic)];
  assert(times.includes(Core.publicRoomCode('duelo',historic,0)),'El buscador y el generador no coinciden');
  for(const mode of ['duelo','rapida']){
    const code=Core.publicRoomCode(mode,historic,7);
    console.log('2/8 Creando sala temporal '+mode+' por código público compartido');
    const before=await db(code,'',a,{etag:true});
    assert(before.data===null,'Código público de ensayo ya utilizado; no se tocará');
    const room={
      codigo:code,creadorUid:a.uid,versionCreacion:'prueba-integracion-1.20',
      tipoSala:mode,numeroPartida:1,maxJugadores:mode==='duelo'?2:8,
      puntosObjetivo:5,temporizadorActivo:false,duracionTurnoMs:120000,
      reingresoAbierto:true,estado:'esperando',creadaEn:timestamp,
      asientos:{'1':{uid:a.uid,creadaEn:timestamp}},
      nombresReservados:{[key(nameA)]:{uid:a.uid,creadaEn:timestamp}},
      jugadores:{[a.uid]:{uid:a.uid,nombre:nameA,conectado:true,slot:'1',unidoEn:timestamp}}
    };
    await db(code,'',a,{method:'PUT',body:room,match:before.etag||'null_etag'});
    created.push(code);
    console.log('3/8 Segundo jugador descubre y lee la sala sin índice público');
    const shared=Core.publicRoomCode(mode,historic,7);
    assert(shared===code,'La identidad no calculó el mismo código');
    const available=(await db(shared,'',b)).data;
    assert(available?.tipoSala===mode&&available?.estado==='esperando','El jugador no ve la sala');
    assert(Core.publicCanJoin(available,mode,Date.now()),'La sala no aparece como disponible');
    console.log('4/8 Segundo jugador reserva plaza');
    await db(code,'asientos/2',b,{method:'PUT',body:{uid:b.uid,creadaEn:timestamp}});
    console.log('5/8 Segundo jugador reserva nombre');
    await db(code,'nombresReservados/'+key(nameB),b,{method:'PUT',body:{uid:b.uid,creadaEn:timestamp}});
    console.log('6/8 Segundo jugador se incorpora');
    await db(code,'jugadores/'+b.uid,b,{method:'PUT',
      body:{uid:b.uid,nombre:nameB,conectado:true,slot:'2',unidoEn:timestamp}});
    console.log('7/8 Comprobando los dos jugadores y la modalidad '+mode);
    for(const who of [a,b]){
      const live=(await db(code,'',who)).data;
      assert(Object.keys(live?.jugadores||{}).length===2,'El jugador no ve al rival');
      assert(live.maxJugadores===(mode==='duelo'?2:8),'El aforo de la modalidad es incorrecto');
      if(mode==='duelo')assert(Core.publicShouldStart(live,Date.now()),'El duelo no está preparado para empezar');
      else{
        const deadline=Core.publicMatchDeadline(live);
        assert(Number.isFinite(deadline)&&deadline>Date.now(),'No se ha fijado la espera de un minuto');
        assert(!Core.publicShouldStart(live,deadline-1)&&Core.publicShouldStart(live,deadline),'Cuenta atrás de 60 s errónea');
      }
    }
    console.log('8/8 Iniciando la partida con dos usuarios');
    const beforeStart=await db(code,'',a,{etag:true});
    const live=beforeStart.data;
    const cards=Core.cardsForPlayers(2).map(id=>({id,value:Number(id[0]),name:'Carta de prueba'}));
    const burned=cards.pop(),hands={},scores={};
    for(const id of [a.uid,b.uid]){hands[id]=[cards.pop()];scores[id]=0;}
    const game={
      ronda:1,mazo:cards,manos:hands,puntos:scores,turnoUid:a.uid,
      cartaRobada:false,cartaJugada:false,jugadas:[],historial:[],
      eliminados:{},cartaQuemada:burned,temporizadorActivo:false,
      duracionTurnoMs:120000,tiempoRestanteMs:120000,turnoStartedAt:Date.now(),
      partidaPausada:false,estado:'jugando',version:0
    };
    assert(Core.beginTurn(game),'El primer jugador no recibió la segunda carta');
    live.estado='jugando';live.juego=game;
    await db(code,'',a,{method:'PUT',body:live,match:beforeStart.etag||'null_etag'});
    for(const who of [a,b]){
      const started=(await db(code,'',who)).data;
      assert(started?.estado==='jugando'&&started?.juego?.cartaRobada===true,
        'El participante no pudo acceder a la partida iniciada');
      assert(started.juego.manos[a.uid].length===2,'El primer jugador no tiene dos cartas');
      assert(started.juego.manos[b.uid].length===1,'La mano del invitado es incorrecta');
    }
    if(mode==='duelo'){
      console.log('AUDITORÍA 1: comprobar lectura de la mano del rival');
      try{
        const leaked=(await db(code,'juego/manos/'+a.uid,b)).data;
        console.error('CRÍTICO / CONFIDENCIALIDAD: jugador B puede leer la mano de A');
        if(leaked)securityFailures.push('Las manos secretas son legibles por otros jugadores');
      }catch(e){console.log('PROTEGIDO / CONFIDENCIALIDAD: no se pudo leer carta del rival:',e.message);}
      console.log('AUDITORÍA 2: comprobar escritura fraudulenta de puntuación con sesión B');
      const current=(await db(code,'juego',b)).data;
      const forged={...current,puntos:{...current.puntos,[b.uid]:99},version:current.version+1};
      try{
        await db(code,'juego',b,{method:'PUT',body:forged});
        const readback=(await db(code,'juego',a)).data;
        if(readback?.puntos?.[b.uid]===99){
          console.error('CRÍTICO / INTEGRIDAD: jugador B alteró la puntuación a 99 en Firebase');
          securityFailures.push('Firebase permite modificar puntuaciones sin validar jugadas');
        }else console.log('PROTEGIDO / INTEGRIDAD: cambio fraudulento no persistió');
      }catch(e){console.log('PROTEGIDO / INTEGRIDAD: escritura fraudulenta denegada:',e.message);}
      console.log('AUDITORÍA 3: comprobar acceso de usuario externo a participantes');
      try{
        const players=(await db(code,'jugadores',c)).data;
        if(Object.keys(players||{}).length){
          console.warn('PRIVACIDAD: usuario externo puede leer los nombres de los jugadores');
          securityFailures.push('Un tercero con código de sala lee la lista de participantes');
        }
      }catch(e){console.log('PROTEGIDO / PRIVACIDAD: no se pudieron consultar jugadores:',e.message);}
      console.log('AUDITORÍA 4: comprobar acceso de usuario externo a manos');
      try{
        const outsiderHand=(await db(code,'juego/manos/'+a.uid,c)).data;
        console.error('CRÍTICO: un usuario externo puede leer la mano');
        if(outsiderHand)securityFailures.push('Un tercero ajeno a la partida accede a cartas privadas');
      }catch(e){console.log('PROTEGIDO: usuario externo no puede leer mano:',e.message);}
    }
    console.log('Auditoría completada '+mode);
  }
  if(securityFailures.length){
    console.error('PUBLICACIÓN DEFINITIVA BLOQUEADA: '+securityFailures.length+' fallos de confidencialidad, integridad o privacidad.');
    for(const finding of securityFailures)console.error(' - '+finding);
    process.exitCode=1;
  }else console.log('ÉXITO: los controles de seguridad reales han sido superados.');
  console.log('Las salas temporales se eliminarán; nunca se modifican salas de usuarios reales.');
}catch(error){
  console.error('FALLO DE INTEGRACIÓN:',error.message);
  process.exitCode=1;
}finally{
  for(const code of created){
    try{
      const data=(await db(code,'',a)).data;
      if(data?.creadorUid!==a?.uid||data?.versionCreacion!=='prueba-integracion-1.20')
        throw Error('Sala temporal no identificada');
      data.estado='jugando';
      data.juego={estado:'finalizada',version:0,turnoUid:a.uid,
        puntos:{[a.uid]:0},finalizadaEn:Date.now()-11*60*1000};
      await db(code,'',a,{method:'PUT',body:data});
      await db(code,'',a,{method:'DELETE'});
      console.log('Limpieza: sala de ensayo '+code+' eliminada');
    }catch(error){
      console.error('AVISO: limpieza de sala '+code+' pendiente:',error.message);
      process.exitCode=1;
    }
  }
  for(const who of [c,b,a]){
    if(!who)continue;
    try{await request(authUrl('delete'),{method:'POST',body:{idToken:who.token}})}
    catch(e){console.warn('Usuario temporal pendiente de borrado:',e.message)}
  }
}
