(() => {
  "use strict";
  const scripts = new Map();
  const fields = "id,member_number,display_name,country_code,country_name,city_name,latitude,longitude,specialties,languages,modes,bio,public_email,website_url,photo_url";
  let client;
  const demo = {
    id: "demo-profile", member_number: "DEMO-001", demo: true,
    display_name: { ua: "Приклад профілю", en: "Example profile" },
    country_code: "UA", country_name: { ua: "Україна", en: "Ukraine" },
    city_name: { ua: "Київ", en: "Kyiv" }, latitude: 50.45, longitude: 30.52,
    specialties: { ua: ["Демонстрація"], en: ["Demonstration"] },
    languages: { ua: ["Українська", "Англійська"], en: ["Ukrainian", "English"] },
    modes: ["online", "in_person"],
    bio: {
      ua: "Це вигаданий профіль для демонстрації реєстру. Він не представляє реальну людину, не підтверджує членство чи кваліфікацію та не приймає звернень.",
      en: "This fictional profile demonstrates the registry. It does not represent a real person, confirm membership or qualifications, or accept enquiries."
    },
    public_email: "", website_url: "", photo_url: ""
  };
  function loadScript(src) {
    if (!scripts.has(src)) scripts.set(src, new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.onload = resolve;
      script.onerror = () => { scripts.delete(src); script.remove(); reject(new Error("Library unavailable")); };
      document.head.append(script);
    }));
    return scripts.get(src);
  }
  function configured() {
    const config = window.MAKPP_REGISTRY_CONFIG || {};
    return Boolean(config.url && config.publishableKey);
  }
  async function getClient() {
    if (!configured()) throw new Error("Registry not connected");
    const config = window.MAKPP_REGISTRY_CONFIG;
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(config.url)) throw new Error("Invalid project URL");
    let publicKey = config.publishableKey.startsWith("sb_publishable_");
    try {
      const payload = config.publishableKey.split(".")[1];
      publicKey ||= JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))).role === "anon";
    } catch (_error) {}
    if (!publicKey) throw new Error("Only a public project key is allowed");
    if (!client) {
      await loadScript("assets/vendor/supabase.js");
      client = window.supabase.createClient(config.url, config.publishableKey, {
        auth: { persistSession: false, detectSessionInUrl: false, autoRefreshToken: true },
        global: { fetch: (url, options = {}) => {
          const timeout = AbortSignal.timeout(15000);
          return fetch(url, { ...options, signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout });
        } }
      });
    }
    return client;
  }
  async function publicProfiles(signal) {
    if (!configured()) return [demo];
    const db = await getClient();
    const profiles = [];
    for (let start = 0; ; start += 500) {
      const { data, error } = await db.from("registry_profiles").select(fields)
        .eq("status", "published")
        .order("id").range(start, start + 499).abortSignal(signal);
      if (error) throw error;
      profiles.push(...data);
      if (data.length < 500) return profiles;
    }
  }
  const text = (value, lang) => typeof value?.[lang] === "string" ? value[lang] : "";
  const localizedText = (value, lang) => text(value, lang).trim() || text(value, lang === "ua" ? "en" : "ua").trim();
  const list = (value, lang) => Array.isArray(value?.[lang]) ? value[lang] : [];
  const hasCoordinates = profile => [[profile.latitude, -85, 85], [profile.longitude, -180, 180]].every(([value, min, max]) =>
    value !== null && value !== undefined && String(value).trim() !== "" && Number.isFinite(Number(value)) && Number(value) >= min && Number(value) <= max);
  const safeURL = value => {
    try { const url = new URL(value); return url.protocol === "https:" ? url.href : ""; } catch (_error) { return ""; }
  };
  window.RegistryData = { configured, getClient, publicProfiles, loadScript, text, localizedText, list, hasCoordinates, safeURL, demo };
})();
