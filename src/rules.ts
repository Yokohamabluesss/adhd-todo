export type Priority = 'Standard' | 'Low' | 'X';
export type Library = 'daily' | 'temporary';
export interface Step { title: string; done: boolean; doneDay?: string; steps?: StepGrid }
export interface StepGrid { size: number; slots: (Step | null)[] }
export const priorityNames: Record<Priority, string> = { X: 'Must-do', Standard: 'Standard', Low: 'Low' };
export interface NoteFormat { start: number; end: number; bold?: boolean; color?: string }
export interface TaskNote { text: string; image?: string; formats?: NoteFormat[] }
export interface Task {
  drawPeriods?: string[];
  locked?: boolean;
  note?: TaskNote;
  placement?: string;
  source: string;
  library: Library;
  title: string;
  priority: Priority;
  minutes: number;
  due: string;
  category: string;
  steps?: StepGrid;
}
export interface Done { done: true; entry?: number; repeat?: Task }
export type Cell = Task | Done | null;
export interface Shelf { size: number; slots: (Task | null)[] }
export interface Round { id: string; day: string; start: number; end: number | null; success: boolean }
export interface Completion extends Task { round: string; at: number; points: number; activityDay?: string }
export interface Board {
  periods?: DrawPeriod[];
  mainGoal?: string;
  nearTermPriorities?: string; // Earlier saves had one priority without a category.
  categoryPriorities?: Record<string,string>;
  noteImages?: Record<string,string>;
  categories?: string[];
  sample?: boolean;
  sampleVersion?: number;
  sampleUpdated?: boolean;
  events: BoardEvent[];
  dayStart: string;
  weights: DrawWeights;
  id: string; name: string; size: number; cells: Cell[]; rows: string[]; grouped: boolean;
  daily: Shelf; temporary: Shelf; balance: number; rounds: Round[]; history: Completion[];
  shuffleSpending?: Record<string, number>;
}
export function discardUnusedImages(b:Board) {
  if(!b.noteImages) return;
  const used=new Set([...b.cells.map(placedTask),...b.daily.slots,...b.temporary.slots,...b.history]
    .flatMap(t=>isTask(t) && t.note?.image ? [t.note.image]:[]));
  for(const key of Object.keys(b.noteImages)) if(!used.has(key)) delete b.noteImages[key];
  if(!Object.keys(b.noteImages).length) delete b.noteImages;
}
export const NOTE_IMAGE_LIMIT = 600_000; // Maximum length of a resized image data URL.
export type EventKind = 'created' | 'placed' | 'removed' | 'drawn' | 'completed' | 'shuffled' | 'ended';
export interface BoardEvent {
  kind: EventKind; at: number; day: string; round: string | null;
  data: Record<string,string | number | null>;
}
export function recordEvent(b: Board,kind: EventKind,data: BoardEvent['data'],at = Date.now()) {
  const r = active(b);
  b.events.push({kind,at,round:r?.id ?? null,day:r?.day ?? roundDay(new Date(at),b.dayStart),data});
}
function taskData(t: Task) {
  return {source:t.source,placement:t.placement ?? null,library:t.library,category:t.category,priority:t.priority};
}
export interface Workspace { boards: Board[]; defaultId: string }
export const MAX_SIZE = 12;
export const DEFAULT_DAY_START = '04:00';
export const validDayStart = (time: unknown): time is string =>
  typeof time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
