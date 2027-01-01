export const areas = {all: 'All', personal: 'Personal', teaching: 'Teaching', dev_ai: 'Dev & AI'};
export const zone = 'Asia/Kuala_Lumpur';
const localFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
const displayFormat = new Intl.DateTimeFormat('en-MY', {
  timeZone: zone, dateStyle: 'medium', timeStyle: 'short'
});
export const localDateTime = (value = new Date()) => localFormat.format(new Date(value)).replace(' ', 'T');
export const today = () => localDateTime().slice(0, 10);
export const dateKey = date => date.toISOString().slice(0, 10);
export const atDate = day => new Date(day + 'T00:00:00Z');
export function shiftDay(day, delta) {
  const date = atDate(day);
  date.setUTCDate(date.getUTCDate() + delta);
  return dateKey(date);
}
export const monday = day => shiftDay(day, -((atDate(day).getUTCDay() + 6) % 7));
export const malaysiaTimestamp = value => value ? new Date(value + '+08:00').toISOString() : null;
export const formatTime = value => value ? displayFormat.format(new Date(value)) : '';
export const formatDay = day => day ? atDate(day).toLocaleDateString('en-MY', {
  timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric'
}) : '';
export const myr = amount => new Intl.NumberFormat('en-MY', {style:'currency', currency:'MYR'}).format(amount);
export const taskStatus = {todo:'To do', in_progress:'In progress', completed:'Completed'};
export const replacementStatus = {needs_rescheduling:'Needs rescheduling', scheduled:'Scheduled', completed:'Completed'};
export const radarStatus = {to_explore:'To explore', trying_out:'Trying out', applied:'Applied'};
export const weekdays = {1:'Monday',2:'Tuesday',3:'Wednesday',4:'Thursday',5:'Friday',6:'Saturday',7:'Sunday'};
export const habitCadences = {daily:'Daily',weekly:'Weekly'};
export const habitCategories = ['Morning & Body','Space & Chores','Mind & Self-Care'];

const field = (key, label, type = 'text', extra = {}) => ({key,label,type,...extra});
const required = (key, label, type, extra) => field(key,label,type,{...extra,required:true});
const select = (key,label,options,value) => required(key,label,'select',{options,value});
const ref = (key,label,table,title,mandatory = false) => field(key,label,'select',{table,title,required:mandatory});
const date = (key,label,value = today) => required(key,label,'date',{value});
const area = select('area','Area',Object.fromEntries(Object.entries(areas).slice(1)),() => 'personal');
const upcoming = (day,hour) => (day || today()) + 'T' + hour;

function curriculumItem(title, singular, fields, details = () => []) {
  return {title,singular,icon:'▤',fields:[required('title','Title'),...fields],
    empty:'No ' + title.toLowerCase() + ' yet.',label:row=>row.title,details};
}
const position = required('position','Display order','number',{min:0,value:0});

const money = (key,label,min=0) => required(key,label,'number',{min,step:.01});
const bucket = (key,label,mandatory=false) => ref(key,label,'finance_buckets','name',mandatory);
const bill = () => ref('bill_id','Fixed expense','finance_bills','name');
const monthStart = () => today().slice(0,7)+'-01';
const financeItem = (title,singular,fields,label,details) =>
  ({title,singular,icon:'◈',fields,label,details,empty:'No '+title.toLowerCase()+' yet.'});

const lifeItem = (title,singular,icon,fields,details) =>
  ({title,singular,icon,fields,label:row=>row.title,details,empty:'Nothing added yet.'});

