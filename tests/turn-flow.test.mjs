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

test('sala sin aforo elegido: iniciar con 2 conectados y permitir hasta 8',()=>{
  const roster=count=>Object.fromEntries(Array.from({length:count},(_,i)=>['u'+i,{conectado:true}]));
  assert.equal(Core.MAX_PLAYERS,8);
  assert.equal(Core.canStartWithPlayers(roster(1)),false);
  assert.equal(Core.canStartWithPlayers(roster(2)),true);
  assert.equal(Core.canStartWithPlayers(roster(4)),true);
  assert.equal(Core.canStartWithPlayers(roster(8)),true);
  assert.equal(Core.canStartWithPlayers(roster(9)),false);
  const offline=roster(3);offline.u1.conectado=false;
  assert.equal(Core.canStartWithPlayers(offline),false);
});
test('mazo especial de dos, mazo completo desde tres jugadores',()=>{
  assert.equal(Core.cardsForPlayers(2).length,16);
  assert.equal(Core.cardsForPlayers(3).length,27);
  assert.equal(Core.cardsForPlayers(8).length,27);
});
test('temporizadores de 1 y 2 minutos y compatibilidad antigua',()=>{
  assert.equal(Core.turnDurationMs(60000),60000);
  assert.equal(Core.turnDurationMs(120000),120000);
  assert.equal(Core.turnDurationMs(undefined),120000);
  assert.equal(Core.turnDurationMs(45000),120000);
  const app=readFileSync('app.js','utf8');
  const html=readFileSync('index.html','utf8');
  assert.equal(html.includes('id="numero-jugadores"'),false);
  assert.ok(html.includes('value="60"')&&html.includes('value="120"'));
  assert.ok(app.includes('maxJugadores:Core.MAX_PLAYERS'));
  assert.ok(app.includes('Core.canStartWithPlayers(data.jugadores)'));
  assert.ok(app.includes('Core.turnDurationMs(g.duracionTurnoMs)'));
  assert.equal(app.includes('g.tiempoRestanteMs=120000'),false);
});

test('inicio sin botón de efectos y sala con un único botón Invitar jugadores',()=>{
  const html=readFileSync('index.html','utf8');
  const app=readFileSync('app.js','utf8');
  const css=readFileSync('styles.css','utf8');
  assert.equal(html.includes('id="btn-animaciones-inicio"'),false);
  assert.ok(html.includes('id="btn-animaciones-juego"'));
  assert.ok(html.includes('id="btn-invitar-jugadores"'));
  assert.ok(!html.includes('id="btn-copiar-codigo"'));
  assert.ok(!html.includes('id="btn-copiar-enlace"'));
  assert.ok(html.includes('id="aviso-invitacion"'));
  assert.ok(app.includes("url.searchParams.set('sala',code)"));
  assert.ok(app.includes("navigator.clipboard.writeText(url)"));
  assert.ok(app.includes("addEventListener('click',invitePlayers)"));
  assert.ok(css.includes('#btn-invitar-jugadores.invite-button'));
});
