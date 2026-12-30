// Fake Spotify for demo.html: answers the same URLs with made-up data, so the
// real app code runs without an account.
(() => {
  const cover = (hue) =>
    "data:image/svg+xml," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="hsl(${hue} 55% 40%)"/><circle cx="150" cy="150" r="70" fill="hsl(${hue} 60% 70%)"/></svg>`
    );
  const names = ["Paper Satellites", "Slow Elevator", "Mango Static", "Night Bus Home", "Cardboard Summer"];
  const track = (i) => ({
    type: "track",
    id: "demo" + i,
    uri: "spotify:track:demo" + i,
    name: names[i],
    artists: [{ name: "Demo Artist " + (i + 1) }],
    album: { images: [{ url: cover(i * 70) }] },
    external_urls: {},
  });

  const fake = (window.fake = {
    calls: [],
    playlist: [0, 1, 2, 3, 4, 1].map((n, i) => ({ added_at: `202${i % 5}-03-10T00:00:00Z`, item: track(n) })),
  });

  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, options = {}) => {
    const url = new URL(input, location.href);
    if (!url.hostname.endsWith("spotify.com")) return realFetch(input, options);
    const method = options.method || "GET";
    const body = options.body && typeof options.body === "string" ? JSON.parse(options.body) : null;
    const path = url.pathname.replace("/v1", "");
    fake.calls.push({ method, path, body });
    const reply = (data, status = 200) => new Response(data ? JSON.stringify(data) : "", { status });
    const page = (items) => reply({ items, next: null });

    if (path === "/me") return reply({ id: "me" });
    if (path === "/me/playlists") {
      return page([
        { uri: "spotify:playlist:demo", name: "Demo Mix", images: [], owner: { id: "me" } },
        { uri: "spotify:playlist:other", name: "Someone else's", images: [], owner: { id: "them" } },
      ]);
    }
    if (path === "/me/top/tracks") return page([track(2), track(0)]);
    if (path === "/me/top/artists") {
      return page([{ id: "a1", name: "Demo Artist 3", images: [{ url: cover(140) }], external_urls: {} }]);
    }
    if (path === "/me/player/recently-played") return page([{ track: track(3), played_at: "2026-12-19T10:00:00Z" }]);
    if (path === "/me/player/play") return reply({ error: { message: "No device", reason: "NO_ACTIVE_DEVICE" } }, 404);
    if (path === "/playlists/demo/items") {
      if (method === "GET") return page(fake.playlist);
      if (method === "DELETE") {
        fake.playlist = fake.playlist.filter((e) => !body.items.some((i) => i.uri === e.item.uri));
      }
      if (method === "POST") {
        body.uris.forEach((uri) => fake.playlist.push({ added_at: new Date().toISOString(), item: track(Number(uri.slice(-1))) }));
      }
      return reply({ snapshot_id: "x" });
    }
    return reply({ error: { message: "Unknown demo address " + path } }, 404);
  };

  // Pretend to be signed in, without touching a real sign-in.
  const real = localStorage;
  const memory = { "sw:clientId": "demo", "sw:refresh": "demo", "sw:access": "demo", "sw:expires": String(Date.now() + 3.6e6) };
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem: (k) => (k in memory ? memory[k] : null),
      setItem: (k, v) => (memory[k] = String(v)),
      removeItem: (k) => delete memory[k],
    },
  });
  fake.realStorage = real;
})();
