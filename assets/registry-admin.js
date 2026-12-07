(() => {
  "use strict";
  const specialtyOptions = [
    { id: "clinical-trauma", ua: "Клінічна психологія та психологія травми", en: "Clinical psychology and trauma psychology" },
    { id: "children-adolescents", ua: "Клінічна психологія та психотерапія дітей та підлітків", en: "Clinical psychology and psychotherapy for children and adolescents" },
    { id: "family-psychotherapy", ua: "Клінічна психологія та сімейна психотерапія", en: "Clinical psychology and family psychotherapy" },
    { id: "clinical-supervision", ua: "Клінічна супервізія", en: "Clinical supervision" },
    { id: "counselling-teaching", ua: "Викладання психологічного консультування та психотерапія травми", en: "Teaching psychological counselling and trauma psychotherapy" }
  ];
  const copy = {
    ua: {
      optionalNote: "Усі поля профілю необов'язкові. Тут зберігаються лише дані публічного профілю, без заяв, оплат чи особистих документів.", profileInvalid: "Перевірте формат заповнених полів.", unnamed: "Профіль без імені",
      title: "Керування реєстром", disconnected: "Панель ще не підключена до бази даних. Додавання реальних профілів поки недоступне.", back: "До реєстру", login: "Вхід адміністратора", email: "Email", password: "Пароль", signIn: "Увійти", signOut: "Вийти", loading: "Завантаження…", signingIn: "Перевіряємо доступ…", denied: "Не вдалося увійти. Перевірте дані та права адміністратора.", new: "Новий профіль", edit: "Редагування профілю", create: "Новий профіль", empty: "Реальних профілів ще немає.", save: "Зберегти", saving: "Зберігаємо…", saved: "Профіль збережено.", failed: "Не вдалося зберегти. Введені дані залишились у формі. Перевірте підключення та повторіть спробу.", loadFailed: "Не вдалося завантажити профілі.", duplicate: "Такий номер уже існує. Вкажіть унікальний номер.", conflict: "Профіль змінено в іншій сесії або доступ втрачено. Дані форми збережено на екрані; оновіть список перед повторним збереженням.", invalid: "Перевірте обов'язкові поля та формат даних.", geoNote: "Координати центру міста, не домашньої адреси. Точність обмежена до двох знаків.", online: "Онлайн", in_person: "Очно", status: "Видимість", draft: "Чернетка", published: "Опубліковано", hidden: "Приховано", reload: "Оновити список", leave: "Є незбережені зміни. Відкинути їх?", number: "Номер членства", name: "ПІБ", country: "Країна", city: "Місто", code: "Код країни (UA, PL…)", lat: "Широта міста", lng: "Довгота міста", specialties: "Спеціалізації", previousSpecialties: "Раніше збережені спеціалізації", languages: "Мови консультацій (через кому)", bio: "Про фахівця", publicEmail: "Публічний email", website: "Вебсайт (https://)", photo: "Посилання на фото (https://)", mode: "Формат консультацій"
    },
    en: {
      optionalNote: "All profile fields are optional. Only public profile information belongs here, not applications, payments or personal documents.", profileInvalid: "Check the format of the fields you have completed.", unnamed: "Unnamed profile",
      title: "Registry administration", disconnected: "This panel is not connected to a database yet. Adding real profiles is not available.", back: "Back to registry", login: "Administrator sign-in", email: "Email", password: "Password", signIn: "Sign in", signOut: "Sign out", loading: "Loading…", signingIn: "Checking access…", denied: "Sign-in failed. Check your credentials and administrator permissions.", new: "New profile", edit: "Edit profile", create: "New profile", empty: "There are no real profiles yet.", save: "Save", saving: "Saving…", saved: "Profile saved.", failed: "Could not save. Your entries remain in the form. Check your connection and try again.", loadFailed: "Profiles could not be loaded.", duplicate: "This member number already exists. Use a unique number.", conflict: "This profile changed in another session or access was lost. Your entries remain on screen; reload the list before saving again.", invalid: "Check the required fields and data format.", geoNote: "City-centre coordinates, not a home address. Precision is limited to two decimal places.", online: "Online", in_person: "In person", status: "Visibility", draft: "Draft", published: "Published", hidden: "Hidden", reload: "Reload list", leave: "There are unsaved changes. Discard them?", number: "Member number", name: "Full name", country: "Country", city: "City", code: "Country code (UA, PL…)", lat: "City latitude", lng: "City longitude", specialties: "Specialisations", previousSpecialties: "Previously saved specialisations", languages: "Consultation languages (comma-separated)", bio: "About the specialist", publicEmail: "Public email", website: "Website (https://)", photo: "Photo URL (https://)", mode: "Consultation format"
    }
  };
  let lang = new URLSearchParams(location.search).get("lang") === "en" ? "en" : "ua";
  let db, authorised = false, profiles = [], selected = null, dirty = false, busy = false;
  const root = document.getElementById("registry-admin");
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const canLeave = () => !dirty || confirm(copy[lang].leave);
  function status(message, error = false) {
    const target = root.querySelector(".admin-status");
    if (target) { target.textContent = message; target.dataset.error = String(error); }
  }
  function showLogin() {
    const c = copy[lang];
    document.documentElement.lang = lang === "ua" ? "uk" : "en";
    document.title = `${c.title} | ${lang === "ua" ? "МАКПП" : "IACPP"}`;
    document.querySelectorAll("[data-lang]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.lang === lang)));
    document.querySelector(".admin-header > a").href = `index.html?lang=${lang}#registry`;
    if (!RegistryData.configured()) {
      root.innerHTML = `<h1>${c.title}</h1><p class="admin-note">${c.disconnected}</p><a href="index.html?lang=${lang}#registry">${c.back}</a>`;
      return;
    }
    if (authorised) { renderWorkspace(); return; }
    root.innerHTML = `<div class="admin-login"><h1>${c.login}</h1><form novalidate><div class="admin-field"><label for="admin-email">${c.email} *</label><input id="admin-email" type="email" name="email" autocomplete="username" required></div><div class="admin-field"><label for="admin-password">${c.password} *</label><input id="admin-password" type="password" name="password" autocomplete="current-password" required></div><button type="submit" class="primary">${c.signIn}</button></form><p class="admin-status" role="status" aria-live="polite"></p></div>`;
    root.querySelector("form").onsubmit = async event => {
      event.preventDefault(); if (busy) return;
      const form = event.currentTarget;
      if (!form.checkValidity()) { status(c.invalid, true); form.reportValidity(); return; }
      busy = true; form.querySelector("button").disabled = true; status(c.signingIn);
      try {
        db = await RegistryData.getClient();
        const { data, error } = await db.auth.signInWithPassword({ email: form.elements.email.value.trim(), password: form.elements.password.value });
        form.elements.password.value = "";
        if (error || !data.user) throw new Error("Sign-in failed");
        const role = await db.from("registry_admins").select("user_id").eq("user_id", data.user.id).maybeSingle();
        if (role.error || !role.data) { await db.auth.signOut(); throw new Error("No administrator role"); }
        await loadProfiles();
        authorised = true;
        renderWorkspace();
      } catch (_error) { status(c.denied, true); }
      finally { busy = false; form.querySelector("button").disabled = false; }
    };
  }
  async function loadProfiles() {
    const next = [];
    for (let start = 0; ; start += 500) {
      const { data, error } = await db.from("registry_profiles").select("*").order("member_number").range(start, start + 499);
      if (error) throw error;
      next.push(...data);
      if (data.length < 500) break;
    }
    profiles = next;
  }
  function renderWorkspace() {
    const c = copy[lang];
    root.innerHTML = `<div class="admin-toolbar"><h1>${c.title}</h1><button type="button" data-new class="primary">${c.new}</button><button type="button" data-reload>${c.reload}</button><button type="button" data-signout>${c.signOut}</button></div><p class="admin-status" role="status" aria-live="polite"></p><div class="admin-layout"><aside class="admin-profiles"></aside><section class="admin-editor"></section></div>`;
    renderList(); renderEditor(selected);
    root.querySelector("[data-new]").onclick = () => { if (!busy && canLeave()) { selected = null; renderList(); renderEditor(null); } };
    root.querySelector("[data-signout]").onclick = async () => {
      if (busy || !canLeave()) return;
      await db.auth.signOut({ scope: "local" }); authorised = false; profiles = []; selected = null; dirty = false; showLogin();
    };
    root.querySelector("[data-reload]").onclick = async () => {
      if (busy || !canLeave()) return;
      busy = true; status(c.loading);
      try { await loadProfiles(); selected = profiles.find(p => p.id === selected?.id) || null; renderWorkspace(); } catch (_error) { status(c.loadFailed, true); }
      finally { busy = false; }
    };
  }
  function renderList() {
    const c = copy[lang];
    root.querySelector(".admin-profiles").innerHTML = profiles.length ? profiles.map(p => `<button type="button" data-id="${esc(p.id)}" aria-pressed="${selected?.id === p.id}">${esc(RegistryData.localizedText(p.display_name, lang) || c.unnamed)}<small>${esc(p.member_number || p.id.slice(0, 8))} · ${c[p.status]}</small></button>`).join("") : `<p class="admin-note">${c.empty}</p>`;
    root.querySelectorAll("[data-id]").forEach(button => button.onclick = () => { if (!busy && canLeave()) { selected = profiles.find(p => p.id === button.dataset.id); renderList(); renderEditor(selected); } });
  }
  function specialtyChoices(value) {
    const locales = ["ua", "en"];
    const saved = Object.fromEntries(locales.map(locale => [locale, RegistryData.list(value, locale).filter(item => typeof item === "string" && item.trim())]));
    const normalize = text => text.trim().replace(/\s+/g, " ").toLowerCase();
    const choices = specialtyOptions.map(option => ({ ...option, selected: locales.some(locale => saved[locale].some(item => normalize(item) === normalize(option[locale]))) }));
    // Keep unmatched legacy entries in their original language until explicitly deselected.
    const previous = locales.flatMap(locale => [...new Set(saved[locale])]
      .filter(item => !specialtyOptions.some(option => normalize(option[locale]) === normalize(item)))
      .map((item, index) => ({ id: `previous-${locale}-${index}`, ua: "", en: "", [locale]: item, label: `${item} (${locale.toUpperCase()})`, selected: true })));
    return { choices, previous };
  }
  function renderEditor(profile) {
    const c = copy[lang];
    const p = profile || {};
    const { choices, previous } = specialtyChoices(p.specialties);
    const specialtyCheckbox = option => `<label class="admin-specialty-option"><input type="checkbox" name="specialty" value="${esc(option.id)}" ${option.selected ? "checked" : ""}><span>${esc(option.label || option[lang])}</span></label>`;
    const input = (key, label, value = "", options = {}) => `<div class="admin-field ${options.wide ? "admin-wide" : ""}"><label for="profile-${key}">${label}</label>${options.textarea ? `<textarea id="profile-${key}" name="${key}" maxlength="5000">${esc(value)}</textarea>` : `<input id="profile-${key}" name="${key}" type="${options.type || "text"}" value="${esc(value)}" ${options.extra || 'maxlength="300"'}>`}</div>`;
    const bilingual = (key, label, value, options = {}) => ["ua", "en"].map(locale => input(`${key}_${locale}`, `${label} (${locale === "ua" ? "UA" : "EN"})`, options.array ? RegistryData.list(value, locale).join(", ") : RegistryData.text(value, locale), options)).join("");
    root.querySelector(".admin-editor").innerHTML = `<h2>${p.id ? c.edit : c.create}</h2><p class="admin-note">${c.optionalNote}</p><form id="profile-editor" novalidate><fieldset><div class="admin-form-grid">
      ${input("member_number", c.number, p.member_number, { extra: 'maxlength="80"' })}${input("country_code", c.code, p.country_code, { extra: 'maxlength="2" pattern="[A-Za-z]{2}"' })}
      ${bilingual("display_name", c.name, p.display_name)}${bilingual("country_name", c.country, p.country_name)}${bilingual("city_name", c.city, p.city_name)}
      ${input("latitude", c.lat, p.latitude ?? "", { type: "number", extra: 'min="-85" max="85" step="0.01"' })}${input("longitude", c.lng, p.longitude ?? "", { type: "number", extra: 'min="-180" max="180" step="0.01"' })}<p class="admin-note admin-wide">${c.geoNote}</p>
      <fieldset class="admin-specialties admin-wide"><legend>${c.specialties}</legend><div class="admin-specialty-options">${choices.map(specialtyCheckbox).join("")}</div>${previous.length ? `<div class="admin-specialty-previous"><p>${c.previousSpecialties}</p>${previous.map(specialtyCheckbox).join("")}</div>` : ""}</fieldset>
      ${bilingual("languages", c.languages, p.languages, { array: true })}${bilingual("bio", c.bio, p.bio, { textarea: true })}
      ${input("public_email", c.publicEmail, p.public_email, { type: "email" })}${input("website_url", c.website, p.website_url, { type: "url", extra: 'pattern="https://.*" maxlength="1000"' })}${input("photo_url", c.photo, p.photo_url, { type: "url", wide: true, extra: 'pattern="https://.*" maxlength="1000"' })}
      <div class="admin-checks admin-wide"><span>${c.mode}</span>${["online", "in_person"].map(mode => `<label><input type="checkbox" name="${mode}" ${p.modes?.includes(mode) ? "checked" : ""}>${c[mode]}</label>`).join("")}</div>
      <div class="admin-field"><label for="profile-status">${c.status}</label><select name="status" id="profile-status">${["draft", "published", "hidden"].map(value => `<option value="${value}" ${p.status === value ? "selected" : ""}>${c[value]}</option>`).join("")}</select></div>
      </div></fieldset><div class="admin-controls"><button type="submit" class="primary">${c.save}</button></div></form>`;
    dirty = false;
    const form = root.querySelector("#profile-editor");
    form.oninput = () => { dirty = true; };
    form.onchange = () => { dirty = true; };
    form.onsubmit = async event => {
      event.preventDefault(); if (busy) return;
      if (!form.checkValidity()) { status(c.profileInvalid, true); form.reportValidity(); return; }
      const get = key => form.elements.namedItem(key).value.trim();
      const coordinate = key => get(key) === "" ? null : Number(get(key));
      const checked = key => form.elements.namedItem(key).checked;
      const translated = (key, array = false) => Object.fromEntries(["ua", "en"].map(locale => [locale, array ? get(`${key}_${locale}`).split(",").map(v => v.trim()).filter(Boolean) : get(`${key}_${locale}`)]));
      const selectedSpecialties = new Set([...form.querySelectorAll('[name="specialty"]:checked')].map(input => input.value));
      const specialties = Object.fromEntries(["ua", "en"].map(locale => [locale, [...new Set([...choices, ...previous]
        .filter(option => selectedSpecialties.has(option.id)).map(option => option[locale]).filter(Boolean))]]));
      const payload = {
        member_number: get("member_number") || null, country_code: get("country_code").toUpperCase() || null,
        display_name: translated("display_name"), country_name: translated("country_name"), city_name: translated("city_name"),
        latitude: coordinate("latitude"), longitude: coordinate("longitude"), specialties, languages: translated("languages", true), bio: translated("bio"),
        public_email: get("public_email"), website_url: get("website_url"), photo_url: get("photo_url"),
        modes: ["online", "in_person"].filter(checked), status: get("status")
      };
      busy = true; form.querySelector("fieldset").disabled = true; form.querySelector("button").disabled = true; status(c.saving);
      try {
        const query = p.id ? db.from("registry_profiles").update(payload).eq("id", p.id).eq("updated_at", p.updated_at) : db.from("registry_profiles").insert(payload);
        const { data, error } = await query.select().single();
        if (error) { status(error.code === "23505" ? c.duplicate : error.code === "PGRST116" ? c.conflict : c.failed, true); return; }
        selected = data; const index = profiles.findIndex(item => item.id === data.id); if (index >= 0) profiles[index] = data; else profiles.push(data);
        dirty = false; renderList(); renderEditor(data); status(c.saved);
      } catch (_error) { status(c.failed, true); }
      finally { busy = false; form.querySelector("fieldset").disabled = false; form.querySelector("button").disabled = false; }
    };
  }
  document.querySelectorAll("[data-lang]").forEach(button => button.onclick = () => {
    if (busy || !canLeave()) return;
    lang = button.dataset.lang; dirty = false;
    const url = new URL(location.href); url.searchParams.set("lang", lang); history.replaceState(null, "", url); showLogin();
  });
  window.addEventListener("beforeunload", event => { if (dirty) { event.preventDefault(); event.returnValue = ""; } });
  showLogin();
})();
