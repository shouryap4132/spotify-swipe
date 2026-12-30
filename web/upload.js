// Upload page: stats and swiping from a Spotify data download. No sign-in.
(() => {
  const h = React.createElement;
  const { useState, useMemo } = React;

  let library = null; // the parsed download, kept in memory only
  const coverCache = new Map();

  const monthYear = (time) => new Date(time).toLocaleDateString(undefined, { month: "short", year: "numeric" });
  const number = (n) => Math.round(n).toLocaleString();

  // Public cover-art lookup; it needs no account.
  function coverFor(uri) {
    const id = /^spotify:track:(\w+)$/.exec(uri)?.[1];
    if (!id) return Promise.resolve("");
    if (!coverCache.has(id)) {
      coverCache.set(
        id,
        fetch("https://open.spotify.com/oembed?url=" + encodeURIComponent("https://open.spotify.com/track/" + id))
          .then((r) => (r.ok ? r.json() : {}))
          .then((data) => data.thumbnail_url || "")
          .catch(() => "")
      );
    }
    return coverCache.get(id);
  }

  // The swipe screen (app/index.js) asks these for its data.
  window.Spicetify = {
    React,
    manual: true, // can't edit playlists, so the review screen gives a list instead
    coverFor,
    Player: {
      playUri(uri) {
        if (uri.startsWith("spotify:track:")) location.href = uri; // opens the Spotify app
      },
    },
    Platform: {
      RootlistAPI: {
        getContents: async () => ({
          items: library.playlists.map((p, i) => ({
            type: "playlist",
            uri: `upload:${i}:${p.name}`,
            name: p.name,
            images: [],
            isOwnedBySelf: true,
          })),
        }),
      },
      PlaylistAPI: {
        getMetadata: async () => ({ canRemove: true }),
        async getContents(uri) {
          const playlist = library.playlists[Number(uri.split(":")[1])];
          const counts = new Map(SpotifyHistory.songs(library.plays).map((s) => [s.key, s]));
          const since = library.plays.length ? monthYear(library.plays[0].time) : "";
          const songs = new Map();
          for (const { track, addedDate } of playlist.items || []) {
            if (!track?.trackName) continue;
            const key = SpotifyHistory.songKey(track.artistName, track.trackName);
            const id = track.trackUri || key;
            const stats = counts.get(key);
            const plays = stats?.plays || 0;
            songs.set(id, {
              uid: id,
              uri: id,
              name: track.trackName,
              artists: [{ name: track.artistName }],
              addedAt: addedDate,
              plays,
              note: !since
                ? ""
                : plays
                  ? `▶ ${number(plays)} ${plays === 1 ? "play" : "plays"} · last ${monthYear(stats.last)}`
                  : `💤 Not played since at least ${since}`,
            });
          }
          return { items: [...songs.values()] };
        },
      },
    },
  };

  const pill = (value, label, selected, select) =>
    h(
      "button",
      { type: "button", key: value, className: `ps-button ${selected === value ? "ps-primary" : ""}`, onClick: () => select(value) },
      label
    );

  function Stats() {
    const [type, setType] = useState("songs");
    const [range, setRange] = useState("all");
    const [by, setBy] = useState("plays");
    const { plays, full } = library;

    const years = useMemo(() => [...new Set(plays.map((p) => new Date(p.time).getFullYear()))].reverse(), []);
    const selected = useMemo(() => {
      if (range === "all") return plays;
      if (/^\d{4}$/.test(range)) return plays.filter((p) => new Date(p.time).getFullYear() === Number(range));
      // Counted back from the newest play, since the download is a snapshot.
      const from = plays[plays.length - 1].time - Number(range.slice(1)) * 86400000;
      return plays.filter((p) => p.time >= from);
    }, [range]);
    const rows = useMemo(
      () => SpotifyHistory[type](selected).filter((row) => row.plays > 0).sort((a, b) => b[by] - a[by] || b.ms - a.ms),
      [selected, type, by]
    );
    const minutes = selected.reduce((sum, p) => sum + p.ms, 0) / 60000;
    const playCount = selected.filter((p) => p.ms >= 30000).length;

    return h(
      "section",
      { className: "sw-page" },
      h(
        "div",
        { className: "sw-totals" },
        h("div", null, h("b", null, number(minutes)), h("span", null, "minutes")),
        h("div", null, h("b", null, number(playCount)), h("span", null, "plays"))
      ),
      h("p", { className: "ps-sub" }, `${monthYear(plays[0].time)} to ${monthYear(plays[plays.length - 1].time)}`),
      h("div", { className: "ps-bar" }, ["songs", "artists", full && "albums"].filter(Boolean).map((v) => pill(v, "Top " + v, type, setType))),
      h(
        "div",
        { className: "ps-bar" },
        h(
          "select",
          { value: range, "aria-label": "Time range", onChange: (e) => setRange(e.target.value) },
          h("option", { value: "all" }, "All of it"),
          h("option", { value: "d28" }, "Last 4 weeks"),
          h("option", { value: "d182" }, "Last 6 months"),
          years.map((y) => h("option", { key: y, value: String(y) }, y))
        ),
        h(
          "select",
          { value: by, "aria-label": "Rank by", onChange: (e) => setBy(e.target.value) },
          h("option", { value: "plays" }, "by plays"),
          h("option", { value: "ms" }, "by time")
        )
      ),
      h(
        "ol",
        { className: "sw-list" },
        rows.slice(0, 50).map((row, i) =>
          h(
            "li",
            { key: row.key },
            h("b", null, i + 1),
            h("div", null, h("span", { className: "sw-name" }, row.name), row.sub && h("span", null, row.sub)),
            h("time", null, `${number(row.plays)} plays · ${number(row.ms / 60000)} min`)
          )
        )
      )
    );
  }

  function Upload({ onLoaded }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function load(files) {
      if (!files.length) return;
      setBusy(true);
      setError("");
      try {
        const parsed = SpotifyHistory.parse(await SpotifyHistory.read([...files]));
        if (!parsed.plays.length && !parsed.playlists.length) {
          throw new Error("No listening history or playlists found. Choose the zip Spotify sent you.");
        }
        library = parsed;
        onLoaded();
      } catch (e) {
        console.error("[Playlist Swipe]", e);
        setError(e.message);
        setBusy(false);
      }
    }

    return h(
      "section",
      {
        className: "sw-page sw-card",
        onDragOver: (e) => e.preventDefault(),
        onDrop: (e) => {
          e.preventDefault();
          load(e.dataTransfer.files);
        },
      },
      h("h1", null, "Upload your Spotify data"),
      h("p", { className: "ps-sub" }, "No Premium or sign-in needed. Your files are read in this browser and never uploaded anywhere."),
      h(
        "ol",
        null,
        h(
          "li",
          null,
          "Open ",
          h("a", { href: "https://www.spotify.com/account/privacy/", target: "_blank", rel: "noreferrer" }, "your Spotify privacy page"),
          " and find “Download your data”."
        ),
        h("li", null, "Request ", h("b", null, "Account data"), " (your playlists and about a year of history) and ", h("b", null, "Extended streaming history"), " (everything you've ever played)."),
        h("li", null, "Confirm by email, wait for the download links, then add the zip files here together.")
      ),
      h(
        "label",
        { className: "sw-drop" },
        busy ? "Reading..." : "Drop your zip files here, or click to choose",
        h("input", { type: "file", multiple: true, accept: ".zip,.json", disabled: busy, onChange: (e) => load(e.target.files) })
      ),
      error && h("div", { className: "ps-error", role: "alert" }, error)
    );
  }

  function App() {
    const [loaded, setLoaded] = useState(false);
    const [tab, setTab] = useState("stats");

    if (!loaded) {
      return h(
        "main",
        null,
        h(Upload, {
          onLoaded: () => {
            setTab(library.plays.length ? "stats" : "swipe");
            setLoaded(true);
          },
        })
      );
    }

    const tabs = [
      ["stats", "Stats", library.plays.length > 0],
      ["swipe", "Clean playlists", library.playlists.length > 0],
    ].filter(([, , show]) => show);

    return h(
      "main",
      null,
      h(
        "nav",
        null,
        tabs.map(([id, label]) =>
          h("button", { type: "button", key: id, "aria-current": id === tab ? "page" : undefined, onClick: () => setTab(id) }, label)
        ),
        h("button", { type: "button", className: "sw-out", onClick: () => setLoaded(false) }, "Add different files")
      ),
      !library.playlists.length &&
        h("p", { className: "sw-hint" }, "To swipe through playlists, also add your “Account data” zip (use “Add different files” and pick both)."),
      tab === "stats" ? h(Stats) : window.render()
    );
  }

  ReactDOM.createRoot(document.getElementById("root")).render(h(App));
})();
