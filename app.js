import {SUPABASE_URL, SUPABASE_ANON_KEY} from './config.js';
import {
  areas, features, weekdays, taskStatus, replacementStatus, radarStatus, zone, habitCadences,
  today, atDate, dateKey, shiftDay, monday, localDateTime, malaysiaTimestamp, formatDay, myr
} from './features.js';

const $ = selector => document.querySelector(selector);
function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}
function button(text, action, style = 'quiet') {
  const node = element('button', style, text);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}
function group(className, ...nodes) {
  const node = element('div', className);
  node.append(...nodes);
  return node;
}

const tables = [...Object.keys(features), 'daily_focus', 'habit_checkoffs', 'pre_class_checklist_checks', 'student_enrollments', 'student_track_levels', 'student_notepads'];
const db = window.supabase?.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const state = {
  user: null, generation: 0, area: 'all', data: {}, loaded: false, pending: null, writing: false,
  day: today(), calendarDay: today(), calendarMode: 'month', lesson: '', roster: '',
  lifeArea: 'Faith', tripId: '', hubPage: 'Today', financePage: 'Payday', financeMonth: today().slice(0,7), teachingView: 'students', studentId: '', studentCourse: '', studentSearch: '', studentPanel: 'Progress', teachingDay: '', replacementFilter: 'all',
  syncedAt: null, error: ''
};
let chart;
let editor;
let timerLabel;
let captureDraft = '';
const records = table => state.data[table] || [];
const get = (table, id) => records(table).find(row => row.id === id);
const newest = rows => [...rows].sort((a,b) => b.created_at.localeCompare(a.created_at));
const descending = (rows, key) => [...rows].sort((a,b) => b[key].localeCompare(a[key]));
const active = table => newest(records(table)).filter(row => !row.archived_at);
const areaRows = table => records(table).filter(row => state.area === 'all' || state.area === row.area);
const errorMessage = error => error?.message || 'Something interrupted the request. Try again.';

const quotes = [
  'Small steps still move you forward.', 'Make room for the work and the rest.',
  'A little progress is enough for today.', 'Begin with the next thing you can do.',
  'You can learn slowly and still learn well.', 'Give yourself the patience you offer other people.',
  'One finished thing is worth noticing.', 'A pause can help you begin again.'
];
function renderDate() {
  $('#today-label').textContent = new Intl.DateTimeFormat('en-MY', {
    timeZone: zone, weekday:'long', day:'numeric', month:'long'
  }).format(new Date());
  const dayIndex = Math.floor(atDate(today()).getTime() / 86400000);
  $('#quote').textContent = '“' + quotes[dayIndex % quotes.length] + '”';
}

function renderStatus() {
  const status = $('#status');
  if (state.error) status.textContent = state.error;
  else if (!state.loaded) status.textContent = 'Loading your dashboard…';
  else if (state.writing) status.textContent = 'Saving…';
  else if (state.syncedAt) {
    status.textContent = 'Synced at ' + new Intl.DateTimeFormat('en-MY', {
      timeZone: zone, hour:'numeric',minute:'2-digit'
    }).format(state.syncedAt) + ' MYT';
  }
  $('#refresh').disabled = !!state.pending || !state.user;
  document.querySelectorAll('.habit-check').forEach(control => { control.disabled = state.writing; });
}

async function readTable(table) {
  const rows = [];
  const pageSize = 500;
  let cursor;
  for (;;) {
    let query = db.from(table).select('*').order('id').limit(pageSize);
    if (cursor) query = query.gt('id', cursor);
    const {data, error} = await query;
    if (error) {
      const optionalTable = ['habits','habit_checkoffs','faith_entries','travel_trips','travel_items',
        'hub_journal_entries','hub_vision_items','hub_home_tasks'].includes(table);
      if (optionalTable && ['PGRST205','42P01'].includes(error.code)) return null;
      throw new Error(table + ': ' + error.message);
    }
    rows.push(...data);
    if (data.length === 0) return rows;
    cursor = data.at(-1).id;
  }
}
function sync() {
  if (!state.user || state.writing && state.pending) return state.pending;
  if (state.pending) return state.pending;
  const generation = state.generation;
  state.pending = (async () => {
    try {
      const data = Object.fromEntries(await Promise.all(tables.map(async table => [table, await readTable(table)])));
      if (generation !== state.generation) return;
      const changed = !state.loaded || JSON.stringify(data) !== JSON.stringify(state.data);
      state.data = data;
      state.loaded = true;
      state.syncedAt = new Date();
      state.error = '';
      if (changed) render();
    } catch (error) {
      if (generation !== state.generation) return;
      state.error = 'Sync failed. ' + errorMessage(error);
    } finally {
      if (generation === state.generation) {
        state.pending = null;
        renderStatus();
      }
    }
  })();
  renderStatus();
  return state.pending;
}

async function mutate({table, row, values, remove = false, conflict, rpc}) {
  if (!state.user || state.writing) return false;
  const generation = state.generation;
  state.writing = true;
  state.error = '';
  renderStatus();
  try {
    await state.pending;
    if (generation !== state.generation) return false;
    const target = db.from(table);
    let request;
    if (rpc) request = db.rpc(rpc,values);
    else if (remove) request = target.delete().eq('id', row.id);
    else if (row) request = target.update(values).eq('id', row.id);
    else if (conflict) request = target.upsert(values, {onConflict:conflict});
    else request = target.insert(values);
    const {error} = await (rpc || Array.isArray(values) ? request : request.select('id').single());
    if (error) throw error;
    if (generation !== state.generation) return false;
    await sync();
    return generation === state.generation;
  } catch (error) {
    if (generation !== state.generation) return false;
    state.error = 'Save failed. ' + errorMessage(error);
    if ($('#editor').open) $('#edit-status').textContent = state.error;
    return false;
  } finally {
    if (generation === state.generation) {
      state.writing = false;
      renderStatus();
    }
  }
}
function removeRow(table,row) {
  if (window.confirm('Delete this entry?')) void mutate({table,row,remove:true});
}

function sessionChanged(user) {
  if (state.user?.id === user?.id && state.generation) return;
  state.generation++;
  state.user = user;
  state.loaded = false;
  state.data = {};
  state.pending = null;
  state.writing = false;
  state.error = '';
  state.syncedAt = null;
  state.area = 'all';
  state.lifeArea = 'Faith';
  state.tripId = '';
  state.hubPage = 'Today';
  state.financePage = 'Payday';
  state.financeMonth = today().slice(0,7);
  state.roster = '';
  state.lesson = '';
  state.teachingView = 'students';
  state.studentId = state.studentCourse = state.studentSearch = '';
  state.studentPanel = 'Progress';
  state.teachingDay = '';
  state.replacementFilter = 'all';
  captureDraft = '';
  if ($('#editor').open) $('#editor').close();
  document.querySelector('.hero').hidden = false;
  $('#login').hidden = !!user;
  $('#dashboard').hidden = !user;
  $('#account').hidden = !user;
  render();
  if (user) void sync();
}
$('#login-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!db) return;
  const form = event.currentTarget;
  const submit = form.querySelector('button');
  const data = new FormData(form);
  const output = $('#login-status');
  submit.disabled = true;
  output.textContent = 'Signing in…';
  try {
    const {error} = await db.auth.signInWithPassword({
      email: data.get('email').trim(), password: data.get('password')
    });
    if (error) throw error;
    output.textContent = '';
  } catch (error) {
    output.textContent = errorMessage(error);
  } finally {
    form.elements.password.value = '';
    submit.disabled = false;
  }
});
$('#logout').addEventListener('click', async () => {
  $('#logout').disabled = true;
  try {
    const {error} = await db.auth.signOut({scope:'local'});
    if (error) throw error;
    sessionChanged(null);
  } catch (error) {
    state.error = 'Sign-out failed. ' + errorMessage(error);
    renderStatus();
  } finally {
    $('#logout').disabled = false;
  }
});
$('#refresh').addEventListener('click', sync);

