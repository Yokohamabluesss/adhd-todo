import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import initSqlJs from 'sql.js';
import * as g from '../src/rules.ts';
import { encode, decode, readSave } from '../src/archive.ts';

const makeTask = (title = 'Lesson', priority = 'Standard', library = 'daily') => ({
  source: crypto.randomUUID(), title, priority, library, minutes: 0, due: '', category: ''
});
function withTasks(indices, size = 3) {
  const b = g.createBoard('Study');
  g.resizeBoard(b, size);
  for (const i of indices) b.cells[i] = makeTask('Task ' + i);
  g.start(b, new Date(2026,10,18,20));
  return b;
}
test('copy starts a new task identity and conversion preserves it without affecting an open round', () => {
  const b = withTasks([0]);
  const original = b.cells[0];
  original.placement = 'on-board';
  original.note = {text:'https://example.org'};
  original.steps = {size:2,slots:[{title:'Read page 1',done:true},null,null,null]};
  g.copyTask(b,'board',0);
  const copy = b.daily.slots[0];
  assert.notEqual(copy.source,original.source);
  assert.equal(copy.placement,undefined);
  assert.deepEqual(copy.steps,original.steps);
  copy.steps.slots[0].title = 'Read page 2';
  copy.note.text = 'Second note';
  assert.equal(original.steps.slots[0].title,'Read page 1');
  assert.equal(original.note.text,'https://example.org');
  g.moveBetweenLibraries(b,'daily',0,5);
  assert.equal(b.daily.slots[0],null);
  assert.deepEqual(b.temporary.slots[5],{...copy,library:'temporary'});
  g.moveBetweenLibraries(b,'temporary',5);
  assert.deepEqual(b.daily.slots[0],copy);
  assert.equal(b.temporary.slots[5],null);
  assert.deepEqual(b.events.map(e=>e.kind),['created']);
  assert.equal(b.balance,0);
  assert.equal(b.history.length,0);
  assert.equal(b.cells[0],original);
});
test('undo targets the clicked mark, reverses points and stats, and preserves a different Bingo', async () => {
  const sql = await initSqlJs();
  const b = withTasks([0,1,2,3,4,5,6]);
  b.cells[1].minutes = 90;
  b.cells[1].note = {text:'Read this'};
  b.cells[1].drawPeriods = ['morning'];
  b.cells[1].steps = {size:2,slots:[{title:'Start',done:true},null,null,null]};
  for (const i of [0,1,2,3,4,5]) g.complete(b,i);
  assert.equal(g.lines(b).length,2);
  const restored = decode(sql,encode(sql,g.workspace(b))).boards[0];
  const id = restored.history[1].placement;
  g.undoCompletion(restored,1);
  assert.equal(restored.balance,5);
  assert.equal(restored.cells[1].note.text,'Read this');
  assert.equal(restored.cells[1].steps.slots[0].done,true);
  assert.deepEqual(restored.cells[1].drawPeriods,['morning']);
  assert.equal(restored.cells[1].placement,id);
  assert.equal(restored.history.length,5);
  assert.equal(restored.events.some(e=>e.data.placement===id),false);
  assert.equal(g.active(restored).success,true);
  assert.deepEqual(g.lines(restored),[[3,4,5]]);
  assert.equal(restored.events.at(-1).data.lines,'3,4,5');
  assert.throws(()=>g.undoCompletion(restored,1));
  g.undoCompletion(restored,4);
  assert.equal(restored.cells[4].title,'Task 4');
  assert.equal(g.active(restored).success,false);
  g.complete(restored,1);
  assert.equal(restored.history.filter(e=>e.placement===id).length,1);
  assert.equal(g.active(restored).success,true);
  g.finish(restored);
  assert.throws(()=>g.undoCompletion(restored,1));
});
test('undo follows shuffled marks, reopens Must-do and refunds only the affected shuffle cost', () => {
  const b = withTasks([0,1,2,3]);
  b.cells[3].priority = 'X';
  g.setLocked(b,3,true);
  for (const i of [0,1,2,3]) g.complete(b,i);
  g.shuffle(b,()=>0);
  assert.equal(b.balance,0);
  g.undoCompletion(b,2);
  assert.equal(b.cells[2].locked,true);
  assert.equal(b.cells[2].priority,'X');
  assert.equal(b.balance,0);
  assert.equal(g.active(b).success,false);
  assert.equal(b.shuffleSpending[g.active(b).day],3);
  assert.equal(b.events.at(-1).data.completed,3);
  assert.equal(b.events.at(-1).data.lines,'');
  assert.deepEqual(g.candidates(b),[2]);
  g.undoCompletion(b,8);
  assert.equal(b.cells[8].title,'Task 0');
  g.resetBoard(b,'all');
  assert.deepEqual(b.cells.filter(Boolean).map(t=>t.title),['Task 1','Task 2','Task 3','Task 0']);
});
test('locked completions survive SQLite, score once, and return as new placements after shuffling', async () => {
  const sql = await initSqlJs();
  const b = g.createBoard('Repeat');
  const template = b.daily.slots[0] = makeTask();
  template.steps = {size:2,slots:[{title:'Read',done:false},null,null,null]};
  for (const i of [0,1,2]) g.place(b,'daily',0,i);
  g.setLocked(b,0,true);
  g.copyTask(b,'board',0);
  assert.equal(b.daily.slots[1].locked,undefined);
  b.cells[0].steps.slots[0].done = true;
  const original = b.cells[0].placement;
  g.start(b);
  for (const i of [0,1,2]) g.complete(b,i);
  assert.equal(g.lines(b).length,1);
  assert.equal(b.balance,3);
  assert.deepEqual(g.candidates(b),[]);
  assert.throws(()=>g.complete(b,0));
  const before = {...template};
  template.title = 'Revised';
  g.syncEverydayEdits(b,before,template);
  const saved = decode(sql,encode(sql,g.workspace(b))).boards[0];
  g.shuffle(saved,()=>0);
  const index = saved.cells.findIndex(c=>c?.repeat);
  assert.notEqual(index,0);
  g.finish(saved);
  const next = saved.cells[index];
  assert.equal(saved.cells.filter(Boolean).length,1);
  assert.equal(next.locked,true);
  assert.equal(next.title,'Revised');
  assert.equal(next.steps.slots[0].done,false);
  assert.equal(saved.history[0].title,'Lesson');
  assert.equal(saved.history[0].steps.slots[0].done,true);
  assert.notEqual(next.placement,original);
  assert.equal(saved.events.at(-1).data.placement,next.placement);
  g.setLocked(saved,index,false);
  g.start(saved); g.complete(saved,index); g.finish(saved);
  assert.equal(saved.cells[index],null);
  assert.equal(saved.balance,1);
});
test('locked one-offs can be reset, cleared or returned to the library without a lock', () => {
  const b = g.createBoard('Repeat');
  b.temporary.slots[0] = makeTask('Walk','Low','temporary');
  g.place(b,'temporary',0,0); g.setLocked(b,0,true);
  g.start(b); g.complete(b,0); g.resetBoard(b,'all');
  assert.equal(b.cells[0].locked,true);
  g.removeFromBoard(b,0);
  assert.equal(b.temporary.slots[0].locked,undefined);
  g.place(b,'temporary',0,0); g.setLocked(b,0,true);
  g.start(b); g.complete(b,0); g.resetBoard(b,'grid');
  assert.ok(b.cells.every(c=>c===null));
  // Resetting all progress wiped the first placement. Clearing must not place it again.
  assert.equal(b.events.filter(e=>e.kind==='placed').length,1);
});
test('random fill respects separate quotas, protects occupied squares, and records ordinary placements', () => {
  const b = g.createBoard('Fill');
  b.daily.slots[0] = makeTask('Daily must','X');
  b.daily.slots[1] = makeTask('Daily low','Low');
  b.temporary.slots = Array.from({length:9},(_,i)=>makeTask('One-off '+i,i<5?'X':'Standard','temporary'));
  b.cells[0] = makeTask('Already placed');
  g.start(b);
  g.complete(b,0);
  b.cells[4] = makeTask('Keep me');
  const marks = [b.cells[0],b.cells[4]];
  g.randomFill(b,4,()=>0.4);
  assert.deepEqual([b.cells[0],b.cells[4]],marks);
  assert.equal(b.cells.filter(c=>c===null).length,2); // daily has two tasks for four spaces
  const placed = b.cells.filter(c=>g.isTask(c) && c.title!=='Keep me');
  assert.equal(placed.length,5);
  assert.equal(placed.filter(t=>t.library==='temporary' && t.priority==='X').length,3);
  assert.equal(new Set(placed.map(t=>t.placement)).size,5);
  assert.equal(new Set(placed.map(t=>t.source)).size,5);
  assert.equal(b.daily.slots.filter(Boolean).length,2);
  assert.equal(b.temporary.slots.filter(Boolean).length,6);
  assert.equal(b.events.filter(e=>e.kind==='placed').length,5);
  assert.ok(g.active(b));
  assert.throws(()=>g.randomFill(b,3),/empty squares/);
});
test('fill randomly selects excess Must-dos and gives Low the same chance as Standard', () => {
  const selected = (priorities,random) => {
    const b = g.createBoard('Odds');
    b.weights = {Standard:100,Low:1};
    priorities.forEach((p,i)=>b.daily.slots[i]=makeTask(String(i),p));
    g.randomFill(b,1,()=>random);
    return b.cells.find(g.isTask).title;
  };
  for (const random of [0,.99]) {
    assert.equal(selected(['Low','Standard'],random),selected(['Standard','Low'],random));
    assert.equal(selected(['Standard','X','Low'],random),'1');
  }
  assert.notEqual(selected(['X','X'],0),selected(['X','X'],.99));
});
test('deleting the default board preserves another board with the same name and its open round', async () => {
  const remaining = withTasks([0,1]), removed = g.createBoard(remaining.name);
  const state = {boards:[removed,remaining], defaultId:removed.id};
  g.complete(remaining,0);
  g.deleteBoard(state,removed.id);
  const sql = await initSqlJs();
  assert.deepEqual(decode(sql,encode(sql,state)),{boards:[remaining],defaultId:remaining.id});
});
test('two tasks clear a sparse board, never an empty square Bingo', () => {
  const b = withTasks([0, 1]);
  g.complete(b,0);
  assert.equal(g.active(b).success,false);
  g.complete(b,1);
  assert.deepEqual(g.lines(b),[]);
  assert.equal(g.active(b).success,true);
  assert.throws(() => g.complete(b,1));
  assert.equal(b.balance,2);
});
test('single-board transfers preserve rounds, history and events across repeated imports', async () => {
  const sql = await initSqlJs();
  const b = withTasks([0,1]);
  g.complete(b,0);
  const state = g.workspace(b);
  assert.equal(readSave(sql,encode(sql,state)).singleBoard,false);
  const transfer = readSave(sql,encode(sql,state,'board'));
  assert.ok(transfer.singleBoard);
  const incoming = transfer.state.boards[0];
  g.addImportedBoard(state,incoming);
  g.addImportedBoard(state,incoming);
  const restored = decode(sql,encode(sql,state));
  const invalidTransfer = new sql.Database(encode(sql,state));
  try {
    invalidTransfer.run('PRAGMA user_version=4');
    assert.throws(() => readSave(sql,invalidTransfer.export()),/Invalid single-board save/);
  } finally { invalidTransfer.close(); }
  assert.equal(restored.defaultId,b.id);
  assert.deepEqual(restored.boards.map(b => b.name),['Study','Study (2)','Study (3)']);
  assert.equal(new Set(restored.boards.map(b => b.id)).size,3);
  assert.equal(new Set(restored.boards.map(b => g.active(b).id)).size,3);
  for (const copy of restored.boards) {
    assert.equal(copy.history[0].round,g.active(copy).id);
    assert.equal(copy.events.find(e => e.kind==='completed').round,g.active(copy).id);
  }
  g.complete(restored.boards[1],1);
  assert.ok(g.isTask(restored.boards[0].cells[1]));
});
test('discarding placed tasks keeps both shelves, other copies and completion records intact', () => {
  const b = g.createBoard('Discard');
  b.daily.slots[0] = makeTask();
  b.temporary.slots[0] = makeTask('One-off','X','temporary');
  g.place(b,'daily',0,0); g.place(b,'daily',0,1); g.place(b,'temporary',0,2);
  g.start(b);
  b.temporary.slots.fill(makeTask('Other','Standard','temporary'));
  const shelves = structuredClone([b.daily,b.temporary]);
  for (const i of [0,2]) g.deletePlacedTask(b,i);
  assert.deepEqual([b.daily,b.temporary],shelves);
  assert.ok(g.isTask(b.cells[1]));
  assert.deepEqual([b.cells[0],b.cells[2],b.history.length,b.balance,g.lines(b)], [null,null,0,0,[]]);
  assert.equal(b.events.filter(e=>e.kind==='removed').length,2);
  g.deletePlacedTask(b,1);
  assert.equal(g.active(b).success,false);
  assert.throws(()=>g.deletePlacedTask(b,1));
});
test('row, column and both main diagonals qualify; any remaining X gates success', () => {
  for (const line of [[0,1,2],[0,3,6],[0,4,8],[2,4,6]]) {
    const b = withTasks([...line,7]);
    b.cells[7].priority = 'X';
    for (const i of line) g.complete(b,i);
    assert.deepEqual(g.lines(b),[line]);
    assert.equal(g.active(b).success,false);
    assert.deepEqual(g.candidates(b),[7]);
    g.complete(b,7);
    assert.ok(g.active(b).success);
  }
});
test('a broken line before the final X does not unlock success', () => {
  const b = withTasks([0,1,2,4,8]);
  b.cells[8].priority = 'X';
  for (const i of [0,1,2]) g.complete(b,i);
  g.shuffle(b,() => 0.25);
  assert.equal(g.lines(b).length,0);
  g.complete(b,b.cells.findIndex(c => g.isTask(c) && c.priority === 'X'));
  assert.equal(g.active(b).success, g.lines(b).length > 0);
});
test('shuffle moves marks, charges once, retains success and unfinished tasks', () => {
  const b = withTasks([0,1,2,8]);
  b.cells[0].minutes = 60;
  for (const i of [0,1,2]) g.complete(b,i);
  assert.equal(b.balance,4);
  g.shuffle(b,() => .25);
  assert.equal(b.balance,1);
  assert.ok(g.active(b).success);
  assert.throws(() => g.shuffle(b));
  const pos = b.cells.findIndex(g.isTask);
  g.finish(b);
  assert.equal(g.active(b),undefined);
  assert.equal(b.cells[pos].title,'Task 8');
  assert.equal(g.shuffleCost(b),0);
  g.start(b);
  assert.equal(b.balance,1);
});
test('grouped shuffle stays inside each row and an identical board costs nothing', () => {
  const b = withTasks([0,3,6]);
  b.grouped = true;
  g.complete(b,0);
  g.shuffle(b,() => 0);
  for (let row = 0; row < 3; row++) {
    const entries = b.cells.slice(row*3,row*3+3).filter(Boolean);
    assert.equal(entries.length,1);
    if (row) assert.equal(entries[0].title,'Task '+row*3);
    else assert.ok(g.isDone(entries[0]));
  }
  const full = withTasks([0,1,2,3],2);
  for (const i of [0,1,2,3]) g.complete(full,i);
  assert.throws(() => g.shuffle(full));
  assert.equal(full.balance,4);
});
test('draw periods use local minutes, wrap overnight and filter before Must-do and weights', () => {
  const b = withTasks([0,1,2]);
  const at = (h,m=0) => +new Date(2026,10,19,h,m);
  b.cells[0].priority = 'X';
  b.cells[0].drawPeriods = ['morning','evening'];
  b.cells[2].priority = 'Low';
  b.dayStart = '14:30';
  g.setPeriods(b,g.defaultPeriods.map(p=>p.id==='evening' ? {...p,start:'19:15'} : p));
  for (const time of [at(0),at(5,59),at(6),at(11,59),at(19,15),at(23,59)]) {
    assert.deepEqual(g.candidates(b,time),[0]);
  }
  for (const time of [at(12),at(14,30),at(19,14)]) {
    assert.deepEqual(g.candidates(b,time),[1,2]);
    assert.deepEqual([.65,.67].map(n=>g.draw(b,()=>n,time)),[1,2]);
  }
  assert.throws(()=>g.recordDraw(b,0,at(15)),/draw changed/);
  g.recordDraw(b,2,at(15));
  assert.equal(b.events.at(-1).data.eligible,2);
  assert.equal(b.events.at(-1).data.mustDo,0);
  g.complete(b,1,at(15)); g.complete(b,2,at(15));
  assert.throws(()=>g.draw(b,Math.random,at(15)),/No tasks match/);
  g.complete(b,0,at(15));
  assert.equal(g.active(b).success,true);
});
test('period choices follow IDs across edits, removal, locked rounds and SQLite saves', async () => {
  const sql = await initSqlJs();
  const b = g.createBoard('Time');
  b.daily.slots[0] = makeTask();
  g.place(b,'daily',0,0); g.place(b,'daily',0,1);
  const before = {...b.cells[0]};
  b.cells[0].drawPeriods = ['evening','morning'];
  g.syncEverydayEdits(b,before,b.cells[0]);
  assert.deepEqual(b.daily.slots[0].drawPeriods,['evening','morning']);
  g.setLocked(b,0,true); g.start(b); g.complete(b,0);
  const periods = [{id:'evening',name:'Later',start:'20:00'},{id:'work',name:'Work',start:'07:15'}];
  assert.throws(()=>g.setPeriods(b,[...periods,{id:'new',name:'New',start:'07:15'}]));
  g.setPeriods(b,periods);
  const saved = decode(sql,encode(sql,g.workspace(b))).boards[0];
  assert.equal(saved.periods[0].id,'work');
  assert.deepEqual(saved.cells[0].repeat.drawPeriods,['evening']);
  assert.deepEqual(saved.history[0].drawPeriods,['evening','morning']);
  g.finish(saved);
  assert.deepEqual(g.candidates(saved,+new Date(2026,10,18,16)),[]);
  assert.deepEqual(g.candidates(saved,+new Date(2026,10,18,20)),[0,1]);
  g.setPeriods(saved,[periods[1]]);
  assert.equal(saved.cells[0].drawPeriods,undefined);
  assert.equal(saved.daily.slots[0].drawPeriods,undefined);
});
test('weighted draw gives Standard two tickets and X exclusive access', () => {
  const b = withTasks([3,7]); b.cells[7].priority = 'Low';
  assert.deepEqual([0,.34,.67].map(value => g.draw(b,() => value)),[3,3,7]);
  b.cells[7].priority = 'X';
  assert.equal(g.draw(b,() => 0),7);
});
test('custom odds apply per square, survive a save, and give way to Must-do', async () => {
  const b = withTasks([0,1,2]);
  b.cells[1].priority = b.cells[2].priority = 'Low';
  b.weights = { Standard: 1, Low: 3 };
  const outcomes = Array.from({length:7},(_,i) => g.draw(b,() => (i+.5)/7));
  assert.deepEqual(outcomes,[0,1,1,1,2,2,2]);
  const sql = await initSqlJs();
  const data = {boards:[b],defaultId:b.id};
  assert.deepEqual(decode(sql,encode(sql,data)).boards[0].weights,b.weights);
  b.cells[0].priority = b.cells[2].priority = 'X';
  assert.deepEqual([.2,.8].map(p => g.draw(b,() => p)),[0,2]);
  for (const invalid of [0,-2,1.5,101]) assert.equal(g.validWeights({Standard:invalid,Low:1}),false);
});
test('everyday edits link by source in both directions while priorities, progress and history stay local', () => {
  const b = g.createBoard('Reading');
  const template = b.daily.slots[0] = makeTask();
  template.steps = {size:2,slots:[null,null,{title:'Review',done:false},null]};
  for (const i of [0,1,2]) g.place(b,'daily',0,i);
  g.copyTask(b,'daily',0);
  const oneOff = b.temporary.slots[0] = {...template,library:'temporary'};
  g.start(b); g.complete(b,0);
  const first = b.cells[1], second = b.cells[2];
  first.steps.slots[2].done = true;
  first.steps.slots[2].doneDay = '2026-12-02';
  const before = structuredClone(template);
  Object.assign(template,{title:'New title',category:'Work',minutes:60,due:'2026-12-05',note:{text:'Page 3'},priority:'Low'});
  template.steps = {size:3,slots:[null,null,null,{title:'Review draft',done:false},null,null,null,null,null]};
  g.syncEverydayEdits(b,before,template);
  for (const peer of [first,second]) {
    for (const k of ['title','category','minutes','due','note']) assert.deepEqual(peer[k],template[k]);
    assert.equal(peer.priority,'Standard');
    assert.equal(peer.steps.slots[3].title,'Review draft');
  }
  assert.equal(first.steps.slots[3].doneDay,'2026-12-02');
  assert.equal(second.steps.slots[3].done,false);
  const previous = structuredClone(first);
  first.title = 'Updated on board'; first.priority = 'X'; delete first.note;
  g.syncEverydayEdits(b,previous,first);
  for (const peer of [template,second]) {
    assert.equal(peer.title,'Updated on board'); assert.equal(peer.note,undefined);
  }
  assert.equal(template.priority,'Low'); assert.equal(second.priority,'Standard');
  assert.equal(b.daily.slots[1].title,'Lesson'); assert.equal(oneOff.title,'Lesson');
  const oldOneOff = {...oneOff}; oneOff.title = 'One-off edit'; g.syncEverydayEdits(b,oldOneOff,oneOff);
  assert.equal(template.title,'Updated on board');
  assert.equal(b.history[0].title,'Lesson');
  assert.equal(b.history[0].points,1);
  assert.equal(b.history[0].steps.size,2);
  assert.notEqual(first.placement,second.placement);
  assert.throws(() => g.place(b,'daily',0,0));
});

