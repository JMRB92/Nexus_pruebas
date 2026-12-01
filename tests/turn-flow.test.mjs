import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const source=readFileSync('nexus-core.js','utf8');
const sandbox={window:{},TextEncoder,crypto:globalThis.crypto};
vm.runInNewContext(source,sandbox);
const Core=sandbox.window.NexusCore;
const make=(cards=['A','B'])=>({estado:'jugando',turnoUid:'u1',
 cartaRobada:false,cartaJugada:false,manos:{u1:['HELD'],u2:['OTHER']},mazo:[...cards]});
test('primer turno recibe una segunda carta automáticamente y solo una vez',()=>{
 const g=make();
 assert.equal(Core.beginTurn(g),true);
 assert.equal(g.manos.u1.length,2);
 assert.equal(g.manos.u1[1],'B');
 assert.equal(g.mazo.length,1);
 assert.equal(g.cartaRobada,true);
 assert.equal(Core.beginTurn(g),false);
 assert.equal(g.mazo.length,1);
});
test('turno siguiente roba una carta sin alterar al anterior',()=>{
 const g=make(['A','B','C']);
 assert.equal(Core.beginTurn(g),true);
 g.manos.u1=['HELD'];g.turnoUid='u2';g.cartaRobada=false;g.cartaJugada=false;
 assert.equal(Core.beginTurn(g),true);
 assert.equal(g.manos.u1.length,1);
 assert.equal(g.manos.u2.length,2);
 assert.equal(g.mazo.length,1);
});
test('no roba si la partida terminó, ya se jugó, la mano es inválida o no hay mazo',()=>{
 const ended=make();ended.estado='finalizada';assert.equal(Core.beginTurn(ended),false);
 const used=make();used.cartaJugada=true;assert.equal(Core.beginTurn(used),false);
 const bad=make();bad.manos.u1=[];assert.equal(Core.beginTurn(bad),false);
 const empty=make([]);assert.equal(Core.beginTurn(empty),false);
 assert.equal(empty.cartaRobada,false);
});
test('última carta disponible se roba una sola vez',()=>{
 const g=make(['FINAL']);
 assert.equal(Core.beginTurn(g),true);
 assert.equal(g.mazo.length,0);
 assert.equal(Core.beginTurn(g),false);
 assert.equal(g.manos.u1[1],'FINAL');
});
test('interfaz: sin botones manuales y con aviso integrado y color propio',()=>{
 const html=readFileSync('index.html','utf8');
 const app=readFileSync('app.js','utf8');
 const css=readFileSync('styles.css','utf8');
 assert.equal(/id=["']btn-(?:robar|pasar)["']/.test(html),false);
 assert.equal(/id=["']barra-acciones["']/.test(html),false);
 assert.ok(html.includes('id="panel-mi-mano"'));
 assert.ok(html.includes('id="panel-reaccion-zevran"'));
 assert.ok(html.includes('id="estado-barra"'));
 assert.ok(app.includes('Core.beginTurn(g)'));
 assert.ok((app.match(/Core\.beginTurn\(game\)/g)||[]).length>=2);
 assert.ok(css.includes('hand-panel.is-my-turn'));
 assert.ok(css.includes('nexus-your-turn'));
 assert.ok(app.includes('recoverCompletedTurn'));
});
