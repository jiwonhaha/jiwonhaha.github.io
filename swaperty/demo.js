// Destination photos and the offer/request/decision workflow come from the original project.
const homes = [
  {city: 'London', title: 'The garden flat', summary: 'A quiet base for museum days.', detail: 'A one-bedroom flat with a separate kitchen and a small shared garden. The desk by the window is set up for remote work.', amenities: ['Garden', 'Workspace', 'Wi-Fi']},
  {city: 'Edinburgh', title: 'A tenement by the park', summary: 'High ceilings and room to read.', detail: 'A two-bedroom tenement flat with a bright sitting room and bookshelves along the hall. The kitchen has space for two to cook.', amenities: ['Kitchen', 'Washing machine', 'Wi-Fi']},
  {city: 'Birmingham', title: 'Canalside apartment', summary: 'A balcony above the towpath.', detail: 'A one-bedroom apartment with balcony seating, a compact kitchen and a work desk looking out over the water.', amenities: ['Balcony', 'Kitchen', 'Workspace']},
  {city: 'Bournemouth', title: 'The seaside cottage', summary: 'A little garden near the coast.', detail: 'A two-bedroom cottage with a garden table for breakfast and space to hang wetsuits after a day at the beach.', amenities: ['Garden', 'Washing machine', 'Kitchen']},
  {city: 'Manchester', title: 'The warehouse loft', summary: 'An open-plan home in the city.', detail: 'A one-bedroom loft with exposed brick, a large dining table and a dedicated workspace for a longer visit.', amenities: ['Workspace', 'Wi-Fi', 'Kitchen']},
  {city: 'Liverpool', title: 'A terrace near the docks', summary: 'A city stay with a courtyard.', detail: 'A two-bedroom terraced home with a sheltered courtyard, a full kitchen and a comfortable living room.', amenities: ['Garden', 'Kitchen', 'Wi-Fi']}
];