function fieldInput(field, row, context) {
  const label = element('label', '', field.label);
  let current = row?.[field.key];
  if (row?.all_day && field.key === 'ends_at') current = new Date(Date.parse(row.ends_at)-86400000).toISOString();
  if (!row) current = field.key in (context.defaults || {}) ? context.defaults[field.key] :
    typeof field.value === 'function' ? field.value(context) : field.value;
  let input;
  if (field.type === 'select') {
    input = element('select');
    let options = context.options?.[field.key] || field.options;
    if (field.table) {
      options = Object.fromEntries(records(field.table)
        .filter(item => !item.archived_at || item.id === current)
        .map(item => [item.id, field.table === 'finance_buckets' ? item.account_name + ' · ' + item.name : item[field.title]]));
      const placeholder = element('option', '', field.required ? 'Choose one' : 'None');
      placeholder.value = '';
      input.append(placeholder);
    }
    for (const [value,text] of Object.entries(options)) {
      const option = element('option','',text);
      option.value = value;
      input.append(option);
    }
  } else {
    input = element(field.type === 'textarea' ? 'textarea' : 'input');
    if (field.type !== 'textarea') input.type = field.type;
    if (field.min !== undefined) input.min = field.min;
    if (field.max !== undefined) input.max = field.max;
    if (field.step !== undefined) input.step = field.step;
    if (field.maxLength !== undefined) input.maxLength = field.maxLength;
  }
  input.name = field.key;
  if (field.type === 'checkbox') input.checked = Boolean(current);
  input.required = !!field.required;
  if (current !== undefined && current !== null) {
    input.value = field.type === 'datetime-local' && row ? localDateTime(current) :
      field.type === 'time' ? String(current).slice(0,5) : current;
  }
  label.append(input);
  if (field.suggestions) {
    const list = element('datalist');
    list.id = 'edit-options-' + field.key;
    input.setAttribute('list',list.id);
    for (const value of new Set([...field.suggestions,...records('habits').map(habit=>habit.category)])) {
      const option = element('option');
      option.value = value;
      list.append(option);
    }
    label.append(list);
  }
  return label;
}
function openEditor(table,row,context = {}) {
  const feature = features[table];
  context = {...context,defaults:{...context.defaults}};
  if (feature.fields.some(field => field.key === 'area')) {
    context.defaults.area ??= state.area === 'all' ? 'personal' : state.area;
  }
  editor = {table,row,feature,parentValues:row ? {} : context.parentValues || {}};
  $('#edit-title').textContent = (row ? 'Edit ' : 'Add ') + feature.singular;
  $('#edit-status').textContent = '';
  $('#fields').replaceChildren(...feature.fields.map(field => fieldInput(field,row,context)));
  if (table === 'students') {
    editor.studentId = row?.id || crypto.randomUUID();
    const courses = records('courses').filter(course=>!course.archived_at);
    const enrolled = records('student_enrollments').filter(item=>item.student_id===row?.id && item.is_active);
    const fieldset = element('fieldset','student-course-fields');
    fieldset.append(element('legend','','Course enrollments'));
    editor.courseIds = courses.map(course=>course.id);
    for (const course of courses) {
      const check = element('input');
      check.type = 'checkbox';
      check.name = 'enrolled_courses';
      check.value = course.id;
      check.checked = enrolled.some(item=>item.course_id===course.id);
      const label = element('label','check');
      label.append(check,course.title);
      fieldset.append(label);
    }
    if (!courses.length) fieldset.append(element('p','meta','Create a course in Curriculum Builder, then edit this student to enroll them.'));
    $('#fields').append(fieldset);
  }
  if (feature.conflict && !row && !['dev_workspace','student_notepads'].includes(table)) {
    $('#fields').append(element('p','dialog-tip','Saving the same date' +
      (table === 'language_study' ? ' and language' : '') + ' updates that entry.'));
  }
  if (table === 'replacement_classes') {
    const form = $('#edit-form');
    form.elements.student_id.addEventListener('change', () => {
      const student = get('students',form.elements.student_id.value);
      if (student) form.elements.student_name.value = student.name;
    });
  }
  $('#editor').classList.toggle('orbit-student-editor',table === 'students');
  $('#editor').showModal();
}
$('#cancel-edit').addEventListener('click', () => $('#editor').close());
$('#editor').addEventListener('close', () => { editor = null; });
$('#edit-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!editor || state.writing) return;
  const currentEditor = editor;
  const {table,row,feature,parentValues,studentId,courseIds} = currentEditor;
  const form = event.currentTarget;
  const submit = form.querySelector('[type=submit]');
  const formData = new FormData(form);
  try {
    const values = Object.fromEntries(feature.fields.map(field => {
      if (field.type === 'checkbox') return [field.key,formData.has(field.key)];
      const raw = (formData.get(field.key) ?? '').trim();
      if (!raw && field.required) throw new Error('Enter ' + field.label.toLowerCase() + '.');
      if (field.type === 'datetime-local') return [field.key,malaysiaTimestamp(raw)];
      if (field.type === 'number') return [field.key,raw ? Number(raw) : null];
      if (field.type === 'date' || field.type === 'select' || field.type === 'url') return [field.key,raw || null];
      return [field.key,raw];
    }));
    if (table === 'calendar_events' && values.all_day) {
      const startDay = formData.get('starts_at').slice(0,10);
      const endDay = formData.get('ends_at').slice(0,10);
      if (endDay < startDay) throw new Error('Choose an end date on or after the start date.');
      values.starts_at = malaysiaTimestamp(startDay + 'T00:00');
      values.ends_at = malaysiaTimestamp(shiftDay(endDay,1) + 'T00:00');
    }
    if (table === 'calendar_events' && values.ends_at <= values.starts_at) throw new Error('Choose an end time after the start.');
    if (table === 'teaching_classes' && values.end_time <= values.start_time) throw new Error('Choose an end time after the start.');
    if (table === 'weekly_experiments' && monday(values.week_start) !== values.week_start) throw new Error('Pick a Monday for the week.');
    if (table === 'replacement_classes') {
      const start = values.scheduled_start_at;
      const end = values.scheduled_end_at;
      if (Boolean(start) !== Boolean(end) || start && end <= start || values.status === 'scheduled' && !start) {
        throw new Error('Enter both replacement times in order when scheduling.');
      }
    }
    if (table === 'travel_trips' && values.ends_on < values.starts_on) throw new Error('Choose an end date on or after the first day.');
    if (table === 'hub_vision_items' && values.image_url && !/^https:\/\//i.test(values.image_url)) throw new Error('Use an HTTPS image URL.');
    if (values.month_start && !values.month_start.endsWith('-01')) throw new Error('Use the first day of the budget month.');
    if (table === 'finance_entries') {
      const {kind,from_bucket_id:from,to_bucket_id:to} = values;
      const valid = {
        salary: !from && to && values.payday_month?.endsWith('-01'),
        extra_pay: !from && to,
        expense: from && !to,
        transfer: from && to && from !== to,
        adjustment: Boolean(from) !== Boolean(to)
      };
      if (!valid[kind]) throw new Error({
        salary:'Choose a receiving account and the first day of an existing payday plan month.',
        extra_pay:'Choose only the receiving account.',
        expense:'Choose only the account used to pay.',
        transfer:'Choose two different accounts or pots.',
        adjustment:'Choose From to reduce a balance or To to increase it.'
      }[kind]);
    }
    submit.disabled = true;
    $('#edit-status').textContent = 'Saving…';
    let saved = await mutate({
      table,row,values:{...(studentId ? {id:studentId} : {}),...parentValues,...(feature.prepare ? feature.prepare(values,row) : values)},
      conflict:studentId && !row ? 'id' : feature.conflict
    });
    if (saved && studentId && editor === currentEditor) {
      const selected = new Set(formData.getAll('enrolled_courses'));
      const existing = records('student_enrollments').filter(item=>item.student_id===studentId);
      const changes = courseIds.flatMap(course_id=>{
        const is_active = selected.has(course_id);
        const enrollment = existing.find(item=>item.course_id===course_id);
        return is_active === Boolean(enrollment?.is_active) ? [] : [{student_id:studentId,course_id,is_active}];
      });
      if (changes.length) saved = await mutate({
        table:'student_enrollments',values:changes,conflict:'student_id,course_id'
      });
      if (saved && editor === currentEditor) {
        state.studentId = studentId;
        state.studentSearch = '';
        render();
      }
    }
    if (editor !== currentEditor) return;
    if (saved && $('#editor').open) $('#editor').close();
    else if ($('#editor').open) $('#edit-status').textContent = state.error || 'Save interrupted. Try again.';
  } catch (error) {
    $('#edit-status').textContent = errorMessage(error);
  } finally {
    submit.disabled = false;
  }
});

function badge(text, style = '') {
  return element('span','tag ' + style,text);
}
function heading(title, icon, style, action) {
  const identity = group('inline',element('span','icon ' + style,icon),element('h3','',title));
  identity.firstChild.setAttribute('aria-hidden','true');
  const head = group('card-heading',identity);
  if (action) head.append(action);
  return head;
}
function card(title,icon,style = '',action) {
  const section = element('section','card');
  section.append(heading(title,icon,style,action));
  return section;
}
function addButton(table, context) {
  const node = button('+ Add', () => openEditor(table,null,context),'primary');
  node.setAttribute('aria-label','Add ' + features[table].singular);
  return node;
}
function taskToggle(row) {
  const complete = row.status !== 'completed';
  return button(complete ? 'Done' : 'Reopen', () => mutate({table:'tasks',row,values:{
    status:complete ? 'completed' : 'todo', completed_at:complete ? new Date().toISOString() : null
  }}));
}
function paintTaskReminder(tag) {
  const urgent = tag.dataset.trigger && Date.parse(tag.dataset.trigger) <= Date.now();
  tag.classList.toggle('alert',Boolean(urgent));
  tag.textContent = urgent ? 'Due now' : tag.dataset.status;
}
function rowView(table,row,{tools = [], deleteEntry = true} = {}) {
  const feature = features[table];
  const content = group('',element('strong','',feature.label(row,get)));
  if (row.area) content.append(badge(areas[row.area],row.area));
  if (table === 'tasks') {
    const status = badge(taskStatus[row.status],row.status === 'completed' ? 'done' : '');
    if (row.status !== 'completed') {
      const times = [row.remind_at,row.due_at].filter(Boolean).map(value=>Date.parse(value));
      if (times.length) {
        status.dataset.trigger = new Date(Math.min(...times)).toISOString();
        status.dataset.status = taskStatus[row.status];
        paintTaskReminder(status);
      }
    }
    content.append(status);
    if (row.priority) {
      const stars = badge('★'.repeat(row.priority));
      stars.setAttribute('aria-label',row.priority + ' priority stars');
      content.append(stars);
    }
    tools = [taskToggle(row),...tools];
  }
  if (table === 'replacement_classes') content.append(badge(replacementStatus[row.status],
    row.status === 'needs_rescheduling' ? 'alert' : row.status === 'completed' ? 'done' : ''));
  if (table === 'learning_radar') {
    content.append(badge(radarStatus[row.status],row.status === 'applied' ? 'done' : ''));
    if (row.url && /^https?:\/\//i.test(row.url)) {
      const anchor = element('a','tag','Open resource');
      anchor.href = row.url;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      content.append(anchor);
    }
  }
  for (const detail of feature.details(row,get).filter(Boolean)) content.append(element('p','meta',detail));
  const edit = button('Edit',()=>openEditor(table,row));
  edit.setAttribute('aria-label','Edit ' + feature.label(row,get));
  const controls = group('controls',...tools,edit);
  if (deleteEntry) {
    const remove = button('Delete',()=>removeRow(table,row),'quiet danger');
    remove.setAttribute('aria-label','Delete ' + feature.label(row,get));
    controls.append(remove);
  }
  return group('row' + (row.status === 'completed' && table === 'tasks' ? ' completed' : ''),content,controls);
}
function addRows(section,table,rows,options) {
  if (!rows.length) section.append(element('p','empty',features[table].empty));
  else for (const row of rows) section.append(rowView(table,row,options?.(row)));
}
function listCard(table,rows = newest(records(table)),style = '',context,options) {
  const {title,icon} = features[table];
  const section = card(title,icon,style,addButton(table,context));
  addRows(section,table,rows,options);
  return section;
}

