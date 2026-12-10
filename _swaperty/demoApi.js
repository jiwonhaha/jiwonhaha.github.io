// Local data transport for the original Swaperty React pages on GitHub Pages.
const key = 'swaperty-react-demo-v1';
const password = 'swaperty';
const destinations = [
  ['London', 'The garden flat'], ['Edinburgh', 'A tenement by the park'],
  ['Birmingham', 'Canalside apartment'], ['Bournemouth', 'The seaside cottage'],
  ['Manchester', 'The warehouse loft'], ['Liverpool', 'A terrace near the docks']
];
function initialState() {
  const homes = destinations.concat([['York', 'Courtyard flat']]).map(([city, title], index) => ({
    id: index + 1, user_id: city === 'York' ? 1 : 2, title, province: city,
    address: 'Example property in ' + city, postcode: 'Demo',
    image: city === 'York' ? './logo.ico' : './images/' + city.toLowerCase() + '.jpg',
    description: 'A furnished home in ' + city + ' with a kitchen, Wi-Fi and a space to work.',
    swapIn: '01.01.' + new Date().getFullYear(), swapOut: '31.12.' + (new Date().getFullYear()+1),
    Wifi: true, Kitchen: true, Workspace: true, request: false
  }));
  const accounts = [{id:1, username:'guest@swaperty.example'}, {id:2, username:'host@swaperty.example'}];
  const state = {accounts, homes, requests:[], nextHome:8, nextRequest:1, active:null};
  try {
    const previous = JSON.parse(sessionStorage.getItem('swaperty-demo-v1'));
    if (previous?.home?.title) {
      Object.assign(homes[6], {title:previous.home.title, province:previous.home.city, description:previous.home.description});
      for (const r of previous.requests || []) {
        const home = homes.find(h=>h.province === r.to);
        if (home) state.requests.push({id:state.nextRequest++, user_id:1, HouseData_id:home.id, fromHouse_id:7,
          fromEmail:accounts[0].username, swapin:r.start.split('-').reverse().join('.'), swapout:r.end.split('-').reverse().join('.'),
          explain:r.message, status:['Pending','Accepted','Declined'].indexOf(r.status)});
      }
    }
  } catch { /* A fresh session can always use the sample listings. */ }
  return state;
}
function load() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key));
    if (saved && ['homes','accounts','requests'].every(k=>Array.isArray(saved[k]))) return saved;
  } catch { /* Use the in-memory store when storage is unavailable. */ }
  return initialState();
}
const store = load();
function save() {
  try { sessionStorage.setItem(key, JSON.stringify(store)); } catch { /* Keep the current session usable in memory. */ }
}
export function activeUser() {
  const user = store.accounts.find(a=>a.id===store.active);
  return user ? {user_id:user.id, username:user.username} : null;
}
async function digest(salt, value) {
  const bytes = new TextEncoder().encode(salt + ':' + value);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), n=>n.toString(16).padStart(2,'0')).join('');
}
export async function signIn(name, secret) {
  const user = store.accounts.find(a=>a.username===name.trim().toLowerCase());
  if (!user || (user.salt ? await digest(user.salt,secret)!==user.hash : secret!==password)) return null;
  store.active=user.id; save(); return activeUser();
}
export function signOut() {store.active=null; save();}

function listing(h) {
  return {...h, request:store.requests.some(r=>r.HouseData_id===h.id && r.status===0)};
}
function fields(data) {
  const result = {};
  for (const [key,value] of data) {
    if (value === 'true' || value === 'false') result[key] = value === 'true';
    else if (['user_id','HouseData_id','fromHouse_id','status'].includes(key)) result[key] = Number(value);
    else result[key] = value;
  }
  return result;
}
async function listingFields(data) {
  const values = fields(data);
  if (values.image instanceof File) {
    const file = values.image;
    if (!['image/jpeg','image/png'].includes(file.type)) throw Error('Choose a PNG or JPEG.');
    values.image = await new Promise((resolve,reject)=>{
      const reader = new FileReader();
      reader.onload=()=>resolve(reader.result); reader.onerror=()=>reject(reader.error); reader.readAsDataURL(file);
    });
  }
  return values;
}
function parts(url) {return url.split('/').filter(Boolean).map(decodeURIComponent);}
function read(url) {
  const [resource,filter,value] = parts(url);
  if (resource==='housedata') {
    if (!filter) return store.homes.map(listing);
    if (filter==='province') return store.homes.filter(h=>h.province.toLowerCase()===value.trim().toLowerCase()).map(listing);
    if (filter==='uid') return store.homes.filter(h=>h.user_id===Number(value)).map(listing);
    const home=store.homes.find(h=>h.id===Number(filter));
    return home ? listing(home) : {};
  }
  if (resource==='request' && filter==='userID') return store.requests.filter(r=>r.user_id===Number(value));
  if (resource==='request' && filter==='houseID') return store.requests.filter(r=>r.HouseData_id===Number(value));
  throw Error('Unknown demo resource.');
}
function dateNumber(value) {
  const match=/^(\d\d)\.(\d\d)\.(\d{4})$/.exec(value);
  if (!match) return NaN;
  const [,day,month,year]=match.map(Number);
  const date=new Date(year,month-1,day,12);
  return date.getFullYear()===year && date.getMonth()===month-1 && date.getDate()===day ? date.getTime() : NaN;
}
async function create(url,data) {
  const [resource] = parts(url);
  if (resource==='login') {
    const username=String(data.get('email')).trim().toLowerCase();
    if (!username || store.accounts.some(a=>a.username===username)) return {status:409};
    const salt=crypto.randomUUID();
    const hash=await digest(salt,data.get('password'));
    store.accounts.push({id:Math.max(...store.accounts.map(a=>a.id))+1,username,salt,hash});
  } else if (resource==='contactUs') {
    window.alert('Demo message received in this tab. No email was sent.');
  } else if (resource==='housedata') {
    store.homes.push({image:'./logo.ico', ...await listingFields(data),id:store.nextHome++,user_id:store.active});
  } else if (resource==='request') {
    const r=fields(data);
    if (!(dateNumber(r.swapout)>dateNumber(r.swapin)) || !r.explain.trim()) throw Error('Enter a message and valid swap dates. Swap out must follow swap in.');
    if (r.HouseData_id===r.fromHouse_id) throw Error('Choose a different home to exchange.');
    store.requests.unshift({...r,id:store.nextRequest++,user_id:store.active,status:0});
  } else throw Error('Unknown demo resource.');
  save(); return {status:201};
}
async function update(url,data) {
  const [resource,id]=parts(url);
  if (resource==='housedata') {
    const home=store.homes.find(h=>h.id===Number(id));
    if (home) Object.assign(home,await listingFields(data));
  } else if(resource==='request') {
    const r=store.requests.find(r=>r.id===Number(id));
    if (r) r.status=Number(data.get('status'));
  } else throw Error('Unknown demo resource.');
  save(); return {status:200};
}
function remove(url) {
  const [resource,id]=parts(url), target=Number(id);
  if (resource==='housedata') {
    store.homes=store.homes.filter(h=>h.id!==target);
    store.requests=store.requests.filter(r=>r.HouseData_id!==target && r.fromHouse_id!==target);
  } else if(resource==='request') store.requests=store.requests.filter(r=>r.id!==target);
  save();
}
export default {
  get: async url=>({data:read(url)}), post:create, put:update,
  delete: async url=>{remove(url); return {status:204};}
};
