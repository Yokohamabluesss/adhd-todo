import { esc } from './copy.ts';
import { tr } from './i18n.ts';
import { defaultPeriods, newId, type Board, type DrawPeriod, type Task } from './rules.ts';

function periodName(p: DrawPeriod) {
  return defaultPeriods.some(d => d.id === p.id && d.name === p.name) ? tr(p.name) : p.name;
}

export function drawPeriodOptions(board: Board, task: Task | null) {
  const periods = board.periods ?? defaultPeriods;
  return `<fieldset class="full period-options"><legend>${tr("Draw times")}</legend>
    <div class="priority-options">${periods.map((p,i) => `<label>
      <input type="checkbox" name="drawPeriod" value="${esc(p.id)}" ${task?.drawPeriods?.includes(p.id) ? 'checked' : ''}>
      <span>${esc(periodName(p))}<small>${periods.length === 1 ? tr('All day') : p.start+'–'+periods[(i+1)%periods.length].start}</small></span>
    </label>`).join('')}</div><small class="muted">${tr("Select any times or leave blank for all day.")}</small></fieldset>`;
}

function row(p: DrawPeriod) {
  return `<div class="period-row" data-period="${esc(p.id)}">
    <input aria-label="${tr('Period name')}" required maxlength="40" value="${esc(periodName(p))}">
    <input aria-label="${tr('Starts at')}" required type="time" step="60" value="${p.start}">
    <button type="button" class="small quiet" aria-label="${tr('Remove period')}">×</button></div>`;
}
export function periodSettings(board: Board) {
  return `<details class="period-settings"><summary>${tr('Draw times')}</summary>
    <p class="muted">${tr('Each period starts at the local time you set and ends when the next one starts, even across midnight.')}</p>
    <div class="period-row"><span>${tr('Period name')}</span><span>${tr('Starts at')}</span></div>
    <div data-periods>${(board.periods ?? defaultPeriods).map(row).join('')}</div>
    <button type="button" class="small" data-add-period>+ ${tr('Time period')}</button>
    <p class="muted" hidden>${tr('Saving removes deleted periods from tasks. Tasks with no periods left can be drawn all day.')}</p>
  </details>`;
}

export function bindPeriodSettings(form: HTMLFormElement, board: Board) {
  const list = form.querySelector<HTMLElement>('[data-periods]')!;
  const add = form.querySelector<HTMLButtonElement>('[data-add-period]')!;
  const previous = board.periods ?? defaultPeriods;
  function read() {
    const names = new Set<string>(), starts = new Set<string>();
    const rows = [...list.querySelectorAll<HTMLElement>('[data-period]')];
    return rows.map(item => {
      const id = item.dataset.period!;
      const original = previous.find(p => p.id === id);
      const [label,time] = item.querySelectorAll('input');
      const value = label.value.trim();
      const name = original && periodName(original) === value ? original.name : value;
      const key = name.toLowerCase();
      const error = tr('Give each time period a unique name and start time.');
      label.setCustomValidity(!value || names.has(key) || names.has(value.toLowerCase()) ? error : '');
      time.setCustomValidity(starts.has(time.value) ? error : '');
      names.add(key); names.add(value.toLowerCase()); starts.add(time.value);
      item.querySelector('button')!.disabled = rows.length === 1;
      return {id,name,start:time.value};
    });
  }
  list.oninput = read;
  list.onclick = event => {
    const button = (event.target as HTMLElement).closest('button');
    if (!button) return;
    const item = button.closest<HTMLElement>('[data-period]')!;
    if (previous.some(p => p.id === item.dataset.period)) add.nextElementSibling!.removeAttribute('hidden');
    item.remove();
    read();
  };
  add.onclick = () => {
    list.insertAdjacentHTML('beforeend',row({id:newId(),name:'',start:''}));
    read();
    list.lastElementChild!.querySelector('input')!.focus();
  };
  read();
  return read;
}
