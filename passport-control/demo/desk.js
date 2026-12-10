import {createTerminalMap, boothView, approach, admitted, returned, desk} from './terminal-map.js';

// Dialogue and document fields are adapted from the Unity Story and Passport UI prefabs.
const cases = [
  {name: 'Dr. Lena Kovač', country: 'Croatia', cover: 'assets/passport-croatia.jpg', purpose: 'I’m starting a new job here as a doctor.', visa: 'Work', ticket: 'One way', expires: '12 Mar 2028', pass: true, reason: 'The work visa matches the job described in the interview.'},
  {name: 'Matheus Silva', country: 'Brazil', cover: 'assets/passport-brazil.jpg', purpose: 'I’m a software developer. I’m here for work.', visa: 'Travel', ticket: 'None', expires: '12 Mar 2025', pass: false, reason: 'The case calls for a work visa. The scanned record lists a travel visa.'},
  {name: 'Jimin Kim', country: 'South Korea', cover: 'assets/passport-korea.jpg', purpose: 'I’m visiting for six days and then flying home.', visa: 'Exempt in this scenario', ticket: 'In six days', expires: '3 Nov 2026', pass: true, reason: 'This case grants a short-visit exemption. The return ticket matches the six-day visit.'},
  {name: 'Jamal Al-Farsi', country: 'Saudi Arabia', cover: 'assets/passport-saudi.jpg', purpose: 'I’m on holiday. My return flight is in two weeks.', visa: 'Travel', ticket: 'In two weeks', expires: '1 Dec 2024', pass: true, reason: 'The tourism visa and return ticket match the visit. The passport covers the trip at the scenario date.'},
  {name: 'Sirikanya Chaiwong', country: 'Thailand', cover: 'assets/passport-thailand.jpg', purpose: 'I plan to stay and find work. I haven’t booked a flight home.', visa: 'Travel', ticket: 'None', expires: '3 Nov 2027', pass: false, reason: 'The travel visa does not cover the stated plan to work in this scenario.'}
];

let shift, index, phase, results, scene;
const $ = id => document.getElementById(id);

const terminalMap = createTerminalMap();

function start() {
  const pool = [...cases];
  shift = Array.from({length: 4}, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  index = 0;
  phase = 'arrival';
  results = [];
  render();
}

function advance(action) {
  if (phase === 'arrival' && action === 'ask') phase = 'interview';
  else if (phase === 'interview' && action === 'take') phase = 'received';
  else if (phase === 'received' && action === 'scan') phase = 'record';
  else if (phase === 'record' && ['grant', 'refuse'].includes(action)) {
    results.push({name: shift[index].name, decision: action === 'grant', expected: shift[index].pass});
    phase = 'feedback';
  } else if (phase === 'feedback' && action === 'next') {
    index++;
    phase = index === shift.length ? 'summary' : 'arrival';
  } else if (phase === 'summary' && action === 'restart') {
    start();
    return;
  } else return;
  render();
}

function content() {
  const item = shift[index];
  if (phase === 'summary') {
    const score = results.filter(r => r.decision === r.expected).length;
    return {title: 'Shift complete', text: score + ' of 4 decisions matched the supervisor’s answer key.', actions: [['restart', 'Start another shift']]};
  }
  if (phase === 'arrival') return {title: 'Traveller at the desk', text: 'Select the traveller or ask why they are visiting.', actions: [['ask', 'Ask purpose of visit']]};
  if (phase === 'interview') return {title: 'Traveller interview', text: item.name + ' says, “' + item.purpose + '”', actions: [['take', 'Take passport']]};
  if (phase === 'received') return {title: 'Passport received', text: 'The passport is on your counter. Scan it to bring up the travel record.', fields: [['Holder', item.name], ['Issuing country', item.country], ['Expiry', item.expires]], actions: [['scan', 'Scan passport']]};
  if (phase === 'record') return {title: item.name, text: '“' + item.purpose + '”', fields: [['Nationality', item.country], ['Visa', item.visa], ['Return ticket', item.ticket], ['Passport expiry', item.expires]], actions: [['grant', 'Grant entry'], ['refuse', 'Refuse entry']]};
  const matched = results[index].decision === item.pass;
  return {title: 'Supervisor feedback', text: (matched ? 'Decision matched. ' : 'Decision differed. ') + item.reason, fields: [['Your decision', results[index].decision ? 'Grant entry' : 'Refuse entry'], ['Case answer', item.pass ? 'Grant entry' : 'Refuse entry']], actions: [['next', index === 3 ? 'Review shift' : 'Next traveller']]};
}

function render() {
  const view = content();
  const progress = phase === 'summary' ? 'Lobby debrief' : 'Case ' + (index + 1) + ' of ' + shift.length;
  $('round').textContent = progress;
  $('case-title').textContent = view.title;
  $('message').textContent = view.text;
  const profile = shift[index];
  const showCover = phase === 'received' || phase === 'record';
  const cover = $('passport-cover');
  cover.hidden = !showCover;
  if (showCover) {
    cover.src = profile.cover;
    cover.alt = profile.country + ' passport cover';
  } else {
    cover.removeAttribute('src');
    cover.alt = '';
  }
  $('record').replaceChildren();
  for (const [label, value] of view.fields || []) {
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = label;
    dd.textContent = value;
    $('record').append(dt, dd);
  }
  const moveFocus = $('actions').contains(document.activeElement);
  $('actions').replaceChildren();
  for (const [i, [key, label]] of view.actions.entries()) {
    const button = document.createElement('button');
    button.textContent = label;
    if (!i) button.classList.add('primary');
    button.onclick = () => advance(key);
    $('actions').append(button);
  }
  if (moveFocus) $('actions').firstElementChild.focus({preventScroll: true});
  $('review').replaceChildren();
  if (phase === 'summary') for (const r of results) {
    const row = document.createElement('li');
    row.textContent = r.name + ' — ' + (r.decision ? 'granted' : 'refused') + ' · ' + (r.decision === r.expected ? 'matched' : 'differed');
    $('review').append(row);
  }
  const decision = results[index]?.decision;
  const exit = decision ? admitted : returned;
  const status = {
    arrival: 'The next traveller is at booth 01.',
    interview: 'The traveller is speaking with you at booth 01.',
    received: 'You have received the traveller’s passport at booth 01.',
    record: 'The traveller is waiting for your decision at booth 01.',
    feedback: decision ? 'Entry granted. The traveller proceeds past inspection.' : 'Entry refused. The traveller returns to arrivals.',
    summary: 'The shift is complete. All four travellers have left the desk.'
  };
  $('map-status').textContent = status[phase];
  if (scene) scene.update({...view, progress, phase, index, decision, profile});
  else {
    const location = phase === 'summary' ? null : phase === 'feedback' ? exit[exit.length - 1] : desk;
    const route = phase === 'feedback' ? [desk, ...exit] : phase === 'arrival' ? approach : [];
    terminalMap.draw(boothView, location, route);
  }
}

start();
try {
  const {createAirport} = await import('./scene.js');
  scene = await createAirport(advance, terminalMap);
  render();
} catch (error) {
  $('scene-status').textContent = '3D view unavailable. You can complete the shift using the desk controls.';
  console.warn('Airport view unavailable', error);
}