export type DrawWeights = { Standard: number; Low: number };
export const defaultWeights: Readonly<DrawWeights> = { Standard: 2, Low: 1 };
export function validWeights(w: DrawWeights): boolean {
  return !!w && [w.Standard,w.Low].every(n => Number.isInteger(n) && n >= 1 && n <= 100);
}
export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
export const isTask = (c: Cell | undefined): c is Task => !!c && 'source' in c;
export const isDone = (c: Cell): c is Done => !!c && 'done' in c;
// A locked completion keeps an editable copy separate from its historical snapshot.
export const placedTask = (c: Cell) => isDone(c) ? c.repeat : c;
export interface DrawPeriod { id: string; name: string; start: string }
export const defaultPeriods: readonly DrawPeriod[] = [
  {id:'morning',name:'Morning',start:'06:00'},
  {id:'afternoon',name:'Afternoon',start:'12:00'},
  {id:'evening',name:'Evening',start:'18:00'},
];
export function validPeriods(periods: DrawPeriod[]) {
  return Array.isArray(periods) && periods.length > 0 &&
    periods.every(p => p && typeof p.id === 'string' && p.id.trim() &&
      typeof p.name === 'string' && p.name.trim() && validDayStart(p.start)) &&
    new Set(periods.map(p => p.id)).size === periods.length &&
    new Set(periods.map(p => p.name.trim().toLowerCase())).size === periods.length &&
    new Set(periods.map(p => p.start)).size === periods.length;
}
export function setPeriods(b: Board, periods: DrawPeriod[]) {
  check(validPeriods(periods),'Give each time period a unique name and start time.');
  b.periods = [...periods].sort((a,b) => a.start.localeCompare(b.start));
  for (const task of [...b.daily.slots,...b.temporary.slots,...b.cells.map(placedTask)]) {
    if (isTask(task)) trimPeriods(b,task);
  }
}
function trimPeriods(b: Board, task: Task) {
  if (!task.drawPeriods) return;
  const periods = b.periods ?? defaultPeriods;
  task.drawPeriods = task.drawPeriods.filter(id => periods.some(p => p.id === id));
  if (!task.drawPeriods.length) delete task.drawPeriods;
}
export function currentPeriod(b: Board, at = Date.now()) {
  const now = new Date(at);
  const time = [now.getHours(),now.getMinutes()].map(n=>String(n).padStart(2,'0')).join(':');
  const periods = b.periods ?? defaultPeriods;
  // The last period continues past midnight until the first start of the day.
  for (let i=periods.length-1; i>=0; i--) if (periods[i].start <= time) return periods[i];
  return periods[periods.length-1];
}
export function boardCategories(b: Board) {
  const names = new Set(b.categories);
  for (const name of Object.keys(b.categoryPriorities ?? {})) if (name) names.add(name);
  for (const task of [...b.daily.slots,...b.temporary.slots,...b.cells,...b.history]) {
    if (isTask(task) && task.category) names.add(task.category);
  }
  for (const e of b.events) {
    if (typeof e.data.category === 'string' && e.data.category) names.add(e.data.category);
  }
  return [...names].sort((a,b) => a.localeCompare(b));
}
export const active = (b: Board) => b.rounds.find(r => r.end === null);
// Plain HTTP on home Wi-Fi may not expose randomUUID, but getRandomValues works there.
export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}
export function createBoard(name: string): Board {
  check(name.trim(), 'Give the board a name.');
  const shelf = (): Shelf => ({ size: 3, slots: Array(9).fill(null) });
  return { id: newId(), name: name.trim(), events:[], dayStart: DEFAULT_DAY_START, weights: {...defaultWeights}, size: 3, cells: Array(9).fill(null),
    grouped: false, rows: ['', '', ''], daily: shelf(), temporary: shelf(), balance: 0, rounds: [], history: [] };
}
export function workspace(b: Board = createBoard('My board')): Workspace {
  return { boards: [b], defaultId: b.id };
}
export function addImportedBoard(state: Workspace, original: Board) {
  const copy = structuredClone(original);
  if (state.boards.some(b => b.id === copy.id)) copy.id = newId();
  const names = new Set(state.boards.map(b => b.name));
  for (let n = 2; names.has(copy.name); n++) copy.name = `${original.name} (${n})`;
  // Round IDs are primary keys across the entire SQLite file.
  const existing = new Set(state.boards.flatMap(b => b.rounds.map(r => r.id)));
  const changed = new Map<string,string>();
  for (const round of copy.rounds) {
    if (existing.has(round.id)) {
      const id = newId();
      changed.set(round.id,id);
      round.id = id;
    }
  }
  for (const record of [...copy.history,...copy.events]) {
    if (record.round !== null) record.round = changed.get(record.round) ?? record.round;
  }
  state.boards.push(copy);
  return copy.id;
}
export function deleteBoard(state: Workspace,id: string) {
  const index = state.boards.findIndex(b => b.id === id);
  check(index >= 0,'This board is no longer available.');
  state.boards.splice(index,1);
  if (!state.boards.length) state.boards.push(createBoard('My board'));
  if (state.defaultId === id) state.defaultId = state.boards[0].id;
}
export function dateKey(date: Date): string {
  const pad = (v: number) => String(v).padStart(2, '0');
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
}
export function roundDay(now: Date, dayStart = DEFAULT_DAY_START): string {
  const day = new Date(now);
  const [hour,minute] = dayStart.split(':').map(Number);
  const boundary = new Date(now);
  boundary.setHours(hour,minute,0,0);
  if (now < boundary) day.setDate(day.getDate() - 1);
  return dateKey(day);
}
export function start(b: Board, now = new Date()) {
  check(!active(b), 'A round is already open.');
  check(b.cells.some(isTask), 'Place at least one task before starting.');
  b.rounds.push({ id: newId(), day: roundDay(now,b.dayStart), start: +now, end: null, success: false });
}
function axes(b: Board): number[][] {
  const axes: number[][] = [];
  const indexes = Array.from({ length: b.size }, (_, i) => i);
  for (const i of indexes) {
    axes.push(indexes.map(j => i * b.size + j), indexes.map(j => j * b.size + i));
  }
  axes.push(indexes.map(i => i * b.size + i), indexes.map(i => (i + 1) * (b.size - 1)));
  return axes;
}
export function lines(b: Board): number[][] {
  return axes(b).filter(line => line.every(i => isDone(b.cells[i])));
}
export const hasX = (b: Board) => b.cells.some(c => isTask(c) && c.priority === 'X');
export function evaluate(b: Board, justCompleted = false) {
  const r = active(b);
  if (!r || r.success) return;
  if ((justCompleted && !b.cells.some(isTask)) || (lines(b).length > 0 && !hasX(b))) r.success = true;
}
export function setLocked(b: Board, index: number, locked: boolean) {
  const task = b.cells[index];
  check(isTask(task), 'Select an unfinished task.');
  if (locked) task.locked = true;
  else delete task.locked;
}
export function complete(b: Board, index: number, at = Date.now()) {
  const r = active(b);
  const task = b.cells[index];
  check(r && isTask(task), 'Select an unfinished task in an active round.');
  const points = Math.max(1, Math.floor(task.minutes / 30));
  task.placement ??= newId();
  b.history.push({ ...task, points, at, round: r.id, activityDay:roundDay(new Date(at),b.dayStart) });
  const mark: Done = { done: true, entry: shuffleCost(b) };
  if (task.locked) mark.repeat = structuredClone(task);
  b.cells[index] = mark;
  b.balance += points;
  recordEvent(b,'completed',{...taskData(task),square:index,size:b.size,lines:lineNames(b)},at);
  evaluate(b, true);
}
export function finish(b: Board, now = Date.now(), restoreLocked = true) {
  const r = active(b);
  check(r, 'Start a round first.');
  recordEvent(b,'ended',{size:b.size,remaining:distanceToSuccess(b),completed:shuffleCost(b)},now);
  r.end = now;
  b.cells = b.cells.map((cell,square) => {
    if (!isDone(cell)) return cell;
    if (!restoreLocked || !cell.repeat) return null;
    const task = cell.repeat;
    task.placement = newId();
    if (task.steps) task.steps = stepsWithOwnProgress(task.steps);
    recordEvent(b,'placed',{...taskData(task),square,size:b.size},now);
    return task;
  });
}
export function candidates(b: Board, at = Date.now()): number[] {
  const period = currentPeriod(b,at).id;
  const pool: number[] = [], must: number[] = [];
  b.cells.forEach((c,i) => {
    if (!isTask(c) || (c.drawPeriods?.length && !c.drawPeriods.includes(period))) return;
    (c.priority === 'X' ? must : pool).push(i);
  });
  return must.length ? must : pool;
}
export function draw(b: Board, random = Math.random, at = Date.now()): number {
  check(active(b), 'Start a round first.');
  const pool = candidates(b,at);
  check(pool.length, b.cells.some(isTask) ? 'No tasks match this time. You can still pick a square yourself.' : 'There are no tasks left to draw.');
  const tickets = pool.map(i => {
    const p = (b.cells[i] as Task).priority;
    return p === 'X' ? 1 : b.weights[p];
  });
  let ticket = Math.floor(random() * tickets.reduce((a,b) => a+b,0));
  for (const [index, weight] of tickets.entries()) {
    if (ticket < weight) return pool[index];
    ticket -= weight;
  }
  throw new Error('Invalid random draw.');
}
export const shuffleCost = (b: Board) => b.cells.filter(isDone).length;
function lineNames(b: Board) {
  return lines(b).map(line=>line.join(',')).join('|');
}
function distanceToSuccess(b: Board) {
  if (active(b)?.success) return 0;
  const remaining = b.cells.filter(isTask).length;
  if (!remaining) return null;
  const must = b.cells.flatMap((t,i)=>isTask(t) && t.priority==='X' ? [i] : []);
  let best = remaining;
  for (const axis of axes(b)) {
    if (axis.some(i=>b.cells[i]===null)) continue;
    best = Math.min(best,new Set([...must,...axis.filter(i=>isTask(b.cells[i]))]).size);
  }
  return best;
}
export function recordDraw(b: Board,index: number,at = Date.now()) {
  const task = b.cells[index];
  const pool = candidates(b,at);
  check(active(b) && isTask(task) && pool.includes(index),'The draw changed. Please draw again.');
  task.placement ??= newId();
  recordEvent(b,'drawn',{...taskData(task),square:index,size:b.size,eligible:pool.length,
    completed:shuffleCost(b),mustDo:task.priority==='X'?1:0},at);
}
function cellKey(c: Cell) {
  if (isDone(c)) return 'done';
  if (!c) return 'empty';
  const {placement: _placement,...contents} = c;
  return JSON.stringify(contents);
}
function randomize<T>(items: T[], random: () => number) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
}
export function shuffle(b: Board, random = Math.random, at = Date.now()) {
  check(active(b), 'Start a round first.');
  const cost = shuffleCost(b);
  check(b.balance >= cost, 'There are not enough points to shuffle.');
  const groups = b.grouped ? b.rows.map((_, i) => b.cells.slice(i * b.size, (i + 1) * b.size)) : [b.cells.slice()];
  const movable = groups.find(g => new Set(g.map(cellKey)).size > 1);
  check(movable, 'There is no different arrangement to shuffle into.');
  for (const group of groups) randomize(group,random);
  if (groups.flat().every((c, i) => cellKey(c) === cellKey(b.cells[i]))) {
    const j = movable.findIndex(c => cellKey(c) !== cellKey(movable[0]));
    [movable[0], movable[j]] = [movable[j], movable[0]];
  }
  b.cells = groups.flat();
  b.balance -= cost;
  if (cost) {
    const day = active(b)!.day;
    const spending = b.shuffleSpending ??= {};
    spending[day] = (spending[day] ?? 0) + cost;
  }
  evaluate(b);
  // Track where each completion moved so a later undo can correct the line history.
  const positions = Array<string>(cost).fill('');
  b.cells.forEach((c,i) => { if (isDone(c) && c.entry !== undefined && c.entry < cost) positions[c.entry] = String(i); });
  recordEvent(b,'shuffled',{completed:cost,size:b.size,lines:lineNames(b),positions:positions.join(',')},at);
}
export type ResetScope = 'all' | 'today' | 'grid';