function renderPinned() {
  const focus = $('#focus');
  focus.replaceChildren(heading('Top 3 today','✦','rose'));
  const daily = records('daily_focus').filter(row => row.focus_date === today());
  for (let slot = 1; slot <= 3; slot++) {
    const pin = daily.find(row => row.slot === slot);
    const selected = get('tasks',pin?.task_id);
    const label = element('label','','Focus ' + slot);
    const select = element('select');
    const placeholder = element('option','','Choose a task');
    placeholder.value = '';
    select.append(placeholder);
    const assigned = new Set(daily.filter(row => row.slot !== slot).map(row => row.task_id));
    for (const task of newest(records('tasks'))) {
      if (assigned.has(task.id) || task.status === 'completed' && task.id !== selected?.id) continue;
      const option = element('option','',(task.status === 'completed' ? '✓ ' : '') + task.title);
      option.value = task.id;
      select.append(option);
    }
    select.value = selected?.id || '';
    select.addEventListener('change',async () => {
      select.disabled = true;
      const saved = await mutate({
        table:'daily_focus',row:pin,remove:!select.value && !!pin,
        values:{focus_date:today(),slot,task_id:select.value}
      });
      if (!saved) select.value = selected?.id || '';
      select.disabled = false;
    });
    label.append(select);
    const line = group('row',label);
    label.style.flex = '1';
    if (selected) line.append(taskToggle(selected));
    focus.append(line);
  }

  const capture = $('#capture');
  const captureForm = element('form','capture-box');
  const input = element('textarea');
  input.setAttribute('aria-label','Brain dump');
  input.placeholder = 'What’s on your mind?';
  input.required = true;
  input.value = captureDraft;
  input.addEventListener('input',() => { captureDraft = input.value; });
  const captureButton = element('button','primary','Save thought');
  captureButton.type = 'submit';
  captureForm.append(input,captureButton);
  captureForm.addEventListener('submit', async event => {
    event.preventDefault();
    const content = input.value.trim();
    if (!content || state.writing) return;
    const draft = input.value;
    captureButton.disabled = true;
    if (await mutate({table:'brain_dump',values:{content}})) {
      if (captureDraft === draft) captureDraft = '';
      renderPinned();
    }
    captureButton.disabled = false;
  });
  capture.replaceChildren(heading('Brain dump','✎','rose'),captureForm);
  const captures = newest(records('brain_dump'));
  if (captures.length) {
    const details = element('details');
    details.open = state.capturesOpen || false;
    details.addEventListener('toggle',() => { if (details.isConnected) state.capturesOpen = details.open; });
    const pending = captures.filter(row=>!row.processed_at).length;
    details.append(element('summary','muted',pending + ' unprocessed · ' + captures.length + ' saved'));
    addRows(details,'brain_dump',captures,row=>({
      tools:[button(row.processed_at ? 'Restore' : 'Mark processed',() => mutate({
        table:'brain_dump',row,values:{processed_at:row.processed_at ? null : new Date().toISOString()}
      }))]
    }));
    capture.append(details);
  }
}

function section(title, ...cards) {
  const block = element('section');
  block.append(element('h2','section-title',title),group('cards',...cards));
  return block;
}
function calendarCard() {
  const selected = state.calendarDay;
  const isWeek = state.calendarMode === 'week';
  const month = selected.slice(0,7);
  const monthStart = month + '-01';
  const monthDate = atDate(monthStart);
  const weekStart = monday(selected);
  const nextMonth = new Date(Date.UTC(monthDate.getUTCFullYear(),monthDate.getUTCMonth()+1,1));
  const weekCount = Math.ceil((atDate(dateKey(nextMonth)) - atDate(monday(monthStart))) / (7 * 86400000));
  const first = isWeek ? weekStart : monday(monthStart);
  const events = [...areaRows('calendar_events')].sort((a,b)=>a.starts_at.localeCompare(b.starts_at));
  const eventsByDay = day => events.filter(event => localDateTime(event.starts_at).slice(0,10) <= day &&
    localDateTime(Date.parse(event.ends_at) - 1).slice(0,10) >= day);
  const cardNode = card('Calendar','▦','',addButton('calendar_events',{day:selected}));
  cardNode.classList.add('wide');
  const navigate = delta => {
    state.calendarDay = isWeek ? shiftDay(selected,delta * 7) :
      dateKey(new Date(Date.UTC(monthDate.getUTCFullYear(),monthDate.getUTCMonth()+delta,1)));
    render();
  };
  const modes = group('tabs');
  for (const mode of ['month','week']) {
    const control = button(mode === 'month' ? 'Month' : 'Week',() => {
      state.calendarMode = mode;
      render();
    });
    control.setAttribute('aria-pressed',String(mode === state.calendarMode));
    modes.append(control);
  }
  cardNode.append(group('calendar-head',
    group('controls',button('Previous',()=>navigate(-1)),element('strong','',isWeek ?
      formatDay(weekStart) + ' – ' + formatDay(shiftDay(weekStart,6)) :
      monthDate.toLocaleDateString('en-MY',{timeZone:'UTC',month:'long',year:'numeric'})),
    button('Next',()=>navigate(1))),
    group('controls',button('Today',()=>{state.calendarDay = today();render();}),modes)));
  const grid = group('calendar-grid');
  for (const weekday of Object.values(weekdays)) grid.append(element('span','weekday',weekday.slice(0,3)));
  for (let index = 0; index < (isWeek ? 7 : weekCount * 7); index++) {
    const day = shiftDay(first,index);
    const count = eventsByDay(day).length;
    const control = button(String(Number(day.slice(-2))),() => {
      state.calendarDay = day;
      render();
      $('#sections').querySelector('[data-calendar-day="' + day + '"]')?.focus();
    },'day' + (day === today() ? ' today' : '') + (day.slice(0,7) !== month ? ' out' : ''));
    control.dataset.calendarDay = day;
    control.setAttribute('aria-pressed',String(day === selected));
    control.setAttribute('aria-label',formatDay(day) + ', ' + count + ' events');
    if (count) control.append(element('small','',count + (count === 1 ? ' event' : ' events')));
    grid.append(control);
  }
  const agenda = group('day-list',element('strong','',formatDay(selected)));
  addRows(agenda,'calendar_events',eventsByDay(selected));
  cardNode.append(grid,agenda);
  return cardNode;
}

function habitRow(habit, period, checked) {
  const control = element('input');
  control.type = 'checkbox';
  control.className = 'habit-check';
  control.id = 'habit-check-' + habit.id;
  control.checked = checked;
  control.disabled = state.writing;
  control.addEventListener('change',async () => {
    const focused = document.activeElement === control;
    const saved = await mutate({
      table:'habit_checkoffs',
      values:{habit_id:habit.id,cadence:habit.cadence,period_start:period,checked:control.checked},
      conflict:'habit_id,cadence,period_start'
    });
    if (!saved) control.checked = checked;
    if (focused && document.activeElement === document.body) document.getElementById(control.id)?.focus();
  });
  const text = element('label','check');
  text.append(control,element('span','',habit.name));
  const edit = button('Edit',()=>openEditor('habits',habit));
  edit.setAttribute('aria-label','Edit ' + habit.name);
  const remove = button('Delete',()=>{
    if (window.confirm('Delete this habit and its check-off history?')) {
      void mutate({table:'habits',row:habit,remove:true});
    }
  },'quiet danger');
  remove.setAttribute('aria-label','Delete ' + habit.name);
  return group('row habit-row',text,group('controls',edit,remove));
}

