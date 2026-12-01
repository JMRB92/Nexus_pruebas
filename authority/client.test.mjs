import test from 'node:test';
import assert from 'node:assert/strict';
import {NexusAuthorityClient} from './client.mjs';
function adapter(){
 const calls=[];
 const fetcher=async(url,request)=>{
  calls.push({url,...request});
  return {ok:true,status:200,json:async()=>({
    code:'ABC234',status:'playing',game:{hand:['41'],deckCount:5,players:[]}
  })};
 };
 return {client:new NexusAuthorityClient({
  endpoint:'https://staging.nexus.example/',getIdToken:async()=> 'a.b.c',fetcher
 }),calls};
}
test('utiliza HTTPS, Firebase ID token y no envía una puntuación desde el cliente',async()=>{
 const {client,calls}=adapter();
 const result=await client.play('ABC234',1,'41',{});
 assert.deepEqual(result.game.hand,['41']);
 assert.ok(calls[0].url.startsWith('https://staging.nexus.example/rooms/ABC234/play'));
 assert.equal(calls[0].headers.Authorization,'Bearer a.b.c');
 assert.deepEqual(JSON.parse(calls[0].body),{type:'play',expectedVersion:1,cardId:'41'});
});
test('solo permite opciones de jugada autorizadas',async()=>{
 const {client}=adapter();
 assert.throws(()=>client.play('ABC234',0,'41',{puntos:{a:99}}));
 assert.throws(()=>client.play('ABC234',0,'91',{hands:['91']}));
 assert.throws(()=>client.play('ABC234',0,'99'));
 await assert.rejects(client.play('ABC123',0,'41'));

});
test('rechaza HTTP sin cifrar y credenciales embebidas en URL',()=>{
 assert.throws(()=>new NexusAuthorityClient({
  endpoint:'http://localhost:8787',getIdToken:async()=> 'a.b.c',fetcher:()=>{}
 }));
 assert.throws(()=>new NexusAuthorityClient({
  endpoint:'https://user:pass@staging.example',getIdToken:async()=> 'a.b.c',fetcher:()=>{}
 }));
});
test('los modos privados y públicos conservan parámetros y validación de nombres',async()=>{
 const {client,calls}=adapter();
 await client.create('ABC234','duelo','Jugador',{targetPoints:5,turnMs:60000});
 assert.deepEqual(JSON.parse(calls[0].body),{
  mode:'duelo',name:'Jugador',targetPoints:5,turnMs:60000
 });
 await client.join('ABC234','Rival');
 assert.deepEqual(JSON.parse(calls[1].body),{name:'Rival'});
 assert.throws(()=>client.create('ABC234','arcade','Jugador'));
 assert.throws(()=>client.join('ABC234','<script>'));
});
test('no incorpora datos de terceros en respuestas fallidas',async()=>{
 const client=new NexusAuthorityClient({
  endpoint:'https://staging.example',getIdToken:async()=> 'a.b.c',
  fetcher:async()=>({ok:false,status:403,json:async()=>({error:'No perteneces a esta partida'})})
 });
 await assert.rejects(client.state('ABC234'),/No perteneces a esta partida/);
});