// Completed marks move when shuffled. Earlier saves have anonymous marks, so
// pair their remaining completion records with unassigned marks in board order.
function roundEntries(b: Board, round: Round) {
  const entries = b.history.filter(e => e.round === round.id);
  const assigned = new Set(b.cells.flatMap(c => isDone(c) && c.entry !== undefined ? [c.entry] : []));
  const legacy = entries.filter((_,i) => !assigned.has(i));
  return b.cells.map(c => {
    if (!isDone(c)) return null;
    const entry = c.entry === undefined ? legacy.shift() : entries[c.entry];
    check(entry, 'A completed square has no matching task in this save.');
    return entry;
  });
}
function restoredTask(b: Board, mark: Done, entry: Completion) {
  if (mark.repeat) return mark.repeat;
  const { round: _round, at: _at, points: _points, activityDay: _day, ...task } = entry;
  trimPeriods(b,task);
  return task;
}
function reopenRoundTasks(b: Board, round: Round) {
  const entries = roundEntries(b,round);
  b.cells = b.cells.map((c,i) => isDone(c) ? restoredTask(b,c,entries[i]!) : c);
}
export function completionAt(b: Board, index: number) {
  const round = active(b);
  return round && roundEntries(b,round)[index];
}
export function undoCompletion(b: Board, index: number) {
  const round = active(b), mark = b.cells[index], entry = completionAt(b,index);
  check(round && isDone(mark) && entry, 'Choose a completed square in the current round.');
  const ordinal = b.history.filter(e=>e.round===round.id).indexOf(entry);
  b.cells[index] = restoredTask(b,mark,entry);
  b.history.splice(b.history.indexOf(entry),1);
  for (const c of b.cells) {
    if (isDone(c) && c.entry !== undefined && c.entry > ordinal) c.entry--;
  }
  let refund = 0, removed = false, square = '', keptLine = false;
  b.events = b.events.filter(e => {
    if (e.round !== round.id) return true;
    const d = e.data;
    if (e.kind === 'completed' && entry.placement && d.placement === entry.placement) {
      removed = true;
      square = String(d.square);
      return false;
    }
    if (removed) {
      if (e.kind === 'drawn' || e.kind === 'shuffled') d.completed = Math.max(0,Number(d.completed)-1);
      if (e.kind === 'shuffled') {
        refund++;
        const positions = typeof d.positions === 'string' ? d.positions.split(',') : [];
        square = positions.splice(ordinal,1)[0] ?? '';
        if (d.positions !== undefined) d.positions = positions.join(',');
      }
      if (typeof d.lines === 'string' && d.lines) {
        // Older shuffles have no position map. Fall back to the mark's current square.
        d.lines = d.lines.split('|').filter(line=>!line.split(',').includes(square || String(index))).join('|');
      }
    }
    if (d.lines) keptLine = true;
    return true;
  });
  const spending = b.shuffleSpending;
  if (spending && refund) spending[round.day] = Math.max(0,(spending[round.day] ?? 0)-refund);
  b.balance = Math.max(0,b.balance - entry.points + refund);
  round.success = round.success && keptLine && !hasX(b);
  evaluate(b);
}
export function balanceAfterDayReset(b: Board, day: string) {
  const rounds = new Set(b.rounds.filter(r => r.day === day).map(r => r.id));
  const earned = b.history.reduce((sum,e) => sum + (rounds.has(e.round) ? e.points : 0),0);
  return Math.max(0,b.balance - earned + (b.shuffleSpending?.[day] ?? 0));
}
export function resetBoard(b: Board, scope: ResetScope, now = new Date()) {
  const open = active(b);
  if (scope === 'grid') {
    b.cells.forEach((t,i)=>{ if (isTask(t)) recordEvent(b,'removed',{...taskData(t),square:i},+now); });
    if (open) finish(b,+now,false);
    b.cells.fill(null);
    return;
  }
  const day = roundDay(now,b.dayStart);
  const removed = new Set(b.rounds.filter(r => scope === 'all' || r.day === day).map(r => r.id));
  b.events = scope === 'all' ? [] : b.events.filter(e=>e.day !== day);
  if (open && removed.has(open.id)) reopenRoundTasks(b,open);
  b.balance = scope === 'all' ? 0 : balanceAfterDayReset(b,day);
  if (scope === 'all') delete b.shuffleSpending;
  else if (b.shuffleSpending) delete b.shuffleSpending[day];
  b.history = b.history.filter(e => !removed.has(e.round));
  b.rounds = b.rounds.filter(r => !removed.has(r.id));
  for (const cell of b.cells) {
    if (!isTask(cell)) continue;
    for (const step of cell.steps?.slots ?? []) {
      if (step?.done && (scope === 'all' || step.doneDay === day)) {
        step.done = false;
        delete step.doneDay;
      }
    }
  }
}
export function resize<T>(slots: (T | null)[], old: number, size: number): (T | null)[] {
  check(Number.isInteger(size) && size >= 2 && size <= MAX_SIZE, 'Choose a size from 2 to 12.');
  const next = Array<T | null>(size * size).fill(null);
  slots.forEach((value, i) => {
    if (value === null) return;
    const row = Math.floor(i / old), col = i % old;
    check(row < size && col < size, 'Move tasks out of the removed rows or columns first.');
    next[row * size + col] = value;
  });
  return next;
}
export function resizeBoard(b: Board, size: number) {
  check(!active(b), 'Resize between rounds.');
  b.cells = resize(b.cells, b.size, size);
  b.rows = Array.from({ length: size }, (_, i) => b.rows[i] ?? '');
  b.size = size;
}
export function place(b: Board, kind: Library, from: number, to: number, at = Date.now()) {
  const task = b[kind].slots[from];
  check(task && b.cells[to] === null, 'Choose an empty board square.');
  const placed = {...structuredClone(task),placement:newId()};
  b.cells[to] = placed;
  recordEvent(b,'placed',{...taskData(placed),square:to,size:b.size},at);
  if (kind === 'temporary') b[kind].slots[from] = null;
}