test('custom start time applies at the minute and keeps open and past rounds on their original day', async () => {
  const b = g.createBoard('Late mornings');
  const at = (h,m) => new Date(2026,0,1,h,m);
  for (const t of ['00:00','06:30','23:59']) assert.ok(g.validDayStart(t));
  for (const t of ['24:00','5:00','05:60','',null]) assert.equal(g.validDayStart(t),false);
  assert.equal(g.roundDay(at(0,0),'00:00'),'2026-01-01');
  assert.equal(g.roundDay(at(23,58),'23:59'),'2025-12-31');
  assert.equal(g.roundDay(at(23,59),'23:59'),'2026-01-01');
  b.cells[0]=makeTask('First'); b.cells[1]=makeTask('Second');
  g.start(b,at(5,0)); g.complete(b,0,+at(5,5));
  b.dayStart='06:30';
  g.resetBoard(b,'today',at(6,29));
  assert.equal(g.active(b).day,'2026-01-01');
  g.finish(b,+at(6,29));
  g.start(b,at(6,29)); assert.equal(g.active(b).day,'2025-12-31');
  g.resetBoard(b,'today',at(6,29)); assert.equal(b.rounds.length,1);
  g.start(b,at(6,30)); assert.equal(g.active(b).day,'2026-01-01');
  const sql=await initSqlJs(), other=g.createBoard('Other');
  const saved=decode(sql,encode(sql,{boards:[b,other],defaultId:b.id}));
  assert.deepEqual(saved.boards.map(board=>board.dayStart),['06:30','04:00']);
  assert.equal(saved.boards[0].history.length,1);
});
test('one-off return preserves the task; withdrawal alone cannot clear the round', () => {
  const b = g.createBoard('One-offs');
  b.temporary.slots[0] = makeTask('Pay bill','X','temporary');
  g.place(b,'temporary',0,2);
  assert.equal(b.temporary.slots[0],null);
  g.start(b);
  g.removeFromBoard(b,2);
  assert.equal(b.temporary.slots[0].title,'Pay bill');
  assert.equal(g.active(b).success,false);
});
test('returning everyday copies preserves their template and can restore a deleted original', () => {
  const b = g.createBoard('Everyday returns');
  const original = makeTask();
  b.daily.slots[0] = original;
  g.place(b,'daily',0,0);
  g.place(b,'daily',0,1);
  b.cells[0].title = 'Only on this square';
  g.removeFromBoard(b,0,{library:'daily',slot:2});
  assert.equal(b.cells[0],null);
  assert.deepEqual(b.daily.slots.filter(Boolean),[original]);
  b.daily.slots[0] = null;
  b.cells[1].note = {text:'Keep this reminder'};
  g.removeFromBoard(b,1,{library:'daily',slot:2});
  assert.deepEqual(b.daily.slots[2],{...original,note:{text:'Keep this reminder'}});
});
test('one-off drops reject wrong or full destinations before moving the task and recording its removal', () => {
  const b = g.createBoard('Return destinations');
  const task = makeTask('Deliver outline','X','temporary');
  b.temporary.slots[0] = task;
  g.place(b,'temporary',0,1);
  g.start(b);
  b.temporary.slots.fill(makeTask('Occupied','Low','temporary'));
  const before = structuredClone(b);
  for (const destination of [{library:'daily'},{library:'temporary',slot:3},{library:'temporary'}]) {
    assert.throws(()=>g.removeFromBoard(b,1,destination));
    assert.deepEqual(b,before);
  }
  b.temporary.slots[5] = null;
  g.removeFromBoard(b,1,{library:'temporary'});
  assert.deepEqual(b.temporary.slots[5],task);
  assert.equal(b.cells[1],null);
  assert.equal(b.events.at(-1).kind,'removed');
  assert.equal(b.balance,0);
  assert.equal(b.history.length,0);
});
test('active board size/positions are locked, shrinking preserves occupied coordinates', () => {
  const b = withTasks([8]);
  assert.throws(() => g.move(b,8,0));
  assert.throws(() => g.resizeBoard(b,2));
  g.finish(b);
  assert.throws(() => g.resizeBoard(b,2));
  g.move(b,8,0);
  g.resizeBoard(b,2);
  assert.equal(b.cells[0].title,'Task 8');
  assert.equal(b.cells.length,4);
});
test('days use local 04:00 and start date, including month boundaries', () => {
  assert.equal(g.roundDay(new Date(2026,0,1,3,59)), '2025-12-31');
  assert.equal(g.roundDay(new Date(2026,0,1,4,0)), '2026-01-01');
  const b = g.createBoard('Home'); b.cells[0] = makeTask();
  g.start(b,new Date(2026,10,19,3,59));
  g.finish(b,+new Date(2026,10,19,4,10));
  assert.deepEqual([...g.dayResults(b)],[['2026-11-18','Unfinished']]);
  g.start(b,new Date(2026,10,19,8));
  assert.equal(g.dayResults(b).get('2026-11-19'),'In progress');
  g.finish(b); g.start(b,new Date(2026,10,19,9)); g.complete(b,0);
  assert.equal(g.dayResults(b).get('2026-11-19'),'Success');
});
test('SQLite save restores multiple boards, open round, completion log and default', async () => {
  const sql = await initSqlJs();
  const b = withTasks([0,8]);
  b.cells[0].minutes=90; g.complete(b,0);
  const s = { boards:[g.createBoard('Home'),b], defaultId:b.id };
  const bytes = encode(sql,s);
  assert.equal(new TextDecoder().decode(bytes.slice(0,15)),'SQLite format 3');
  assert.deepEqual(decode(sql,bytes),s);
  assert.throws(() => decode(sql,new Uint8Array([1,2,3])));
  const db = new sql.Database(bytes);
  db.run('PRAGMA user_version=999');
  assert.throws(() => decode(sql,db.export()));
  db.close();
});

