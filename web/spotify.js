// Spotify sign-in (Authorization Code with PKCE, no client secret) and the few
// Web API calls the app needs.
const Spotify = (() => {
  const SCOPES = [
    "playlist-read-private",
    "playlist-read-collaborative",
    "playlist-modify-public",
    "playlist-modify-private",
    "user-top-read",
    "user-read-recently-played",
    "user-modify-playback-state",
  ].join(" ");

  const store = {
    get: (k) => localStorage.getItem("sw:" + k),
    set: (k, v) => localStorage.setItem("sw:" + k, v),
    del: (k) => localStorage.removeItem("sw:" + k),
  };

  const redirectUri = () => location.origin + location.pathname.replace(/[^/]*$/, "");

  const base64url = (bytes) =>
    btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  const random = () => base64url(crypto.getRandomValues(new Uint8Array(48)));

  async function authorizeUrl() {
    const verifier = random();
    const state = random();
    sessionStorage.setItem("sw:verifier", verifier);
    sessionStorage.setItem("sw:state", state);
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    return (
      "https://accounts.spotify.com/authorize?" +
      new URLSearchParams({
        client_id: store.get("clientId"),
        response_type: "code",
        redirect_uri: redirectUri(),
        state,
        scope: SCOPES,
        code_challenge_method: "S256",
        code_challenge: base64url(new Uint8Array(hash)),
      })
    );
  }

  const login = async () => location.assign(await authorizeUrl());

  async function tokenRequest(params) {
    const response = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: store.get("clientId"), ...params }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error_description || "Spotify sign-in failed.");
      error.code = data.error;
      throw error;
    }
    store.set("access", data.access_token);
    store.set("expires", Date.now() + (data.expires_in - 60) * 1000);
    if (data.refresh_token) store.set("refresh", data.refresh_token);
  }

  // Call once on page load: finishes sign-in if Spotify just sent us back.
  async function handleRedirect() {
    const query = new URLSearchParams(location.search);
    if (!query.has("code") && !query.has("error")) return;
    const expected = sessionStorage.getItem("sw:state");
    const verifier = sessionStorage.getItem("sw:verifier");
    sessionStorage.removeItem("sw:state");
    sessionStorage.removeItem("sw:verifier");
    history.replaceState(null, "", location.pathname);
    if (!expected || query.get("state") !== expected) throw new Error("Sign-in expired. Try again.");
    if (query.has("error")) throw new Error("Sign-in was cancelled.");
    await tokenRequest({
      grant_type: "authorization_code",
      code: query.get("code"),
      redirect_uri: redirectUri(),
      code_verifier: verifier,
    });
  }

  function logout() {
    ["access", "expires", "refresh"].forEach(store.del);
    window.dispatchEvent(new Event("sw-logout"));
  }

  let refreshing = null;
  async function accessToken() {
    if (store.get("access") && Date.now() < Number(store.get("expires"))) return store.get("access");
    refreshing ||= tokenRequest({ grant_type: "refresh_token", refresh_token: store.get("refresh") })
      .catch((error) => {
        if (error.code === "invalid_grant") logout();
        throw error;
      })
      .finally(() => (refreshing = null));
    await refreshing;
    return store.get("access");
  }

  async function api(path, { method = "GET", body } = {}, attempt = 0) {
    const response = await fetch("https://api.spotify.com/v1" + path, {
      method,
      headers: {
        Authorization: "Bearer " + (await accessToken()),
        ...(body && { "Content-Type": "application/json" }),
      },
      body: body && JSON.stringify(body),
    });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // Some errors come back as plain text.
    }
    if (response.ok) return data;

    const reason = data?.error?.reason;
    const wait = Number(response.headers.get("Retry-After")) || 2;
    if (response.status === 429 && reason !== "QUOTA_EXCEEDED" && attempt < 3 && wait <= 30) {
      await new Promise((resolve) => setTimeout(resolve, wait * 1000));
      return api(path, { method, body }, attempt + 1);
    }
    if (response.status === 401) logout();

    const error = new Error(
      response.status === 403
        ? "Spotify refused this. Check that your account is added under User Management in your Spotify app, and that the app owner has Premium."
        : response.status === 429
          ? "Spotify's request limit is used up for now. Try again later."
          : data?.error?.message || text || `Spotify error ${response.status}`
    );
    error.status = response.status;
    error.reason = reason;
    throw error;
  }

  async function all(path) {
    const items = [];
    for (let offset = 0; ; ) {
      const page = await api(`${path}${path.includes("?") ? "&" : "?"}offset=${offset}`);
      items.push(...page.items);
      offset += page.items.length;
      if (!page.next || !page.items.length) return items;
    }
  }

  return {
    store,
    redirectUri,
    authorizeUrl,
    login,
    logout,
    handleRedirect,
    api,
    all,
    signedIn: () => Boolean(store.get("refresh")),
  };
})();