function habitPeriod(cadence, period, title, subtitle) {
  const habits = records('habits').filter(habit=>habit.cadence === cadence)
    .sort((a,b)=>a.created_at.localeCompare(b.created_at) || a.name.localeCompare(b.name));
  const checked = new Set(records('habit_checkoffs').filter(row=>
    row.cadence === cadence && row.period_start === period && row.checked).map(row=>row.habit_id));
  const count = habits.filter(habit=>checked.has(habit.id)).length;
  const block = element('section','habit-period');
  const progress = element('progress','habit-progress');
  progress.max = habits.length || 1;
  progress.value = count;
  progress.setAttribute('aria-label',title + ' habits completed');
  progress.setAttribute('aria-valuetext',count + ' of ' + habits.length + ' complete');
  block.append(group('habit-period-heading',element('h4','',title),
    element('span','habit-count',count + ' of ' + habits.length + ' complete')),
    element('p','muted',subtitle),progress);
  if (!habits.length) block.append(element('p','empty','No ' + habitCadences[cadence].toLowerCase() + ' habits yet.'));
  const categories = new Map();
  for (const habit of habits) {
    if (!categories.has(habit.category)) categories.set(habit.category,[]);
    categories.get(habit.category).push(habit);
  }
  for (const [category,items] of categories) {
    block.append(element('h5','habit-category',category),
      ...items.map(habit=>habitRow(habit,period,checked.has(habit.id))));
  }
  return block;
}
function habitCard() {
  const day = today();
  const week = monday(day);
  const {title,icon} = features.habits;
  if (state.data.habits === null || state.data.habit_checkoffs === null) {
    const setupCard = card(title,icon,'rose');
    setupCard.classList.add('wide');
    setupCard.append(element('p','muted','Run the Habit & Routine Builder migration in Supabase, then tap Sync now.'));
    return setupCard;
  }
  const node = card(title,icon,'rose',addButton('habits'));
  node.classList.add('wide');
  node.append(group('habit-periods',
    habitPeriod('daily',day,'Today',formatDay(day)),
    habitPeriod('weekly',week,'This week',formatDay(week) + ' – ' + formatDay(shiftDay(week,6)))));
  return node;
}
function languageCard() {
  const rows = descending(records('language_study'),'study_date');
  const totals = new Map();
  for (const row of rows) totals.set(row.study_date,(totals.get(row.study_date) || 0) + row.minutes);
  let cursor = today();
  if ((totals.get(cursor) || 0) < 10) cursor = shiftDay(cursor,-1);
  let streak = 0;
  while ((totals.get(cursor) || 0) >= 10) {
    streak++;
    cursor = shiftDay(cursor,-1);
  }
  const node = card('Language learning','文','rose',addButton('language_study'));
  node.append(element('p','metric',streak + (streak === 1 ? ' day' : ' days')),
    element('p','muted',(totals.get(today()) || 0) + ' / 10 min today'));
  addRows(node,'language_study',rows);
  return node;
}
function personalSection() {
  const month = today().slice(0,7);
  const expenses = descending(records('expenses'),'expense_date').filter(row=>row.expense_date.startsWith(month));
  const expenseCard = card('Expenses','◈','rose',addButton('expenses'));
  // Sum integer sen so repeated decimal amounts don’t accumulate rounding errors.
  const total = expenses.reduce((sum,row)=>sum + Math.round(Number(row.amount_myr) * 100),0);
  expenseCard.append(element('p','metric',myr(total / 100)),element('p','muted',
    atDate(month + '-01').toLocaleDateString('en-MY',{timeZone:'UTC',month:'long',year:'numeric'})));
  addRows(expenseCard,'expenses',expenses);
  const weights = descending(records('weight_logs'),'log_date');
  const weightCard = card('Weight trend','∿','rose',addButton('weight_logs'));
  if (weights.length && window.Chart) {
    const canvas = element('canvas');
    canvas.id = 'weight-chart';
    canvas.setAttribute('aria-label','Weight trend in kilograms. Individual entries are listed below.');
    canvas.setAttribute('role','img');
    weightCard.append(group('chart',canvas));
  }
  addRows(weightCard,'weight_logs',weights);
  const archive=element('details','card wide');
  archive.append(element('summary','','Original expense tracker'),expenseCard);
  return section('Wellness',habitCard(),weightCard,listCard('wellness_milestones'),archive);
}
function drawWeightChart() {
  const canvas = $('#weight-chart');
  if (!canvas) return;
  const data = descending(records('weight_logs'),'log_date').reverse();
  chart = new window.Chart(canvas,{
    type:'line',
    data:{labels:data.map(row=>formatDay(row.log_date)),datasets:[{
      label:'Weight (kg)',data:data.map(row=>Number(row.weight_kg)),borderColor:'#be185d',
      backgroundColor:'#f472b628',fill:true,tension:.32,pointRadius:3
    }]},
    options:{responsive:true,maintainAspectRatio:false,animation:false,
      plugins:{legend:{display:false}},scales:{y:{title:{display:true,text:'kg'}}}}
  });
}

function teachingWeek(selected = state.calendarDay) {
  const start = monday(selected);
  const end = shiftDay(start,6);
  const classes = records('teaching_classes').flatMap(row=>{
    const day = shiftDay(start,row.weekday - 1);
    if (row.active_from && day < row.active_from || row.active_until && day > row.active_until) return [];
    return [{row,day,time:malaysiaTimestamp(day + 'T' + row.start_time.slice(0,5)),
      key:'regular_class_id'}];
  });
  const replacements = records('replacement_classes').flatMap(row=>{
    if (!row.scheduled_start_at || row.status === 'needs_rescheduling') return [];
    const day = localDateTime(row.scheduled_start_at).slice(0,10);
    return day >= start && day <= end ?
      [{row,day,time:row.scheduled_start_at,key:'replacement_class_id'}] : [];
  });
  return {start,end,classes,replacements};
}
function checklistCard(week) {
  const node = card('Pre-class checklist','✓','blue',addButton('pre_class_checklist_items'));
  const lessons = [...week.classes,...week.replacements].sort((a,b)=>Date.parse(a.time)-Date.parse(b.time));
  const selected = lessons.find(lesson=>lesson.row.id === state.lesson) || lessons[0];
  const items = active('pre_class_checklist_items').sort((a,b)=>a.sort_order-b.sort_order);
  if (selected) {
    const label = element('label','','Lesson');
    const select = element('select');
    for (const lesson of lessons) {
      const title = lesson.row.title || lesson.row.student_name + ' · Replacement';
      const option = element('option','',formatDay(lesson.day) + ' · ' + localDateTime(lesson.time).slice(11) + ' · ' + title);
      option.value = lesson.row.id;
      select.append(option);
    }
    select.value = selected.row.id;
    select.addEventListener('change',()=>{state.lesson = select.value;render();});
    label.append(select);
    node.append(label);
  } else {
    node.append(element('p','empty','Add a regular or scheduled replacement class to check off items for a lesson.'));
  }
  if (!items.length) node.append(element('p','empty',features.pre_class_checklist_items.empty));
  for (const item of items) {
    const content = element('label','check');
    if (selected) {
      const existing = records('pre_class_checklist_checks').find(row => row.item_id === item.id &&
        row[selected.key] === selected.row.id && Date.parse(row.lesson_start_at) === Date.parse(selected.time));
      const checkbox = element('input');
      checkbox.type = 'checkbox';
      checkbox.checked = !!existing;
      checkbox.addEventListener('change',async () => {
        checkbox.disabled = true;
        const saved = await mutate({table:'pre_class_checklist_checks',row:existing,remove:!!existing,
          values:{item_id:item.id,[selected.key]:selected.row.id,lesson_start_at:selected.time}});
        if (!saved) checkbox.checked = !!existing;
        checkbox.disabled = false;
      });
      content.append(checkbox);
    }
    content.append(item.label);
    node.append(group('row',content,group('controls',
      button('Edit',()=>openEditor('pre_class_checklist_items',item)),
      button('Archive',()=>mutate({table:'pre_class_checklist_items',row:item,
        values:{archived_at:new Date().toISOString()}})))));
  }
  return node;
}
function timetableCards() {
  const week = teachingWeek(state.teachingDay || today());
  const timetable = card('Weekly timetable','▦','rose',
    button('Add class',()=>openEditor('teaching_classes',null),'primary'));
  timetable.classList.add('teaching-week','wide');
  const weekMove = (day,id) => {
    state.teachingDay = day;
    render();
    document.getElementById(id)?.focus();
  };
  const controls = [
    ['Previous',shiftDay(week.start,-7),'teaching-previous'],
    ['This week',today(),'teaching-current'],
    ['Next',shiftDay(week.start,7),'teaching-next-week']
  ].map(([label,day,id])=>{
    const control=button(label,()=>weekMove(day,id));
    control.id=id;
    return control;
  });
  timetable.append(group('teaching-week-heading',
    element('strong','',formatDay(week.start)+' – '+formatDay(week.end)),group('controls',...controls)));
  const lessons = [
    ...week.classes.map(item=>({...item,table:'teaching_classes'})),
    ...week.replacements.map(item=>({...item,table:'replacement_classes'}))
  ].sort((a,b)=>Date.parse(a.time)-Date.parse(b.time));
  for (const day of new Set(lessons.map(item=>item.day))) {
    const lane=element('section','teaching-day-lane');
    const label=atDate(day).toLocaleDateString('en-MY',{timeZone:'UTC',weekday:'long',day:'numeric',month:'short'});
    lane.append(element('h4','',label));
    for(const item of lessons.filter(lesson=>lesson.day===day)){
      const replacement=item.table==='replacement_classes';
      const title=replacement ? item.row.student_name : item.row.title;
      lane.append(group('row',
        group('',element('p','meta',localDateTime(item.time).slice(11)),
          button(title,()=>openEditor(item.table,item.row),'quiet teaching-lesson-title')),
        badge(replacement ? replacementStatus[item.row.status]+' replacement' : 'Regular class',
          replacement ? 'alert' : 'teaching')));
    }
    timetable.append(lane);
  }
  if (!lessons.length) timetable.append(element('p','empty','No regular or replacement classes scheduled this week.'));
  const outOfWeek = records('teaching_classes').filter(row=>!week.classes.some(item=>item.row.id===row.id));
  if (outOfWeek.length) {
    const details = element('details');
    details.append(element('summary','muted','Other recurring classes'));
    addRows(details,'teaching_classes',outOfWeek);
    timetable.append(details);
  }

  const replacements = descending(records('replacement_classes'),'missed_date')
    .sort((a,b)=>Object.keys(replacementStatus).indexOf(a.status)-Object.keys(replacementStatus).indexOf(b.status));
  const manager=card('Replacements','↻','rose',
    button('Add replacement',()=>openEditor('replacement_classes',null),'primary'));
  manager.classList.add('teaching-replacements');
  const filter=element('select');
  for(const [value,label] of Object.entries({all:'All statuses',...replacementStatus})){
    const option=element('option','',label);
    option.value=value;
    filter.append(option);
  }
  filter.value=state.replacementFilter;
  filter.id='teaching-replacement-filter';
  filter.addEventListener('change',()=>{
    state.replacementFilter=filter.value;
    render();
    document.getElementById(filter.id)?.focus();
  });
  const label=element('label','','Filter replacements');label.append(filter);
  manager.append(label);
  const visible=replacements.filter(row=>state.replacementFilter==='all' || row.status===state.replacementFilter);
  if(visible.length) addRows(manager,'replacement_classes',visible);
  else manager.append(element('p','empty','No replacements match this view.'));
  const checklist=checklistCard(week);
  checklist.classList.add('teaching-preclass');
  return [timetable,manager,checklist];
}
function legacyStudentCards() {
  const roster = listCard('students',active('students'),'blue',undefined,row=>({
    deleteEntry:false,
    tools:[
      button('Log lesson',()=>openEditor('student_lesson_notes',null,{defaults:{student_id:row.id}})),
      button(state.roster === row.id ? 'All notes' : 'View notes',()=>{state.roster = state.roster === row.id ? '' : row.id;render();}),
      button('Archive',()=>mutate({table:'students',row,values:{archived_at:new Date().toISOString()}}))
    ]
  }));
  const archived = newest(records('students')).filter(row=>row.archived_at);
  if (archived.length) {
    const details = element('details');
    details.append(element('summary','muted','Archived students'));
    addRows(details,'students',archived,row=>({deleteEntry:false,tools:[
      button('Restore',()=>mutate({table:'students',row,values:{archived_at:null}})),
      button('Delete student',()=>deleteStudent(row),'quiet danger')
    ]}));
    roster.append(details);
  }
  const notes = descending(records('student_lesson_notes'),'lesson_date').filter(row=>!state.roster || row.student_id === state.roster);
  const notesCard = listCard('student_lesson_notes',notes,'blue',{defaults:{student_id:state.roster}});
  if (state.roster) notesCard.append(button('Show notes for all students',()=>{state.roster = '';render();}));
  return [roster,notesCard];
}

