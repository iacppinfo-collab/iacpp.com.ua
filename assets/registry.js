(() => {
  "use strict";
  const words = {
    ua: {
      unnamed: "Профіль без імені", mapLocation: "Місце діяльності",
      search: "Пошук", searchHint: "Ім'я або номер у реєстрі", country: "Країна", city: "Місто", specialty: "Спеціалізація", all: "Усі",
      members: "Профілів у реєстрі", demo: "Демонстраційний профіль. Не є членом МАКПП.", map: "Карта", list: "Список", world: "Увесь світ",
      profile: "Профіль", onMap: "На карті", close: "Закрити", loading: "Завантажуємо реєстр…", empty: "За цими умовами профілів немає.",
      reset: "Скинути фільтри", found: "Знайдено профілів", failed: "Не вдалося завантажити реєстр. Спробуйте ще раз.", retry: "Спробувати ще раз",
      mapFailed: "Карта зараз недоступна. Профілі можна переглянути у списку.", mapTilesFailed: "Підкладка карти недоступна. Список профілів працює.",
      mapNote: "Позначки відповідають містам професійної діяльності, не точним адресам.", languages: "Мови", online: "Онлайн", in_person: "Очно",
      website: "Вебсайт", contact: "Електронна пошта", noContact: "Демонстраційний профіль не приймає звернень.", cityGroup: "Профілі у місті"
    },
    en: {
      unnamed: "Unnamed profile", mapLocation: "Practice location",
      search: "Search", searchHint: "Name or registry number", country: "Country", city: "City", specialty: "Specialisation", all: "All",
      members: "Registry profiles", demo: "Demonstration profile. Not an IACPP member.", map: "Map", list: "List", world: "Whole world",
      profile: "Profile", onMap: "Show on map", close: "Close", loading: "Loading the registry…", empty: "No profiles match these filters.",
      reset: "Reset filters", found: "Profiles found", failed: "The registry could not be loaded. Please try again.", retry: "Try again",
      mapFailed: "The map is unavailable. Profiles are still available in the list.", mapTilesFailed: "The map background is unavailable. The profile list still works.",
      mapNote: "Markers represent cities of professional practice, not exact addresses.", languages: "Languages", online: "Online", in_person: "In person",
      website: "Website", contact: "Email", noContact: "The demonstration profile does not accept enquiries.", cityGroup: "Profiles in this city"
    }
  };
  let active;
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function destroy() {
    if (!active) return;
    active.abort.abort();
    active.map?.remove();
    active = null;
  }
  async function mount(lang) {
    destroy();
    const root = document.getElementById("member-registry");
    if (!root) return;
    const c = words[lang];
    const state = { root, lang, abort: new AbortController(), profiles: [], filtered: [], map: null, layer: null };
    active = state;
    root.innerHTML = `<p class="registry-status" role="status">${c.loading}</p>`;
    try {
      state.profiles = await RegistryData.publicProfiles(state.abort.signal);
      if (active !== state || !root.isConnected) return;
    } catch (_error) {
      if (active !== state) return;
      root.innerHTML = `<p class="registry-status" role="alert">${c.failed}</p><button class="registry-command" type="button">${c.retry}</button>`;
      root.querySelector("button").onclick = () => mount(lang);
      return;
    }
    const name = profile => RegistryData.localizedText(profile.display_name, lang) || c.unnamed;
    const countryName = profile => RegistryData.localizedText(profile.country_name, lang) || profile.country_code || "";
    const cityName = profile => RegistryData.localizedText(profile.city_name, lang);
    const countryKey = profile => profile.country_code || countryName(profile);
    const cityKey = profile => `${countryKey(profile)}:${cityName(profile)}`;
    const location = profile => [cityName(profile), countryName(profile)].filter(Boolean).join(", ");
    const paragraph = (value, className) => value ? `<p class="${className}">${esc(value)}</p>` : "";
    const details = profile => paragraph(location(profile), "registry-location")
      + paragraph(RegistryData.list(profile.specialties, lang).join(" · "), "registry-detail")
      + paragraph(RegistryData.list(profile.languages, lang).length ? `${c.languages}: ${RegistryData.list(profile.languages, lang).join(", ")}` : "", "registry-detail")
      + paragraph((profile.modes || []).map(m => c[m]).filter(Boolean).join(" · "), "registry-detail");
    const select = (id, label) => `<div class="registry-field"><label for="registry-${id}">${label}</label><select id="registry-${id}"><option value="">${c.all}</option></select></div>`;
    const realCount = state.profiles.filter(p => !p.demo).length;
    root.dataset.view = matchMedia("(max-width: 900px)").matches ? "list" : "map";
    root.innerHTML = `<div class="registry-summary"><span>${c.members}: <strong>${realCount}</strong></span>${state.profiles.some(p => p.demo) ? `<span class="registry-demo-note">${c.demo}</span>` : ""}</div>
      <div class="registry-filters"><div class="registry-field registry-search"><label for="registry-search">${c.search}</label><input id="registry-search" type="search" placeholder="${esc(c.searchHint)}" autocomplete="off"></div>${select("country", c.country)}${select("city", c.city)}${select("specialty", c.specialty)}</div>
      <div class="registry-toolbar"><p class="registry-count" role="status" aria-live="polite"></p><div class="registry-modes" role="group" aria-label="${lang === "ua" ? "Вигляд реєстру" : "Registry view"}"><button type="button" data-view="map">${c.map}</button><button type="button" data-view="list">${c.list}</button></div></div>
      <div class="registry-layout"><div class="registry-map-wrap"><div class="registry-map" id="registry-map" role="region" aria-label="${lang === "ua" ? "Карта членів МАКПП" : "IACPP member map"}"></div><button class="registry-map-reset" type="button">${c.world}</button><p class="registry-map-note">${c.mapNote}</p><p class="registry-map-error" role="status" hidden></p></div><div class="registry-results"></div></div>
      <dialog class="registry-dialog" aria-labelledby="registry-profile-title"><button type="button" class="registry-command registry-dialog-close">${c.close}</button><div class="registry-dialog-body"></div></dialog>`;
    const country = root.querySelector("#registry-country");
    const city = root.querySelector("#registry-city");
    const specialty = root.querySelector("#registry-specialty");
    const search = root.querySelector("#registry-search");
    const dialog = root.querySelector("dialog");
    const setOptions = (element, values) => {
      const saved = element.value;
      element.innerHTML = `<option value="">${c.all}</option>` + [...new Map(values.filter(([value, label]) => value && label)).entries()].sort((a, b) => a[1].localeCompare(b[1], lang === "ua" ? "uk" : "en")).map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join("");
      if ([...element.options].some(o => o.value === saved)) element.value = saved;
    };
    setOptions(country, state.profiles.map(p => [countryKey(p), countryName(p)]));
    setOptions(specialty, state.profiles.flatMap(p => RegistryData.list(p.specialties, lang).map(s => [s, s])));
    const updateCities = () => setOptions(city, state.profiles.filter(p => !country.value || countryKey(p) === country.value).map(p => [cityKey(p), cityName(p)]));
    updateCities();
    function avatar(profile) {
      const url = RegistryData.safeURL(profile.photo_url);
      const initials = RegistryData.localizedText(profile.display_name, lang).split(/\s+/).slice(0, 2).map(s => s[0]).join("");
      return `<span class="registry-avatar" aria-hidden="true">${url ? `<img src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : esc(initials)}</span>`;
    }
    function openProfile(profile) {
      const website = RegistryData.safeURL(profile.website_url);
      const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.public_email || "") ? profile.public_email : "";
      dialog.querySelector(".registry-dialog-body").innerHTML = `${profile.demo ? `<p class="registry-demo-note">${c.demo}</p>` : ""}<h2 id="registry-profile-title">${esc(name(profile))}</h2>${paragraph(profile.member_number, "registry-number")}${paragraph(RegistryData.localizedText(profile.bio, lang), "registry-detail")}${details(profile)}${profile.demo ? `<p>${c.noContact}</p>` : `${email ? `<p><a href="mailto:${esc(email)}">${c.contact}: ${esc(email)}</a></p>` : ""}${website ? `<p><a href="${esc(website)}" target="_blank" rel="noopener noreferrer">${c.website}</a></p>` : ""}`}`;
      if (!dialog.open) dialog.showModal();
    }
    dialog.querySelector("button").onclick = () => dialog.close();
    dialog.addEventListener("click", event => { if (event.target === dialog) { const r = dialog.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close(); } });
    function renderResults() {
      const query = search.value.trim().toLocaleLowerCase();
      state.filtered = state.profiles.filter(p => (!country.value || countryKey(p) === country.value)
        && (!city.value || city.value === cityKey(p))
        && (!specialty.value || RegistryData.list(p.specialties, lang).includes(specialty.value))
        && (!query || `${name(p)} ${p.member_number || ""}`.toLocaleLowerCase().includes(query)));
      root.querySelector(".registry-count").textContent = `${c.found}: ${state.filtered.length}`;
      const results = root.querySelector(".registry-results");
      results.innerHTML = state.filtered.length ? state.filtered.map(p => `<article class="registry-member">${p.demo ? `<span class="registry-badge">${lang === "ua" ? "Демо · не справжній член" : "Demo · not a real member"}</span>` : ""}<div class="registry-member-head">${avatar(p)}<div><h3>${esc(name(p))}</h3>${paragraph(p.member_number, "registry-number")}</div></div>${details(p)}<div class="registry-member-actions"><button class="registry-command primary" type="button" data-profile="${esc(p.id)}">${c.profile}</button>${RegistryData.hasCoordinates(p) ? `<button class="registry-command" type="button" data-map-profile="${esc(p.id)}">${c.onMap}</button>` : ""}</div></article>`).join("") : `<div class="registry-empty"><p>${c.empty}</p><button class="registry-command" type="button" data-reset>${c.reset}</button></div>`;
      results.querySelectorAll("[data-profile]").forEach(button => button.onclick = () => openProfile(state.filtered.find(p => p.id === button.dataset.profile)));
      results.querySelectorAll("[data-map-profile]").forEach(button => button.onclick = async () => {
        const profile = state.filtered.find(p => p.id === button.dataset.mapProfile);
        await setView("map");
        if (state.map && RegistryData.hasCoordinates(profile)) { state.map.setView([profile.latitude, profile.longitude], 6); state.markers.get(profile.id)?.openPopup(); }
      });
      results.querySelector("[data-reset]")?.addEventListener("click", () => { search.value = country.value = city.value = specialty.value = ""; updateCities(); renderResults(); });
      renderMarkers();
    }
    function renderMarkers() {
      if (!state.layer) return;
      state.layer.clearLayers();
      state.markers = new Map();
      const cities = new Map();
      for (const profile of state.filtered) {
        if (!RegistryData.hasCoordinates(profile)) continue;
        const key = countryKey(profile) && cityName(profile) ? cityKey(profile) : `${profile.latitude}:${profile.longitude}`;
        if (!cities.has(key)) cities.set(key, []);
        cities.get(key).push(profile);
      }
      for (const profiles of cities.values()) {
        const first = profiles[0];
        const marker = L.marker([Number(first.latitude), Number(first.longitude)], {
          icon: L.divIcon({ className: `registry-pin${first.demo ? " is-demo" : ""}`, html: String(profiles.length), iconSize: [36, 36], iconAnchor: [18, 18] }),
          title: `${location(first) || c.mapLocation}: ${profiles.length}`, alt: `${location(first) || c.mapLocation}: ${profiles.length}`, keyboard: true
        }).addTo(state.layer);
        const popup = document.createElement("div");
        const title = document.createElement("strong"); title.textContent = location(first) || c.mapLocation; popup.append(title);
        for (const profile of profiles) {
          const button = document.createElement("button"); button.type = "button"; button.textContent = name(profile); button.onclick = () => openProfile(profile); popup.append(button); state.markers.set(profile.id, marker);
        }
        marker.bindPopup(popup, { maxHeight: 280 });
      }
    }
    async function ensureMap() {
      if (state.map) { state.map.invalidateSize(); return; }
      if (state.mapLoading) return state.mapLoading;
      state.mapLoading = (async () => {
        try {
          await RegistryData.loadScript("assets/vendor/leaflet/leaflet.js");
          if (active !== state || !root.isConnected) return;
          const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
          state.map = L.map(root.querySelector(".registry-map"), { minZoom: 0, maxZoom: 12, zoomSnap: 0.25, scrollWheelZoom: false, zoomAnimation: !reducedMotion, fadeAnimation: !reducedMotion });
          const world = () => { state.map.closePopup(); state.map.fitBounds([[-60, -180], [80, 180]], { padding: [12, 12], animate: false }); };
          world();
          const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 12, noWrap: true, bounds: [[-85.0511, -180], [85.0511, 180]], attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' }).addTo(state.map);
          tiles.on("tileerror", () => { const notice = root.querySelector(".registry-map-error"); notice.hidden = false; notice.textContent = c.mapTilesFailed; });
          state.layer = L.layerGroup().addTo(state.map);
          root.querySelector(".registry-map-reset").onclick = world;
          renderMarkers();
        } catch (_error) {
          if (active !== state) return;
          const notice = root.querySelector(".registry-map-error"); notice.hidden = false; notice.textContent = c.mapFailed;
        }
      })();
      await state.mapLoading;
      state.mapLoading = null;
    }
    async function setView(view) {
      root.dataset.view = view;
      root.querySelectorAll(".registry-modes button").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.view === view)));
      if (view === "map") await ensureMap();
    }
    country.onchange = () => { city.value = ""; updateCities(); renderResults(); };
    city.onchange = specialty.onchange = renderResults;
    search.oninput = renderResults;
    root.querySelectorAll(".registry-modes button").forEach(button => button.onclick = () => setView(button.dataset.view));
    renderResults();
    await setView(root.dataset.view);
  }
  window.MemberRegistry = { mount, destroy };
})();
