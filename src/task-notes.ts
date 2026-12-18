import { tr } from './i18n.ts';
import { esc } from './copy.ts';
import { check, NOTE_IMAGE_LIMIT, newId } from './rules.ts';
import type { Board, Task, TaskNote, NoteFormat } from './rules.ts';

function imageFor(b:Board,t?:Task|null) {
  return t?.note?.image ? b.noteImages?.[t.note.image] : undefined;
}
// Split the display at style boundaries only after finding links in the full text.
function noteHtml(note: TaskNote, links = false) {
  const {text, formats = []} = note;
  let offset = 0, index = 0;
  function through(end: number) {
    let result = '';
    while (offset < end) {
      const format = formats[index];
      if (!format || offset < format.start) {
        const stop = Math.min(end,format?.start ?? end);
        result += esc(text.slice(offset,stop));
        offset = stop;
        continue;
      }
      const stop = Math.min(end,format.end);
      let part = esc(text.slice(offset,stop));
      if (format.bold) part = `<b>${part}</b>`;
      if (format.color && /^#[0-9a-f]{6}$/i.test(format.color)) part = `<span style="color:${format.color}">${part}</span>`;
      result += part;
      offset = stop;
      if (offset >= format.end) index++;
    }
    return result;
  }
  if (!links) return through(text.length);
  let html = '';
  for (const match of text.matchAll(/\bhttps?:\/\/[^\s<>"“”，。！？；（）]+/gi)) {
    let label = match[0].replace(/[.,!?;:'’\]]+$/, '');
    // Keep balanced parentheses in article titles and other URL paths.
    if (label.endsWith(')')) {
      const excess = label.split(')').length - label.split('(').length;
      const trailing = label.match(/\)+$/)![0].length;
      if (excess > 0) label = label.slice(0,-Math.min(excess,trailing));
    }
    if (!URL.canParse(label)) continue;
    html += through(match.index) + '<a href="' + esc(new URL(label).href)
      + '" target="_blank" rel="noopener noreferrer">' + through(match.index + label.length) + '</a>';
  }
  return html + through(text.length);
}
export function notePreview(b:Board,t?:Task|null) {
  if(!t?.note) return '';
  const data=imageFor(b,t);
  return `<button type="button" class="panel note-preview" data-action="view-note" aria-label="${tr("View task note")}">
    <strong>${tr("Task note")}</strong>${data?`<img src="${esc(data)}" alt="">`:''}
    ${t.note.text?`<span>${noteHtml(t.note)}</span>`:''}</button>`;
}
export function noteDetails(dialog:HTMLDialogElement,b:Board,t:Task,edit:()=>void) {
  const data=imageFor(b,t);
  dialog.innerHTML=`<h2 id="dialog-title">${tr("Task note")}</h2><p class="muted">${esc(t.title)}</p>
    <div class="note-details">${t.note?.text?`<p>${noteHtml(t.note,true)}</p>`:''}
    ${data?`<img src="${esc(data)}" alt="${tr("Task note attachment")}">`:''}</div>
    <div class="actions"><button type="button" data-edit>${tr("Edit note")}</button><button type="button" class="primary" data-close>${tr("Close")}</button></div>`;
  dialog.setAttribute('aria-labelledby','dialog-title');
  dialog.querySelector<HTMLButtonElement>('[data-edit]')!.onclick=()=>{dialog.close();edit();};
  dialog.querySelector<HTMLButtonElement>('[data-close]')!.onclick=()=>dialog.close();
  dialog.showModal();
}

const colors = [
  ['Default color','#25273a'],['Purple','#6042ac'],['Blue','#175fa1'],['Green','#187553'],['Red','#a33b35']
] as const;

export function noteFields(t?:Task|null) {
  return `<div class="stack note-fields"><div class="note-box">
    <div class="note-tools">
      <button type="button" data-bold title="${tr('Bold')} (Ctrl+B)" aria-label="${tr('Bold')}"><b>B</b></button>
      <button type="button" data-indent title="${tr('Indent')} (Tab)" aria-label="${tr('Indent')}">⇥</button>
      ${colors.map(([label,color]) => `<button type="button" data-color="${color}" style="--ink:${color}" title="${tr(label)}" aria-label="${tr(label)}"></button>`).join('')}
    </div>
    <div class="note-editor" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${tr('Note text')}" data-placeholder="${esc(tr("Write a note or paste a link (https://…)"))}">${t?.note ? noteHtml(t.note) : ''}</div></div>
    <label>${tr("Attach an image")}<input type="file" accept="image/jpeg,image/png,image/webp" data-image-file></label>
    <div data-attached hidden><img alt="${tr("Attached image")}"><button type="button" data-remove>${tr("Remove image")}</button></div>
    <small role="status" data-image-status></small></div>`;
}

// Store only plain text and non-overlapping formatting ranges, never pasted HTML.
function readEditor(editor: HTMLElement): TaskNote {
  const formats: NoteFormat[] = [];
  let text = '';
  const colorParser = document.createElement('canvas').getContext('2d')!;
  function visit(node: Node, bold = false, color = '') {
    if (node instanceof Text) {
      const start = text.length;
      text += node.data;
      if (start === text.length || (!bold && !color)) return;
      const last = formats.at(-1);
      if (last && last.end === start && !!last.bold === bold && (last.color ?? '') === color) {
        last.end = text.length;
      } else {
        const format: NoteFormat = {start,end:text.length};
        if (bold) format.bold = true;
        if (color) format.color = color;
        formats.push(format);
      }
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.tagName === 'BR') {
      if (node.nextSibling) text += '\n';
      return;
    }
    if ((node.tagName === 'DIV' || node.tagName === 'P') && node.previousSibling) text += '\n';
    const ink = node.style.color || node.getAttribute('color');
    if (ink) {
      colorParser.fillStyle = ink;
      color = colorParser.fillStyle === colors[0][1] ? '' : colorParser.fillStyle;
    }
    if (node.tagName === 'B' || node.tagName === 'STRONG') bold = true;
    if (node.style.fontWeight) bold = node.style.fontWeight === 'bold' || Number(node.style.fontWeight) >= 600;
    for (const child of node.childNodes) visit(child,bold,color);
  }
  for (const child of editor.childNodes) visit(child);
  return formats.length ? {text,formats} : {text};
}

function bindEditor(fields: HTMLElement) {
  const editor = fields.querySelector<HTMLElement>('.note-editor')!;
  // Native editing commands keep the browser's selection and undo history together.
  function indent() {
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed) selection.collapseToStart();
    document.execCommand('insertText',false,'\t');
  }
  editor.onkeydown = event => {
    if (event.isComposing) return;
    if (event.key === 'Tab' && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      indent();
    }
  };
  editor.onpaste = event => {
    event.preventDefault();
    document.execCommand('insertText',false,event.clipboardData?.getData('text/plain') ?? '');
  };
  editor.ondrop = event => event.preventDefault();
  for (const button of fields.querySelectorAll<HTMLButtonElement>('.note-tools button')) {
    button.onmousedown = event => event.preventDefault();
    button.onclick = () => {
      editor.focus();
      if (button.dataset.color) document.execCommand('foreColor',false,button.dataset.color);
      else if (button.hasAttribute('data-bold')) document.execCommand('bold');
      else indent();
    };
  }
  return editor;
}

async function resizeImage(file:File) {
  check(['image/jpeg','image/png','image/webp'].includes(file.type),'Choose a JPEG, PNG or WebP image.');
  const url=URL.createObjectURL(file);
  try {
    const img=new Image(); img.src=url;
    try { await img.decode(); } catch { throw new Error('This image could not be opened.'); }
    const canvas=document.createElement('canvas');
    let scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight));
    const ctx=canvas.getContext('2d');
    check(ctx,'Could not prepare this image.');
    for (;;) {
      canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
      canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      const data=canvas.toDataURL('image/webp',0.85);
      check(data.startsWith('data:image/'),'Could not prepare this image.');
      if(data.length<=NOTE_IMAGE_LIMIT) return data;
      scale*=0.7;
    }
  } finally { URL.revokeObjectURL(url); }
}

// The draft stays in the form until Save. Images are immutable and may be
// shared by a library template, its independent placements and past completions.
export function bindNoteFields(dialog:HTMLDialogElement,b:Board,t?:Task|null) {
  let data=imageFor(b,t);
  const fields=dialog.querySelector<HTMLElement>('.note-fields')!;
  const editor = bindEditor(fields);
  const input=fields.querySelector<HTMLInputElement>('[data-image-file]')!;
  const attached=fields.querySelector<HTMLElement>('[data-attached]')!;
  const img=attached.querySelector('img')!;
  const status=fields.querySelector<HTMLElement>('[data-image-status]')!;
  const save=dialog.querySelector<HTMLButtonElement>('button.primary')!;
  let revision=0, loading=false;
  function preview() {
    attached.hidden=!data;
    if(data) img.src=data; else img.removeAttribute('src');
  }
  attached.querySelector('button')!.onclick=()=>{
    revision++;loading=false;save.disabled=false;data=undefined;input.value='';status.textContent='';preview();
  };
  input.onchange=async()=>{
    const file=input.files?.[0];if(!file) return;
    const token=++revision;loading=true;save.disabled=true;status.textContent=tr('Preparing image…');
    try {
      const resized=await resizeImage(file);
      if(token===revision){data=resized;preview();status.textContent='';}
    } catch(error) {
      if(token===revision) status.textContent=tr(error instanceof Error?error.message:'Could not read this image.');
    } finally {
      if(token===revision){loading=false;save.disabled=false;input.value='';}
    }
  };
  preview();
  return (board:Board,task:Task)=>{
    check(!loading,'Wait for the image to finish loading.');
    const note = readEditor(editor);
    if(!note.text.trim() && !data){delete task.note;return;}
    task.note=note.text.trim() ? note : {text:''};
    if(data){
      const images=board.noteImages ??= {};
      const existing=Object.keys(images).find(id=>images[id]===data);
      const id=existing ?? newId();
      images[id]=data;task.note.image=id;
    }
  };
}