function curriculumChildren(table,key,id) {
  return records(table).filter(row=>row[key]===id)
    .sort((a,b)=>a.position-b.position || a.title.localeCompare(b.title));
}

function curriculumCards() {
  const builder = card('Curriculum Builder','✦','rose',button('Add course',()=>openEditor('courses',null),'primary'));
  builder.classList.add('wide','orbit-builder');
  function branch(table,row,childTable,parents) {
    const node = element('section','orbit-branch curriculum-'+table);
    const add = childTable && button('Add ' + features[childTable].singular,()=>{
      const children = curriculumChildren(childTable,Object.keys(parents).at(-1),row.id);
      openEditor(childTable,null,{parentValues:parents,defaults:{position:(children.at(-1)?.position ?? -1)+1}});
    });
    const line = rowView(table,row,{tools:add ? [add] : []});
    node.append(line);
    return node;
  }
  for (const course of records('courses')) {
    const courseNode = branch('courses',course,'course_modules',{course_id:course.id});
    for (const module of curriculumChildren('course_modules','course_id',course.id)) {
      const moduleNode = branch('course_modules',module,'course_lessons',{course_id:course.id,module_id:module.id});
      for (const lesson of curriculumChildren('course_lessons','module_id',module.id)) {
        const lessonNode = branch('course_lessons',lesson,'lesson_tracks',{course_id:course.id,lesson_id:lesson.id});
        for (const track of curriculumChildren('lesson_tracks','lesson_id',lesson.id)) {
          lessonNode.append(branch('lesson_tracks',track));
        }
        moduleNode.append(lessonNode);
      }
      courseNode.append(moduleNode);
    }
    builder.append(courseNode);
  }
  if (!records('courses').length) builder.append(element('p','empty','Add a course to build your curriculum.'));
  return [builder];
}

async function deleteStudent(student) {
  const confirmed = window.confirm('Permanently delete '+student.name+
    ' and their progress, attendance, notes, reminders and linked replacements?');
  if (confirmed) await mutate({table:'students',rpc:'delete_hub_student',
    values:{target_student_id:student.id}});
}

function studentCards() {
  const students = active('students');
  const student = students.find(row=>row.id===state.studentId) || students[0];
  const roster = card('Students','♧','');
  roster.classList.add('teaching-roster-card');
  const search = element('input');
  search.type = 'search';
  search.placeholder = 'Search students';
  search.setAttribute('aria-label','Search students');
  search.value = state.studentSearch;
  const list = group('orbit-roster');
  function populate() {
    const query = search.value.trim().toLowerCase();
    list.replaceChildren();
    for (const row of students.filter(item=>item.name.toLowerCase().includes(query))) {
      const choose = button(row.name,()=>{
        state.studentId = row.id;
        state.studentCourse = '';
        state.studentPanel = 'Progress';
        render();
        document.getElementById('student-' + row.id)?.focus();
      },'quiet');
      choose.id = 'student-' + row.id;
      choose.setAttribute('aria-pressed',String(row.id===student?.id));
      list.append(choose);
    }
    if (!list.children.length) list.append(element('p','empty','No students found.'));
  }
  search.addEventListener('input',()=>{state.studentSearch=search.value;populate();});
  populate();
  const addStudent=button('Add student',()=>openEditor('students',null),'primary');
  roster.append(search,list,addStudent);
  const dashboard = group('wide orbit-dashboard',roster);
  if (!student) {
    const welcome=card('Your classroom','✦','rose');
    welcome.append(element('p','empty','Add a student to start tracking lessons and progress.'));
    dashboard.append(welcome);
    const archived = element('details','card wide');
    archived.append(element('summary','','Lesson notes and archived students'),group('cards',...legacyStudentCards()));
    return [dashboard,archived];
  }
  const studentActions = group('controls',
    button('Edit student',()=>openEditor('students',student)),
    button('Delete student',()=>deleteStudent(student),'quiet danger'));
  const panel = card(student.name,'✦','rose',studentActions);
  panel.classList.add('teaching-profile');
  const profileDetails=[student.subject,student.level].filter(Boolean);
  if(profileDetails.length) panel.append(element('p','meta',profileDetails.join(' · ')));
  const week=teachingWeek(today());
  const next=[...week.classes,...week.replacements].filter(item=>item.row.student_id===student.id && Date.parse(item.time)>=Date.now())
    .sort((a,b)=>Date.parse(a.time)-Date.parse(b.time))[0];
  if(next) panel.append(group('teaching-next',element('strong','','Next this week'),
    element('p','meta',formatDay(next.day)+' · '+localDateTime(next.time).slice(11)+' · '+(next.row.title || 'Replacement class'))));
  const courses = records('courses').filter(row=>!row.archived_at);
  const enrollment = records('student_enrollments').filter(row=>row.student_id===student.id);
  const enrolled = courses.filter(course=>enrollment.some(row=>row.course_id===course.id && row.is_active));
  const course = enrolled.find(row=>row.id===state.studentCourse) || enrolled[0];
  const settings = element('details','orbit-enroll');
  settings.append(element('summary','','Course enrollments'));
  for (const item of courses) {
    const row = enrollment.find(entry=>entry.course_id===item.id);
    const check = element('input');
    check.type='checkbox';
    check.checked=!!row?.is_active;
    check.addEventListener('change',async ()=>{
      check.disabled=true;
      const saved=await mutate({table:'student_enrollments',row,values:{
        student_id:student.id,course_id:item.id,is_active:check.checked},conflict:'student_id,course_id'});
      if (!saved) check.checked=!!row?.is_active;
      check.disabled=false;
      const current=document.querySelector('.orbit-enroll');
      if(current) current.open=true;
    });
    const label=element('label','check');
    label.append(check,item.title);
    settings.append(label);
  }
  panel.append(settings);
  const sessions = descending(records('student_sessions').filter(row=>row.student_id===student.id),'session_date');
  if (course) {
    const select=element('select');
    const label=element('label','','Active course');
    for (const item of enrolled) {
      const option=element('option','',item.title);
      option.value=item.id;
      select.append(option);
    }
    select.value=course.id;
    select.addEventListener('change',()=>{state.studentCourse=select.value;render();});
    label.append(select);
    panel.append(label);
  }
  const history=card('Class history','▦','blue',course && button('Log session',()=>editStudentSession(student,course)));
  const filter=element('select');
  for(const [value,label] of [['all','All sessions'],['pending','Absences needing replacement']]){
    const option=element('option','',label);
    option.value=value;
    filter.append(option);
  }
  filter.setAttribute('aria-label','Filter class history');
  history.append(filter);
  const linked=new Set(sessions.map(row=>row.replaces_session_id));
  for (const row of sessions) {
    const info=group('',element('strong','',formatDay(row.session_date)),
      badge(sessionLabels[row.status],row.status==='absent'?'alert':'done'),
      element('p','meta',[get('courses',row.course_id)?.title,get('course_lessons',row.lesson_id)?.title].filter(Boolean).join(' · ')));
    if(row.note) info.append(element('p','',row.note));
    const entry=group('row',info,group('controls',
      button('Edit',()=>editStudentSession(student,get('courses',row.course_id),row)),
      button('Delete',()=>removeRow('student_sessions',row),'quiet danger')));
    history.append(entry);
    filter.addEventListener('change',()=>{entry.hidden=filter.value==='pending' && (row.status!=='absent' || linked.has(row.id));});
  }
  if(!sessions.length) history.append(element('p','empty','No sessions logged.'));
  const notes=getStudentNotes(student);
  const reminders=card('Reminders checklist','✓','blue',addButton('student_reminders',{parentValues:{student_id:student.id}}));
  for(const row of records('student_reminders').filter(item=>item.student_id===student.id)){
    const check=element('input');
    check.type='checkbox';
    check.checked=!!row.completed_at;
    check.addEventListener('change',async ()=>{
      if(!await mutate({table:'student_reminders',row,values:{completed_at:check.checked?new Date().toISOString():null}})) check.checked=!!row.completed_at;
    });
    const label=element('label','check');
    label.append(check,row.label);
    reminders.append(group('row',label,button('Delete',()=>removeRow('student_reminders',row),'quiet danger')));
  }
  const progress = course ? studentProgress(student,course,sessions) :
    element('p','empty','Enroll this student in a course to track lesson progress.');
  const studentViews = {Progress:progress, History:history, 'Notes & reminders':group('cards',notes,reminders)};
  const tabs = element('nav','tabs student-view-tabs');
  tabs.setAttribute('aria-label','Student profile views');
  for (const label of Object.keys(studentViews)) {
    const control = button(label,()=>{
      state.studentPanel=label;
      render();
      document.querySelector('.student-view-tabs [aria-pressed="true"]')?.focus();
    });
    control.setAttribute('aria-pressed',String(state.studentPanel===label));
    tabs.append(control);
  }
  panel.append(tabs);
  dashboard.append(group('orbit-stack',panel,studentViews[state.studentPanel]));
  const legacy=element('details','card wide');
  legacy.append(element('summary','','Lesson notes and archived students'),group('cards',...legacyStudentCards()));
  return [dashboard,legacy];
}