test('v1 progress survives export in the current format, including open round, points, library and must-do flags', async () => {
  const sql = await initSqlJs();
  const bytes = await readFile(new URL('./fixtures/v1-board.sqlite', import.meta.url));
  const s = decode(sql,bytes), b = s.boards[0];
  assert.deepEqual(b.weights,{Standard:2,Low:1});
  assert.equal(b.dayStart,'04:00');
  assert.equal(s.defaultId,b.id);
  assert.equal(b.balance,2);
  assert.equal(g.shuffleCost(b),1);
  assert.equal(g.active(b).day,'2026-11-19');
  assert.equal(b.history[0].title,'Read notes');
  assert.equal(b.daily.slots[0].title,'Read notes');
  assert.equal(g.priorityNames[b.cells[1].priority],'Must-do');
  assert.equal(b.cells[1].steps,undefined);
  b.cells[1].steps = {size:2,slots:[{title:'Draft',done:true},null,null,null]};
  assert.deepEqual(decode(sql,encode(sql,s)),s);
});
test('nested progress is independent of templates, parent points and main board success', () => {
  const b = g.createBoard('Steps');
  b.daily.slots[0] = {...makeTask(),steps:{size:2,slots:[{title:'Read',done:false},null,null,null]}};
  g.place(b,'daily',0,0); g.place(b,'daily',0,1); g.start(b);
  b.cells[0].steps.slots[0].done = true;
  assert.equal(b.cells[1].steps.slots[0].done,false);
  assert.equal(b.daily.slots[0].steps.slots[0].done,false);
  assert.ok(g.isTask(b.cells[0]));
  assert.equal(b.balance,0); assert.equal(b.history.length,0);
  assert.equal(g.active(b).success,false); assert.deepEqual(g.lines(b),[]);
  g.complete(b,1);
  assert.equal(b.balance,1);
  assert.equal(b.history[0].steps.slots[0].done,false);
});

