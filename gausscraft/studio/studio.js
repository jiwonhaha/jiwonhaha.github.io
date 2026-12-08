if (location.protocol === 'file:') {
  location.replace('http://127.0.0.1:8000/gausscraft/studio/');
} else {
  const find = id => document.getElementById(id);
  const photos = find('photos');
  const build = find('build');
  const status = find('status');
  const progress = find('progress');
  const api = '/api/scenes';
  const serviceHelp = find('service-help');
  const source = find('source');
  const form = find('upload');
  const samples = {
    banana: {
      name: 'Banana', description: 'Explore the textured banana mesh and its face-bound Gaussians.',
      views: 95, openingDirection: [-.33, .2, .94]
    },
    lego: {name: 'LEGO', description: 'Explore the LEGO bulldozer reconstructed from 400 views.', views: 400}
  };
  let busy = false;
  let localReconstruction = false;

  function updateControls() {
    const sample = samples[form.elements.scene.value];
    source.disabled = busy;
    photos.disabled = busy || !!sample;
    build.disabled = busy || (!sample && !photos.validity.valid);
    find('sample-panel').hidden = !sample;
    find('upload-panel').hidden = !!sample;
    if (sample) {
      find('sample-panel').textContent = localReconstruction
        ? sample.views + ' views are included for reconstruction.' : sample.description;
    }
    build.textContent = localReconstruction ? 'Reconstruct scene' : 'Open ' + sample.name + ' scene';
  }

  function updateSelection() {
    const files = form.elements.scene.value === 'upload' ? [...photos.files] : [];
    let message = '';
    if (files.length && (files.length < 3 || files.length > 200)) message = 'Choose between 3 and 200 photos.';
    else if (files.some(f => !/\.(jpe?g|png|heic|heif)$/i.test(f.name))) message = 'Choose JPEG, PNG or HEIC images.';
    else if (files.reduce((sum, f) => sum + f.size, 0) + 32772 > 512 * 1024 ** 2) message = 'Choose up to 512 MB of photos.';
    photos.setCustomValidity(message);
    updateControls();
    status.textContent = message || (files.length ? files.length + ' photos selected.' : '');
    serviceHelp.hidden = true;
  }
  photos.addEventListener('change', updateSelection);
  source.addEventListener('change', updateSelection);

  function setBusy(value) {
    busy = value;
    updateControls();
    progress.hidden = !value;
  }

  async function startJob(files, key) {
    if (samples[key]) {
      status.textContent = 'Starting the ' + samples[key].name + ' reconstruction…';
      return fetch(api + '/' + key, {method: 'POST'});
    }
    const table = new TextEncoder().encode(JSON.stringify(files.map(file => ({
      ext: file.name.split('.').pop().toLowerCase(), size: file.size
    }))));
    const length = new DataView(new ArrayBuffer(4));
    length.setUint32(0, table.byteLength);
    status.textContent = 'Uploading photos to this Mac…';
    return fetch(api, {method: 'POST', body: new Blob([length, table, ...files], {type: 'application/octet-stream'})});
  }

  async function serviceReady() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(api, {cache: 'no-store', signal: controller.signal});
      return response.ok && (await response.json()).available === true;
    } catch {
      return false;
    } finally {
      clearTimeout(timeout);
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !photos.reportValidity()) return;
    const files = [...photos.files];
    const key = form.elements.scene.value;
    const sample = samples[key];
    setBusy(true);
    serviceHelp.hidden = true;
    progress.removeAttribute('value');
    try {
      if (localReconstruction && !await serviceReady()) {
        serviceHelp.hidden = false;
        throw new Error('The local reconstruction service could not be reached. You can retry with the same selection.');
      }
      status.textContent = 'Preparing the editor…';
      const {loadScene, prepareEditor} = await import('./editor.js');
      prepareEditor();
      if (!localReconstruction) {
        status.textContent = 'Loading the ' + sample.name + ' scene…';
        await loadScene('./samples/' + key + '-scene/', {
          obj: 'model.obj', mtl: 'model.mtl', gaussians: 'gaussians.bin.gz'
        }, sample.openingDirection);
        status.textContent = sample.name + ' scene ready.';
        find('editor').scrollIntoView({block: 'start'});
        return;
      }
      const response = await startJob(files, key);
      const job = await response.json();
      if (!response.ok) throw new Error(job.message);
      const url = api + '/' + job.id;
      for (;;) {
        const poll = await fetch(url, {cache: 'no-store'});
        const result = await poll.json();
        if (!poll.ok || result.phase === 'failed') throw new Error(result.message);
        if (result.phase === 'ready') {
          status.textContent = 'Loading the mesh and bound Gaussians…';
          await loadScene(url + '/', result);
          status.textContent = 'Reconstruction ready.';
          find('editor').scrollIntoView({block: 'start'});
          break;
        }
        progress.value = result.percent;
        const reconstructing = sample ? 'Reconstructing the ' + sample.name + ' scene' : 'Reconstructing from ' + files.length + ' views';
        status.textContent = (result.phase === 'fitting' ? 'Fitting face-bound Gaussians' : reconstructing) + ' · ' + result.percent + '%';
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    } catch (error) {
      status.textContent = error.message || 'Reconstruction failed. Try again with more overlapping photos.';
    } finally {
      setBusy(false);
    }
  });

  async function initialize() {
    if (['localhost', '127.0.0.1'].includes(location.hostname)) {
      source.disabled = true;
      build.disabled = true;
      localReconstruction = await serviceReady();
    }
    if (localReconstruction) {
      find('upload-option').hidden = false;
      form.querySelector('[value="upload"]').disabled = false;
      find('local-info').hidden = true;
    } else if (!samples[form.elements.scene.value]) {
      find('use-sample').checked = true;
    }
    updateSelection();
  }
  initialize();
}