function studentProgress(student,course,sessions) {
  const progress=records('student_track_levels').filter(row=>row.student_id===student.id && row.course_id===course.id);
  const tracks=records('lesson_tracks').filter(row=>row.course_id===course.id);
  const total=tracks.reduce((sum,row)=>sum+row.level_count,0);
  const stats=group('orbit-stats',
    group('',element('p','meta','Levels complete'),element('strong','',progress.length+' / '+total)),
    group('',element('p','meta','Class sessions'),element('strong','',sessions.filter(row=>row.course_id===course.id).length)));
  const percent=total ? Math.round(progress.length/total*100) : 0;
  const meter=element('progress','student-progress-meter');
  meter.max=100;
  meter.value=percent;
  meter.setAttribute('aria-label','Course progress');
  const node=group('orbit-progress',stats,group('teaching-progress-caption',element('span','meta','Course progress'),element('strong','',percent+'%')),meter);
  if (!tracks.length) node.append(element('p','empty','Add tracks in Curriculum Builder to start recording levels.'));
  for(const module of curriculumChildren('course_modules','course_id',course.id)){
    const details=element('details','orbit-module');
    details.open=true;
    details.append(element('summary','',module.title));
    for(const lesson of curriculumChildren('course_lessons','module_id',module.id)){
      const lessonNode=group('orbit-lesson',element('h4','',lesson.title));
      for(const track of curriculumChildren('lesson_tracks','lesson_id',lesson.id)){
        const levels=group('orbit-levels');
        const completed=new Map(progress.filter(row=>row.track_id===track.id).map(row=>[row.level_number,row]));
        for(let number=1;number<=track.level_count;number++){
          const row=completed.get(number);
          const control=button(String(number),async ()=>{
            control.disabled=true;
            await mutate({table:'student_track_levels',row,remove:!!row,conflict:'student_id,track_id,level_number',
              values:{student_id:student.id,course_id:course.id,track_id:track.id,level_count:track.level_count,level_number:number}});
            control.disabled=false;
          },'orbit-level');
          control.setAttribute('aria-label',track.title+' level '+number);
          control.setAttribute('aria-pressed',String(!!row));
          levels.append(control);
        }
        lessonNode.append(group('orbit-track',element('p','',track.title),levels));
      }
      details.append(lessonNode);
    }
    node.append(details);
  }
  return node;
}

const sessionLabels={attended:'Attended',absent:'Absent',replacement:'Replacement'};

function editStudentSession(student,course,row) {
  if(!course) return;
  const lessons=records('course_lessons').filter(item=>item.course_id===course.id);
  if(!lessons.length){
    state.error='Add a lesson to '+course.title+' before logging a session.';
    renderStatus();
    return;
  }
  const otherLinks=new Set(records('student_sessions').filter(item=>item.id!==row?.id).map(item=>item.replaces_session_id));
  const absences=records('student_sessions').filter(item=>item.student_id===student.id &&
    item.course_id===course.id && item.status==='absent' && !otherLinks.has(item.id));
  openEditor('student_sessions',row,{parentValues:{student_id:student.id,course_id:course.id},
    defaults:{lesson_id:lessons[0].id},options:{replaces_session_id:{'':'None',
      ...Object.fromEntries(absences.map(item=>[item.id,formatDay(item.session_date)+' · '+(get('course_lessons',item.lesson_id)?.title || 'Lesson')]))},
      lesson_id:Object.fromEntries(lessons.map(item=>[item.id,(get('course_modules',item.module_id)?.title || '')+' · '+item.title]))}});
}

function getStudentNotes(student) {
  const row=records('student_notepads').find(item=>item.student_id===student.id);
  const notes=card('Sticky notepad','✎','blue',button('Edit notes',()=>openEditor('student_notepads',row,
    {parentValues:{student_id:student.id}})));
  notes.append(element('p','parking-note',row?.content || 'No notes yet.'));
  return notes;
}