export const features = {
  faith_entries:lifeItem('Faith notes','verse or reminder','✦',[
    required('title','Verse reference or reminder name'),
    select('kind','Type',{verse:'Bible verse',reminder:'Weekly reminder'},'verse'),
    field('content','Verse text or note','textarea'),
    field('weekday','Day of week','select',{options:{'':'None',...weekdays}}),
    field('remind_time','Time in Malaysia','time')],
    row=>[row.content,row.weekday && [weekdays[row.weekday],row.remind_time?.slice(0,5)].filter(Boolean).join(' · ')]),
  travel_trips:lifeItem('Trips','trip','✧',[
    required('title','Trip name'),field('destination','Destination'),date('starts_on','First day'),date('ends_on','Last day'),
    {...money('budget_myr','Trip budget (MYR)'),value:0},field('notes','Notes','textarea')],
    row=>[row.destination,formatDay(row.starts_on)+' – '+formatDay(row.ends_on),row.notes]),
  travel_items:lifeItem('Trip details','trip item','✧',[
    required('title','Item'),select('kind','Type',{itinerary:'Itinerary',packing:'Packing list',budget:'Trip expense'},'itinerary'),
    field('scheduled_at','Date and time in Malaysia','datetime-local'),field('completed','Packed','checkbox'),
    field('planned_myr','Estimated amount (MYR)','number',{min:0,step:.01}),
    field('actual_myr','Actual amount (MYR)','number',{min:0,step:.01}),field('notes','Notes','textarea')],
    row=>[formatTime(row.scheduled_at),row.planned_myr!=null && 'Estimated '+myr(row.planned_myr),
      row.actual_myr!=null && 'Actual '+myr(row.actual_myr),row.notes]),
  hub_journal_entries:lifeItem('Journal','journal entry','✎',[
    date('entry_date','Date'),required('title','Title'),field('content','Entry','textarea')],
    row=>[formatDay(row.entry_date),row.content]),
  hub_vision_items:lifeItem('Vision board','vision card','✦',[
    required('title','Title'),field('category','Category'),field('content','What it means to you','textarea'),
    field('image_url','Optional HTTPS image URL','url'),field('target_date','Target date','date'),
    field('progress_percent','Progress (%)','number',{min:0,max:100})],
    row=>[row.category,row.content,row.target_date && formatDay(row.target_date)]),
  hub_home_tasks:lifeItem('Home checklist','home task','✓',[
    required('title','Task'),field('due_on','Due date','date'),field('completed','Done','checkbox'),field('notes','Notes','textarea')],
    row=>[row.due_on && formatDay(row.due_on),row.notes]),
  finance_paydays:financeItem('Payday plans','payday plan',[
    date('month_start','Month (first day)',monthStart),money('fixed_salary','Fixed salary (MYR)'),
    bucket('salary_bucket_id','Salary account')],r=>myr(r.fixed_salary),r=>[formatDay(r.month_start)]),
  finance_buckets:financeItem('Accounts and savings pots','account or pot',[
    required('name','Account or pot name'),required('account_name','Bank, wallet or cashbook'),
    select('kind','Type',{account:'Account',pot:'Savings pot',cash_envelope:'Cash envelope'},'pot'),
    money('opening_balance','Starting balance (MYR)',undefined)],
    r=>r.name,r=>[r.account_name,'Starting balance '+myr(r.opening_balance)]),
  finance_bills:financeItem('Fixed expenses','fixed expense',[
    required('name','Bill name'),field('category','Category'),money('estimated_amount','Estimated bill (MYR)'),
    field('next_due_date','Next payment date','date'),field('repeat_months','Repeats every (months)','number',{min:1}),
    money('monthly_reserve','Set aside monthly (MYR)'),bucket('payment_bucket_id','Pay from'),bucket('reserve_bucket_id','Reserve pot')],
    r=>r.name,r=>[myr(r.estimated_amount),r.next_due_date && 'Due '+formatDay(r.next_due_date),
      Number(r.monthly_reserve)>0 && 'Set aside '+myr(r.monthly_reserve)+' monthly']),
  finance_budget_lines:financeItem('Budget allocations','budget line',[
    date('month_start','Month (first day)',monthStart),required('label','Budget line'),
    select('kind','Purpose',{bill:'Bill due this month',reserve:'Set aside for a future bill',allocation:'Spending or savings allocation'},'allocation'),
    select('funding','Funded by',{salary:'Fixed salary',extra_pay:'Extra pay',saved_reserve:'Previously saved reserve'},'salary'),
    money('planned_amount','Planned amount (MYR)'),bill(),bucket('destination_bucket_id','Transfer destination')],
    r=>r.label,r=>[myr(r.planned_amount),{salary:'Fixed salary',extra_pay:'Extra pay',saved_reserve:'Saved reserve'}[r.funding],
      {bill:'Bill',reserve:'Reserve',allocation:'Allocation'}[r.kind]]),
  finance_entries:financeItem('Transactions','transaction',[
    date('entry_date','Date'),required('label','Description'),
    select('kind','Type',{salary:'Salary received',extra_pay:'Extra pay received',expense:'Expense',transfer:'Transfer',adjustment:'Balance correction'},'expense'),
    money('amount','Amount (MYR)',.01),bucket('from_bucket_id','From account or pot'),bucket('to_bucket_id','To account or pot'),
    field('payday_month','Payday month (first day, required for salary)','date'),bill(),field('category','Category'),field('note','Notes','textarea')],
    r=>r.label,r=>[myr(r.amount),formatDay(r.entry_date),r.kind.replace('_',' ')]),
  finance_goals:financeItem('Savings goals','savings goal',[
    required('name','Goal'),bucket('bucket_id','Savings pot',true),money('target_amount','Target (MYR)',.01),
    field('target_date','Target date','date'),field('note','Notes','textarea')],
    r=>r.name,r=>[myr(r.target_amount),r.target_date && formatDay(r.target_date),r.note]),
  student_sessions:{
    singular:'class session',
    fields:[date('session_date','Date'),select('lesson_id','Lesson',{},''),
      select('status','Status',{attended:'Attended',absent:'Absent',replacement:'Replacement'},'attended'),
      field('replaces_session_id','Replaces absence (optional)','select',{options:{'':'None'}}),
      field('note','Session note','textarea')],
    prepare:values=>({...values,replaces_session_id:values.status==='replacement' ? values.replaces_session_id : null})
  },
  student_notepads:{singular:'sticky note',fields:[field('content','Notes','textarea')],conflict:'student_id'},
  student_reminders:{singular:'reminder',fields:[required('label','Reminder')]},
  courses:curriculumItem('Courses','course',[field('description','Description','textarea')],row=>[row.description]),
  course_modules:curriculumItem('Modules','module',[position]),
  course_lessons:curriculumItem('Lessons','lesson',[position]),
  lesson_tracks:curriculumItem('Tracks','track',[position,
    required('level_count','Number of levels','number',{min:1,max:32767,value:5})],
    row=>[row.level_count + (row.level_count === 1 ? ' level' : ' levels')]),
  tasks: {
    title:'Tasks & reminders', singular:'task', icon:'✓', empty:'Add a task or reminder to get started.',
    fields:[required('title','Task'),area,select('priority','Priority',{0:'No stars',1:'★',2:'★★',3:'★★★'},0),
      select('status','Status',taskStatus,'todo'),field('due_at','Due in Malaysia time','datetime-local'),
      field('remind_at','Remind in Malaysia time','datetime-local'),field('notes','Notes','textarea')],
    label:r=>r.title, details:r=>[r.due_at && 'Due ' + formatTime(r.due_at),r.remind_at && 'Reminder ' + formatTime(r.remind_at),r.notes],
    prepare:(record,row)=>({...record,completed_at:record.status==='completed' ? row?.completed_at || new Date().toISOString() : null})
  },
  brain_dump: {
    title:'Brain dump', singular:'capture', icon:'✎', empty:'Your quick captures will appear here.',
    fields:[required('content','Capture','textarea')],
    label:r=>r.content, details:r=>[r.processed_at && 'Processed ' + formatTime(r.processed_at)]
  },
  calendar_events: {
    title:'Calendar', singular:'event', icon:'▦', empty:'Nothing scheduled for this day.',
    fields:[required('title','Event'),area,
      select('event_kind','Event type',{general:'General',work_event:'Work event',meeting:'Meeting',school_visit:'School visit',holiday:'Holiday',deadline:'Deadline'},'general'),
      field('all_day','All-day event','checkbox'),field('is_priority','Prioritize this event','checkbox'),
      required('starts_at','Starts in Malaysia time','datetime-local',{value:ctx=>upcoming(ctx.day,'09:00')}),
      required('ends_at','Ends in Malaysia time','datetime-local',{value:ctx=>upcoming(ctx.day,'10:00')}),
      field('notes','Notes','textarea')],
    label:r=>r.title,details:r=>[r.all_day ? 'All day' : formatTime(r.starts_at) + ' – ' + formatTime(r.ends_at),r.notes]
  },
  expenses: {
    title:'Expenses', singular:'expense', icon:'◈', empty:'No expenses logged this month.',
    fields:[required('amount_myr','Amount (MYR)','number',{min:.01,step:.01}),required('category','Category'),
      date('expense_date','Date'),field('note','Note','textarea')],
    label:r=>myr(r.amount_myr) + ' · ' + r.category,details:r=>[formatDay(r.expense_date),r.note]
  },
  weight_logs: {
    title:'Weight trend', singular:'weight', icon:'∿', empty:'Log a weight to start your trend.',
    fields:[date('log_date','Date'),required('weight_kg','Weight (kg)','number',{min:.01,step:.01}),field('note','Note','textarea')],
    label:r=>r.weight_kg + ' kg',details:r=>[formatDay(r.log_date),r.note], conflict:'log_date'
  },
  habits: {
    title:'Habit & Routine Builder', singular:'habit', icon:'♡',
    fields:[required('name','Habit name','text',{maxLength:120}),
      select('cadence','Frequency',habitCadences,'daily'),
      required('category','Category','text',{maxLength:80,value:habitCategories[0],suggestions:habitCategories})]
  },
  wellness_milestones: {
    title:'Milestone rewards', singular:'milestone', icon:'◇', empty:'Choose a goal and a reward to look forward to.',
    fields:[required('goal','Milestone'),required('reward','Reward'),field('target_date','Target date','date'),
      field('achieved_at','Achieved at','datetime-local'),field('rewarded_at','Reward claimed at','datetime-local')],
    label:r=>r.goal,details:r=>[r.reward,r.target_date && 'Target ' + formatDay(r.target_date),
      r.rewarded_at ? 'Reward claimed' : r.achieved_at && 'Milestone achieved']
  },
  language_study: {
    title:'Language learning', singular:'study session', icon:'文', empty:'Log your first 10 minutes of practice.',
    fields:[date('study_date','Study date'),required('language','Language'),
      required('minutes','Total minutes for this language that day','number',{min:1,max:1440,value:10})],
    label:r=>r.language + ' · ' + r.minutes + ' min',details:r=>[formatDay(r.study_date)],conflict:'study_date,language'
  },
  vocabulary: {
    title:'Phrase & word vault', singular:'word or phrase', icon:'Aa', empty:'Save a word or phrase you want to remember.',
    fields:[required('language','Language'),required('phrase','Word or phrase'),field('meaning','Meaning'),field('example','Example','textarea')],
    label:r=>r.phrase,details:r=>[r.language,r.meaning,r.example]
  },
  students: {
    title:'Student roster', singular:'student', icon:'♧', empty:'Add a student to start their lesson history.',
    fields:[required('name','Student name'),field('subject','Subject'),field('level','Level')],
    label:r=>r.name,details:r=>[[r.subject,r.level].filter(Boolean).join(' · ')]
  },
  student_lesson_notes: {
    title:'Lesson notes', singular:'lesson note', icon:'✎', empty:'No lesson notes yet.',
    fields:[ref('student_id','Student','students','name',true),date('lesson_date','Lesson date'),
      field('covered_today','Covered today','textarea'),field('revise_next_class','Revise next class','textarea')],
    label:(r,get)=>get('students',r.student_id)?.name || 'Student',
    details:r=>[formatDay(r.lesson_date),r.covered_today && 'Covered: ' + r.covered_today,r.revise_next_class && 'Revise: ' + r.revise_next_class]
  },
  teaching_classes: {
    title:'Weekly timetable', singular:'regular class', icon:'▦', empty:'Add a recurring class to your timetable.',
    fields:[required('title','Class title'),ref('student_id','Student','students','name'),
      select('weekday','Weekday',weekdays,1),required('start_time','Starts in Malaysia time','time'),
      required('end_time','Ends in Malaysia time','time'),field('active_from','First active date','date'),
      field('active_until','Last active date','date'),field('notes','Notes','textarea')],
    label:r=>r.title,details:(r,get)=>[weekdays[r.weekday] + ' · ' + r.start_time.slice(0,5) + '–' + r.end_time.slice(0,5),
      get('students',r.student_id)?.name,r.active_from && 'From ' + formatDay(r.active_from),
      r.active_until && 'Until ' + formatDay(r.active_until),r.notes]
  },
  replacement_classes: {
    title:'Replacement manager', singular:'replacement', icon:'!', empty:'No missed classes to reschedule.',
    fields:[ref('student_id','Link to roster','students','name'),required('student_name','Student name'),
      ref('regular_class_id','Regular class','teaching_classes','title'),date('missed_date','Missed date'),
      field('reason','Reason','textarea'),select('status','Status',replacementStatus,'needs_rescheduling'),
      field('scheduled_start_at','Replacement starts in Malaysia time','datetime-local'),
      field('scheduled_end_at','Replacement ends in Malaysia time','datetime-local')],
    label:r=>r.student_name,details:r=>['Missed ' + formatDay(r.missed_date),r.reason,r.scheduled_start_at &&
      formatTime(r.scheduled_start_at) + ' – ' + formatTime(r.scheduled_end_at)]
  },
  pre_class_checklist_items: {
    title:'Pre-class checklist', singular:'checklist item', icon:'✓', empty:'Add reusable items to your checklist.',
    fields:[required('label','Checklist item'),required('sort_order','Sort order','number',{min:0,value:0})],
    label:r=>r.label,details:()=>[]
  },
  dev_workspace: {
    title:'Parking lot', singular:'parking lot note', icon:'✎', empty:'Save your coding context before switching tasks.',
    fields:[field('parking_lot_note','Coding context or next step','textarea')],
    label:r=>r.parking_lot_note,details:()=>[],conflict:'singleton'
  },
  dev_daily_wins: {
    title:'Daily win log', singular:'win', icon:'✦', empty:'Write down a small win from today.',
    fields:[date('win_date','Date'),required('win','What went well?','textarea')],
    label:r=>r.win,details:r=>[formatDay(r.win_date)]
  },
  learning_radar: {
    title:'Tech & AI upskilling radar', singular:'resource', icon:'◉', empty:'Save a resource to explore when you have time.',
    fields:[required('title','Resource'),field('url','Link','url'),
      select('resource_type','Type',{tool:'AI tool',article:'Article',framework:'Framework',other:'Other'},'other'),
      select('status','Status',radarStatus,'to_explore'),field('notes','Notes','textarea')],
    label:r=>r.title,details:r=>[r.resource_type,r.notes]
  },
  weekly_experiments: {
    title:'Weekly experiment', singular:'experiment', icon:'✧', empty:'Pick one small thing to try this week.',
    fields:[date('week_start','Week of (Monday)',()=>monday(today())),required('title','Experiment'),
      ref('radar_item_id','Link to radar','learning_radar','title'),field('outcome','Outcome','textarea'),
      field('completed_at','Completed at','datetime-local')],
    label:r=>r.title,details:r=>['Week of ' + formatDay(r.week_start),r.outcome,r.completed_at && 'Completed']
  }
};
