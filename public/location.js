const leafletBase = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/';
const defaultCenter = [-7.2575, 112.7521];
let leaflet;

function loadLeaflet() {
  if (leaflet) return leaflet;

  const style = Object.assign(document.createElement('link'), {
    rel: 'stylesheet',
    href: leafletBase + 'leaflet.css',
    integrity: 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=',
    crossOrigin: 'anonymous',
  });
  const script = Object.assign(document.createElement('script'), {
    src: leafletBase + 'leaflet.js',
    integrity: 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=',
    crossOrigin: 'anonymous',
  });
  leaflet = Promise.all([style, script].map(asset => new Promise((resolve, reject) => {
    asset.onload = resolve;
    asset.onerror = reject;
    document.head.append(asset);
  }))).then(() => window.L).catch(error => {
    style.remove();
    script.remove();
    leaflet = undefined;
    throw error;
  });
  return leaflet;
}

export function locationPicker({lat,lon}={}) {
  return `<details class="locationPicker" data-location-picker>
    <summary>Pilih lokasi di peta</summary>
    <p class="mu mapHelp">Klik peta atau geser pin ke lokasi salon.</p>
    <div class="locationMap" role="region" aria-label="Peta lokasi salon"></div>
    <div class="mapActions">
      <button type="button" class="btn ghost sm" data-locate>Gunakan lokasi saya</button>
      <button type="button" class="btn ghost sm" data-clear-pin>Gunakan alamat tanpa pin</button>
    </div>
    <p class="mu" role="status"></p>
    <details class="mapCoordinates"><summary>Masukkan koordinat manual</summary>
      <label>Lintang<input name="lat" type="number" min="-90" max="90" step="any" value="${Number.isFinite(lat)?lat:''}"></label>
      <label>Bujur<input name="lon" type="number" min="-180" max="180" step="any" value="${Number.isFinite(lon)?lon:''}"></label>
    </details>
  </details>`;
}

export function bindLocationPicker(form) {
  const picker = form.querySelector('[data-location-picker]');
  const container = picker.querySelector('.locationMap');
  const status = picker.querySelector('[role=status]');
  const locate = picker.querySelector('[data-locate]');
  const clear = picker.querySelector('[data-clear-pin]');
  const {lat, lon} = form.elements;
  let map, marker, pendingLocation, active = true;

  function point() {
    const latitude = lat.valueAsNumber, longitude = lon.valueAsNumber;
    if (Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) return [latitude, longitude];
    return null;
  }

  function updatePin() {
    const coords = point();
    clear.disabled = !pendingLocation && !lat.value && !lon.value;
    status.textContent = pendingLocation ? 'Mencari lokasi perangkat…' :
      coords ? 'Pin dipilih. Simpan formulir untuk memperbarui lokasi.' : 'Google Maps akan mencari alamat yang kamu isi.';
    if (!map) return;
    if (coords && marker) marker.setLatLng(coords);
    if (coords && !marker) {
      marker = window.L.marker(coords, {draggable: true, autoPan: true, alt: 'Pin salon'}).addTo(map);
      marker.on('dragend', () => setPin(map.wrapLatLng(marker.getLatLng())));
    }
    if (!coords && marker) {
      marker.remove();
      marker = undefined;
    }
  }

  function finishLocationRequest() {
    pendingLocation = undefined;
    locate.disabled = false;
  }

  function setPin({lat: latitude, lng: longitude}) {
    finishLocationRequest();
    lat.value = latitude.toFixed(6);
    lon.value = longitude.toFixed(6);
    updatePin();
  }

  picker.ontoggle = async () => {
    if (!picker.open || !active) return;
    if (map) {
      map.invalidateSize({pan: false});
      return;
    }
    status.textContent = 'Memuat peta…';
    try {
      const L = await loadLeaflet();
      if (!active || !picker.open || map) return;
      const coords = point();
      map = L.map(container, {scrollWheelZoom: false, worldCopyJump: true}).setView(coords || defaultCenter, coords ? 17 : 13);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      }).once('tileerror', () => {
        status.textContent = 'Sebagian peta gagal dimuat. Kamu masih bisa memakai alamat atau koordinat manual.';
      }).addTo(map);
      map.on('click', event => setPin(map.wrapLatLng(event.latlng)));
      updatePin();
    } catch {
      if (active) status.textContent = 'Peta belum bisa dibuka. Kamu masih bisa memakai alamat atau koordinat manual.';
    }
  };

  locate.onclick = () => {
    if (pendingLocation) return;
    if (!navigator.geolocation) {
      status.textContent = 'Lokasi perangkat tidak tersedia.';
      return;
    }
    const request = Symbol();
    pendingLocation = request;
    locate.disabled = true;
    updatePin();
    navigator.geolocation.getCurrentPosition(({coords}) => {
      if (!active || pendingLocation !== request) return;
      setPin({lat: coords.latitude, lng: coords.longitude});
      map?.setView(point(), 17);
    }, () => {
      if (!active || pendingLocation !== request) return;
      finishLocationRequest();
      updatePin();
      status.textContent = 'Lokasi perangkat belum tersedia. Kamu bisa memilih pin dari peta.';
    }, {enableHighAccuracy: true, timeout: 10000});
  };

  clear.onclick = () => {
    finishLocationRequest();
    lat.value = '';
    lon.value = '';
    updatePin();
  };
  lat.onchange = lon.onchange = () => {
    finishLocationRequest();
    updatePin();
    const coords = point();
    if (coords) map?.setView(coords, 17);
  };
  updatePin();

  return () => {
    active = false;
    map?.remove();
  };
}