function exportHubBackup() {
  const blob = new Blob([JSON.stringify({version:1,exported_at:new Date().toISOString(),
    tables:state.data},null,2)],{type:'application/json'});
  const url = URL.createObjectURL(blob);
  const link = element('a');
  link.href = url;
  link.download = 'roselynn-hub-' + today() + '.json';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function teachingSection() {
  const views = {
    students:['Student Tracker Dashboard',studentCards],
    curriculum:['Curriculum Builder',curriculumCards],
    timetable:['Timetable & Replacements',timetableCards]
  };
  const block = section('Teaching',...views[state.teachingView][1]());
  const nav = element('nav','tabs teaching-tabs');
  nav.setAttribute('aria-label','Teaching views');
  for (const [key,[label]] of Object.entries(views)) {
    const tab = button(label,()=>{
      state.teachingView = key;
      render();
      document.getElementById('teaching-view-' + key)?.focus();
    });
    tab.id = 'teaching-view-' + key;
    tab.setAttribute('aria-pressed',String(state.teachingView === key));
    nav.append(tab);
  }
  block.insertBefore(nav,block.lastChild);
  block.append(button('Download JSON backup',exportHubBackup));
  return block;
}

const timerDurations = {focus:1500,break:300};
function timerSeconds(row) {
  if (row?.timer_ends_at) return Math.max(0,Math.ceil((Date.parse(row.timer_ends_at) - Date.now()) / 1000));
  return row?.paused_seconds ?? timerDurations[row?.timer_phase || 'focus'];
}
function paintTimer() {
  if (!timerLabel?.isConnected) return;
  const time = timerSeconds(records('dev_workspace')[0]);
  timerLabel.textContent = String(Math.floor(time / 60)).padStart(2,'0') + ':' + String(time % 60).padStart(2,'0');
}
function timerCard() {
  const row = records('dev_workspace')[0];
  const phase = row?.timer_phase || 'focus';
  const next = phase === 'focus' ? 'break' : 'focus';
  const running = !!row?.timer_ends_at;
  const saveTimer = values => mutate({table:'dev_workspace',row,values,conflict:'singleton'});
  const node = card('Pomodoro','◷','rose');
  timerLabel = element('p','timer');
  timerLabel.setAttribute('role','timer');
  node.append(element('p','muted',phase === 'focus' ? 'Focus · 25 minutes' : 'Break · 5 minutes'),timerLabel,
    group('controls',
      button(running ? 'Pause' : row?.paused_seconds ? 'Resume' : 'Start',()=>{
        const seconds = timerSeconds(row);
        if (running) {
          return saveTimer({timer_ends_at:null,paused_seconds:seconds || null,
            timer_phase:seconds ? phase : next});
        }
        return saveTimer({timer_ends_at:new Date(Date.now() + seconds*1000).toISOString(),paused_seconds:null});
      },'primary'),
      button('Reset',()=>saveTimer({timer_ends_at:null,paused_seconds:null})),
      button(next === 'break' ? 'Switch to break' : 'Switch to focus',
        ()=>saveTimer({timer_phase:next,timer_ends_at:null,paused_seconds:null}))));
  return node;
}
function devSection() {
  const row = records('dev_workspace')[0];
  const parking = card('Parking lot','✎','',button(row?.parking_lot_note ? 'Edit' : '+ Add',
    ()=>openEditor('dev_workspace',row),'primary'));
  parking.append(element('p',row?.parking_lot_note ? 'parking-note' : 'empty',
    row?.parking_lot_note || features.dev_workspace.empty));
  const experiments = descending(records('weekly_experiments'),'week_start');
  return section('Dev & AI',timerCard(),parking,listCard('dev_daily_wins',descending(records('dev_daily_wins'),'win_date'),'rose'),
    listCard('learning_radar'),listCard('weekly_experiments',experiments));
}

function hubWeekCard(calendarDay = today()) {
  const week = teachingWeek(calendarDay);
  const agenda = [
    ...week.classes.map(({row,day,time})=>({day,time,title:row.title,kind:'Class',open:()=>openEditor('teaching_classes',row)})),
    ...week.replacements.map(({row,day,time})=>({day,time,title:row.student_name,kind:'Replacement',open:()=>openEditor('replacement_classes',row)}))
  ];
  const eventNames = {general:'Event',holiday:'Holiday',meeting:'Meeting',school_visit:'School visit',work_event:'Work event',deadline:'Deadline'};
  for (const row of records('calendar_events')) {
    const first = localDateTime(row.starts_at).slice(0,10);
    const last = localDateTime(Date.parse(row.ends_at)-1).slice(0,10);
    if (first > week.end || last < week.start) continue;
    agenda.push({day:first < week.start ? week.start : first,time:row.starts_at,title:row.title,
      kind:eventNames[row.event_kind] || 'Event',allDay:row.all_day,priority:row.is_priority,open:()=>openEditor('calendar_events',row)});
  }
  const urgent = item => item.priority || ['Holiday','Replacement','Work event','School visit','Meeting'].includes(item.kind);
  agenda.sort((a,b)=>a.day.localeCompare(b.day) || Number(Boolean(urgent(b)))-Number(Boolean(urgent(a))) || Date.parse(a.time)-Date.parse(b.time));
  const node=card(calendarDay === today() ? 'This week' : 'Week agenda','▦','blue',addButton('calendar_events',{day:calendarDay}));
  node.classList.add('weekly-agenda');
  node.append(element('p','meta',formatDay(week.start)+' – '+formatDay(week.end)));
  for(const item of agenda){
    const time = item.allDay ? 'All day' : localDateTime(item.time).slice(11);
    node.append(group('row',group('',element('p','meta',formatDay(item.day)+' · '+time),
      button(item.title,item.open)),badge(item.kind,item.kind==='Replacement'?'alert':urgent(item)?'teaching':'')));
  }
  if(!agenda.length) node.append(element('p','empty','Nothing scheduled for this week.'));
  return node;
}

function financeScreen() {
  const month=state.financeMonth;
  const monthStart=month+'-01';
  const inMonth=(table,key)=>records(table).filter(row=>row[key]?.slice(0,7)===month);
  const sum=(rows,key)=>rows.reduce((total,row)=>total+Math.round(Number(row[key])*100),0)/100;
  const lines=inMonth('finance_budget_lines','month_start');
  const entries=inMonth('finance_entries','entry_date');
  const payday=inMonth('finance_paydays','month_start')[0];
  const bills=lines.filter(row=>row.kind==='bill');
  const expenses=entries.filter(row=>row.kind==='expense');
  const salaryLines=lines.filter(row=>row.funding==='salary');
  const allocation=sum(salaryLines.filter(row=>row.kind==='allocation'),'planned_amount');
  const available=Number(payday?.fixed_salary ?? 0)-sum(salaryLines.filter(row=>row.kind!=='allocation'),'planned_amount');
  const extra=sum(entries.filter(row=>row.kind==='extra_pay'),'amount');
  const stat=(label,value)=>group('finance-stat',element('p','meta',label),element('strong','',myr(value)));
  const details=(title,...rows)=>{
    const node=card(title,'◈','rose');
    node.append(group('finance-metrics',...rows));
    return node;
  };
  const defaults={defaults:{month_start:monthStart}};
  const linesCard = rows=>listCard('finance_budget_lines',rows,'rose',defaults);
  const views=['Payday','Fixed expenses','Accounts','Savings goals'];
  const nav=group('tabs');
  for(const view of views){
    const control=button(view,()=>{state.financePage=view;render();document.getElementById('finance-view-'+views.indexOf(view))?.focus();});
    control.id='finance-view-'+views.indexOf(view);
    control.setAttribute('aria-pressed',String(view===state.financePage));
    nav.append(control);
  }
  const picker=element('input');
  picker.type='month';
  picker.value=month;
  picker.addEventListener('change',()=>{if(picker.value){state.financeMonth=picker.value;render();document.getElementById('finance-month')?.focus();}});
  picker.id='finance-month';
  const period=element('label','','Budget month');period.append(picker);
  let cards;
  if(state.financePage==='Payday'){
    const summary=details('Payday overview',stat('Available to budget',available),stat('Still to assign',available-allocation),
      stat('Extra pay left',extra-sum(lines.filter(row=>row.funding==='extra_pay'),'planned_amount')));
    if(!payday) summary.append(element('p','meta','Add your fixed salary to calculate what is available.'));
    const spending=card('Spending by category','◈','rose');
    const categories=new Map();
    for(const row of expenses){
      const key=row.category.trim() || 'Uncategorized';
      categories.set(key,(categories.get(key)||0)+Math.round(Number(row.amount)*100));
    }
    const maximum=Math.max(1,...categories.values());
    for(const [label,cents] of [...categories].sort((a,b)=>b[1]-a[1])){
      const bar=element('progress','spending-bar');
      bar.max=maximum;
      bar.value=cents;
      bar.setAttribute('aria-label',label+' spending');
      spending.append(group('spending-category',group('row',element('span','',label),element('strong','',myr(cents/100))),bar));
    }
    if(!categories.size) spending.append(element('p','empty','Log an expense to see spending by category.'));
    cards=[summary,spending,listCard('finance_paydays',payday?[payday]:[],'rose',defaults),linesCard(lines),
      listCard('finance_entries',entries,'blue',{defaults:{kind:'extra_pay'}})];
  }else if(state.financePage==='Fixed expenses'){
    const currentBills=listCard('finance_bills',active('finance_bills'),'rose');
    const estimated=sum(bills,'planned_amount');
    const actual=sum(expenses.filter(row=>row.bill_id),'amount');
    for (const billCardRow of active('finance_bills')) {
      const planned = sum(bills.filter(row=>row.bill_id===billCardRow.id),'planned_amount');
      const spent = sum(expenses.filter(row=>row.bill_id===billCardRow.id),'amount');
      currentBills.append(group('row',element('strong','',billCardRow.name),
        element('p','meta','Planned '+myr(planned)+' · Paid '+myr(spent)+' · Left '+myr(planned-spent))));
    }
    cards=[details('Fixed expenses this month',stat('Estimated damage',estimated),stat('Total damage',actual),stat('Actual − estimate',actual-estimated)),
      currentBills,linesCard(bills),listCard('finance_entries',expenses.filter(row=>row.bill_id),'blue')];
  }else{
    const buckets=records('finance_buckets');
    const ledger=records('finance_entries');
    const balances=new Map(buckets.map(row=>[row.id,Math.round(Number(row.opening_balance)*100)]));
    for(const row of ledger){
      const cents=Math.round(Number(row.amount)*100);
      if(balances.has(row.from_bucket_id)) balances.set(row.from_bucket_id,balances.get(row.from_bucket_id)-cents);
      if(balances.has(row.to_bucket_id)) balances.set(row.to_bucket_id,balances.get(row.to_bucket_id)+cents);
    }
    if(state.financePage==='Accounts'){
      const accounts=card('Accounts and savings pots','◈','rose',addButton('finance_buckets'));
      for(const row of buckets.filter(item=>!item.archived_at)){
        accounts.append(group('row',group('',element('strong','',row.name),element('p','meta',row.account_name)),
          group('controls',element('strong','',myr(balances.get(row.id)/100)),button('Edit',()=>openEditor('finance_buckets',row)))));
      }
      if(!buckets.length) accounts.append(element('p','empty','Add a bank account, GX pocket or cashbook envelope.'));
      const destinations=new Map();
      for(const row of lines.filter(item=>item.destination_bucket_id)){
        destinations.set(row.destination_bucket_id,(destinations.get(row.destination_bucket_id)||0)+Math.round(Number(row.planned_amount)*100));
      }
      const transfers=card('Planned transfers','◈','blue');
      for(const [id,cents] of destinations) transfers.append(group('row',element('span','',get('finance_buckets',id)?.name),element('strong','',myr(cents/100))));
      if(!destinations.size) transfers.append(element('p','empty','Choose a destination on a budget line to plan a transfer.'));
      cards=[accounts,transfers,listCard('finance_entries',entries,'blue',{defaults:{kind:'transfer'}})];
    }else{
      const goals=card('Savings goals','✦','rose',addButton('finance_goals'));
      for(const row of active('finance_goals')){
        const saved=(balances.get(row.bucket_id)||0)/100;
        const percent=Math.round(saved/Number(row.target_amount)*100);
        const ring=element('span','finance-ring',Math.max(0,percent)+'%');
        ring.style.setProperty('--ring-fill',Math.min(100,Math.max(0,percent))+'%');
        ring.setAttribute('aria-label',row.name+' progress');
        goals.append(group('row',ring,group('',element('strong','',row.name),
          element('p','meta',myr(saved)+' of '+myr(row.target_amount)),
          element('p','meta',row.target_date ? formatDay(row.target_date) : '')),
        group('controls',button('Edit',()=>openEditor('finance_goals',row)),button('Delete',()=>removeRow('finance_goals',row),'quiet danger'))));
      }
      if(!active('finance_goals').length) goals.append(element('p','empty','Add a goal and choose the pot that will fund it.'));
      cards=[goals];
    }
  }
  const block=section('Finances',...cards);
  block.insertBefore(group('finance-toolbar',nav,period),block.lastChild);
  return block;
}

const lifeAreas = ['Faith','Career & Learning','Travel','Wellness','Home & Growth'];

function paintTripCountdowns() {
  for (const label of document.querySelectorAll('[data-trip-start]')) {
    const seconds = Math.max(0,Math.floor((Date.parse(label.dataset.tripStart)-Date.now())/1000));
    if (!seconds) {
      label.textContent = today() > label.dataset.tripEnd ? 'Trip complete' : 'Trip underway';
      continue;
    }
    const days = Math.floor(seconds/86400);
    const hours = Math.floor(seconds/3600)%24;
    const minutes = Math.floor(seconds/60)%60;
    label.textContent = days+'d '+hours+'h '+minutes+'m '+seconds%60+'s';
  }
}

function homeTaskTools(table,row,label) {
  return [button(label,()=>mutate({table,row,values:{completed:!row.completed}}))];
}

function travelSection() {
  const trips=[...records('travel_trips')].sort((a,b)=>a.starts_on.localeCompare(b.starts_on));
  const trip=trips.find(row=>row.id===state.tripId) || trips[0];
  const chooser=card('Your trips','✧','rose',addButton('travel_trips'));
  if (!trip) {
    chooser.append(element('p','empty','Add a trip to start a countdown and plan your itinerary.'));
    return section('Travel',chooser);
  }
  const label=element('label','','Choose a trip');
  const select=element('select');
  for(const row of trips){
    const option=element('option','',row.title);
    option.value=row.id;
    select.append(option);
  }
  select.value=trip.id;
  select.id='travel-trip-select';
  select.addEventListener('change',()=>{
    state.tripId=select.value;
    render();
    document.getElementById(select.id)?.focus();
  });
  label.append(select);
  chooser.append(label);
  const remove=button('Delete trip',()=>{
    if(window.confirm('Delete this trip and its itinerary, packing list and budget items?')){
      void mutate({table:'travel_trips',row:trip,remove:true});
    }
  },'quiet danger');
  const overview=card(trip.title,'✧','rose',group('controls',button('Edit trip',()=>openEditor('travel_trips',trip)),remove));
  const countdown=element('p','metric');
  countdown.dataset.tripStart=malaysiaTimestamp(trip.starts_on+'T00:00');
  countdown.dataset.tripEnd=trip.ends_on;
  countdown.setAttribute('role','timer');
  countdown.setAttribute('aria-label','Trip countdown');
  overview.append(element('p','meta',[trip.destination,formatDay(trip.starts_on)+' – '+formatDay(trip.ends_on)].filter(Boolean).join(' · ')),
    countdown,element('p','parking-note',trip.notes));
  const items=records('travel_items').filter(row=>row.trip_id===trip.id);
  const kinds={itinerary:['Itinerary','Add stop'],packing:['Packing list','Add item'],budget:['Trip budget','Add expense']};
  const panels=Object.entries(kinds).map(([kind,[title,action]])=>{
    const appender=button(action,()=>openEditor('travel_items',null,{defaults:{kind},parentValues:{trip_id:trip.id}}),'primary');
    const node=card(title,'✧','rose',appender);
    const rows=items.filter(row=>row.kind===kind);
    if(kind==='itinerary') rows.sort((a,b)=>(a.scheduled_at || '9999').localeCompare(b.scheduled_at || '9999'));
    if(kind==='budget'){
      const total=key=>rows.reduce((sum,row)=>sum+Math.round(Number(row[key] || 0)*100),0)/100;
      node.append(element('p','meta','Budget '+myr(trip.budget_myr)+' · Planned '+myr(total('planned_myr'))),
        element('p','metric',myr(Number(trip.budget_myr)-total('actual_myr'))+' left'),
        element('p','meta','Spent '+myr(total('actual_myr'))));
    }
    addRows(node,'travel_items',rows,row=>({tools:kind==='packing' ?
      homeTaskTools('travel_items',row,row.completed?'Unpack':'Mark packed') : []}));
    return node;
  });
  return section('Travel',chooser,overview,...panels);
}

function faithSection() {
  const rows=newest(records('faith_entries'));
  const verses=listCard('faith_entries',rows.filter(row=>row.kind==='verse'),'rose',{defaults:{kind:'verse'}});
  verses.querySelector('h3').textContent='Bible verses';
  const reminders=listCard('faith_entries',rows.filter(row=>row.kind==='reminder'),'rose',{defaults:{kind:'reminder'}});
  reminders.querySelector('h3').textContent='Weekly faith reminders';
  reminders.append(button('Add Sabbath reminder',()=>openEditor('faith_entries',null,
    {defaults:{kind:'reminder',title:'Prepare for Sabbath',weekday:5,remind_time:'18:00'}})));
  if(!rows.some(row=>row.kind==='verse')) {
    const verse=element('blockquote','faith-verse','“Great is thy faithfulness.”');
    verse.append(element('p','meta','Lamentations 3:23 · KJV'));
    verses.append(verse);
  }
  return section('Faith',verses,reminders);
}

function growthSection() {
  const board=card('Vision board','✦','rose',addButton('hub_vision_items'));
  board.classList.add('wide');
  const grid=group('vision-grid');
  for(const row of newest(records('hub_vision_items'))){
    const item=element('article','vision-item');
    if(/^https:\/\//i.test(row.image_url || '')){
      const img=element('img');
      img.src=row.image_url;
      img.alt='';
      img.loading='lazy';
      img.referrerPolicy='no-referrer';
      img.addEventListener('error',()=>img.remove(),{once:true});
      item.append(img);
    }
    item.append(element('h4','',row.title));
    for(const line of features.hub_vision_items.details(row).filter(Boolean)) item.append(element('p','parking-note',line));
    if(row.progress_percent!=null){
      const meter=element('progress','student-progress-meter');
      meter.max=100;
      meter.value=row.progress_percent;
      meter.setAttribute('aria-label',row.title+' progress');
      item.append(element('p','meta',row.progress_percent+'% complete'),meter);
    }
    item.append(group('controls',button('Edit',()=>openEditor('hub_vision_items',row)),button('Delete',()=>removeRow('hub_vision_items',row),'quiet danger')));
    grid.append(item);
  }
  if(!grid.children.length) grid.append(element('p','empty','Add an idea, a goal, or a picture to your vision board.'));
  board.append(grid);
  const journal=listCard('hub_journal_entries',descending(records('hub_journal_entries'),'entry_date'),'rose');
  const home=listCard('hub_home_tasks',newest(records('hub_home_tasks')),'rose',undefined,row=>({
    tools:homeTaskTools('hub_home_tasks',row,row.completed?'Reopen':'Mark done')
  }));
  return section('Home & Growth',board,journal,home);
}

function lifeScreen() {
  const block=element('section','life-workspace');
  const nav=element('nav','tabs life-tabs');
  nav.setAttribute('aria-label','Life areas');
  for(const [index,name] of lifeAreas.entries()){
    const control=button(name,()=>{
      state.lifeArea=name;
      render();
      document.getElementById('life-area-'+index)?.focus();
    });
    control.id='life-area-'+index;
    control.setAttribute('aria-pressed',String(state.lifeArea===name));
    nav.append(control);
  }
  block.append(nav);
  const requiredTables={
    Faith:['faith_entries'],Travel:['travel_trips','travel_items'],
    'Home & Growth':['hub_journal_entries','hub_vision_items','hub_home_tasks']
  };
  if((requiredTables[state.lifeArea] || []).some(table=>state.data[table]===null)){
    block.append(section(state.lifeArea,element('p','card','Run the Hub life areas migration in Supabase to activate this section.')));
  } else if(state.lifeArea==='Faith') block.append(faithSection());
  else if(state.lifeArea==='Travel') block.append(travelSection());
  else if(state.lifeArea==='Home & Growth') block.append(growthSection());
  else if(state.lifeArea==='Wellness') block.append(personalSection());
  else {
    const work=areaRows('tasks').filter(row=>row.area==='dev_ai');
    const deadlines=records('calendar_events').filter(row=>row.event_kind==='deadline' && row.starts_at>=new Date().toISOString())
      .sort((a,b)=>a.starts_at.localeCompare(b.starts_at));
    const deadlineCard=listCard('calendar_events',deadlines,'blue',{defaults:{event_kind:'deadline',area:'dev_ai'}});
    deadlineCard.querySelector('h3').textContent='Upcoming deadlines';
    block.append(section('Career & Learning',listCard('tasks',work,'blue',{defaults:{area:'dev_ai'}}),
      deadlineCard,languageCard(),listCard('vocabulary')),devSection());
  }
  return block;
}

function render() {
  renderDate();
  renderStatus();
  chart?.destroy();
  chart = null;
  timerLabel = null;
  const sections = $('#sections');
  const tabs = $('#areas');
  tabs.replaceChildren();
  $('#focus').replaceChildren();
  $('#capture').replaceChildren();
  sections.replaceChildren();
  if (!state.user || !state.loaded) return;
  for (const page of ['Today','Calendar','Finances','Teaching','More']) {
    const tab = button(page,()=>{
      state.hubPage = page;
      render();
      tabs.querySelector('[aria-pressed="true"]')?.focus();
    });
    tab.setAttribute('aria-pressed',String(state.hubPage === page));
    tabs.append(tab);
  }
  document.querySelector('.hero').hidden = state.hubPage !== 'Today';
  const pinned = $('#focus').parentElement;
  pinned.hidden = state.hubPage !== 'Today';
  pinned.classList.add('today-panels');
  const previousAgenda = pinned.querySelector('.weekly-agenda');
  previousAgenda?.remove();
  renderPinned();
  const tasks = [...areaRows('tasks')].sort((a,b)=>
    Number(a.status==='completed')-Number(b.status==='completed') ||
    b.priority-a.priority ||
    (a.due_at || '9999').localeCompare(b.due_at || '9999') ||
    b.created_at.localeCompare(a.created_at));
  const taskCard = listCard('tasks',tasks,'rose');
  taskCard.classList.add('wide');
  if (state.hubPage === 'Today') {
    pinned.prepend(hubWeekCard());
    sections.append(section('Personal priorities',habitCard(),taskCard));
  }
  if (state.hubPage === 'Calendar') sections.append(section('Calendar',calendarCard(),hubWeekCard(state.calendarDay)));
  if (state.hubPage === 'Finances') sections.append(financeScreen());
  if (state.hubPage === 'Teaching') sections.append(teachingSection());
  if (state.hubPage === 'More') sections.append(lifeScreen());
  drawWeightChart();
  paintTimer();
  paintTripCountdowns();
}

renderDate();
if (db) {
  $('#login-status').textContent = 'Checking your session…';
  db.auth.onAuthStateChange((_event,session) => {
    const user = session?.user || null;
    // Run Data API requests after the auth callback releases its lock.
    window.setTimeout(() => {
      if (_event === 'INITIAL_SESSION') $('#login-status').textContent = '';
      sessionChanged(user);
    },0);
  });
} else {
  $('#login-status').textContent = 'The sign-in library could not load. Reconnect and reload to sign in.';
  $('#login-form button').disabled = true;
}

function refreshWhenVisible() {
  if (document.visibilityState === 'visible' && state.user && !state.writing) void sync();
}
document.addEventListener('visibilitychange',refreshWhenVisible);
window.addEventListener('online',refreshWhenVisible);
window.setInterval(refreshWhenVisible,30000);
window.setInterval(() => {
  if (today() !== state.day) {
    if (state.calendarDay === state.day) state.calendarDay = today();
    state.day = today();
    render();
  }
  paintTimer();
  paintTripCountdowns();
  document.querySelectorAll('[data-trigger]').forEach(paintTaskReminder);
},1000);

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('./sw.js').catch(error => console.warn('PWA setup failed:',error.message));
}