// Step names and positions are shared. Each placement owns its completion marks.
function stepsWithOwnProgress(definition: StepGrid, previous?: StepGrid): StepGrid {
  return {size:definition.size, slots:definition.slots.map((step,index) => {
    if (!step) return null;
    const row = Math.floor(index / definition.size), col = index % definition.size;
    const old = previous && row < previous.size && col < previous.size ? previous.slots[row * previous.size + col] : null;
    const result: Step = {title:step.title, done:old?.done ?? false};
    if (old?.done && old.doneDay) result.doneDay = old.doneDay;
    if (step.steps) result.steps = stepsWithOwnProgress(step.steps,old?.steps);
    return result;
  })};
}

export function syncEverydayEdits(b: Board, before: Task, edited: Task) {
  if (edited.library !== 'daily') return;
  const noteChanged = before.note?.text !== edited.note?.text || before.note?.image !== edited.note?.image
    || JSON.stringify(before.note?.formats) !== JSON.stringify(edited.note?.formats);
  const stepsChanged = before.steps !== edited.steps && JSON.stringify(before.steps) !== JSON.stringify(edited.steps);
  for (const peer of [...b.daily.slots,...b.cells.map(placedTask)]) {
    if (!isTask(peer) || peer === edited || peer.library !== 'daily' || peer.source !== edited.source) continue;
    for (const field of ['title','category','due'] as const) {
      if (before[field] !== edited[field]) peer[field] = edited[field];
    }
    if (before.minutes !== edited.minutes) peer.minutes = edited.minutes;
    if (JSON.stringify(before.drawPeriods) !== JSON.stringify(edited.drawPeriods)) {
      if (edited.drawPeriods) peer.drawPeriods = [...edited.drawPeriods]; else delete peer.drawPeriods;
    }
    if (noteChanged) {
      if (edited.note) peer.note = structuredClone(edited.note); else delete peer.note;
    }
    if (stepsChanged) {
      if (edited.steps) peer.steps = stepsWithOwnProgress(edited.steps,peer.steps); else delete peer.steps;
    }
  }
}
export function randomFill(b: Board, daily: number, random = Math.random, at = Date.now()) {
  const empty = b.cells.flatMap((cell,i) => cell === null ? [i] : []);
  check(Number.isInteger(daily) && daily >= 0 && daily <= empty.length, 'Choose a count within the empty squares.');
  randomize(empty,random);
  let next = 0;
  for (const kind of ['daily','temporary'] as const) {
    const slots = b[kind].slots;
    const candidates = slots.flatMap((task,i) => task ? [i] : []);
    randomize(candidates,random);
    // A stable sort keeps each priority pool in uniformly random order.
    candidates.sort((a,b) => Number(slots[b]!.priority === 'X') - Number(slots[a]!.priority === 'X'));
    const quota = kind === 'daily' ? daily : empty.length - daily;
    for (const from of candidates.slice(0,quota)) place(b,kind,from,empty[next++],at);
  }
}
export function move(b: Board, from: number, to: number) {
  check(!active(b), 'Use Shuffle to rearrange an active round.');
  check(isTask(b.cells[from]) && to >= 0 && to < b.cells.length, 'Select a task to move.');
  [b.cells[from], b.cells[to]] = [b.cells[to], b.cells[from]];
}
function emptyLibrarySlot(b: Board, library: Library, slot?: number) {
  const slots = b[library].slots;
  const index = slot ?? slots.indexOf(null);
  const name = library === 'daily' ? 'everyday' : 'one-off';
  check(index !== -1, `Make room in the ${name} library first.`);
  check(slots[index] === null, `Choose an empty slot in the ${name} library.`);
  return index;
}
export function copyTask(b: Board, from: Library | 'board', index: number, at = Date.now()) {
  const task = from === 'board' ? b.cells[index] : b[from].slots[index];
  check(isTask(task), 'Select an unfinished task.');
  const target = emptyLibrarySlot(b,task.library);
  const copy = structuredClone(task);
  delete copy.placement;
  delete copy.locked;
  copy.source = newId();
  b[copy.library].slots[target] = copy;
  recordEvent(b,'created',{source:copy.source,library:copy.library,category:copy.category,priority:copy.priority},at);
}
export function moveBetweenLibraries(b: Board, from: Library, index: number, slot?: number) {
  const task = b[from].slots[index];
  check(isTask(task), 'Select an unfinished task.');
  const library = from === 'daily' ? 'temporary' : 'daily';
  const target = emptyLibrarySlot(b,library,slot);
  b[library].slots[target] = {...task,library};
  b[from].slots[index] = null;
}
export function removeFromBoard(b: Board, i: number, destination?: {library: Library; slot?: number}) {
  const task = b.cells[i];
  check(isTask(task), 'Select an unfinished task.');
  const libraryName = task.library === 'daily' ? 'everyday' : 'one-off';
  check(!destination || destination.library === task.library, `Return this task to the ${libraryName} library.`);
  const slots = b[task.library].slots;
  // Everyday placements normally already have a template in the library.
  if (task.library === 'temporary' || (destination && !slots.some(t => t?.source === task.source))) {
    const free = emptyLibrarySlot(b,task.library,destination?.slot);
    const {placement: _placement,locked: _locked,...returned} = task;
    slots[free] = returned;
  }
  deletePlacedTask(b,i);
}
export function deletePlacedTask(b: Board, i: number) {
  const task = b.cells[i];
  check(isTask(task), 'Select an unfinished task.');
  b.cells[i] = null;
  recordEvent(b,'removed',{...taskData(task),square:i});
  evaluate(b);
}
export function dayResults(b: Board) {
  const days = new Map<string, 'Success' | 'In progress' | 'Unfinished'>();
  for (const round of b.rounds) {
    const previous = days.get(round.day);
    if (round.success || previous === 'Success') days.set(round.day, 'Success');
    else if (round.end === null || previous === 'In progress') days.set(round.day, 'In progress');
    else days.set(round.day, 'Unfinished');
  }
  return days;
}