const key = 'swaperty-demo-v1';
const $ = id => document.getElementById(id);
const initialHome = {title: 'Courtyard flat', city: 'York', description: 'A quiet flat with a courtyard and a table for two.'};
const statuses = ['Pending', 'Accepted', 'Declined'];
function loadState() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key));
    if (saved && Object.keys(initialHome).every(k => typeof saved.home?.[k] === 'string') && Array.isArray(saved.requests)) {
      return {home: saved.home, requests: saved.requests.filter(r => r && homes.some(h => h.city === r.to) &&
        statuses.includes(r.status) && ['title','city','description','start','end','message'].every(k => typeof r[k] === 'string'))};
    }
  } catch { /* Storage may be unavailable in a private or embedded browser. */ }
  return {home: {...initialHome}, requests: []};
}
const state = loadState();
function save() {
  try { sessionStorage.setItem(key, JSON.stringify(state)); } catch { /* The current demo still works in memory. */ }
}
function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function dateValue(date) {
  const pad = n => String(n).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth()+1) + '-' + pad(date.getDate());
}
function offsetDate(iso, days) {
  const date = new Date(iso + 'T12:00:00');
  date.setDate(date.getDate()+days);
  return dateValue(date);
}
function displayDate(iso) {
  return new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', {day:'numeric', month:'short', year:'numeric'});
}
function showView(name, notice='') {
  for (const button of document.querySelectorAll('[data-view]')) {
    const active = button.dataset.view === name;
    $(button.dataset.view).hidden = !active;
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  if (name === 'requests') renderRequests();
  if (name === 'home') {
    for (const field of Object.keys(initialHome)) $('home-form').elements[field].value = state.home[field];
  }
  $('notice').textContent = notice;
}
for (const btn of document.querySelectorAll('[data-view]')) btn.addEventListener('click', () => showView(btn.dataset.view));

const cityFilter = $('city');
for (const city of homes.map(h=>h.city).sort()) cityFilter.add(new Option(city,city));
function renderHomes() {
  const cards = homes.filter(home => !cityFilter.value || home.city === cityFilter.value).map(home => {
    const card = element('article', undefined, 'card');
    const image = element('img');
    image.src = 'images/' + home.city.toLowerCase() + '.jpg';
    image.alt = 'A view of ' + home.city;
    const body = element('div');
    const open = element('button', 'View home');
    open.type = 'button';
    open.setAttribute('aria-label','View ' + home.title + ' in ' + home.city);
    open.addEventListener('click', () => openHome(home));
    body.append(element('p',home.city,'location'), element('h3',home.title), element('p',home.summary), open);
    card.append(image,body);
    return card;
  });
  $('listings').replaceChildren(...cards);
}
cityFilter.addEventListener('change', renderHomes);

const dialog = $('detail');
const requestForm = $('request-form');
const {start,end,message} = requestForm.elements;
let selectedHome;
function openHome(home) {
  selectedHome = home;
  requestForm.reset();
  message.setCustomValidity('');
  $('detail-city').textContent = home.city;
  $('detail-title').textContent = home.title;
  $('detail-description').textContent = home.detail;
  $('amenities').replaceChildren(...home.amenities.map(a=>element('li',a)));
  $('offer').textContent = 'You’re offering ' + state.home.title + ' in ' + state.home.city + '.';
  start.min = dateValue(new Date());
  start.value = offsetDate(start.min,14);
  end.min = offsetDate(start.value,1);
  end.value = offsetDate(start.value,7);
  dialog.showModal();
}
start.addEventListener('input', () => {
  end.min = offsetDate(start.value || start.min,1);
});
message.addEventListener('input', () => message.setCustomValidity(''));
requestForm.addEventListener('submit', event => {
  event.preventDefault();
  if (!message.value.trim()) {
    message.setCustomValidity('Enter a message for the host.');
    message.reportValidity(); return;
  }
  if (!dialog.open || !selectedHome || !requestForm.reportValidity()) return;
  state.requests.unshift({...state.home, to:selectedHome.city, start:start.value, end:end.value, message:message.value.trim(), status:'Pending'});
  save();
  $('count').textContent = state.requests.length;
  dialog.close();
  showView('requests','Demo request sent. You can now review it as the host.');
  document.querySelector('[data-view="requests"]').focus();
});

const homeForm = $('home-form');
homeForm.addEventListener('input', e => e.target.setCustomValidity(''));
homeForm.addEventListener('submit', event => {
  event.preventDefault();
  const updated = {};
  for (const field of Object.keys(initialHome)) {
    const input = homeForm.elements[field];
    updated[field] = input.value.trim();
    if (!updated[field]) {
      input.setCustomValidity('Enter a value for this field.'); input.reportValidity(); return;
    }
  }
  state.home = updated;
  save();
  showView('browse','Your demo home is ready to offer in a swap.');
  document.querySelector('[data-view="browse"]').focus();
});

function renderRequests() {
  const inbox = $('inbox');
  inbox.replaceChildren();
  if (!state.requests.length) {
    inbox.append(element('p','Your requests will appear here after you choose a home and propose a swap.','panel'));
  }
  for (const r of state.requests) {
    const to = homes.find(h => h.city === r.to);
    const card = element('article', undefined, 'panel');
    const status = element('p',r.status,'location');
    card.append(status, element('h3',r.title+' in '+r.city+' for '+to.title+' in '+r.to),
      element('p',displayDate(r.start)+' – '+displayDate(r.end)), element('p','Offered home: '+r.description), element('p','Message: '+r.message));
    if (r.status === 'Pending') {
      const actions = element('div',undefined,'actions');
      for (const [label,next] of [['Accept swap','Accepted'],['Decline swap','Declined']]) {
        const button = element('button',label);
        button.addEventListener('click', () => {
          r.status = next; save();
          status.textContent = next;
          actions.remove();
          status.tabIndex = -1; status.focus();
          $('notice').textContent = 'Swap '+next.toLowerCase()+' for '+r.to+'.';
        });
        actions.append(button);
      }
      card.append(actions);
    }
    inbox.append(card);
  }
}
$('count').textContent = state.requests.length;
renderHomes();