test('today reset follows round start at 4 am, restores shuffled tasks and reverses only that day’s points', async () => {
  const b = g.createBoard('Two days');
  const prior = new Date(2026,10,20,3,59), today = new Date(2026,10,20,4);
  b.cells[0] = {...makeTask('Yesterday'),minutes:90};
  g.start(b,prior); g.complete(b,0,+today);
  const openYesterday = structuredClone(b);
  g.resetBoard(b,'today',today);
  assert.deepEqual(b,openYesterday);
  g.finish(b,+today);
  b.cells[0] = makeTask('A'); b.cells[1] = makeTask('B','X','temporary');
  b.cells[1].steps = {size:2,slots:[
    {title:'Yesterday',done:true,doneDay:'2026-11-19'},
    {title:'Today',done:true,doneDay:'2026-11-20'},null,null]};
  g.start(b,today); g.complete(b,1,+today); g.complete(b,0,+today);
  g.shuffle(b,()=>0);
  const a = b.cells.findIndex(c=>c?.entry === 1), z = b.cells.findIndex(c=>c?.entry === 0);
  const sql = await initSqlJs();
  const [restored] = decode(sql,encode(sql,{boards:[b],defaultId:b.id})).boards;
  g.resetBoard(restored,'today',today);
  assert.equal(restored.rounds.length,1); assert.equal(restored.history[0].title,'Yesterday');
  assert.equal(restored.history.length,1); assert.equal(restored.balance,3);
  assert.equal(restored.cells[a].title,'A'); assert.equal(restored.cells[z].title,'B');
  assert.deepEqual(restored.cells[z].steps.slots.slice(0,2).map(s=>s.done),[true,false]);
  const again=structuredClone(restored); g.resetBoard(restored,'today',today);
  assert.deepEqual(restored,again);
});
test('all progress restores legacy squares and steps, while clearing the grid keeps records and libraries', async () => {
  const sql = await initSqlJs();
  const {boards:[b]} = decode(sql,await readFile(new URL('./fixtures/v1-board.sqlite',import.meta.url)));
  b.cells[1].steps = {size:2,slots:[{title:'Undated',done:true},null,null,null]};
  const libs = structuredClone([b.daily,b.temporary]);
  const clear = structuredClone(b);
  g.resetBoard(clear,'grid');
  assert.ok(clear.cells.every(c=>c===null)); assert.equal(g.active(clear),undefined);
  assert.equal(clear.rounds[0].success,b.rounds[0].success);
  assert.deepEqual(clear.history,b.history); assert.equal(clear.balance,b.balance);
  g.resetBoard(b,'all');
  assert.deepEqual([b.rounds.length,b.history.length,b.balance],[0,0,0]);
  assert.ok(b.cells.some(c=>c?.title==='Read notes'));
  assert.equal(b.cells[1].steps.slots[0].done,false);
  for(const board of [b,clear]) assert.deepEqual([board.daily,board.temporary],libs);
});
