/* Transporte para NEXUS con autoridad remota.
 * No usa RTDB como autoridad y NO ofrece una vía alternativa insegura.
 * Integración en interfaz pendiente de desplegar el Worker de pruebas. */
const codePattern=/^[A-HJ-NP-Z2-9]{6}$/;
const acceptedModes=new Set(['privada','rapida','duelo']);
function assert(condition,message){if(!condition)throw new Error(message)}
function validateName(name){
 const value=String(name||'').trim();
 assert(value.length>0&&value.length<=20&&!/[<>]/.test(value),'El nombre debe contener entre 1 y 20 caracteres válidos');
 return value;
}
export class NexusAuthorityClient {
  constructor({endpoint,getIdToken,fetcher=fetch}){
    assert(typeof getIdToken==='function','Se requiere autenticación Firebase');
    assert(typeof fetcher==='function','No existe un transporte seguro');
    const base=new URL(String(endpoint||''));
    assert(base.protocol==='https:','El servidor de juego debe utilizar HTTPS');
    assert(base.username===''&&base.password===''&&base.search===''&&base.hash==='',
      'La dirección del servidor no debe incluir credenciales');
    this.endpoint=base.href.replace(/\/$/,'');
    this.getIdToken=getIdToken;
    this.fetcher=fetcher;
  }
  async request(code,method,action='',body){
    assert(codePattern.test(code),'Código de sala no válido');
    assert(['GET','POST'].includes(method),'Método de juego no permitido');
    assert(!action||/^(create|join|start|play|leave|heartbeat)$/.test(action),'Acción no permitida');
    const jwt=await this.getIdToken();
    assert(typeof jwt==='string'&&jwt.split('.').length===3,'Sesión de usuario no válida');
    const url=this.endpoint+'/rooms/'+code+(action?'/'+action:'');
    const response=await this.fetcher(url,{
      method,headers:{Authorization:'Bearer '+jwt,'Content-Type':'application/json'},
      ...(body===undefined?{}:{body:JSON.stringify(body)})
    });
    let payload;
    try{payload=await response.json()}catch{throw new Error('El servidor no ha devuelto una respuesta válida')}
    if(!response.ok){
      const error=new Error(typeof payload?.error==='string'
        ?payload.error:'No se pudo completar la acción de la partida');
      error.status=response.status;throw error;
    }
    assert(payload&&typeof payload==='object'&&!Array.isArray(payload),'Estado de partida inválido');
    return payload;
  }
  create(code,mode,name,options={}){
    assert(acceptedModes.has(mode),'Tipo de partida desconocido');
    const targetPoints=Number(options.targetPoints??5);
    const turnMs=Number(options.turnMs??0);
    assert(Number.isInteger(targetPoints)&&targetPoints>=1&&targetPoints<=20,'Objetivo no válido');
    assert([0,60000,120000].includes(turnMs),'Temporizador no válido');
    return this.request(code,'POST','create',{
      mode,name:validateName(name),targetPoints,turnMs
    });
  }
  join(code,name){return this.request(code,'POST','join',{name:validateName(name)})}
  state(code){return this.request(code,'GET')}
  start(code){return this.request(code,'POST','start',{})}
  heartbeat(code){return this.request(code,'POST','heartbeat',{})}
  leave(code){return this.request(code,'POST','leave',{})}
  play(code,expectedVersion,cardId,choices={}){
    assert(Number.isInteger(expectedVersion)&&expectedVersion>=0,'Versión no válida');
    assert(/^(?:0[12]|1[1-8]|2[1-3]|3[1-3]|4[1-3]|5[12]|6[12]|7[12]|81|91)$/.test(cardId),
      'La carta no existe');
    const fields=['targetUid','secondTargetUid','guess','rule'];
    assert(Object.keys(choices).every(key=>fields.includes(key)),
      'La jugada contiene información no permitida');
    return this.request(code,'POST','play',{
      type:'play',expectedVersion,cardId,...choices
    });
  }
  redirect(code,expectedVersion,targetUid){
    assert(Number.isInteger(expectedVersion)&&expectedVersion>=0,'Versión no válida');
    return this.request(code,'POST','play',{type:'redirect',expectedVersion,targetUid});
  }
}
