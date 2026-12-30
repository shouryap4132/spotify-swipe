// Playlist Swipe: a Spicetify custom app.
// Swipe right to keep, left to mark for removal. Nothing is removed from a
// playlist until you confirm on the review screen.

const SwipeStore = {
  key: (uri) => `playlist-swipe:${uri}`,
  load(uri) {
    try {
      return JSON.parse(localStorage.getItem(this.key(uri))) || {};
    } catch {
      return {};
    }
  },
  save(uri, decisions) {
    localStorage.setItem(this.key(uri), JSON.stringify(decisions));
  },
};

// Play counts from a Spotify data download, so they survive restarts.
const PlayCounts = {
  key: "playlist-swipe-plays",
  load() {
    try {
      return JSON.parse(localStorage.getItem(this.key));
    } catch {
      return null;
    }
  },
  async importFiles(files) {
    const { plays } = SpotifyHistory.parse(await SpotifyHistory.read([...files]));
    if (!plays.length) throw new Error("No listening history found in those files.");
    const data = { since: plays[0].time, byUri: {}, byName: {} };
    for (const song of SpotifyHistory.songs(plays)) {
      data.byName[song.key] = [song.plays, song.last];
      if (song.uri) data.byUri[song.uri] = [song.plays, song.last];
    }
    try {
      localStorage.setItem(this.key, JSON.stringify(data));
    } catch {
      throw new Error("That history is too big to save inside Spotify.");
    }
    return data;
  },
  label(data, track) {
    const found =
      data.byUri[track.uri] || data.byName[SpotifyHistory.songKey(track.artists?.[0]?.name || "", track.name)];
    const [plays, last] = found || [0, 0];
    const when = (time) => new Date(time).toLocaleDateString(undefined, { month: "short", year: "numeric" });
    return {
      ...track,
      plays,
      note: plays
        ? `▶ ${plays.toLocaleString()} ${plays === 1 ? "play" : "plays"} · last ${when(last)}`
        : `💤 Not played since at least ${when(data.since)}`,
    };
  },
};

function flattenRootlist(items, out = []) {
  for (const item of items || []) {
    if (item.type === "folder") flattenRootlist(item.items, out);
    else if (item.type === "playlist") out.push(item);
  }
  return out;
}

const canEdit = (p) => p.isOwnedBySelf || p.isCollaborative || p.canAdd;

const artistsOf = (t) =>
  (t.artists || []).map((a) => a.name).join(", ") || t.show?.name || "";

const coverOf = (t) => {
  const images = t.album?.images || t.images || [];
  // Prefer the biggest cover available.
  const best = images.find((i) => i.label === "xlarge") || images.find((i) => i.label === "large") || images[0];
  return best?.url || "";
};

function addedText(addedAt) {
  const date = new Date(addedAt);
  if (!addedAt || Number.isNaN(date.getTime()) || date.getFullYear() < 2000) return "";
  return "Added " + date.toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

function sortTracks(tracks, order) {
  const list = [...tracks];
  const time = (t) => new Date(t.addedAt || 0).getTime() || 0;
  if (order === "oldest") list.sort((a, b) => time(a) - time(b));
  if (order === "newest") list.sort((a, b) => time(b) - time(a));
  if (order === "least") list.sort((a, b) => (a.plays || 0) - (b.plays || 0) || time(a) - time(b));
  if (order === "shuffle") {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
  }
  return list;
}

function PlaylistSwipe() {
  const React = Spicetify.React;
  const h = React.createElement;
  const { useState, useEffect, useRef, useMemo } = React;
  const api = Spicetify.Platform;

  const [screen, setScreen] = useState("pick"); // pick | swipe | review | done
  const [playlists, setPlaylists] = useState(null);
  // Only the Spotify tab loads data here; the web pages handle their own.
  const canImport = typeof SpotifyHistory !== "undefined" && !Spicetify.manual;
  const [counts, setCounts] = useState(() => (canImport ? PlayCounts.load() : null));
  const [order, setOrder] = useState(Spicetify.manual || counts ? "least" : "oldest");
  const [autoplay, setAutoplay] = useState(false);
  const [playlist, setPlaylist] = useState(null);
  const [tracks, setTracks] = useState([]);
  const [decisions, setDecisions] = useState({});
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [removed, setRemoved] = useState([]);
  const [restored, setRestored] = useState(false);
  const [drag, setDrag] = useState({ x: 0, y: 0, active: false, leaving: 0 });
  const start = useRef(null);
  const leaving = useRef(false);

  useEffect(() => {
    api.RootlistAPI.getContents()
      .then((root) => setPlaylists(flattenRootlist(root.items).filter(canEdit)))
      .catch((e) => {
        console.error("[Playlist Swipe]", e);
        setPlaylists([]);
        setError("Couldn't load your playlists. Try reopening this tab.");
      });
  }, []);

  // Paste mode has a single list, so skip the picker.
  useEffect(() => {
    if (Spicetify.paste && playlists?.length) open(playlists[0]);
  }, [playlists]);

  const queue = useMemo(() => tracks.filter((t) => !decisions[t.uid]), [tracks, decisions]);
  const marked = useMemo(() => tracks.filter((t) => decisions[t.uid] === "remove"), [tracks, decisions]);
  const current = queue[0];
  const [, redraw] = useState(0);
  const [copied, setCopied] = useState(false);

  // Fetch covers as they are needed, where the song list doesn't include them.
  useEffect(() => {
    if (!Spicetify.coverFor) return;
    const visible = screen === "review" ? marked : [current, queue[1]];
    visible
      .filter((t) => t && !t.album)
      .forEach((t) =>
        Spicetify.coverFor(t.uri).then((found) => {
          const { url, title } = typeof found === "string" ? { url: found } : found || {};
          t.album = { images: url ? [{ url }] : [] };
          if (!t.name && title) t.name = title;
          redraw((n) => n + 1);
        })
      );
  }, [screen, current?.uid, marked.length]);

  async function copyList() {
    const lines = marked.map((t) => `${t.name} - ${artistsOf(t)}`);
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
    } catch {
      setError("Couldn't copy. Select the list below instead.");
    }
  }

  async function open(p) {
    setBusy(true);
    setError("");
    try {
      const meta = await api.PlaylistAPI.getMetadata(p.uri);
      if (meta?.canRemove === false) throw new Error("You can't remove songs from this playlist.");
      const contents = await api.PlaylistAPI.getContents(p.uri, { limit: 100000 });
      setPlaylist(p);
      const songs = contents.items.filter((t) => t.uid && t.uri);
      setTracks(sortTracks(counts ? songs.map((t) => PlayCounts.label(counts, t)) : songs, order));
      setDecisions(SwipeStore.load(p.uri));
      setHistory([]);
      setScreen("swipe");
    } catch (e) {
      console.error("[Playlist Swipe]", e);
      setError(e.message || "Couldn't open that playlist.");
    }
    setBusy(false);
  }

  async function importData(files) {
    if (!files.length) return;
    setBusy(true);
    setError("");
    try {
      setCounts(await PlayCounts.importFiles(files));
      setOrder("least");
    } catch (e) {
      console.error("[Playlist Swipe]", e);
      setError(e.message);
    }
    setBusy(false);
  }

  function update(next) {
    setDecisions(next);
    SwipeStore.save(playlist.uri, next);
  }

  function decide(choice) {
    if (!current || leaving.current) return;
    leaving.current = true;
    const uid = current.uid;
    setDrag({ x: choice === "keep" ? 700 : -700, y: 0, active: false, leaving: 1 });
    setTimeout(() => {
      update({ ...decisions, [uid]: choice });
      setHistory((past) => [...past, uid]);
      setDrag({ x: 0, y: 0, active: false, leaving: 0 });
      leaving.current = false;
    }, 180);
  }

  function undo() {
    if (!history.length || leaving.current) return;
    const next = { ...decisions };
    delete next[history[history.length - 1]];
    setHistory(history.slice(0, -1));
    update(next);
  }

  const play = () => current && Spicetify.Player.playUri(current.uri);

  useEffect(() => {
    if (screen === "swipe" && autoplay && current) Spicetify.Player.playUri(current.uri);
  }, [screen, autoplay, current?.uid]);

  // Keyboard controls, only while swiping.
  useEffect(() => {
    if (screen !== "swipe") return;
    function onKey(e) {
      if (e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      const action = {
        ArrowLeft: () => decide("remove"),
        ArrowRight: () => decide("keep"),
        ArrowDown: undo,
        Backspace: undo,
        p: play,
        P: play,
      }[e.key];
      if (!action) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) action();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  async function removeMarked() {
    setBusy(true);
    setError("");
    const done = [];
    try {
      for (let i = 0; i < marked.length; i += 100) {
        const batch = marked.slice(i, i + 100);
        await api.PlaylistAPI.remove(playlist.uri, batch.map((t) => ({ uri: t.uri, uid: t.uid })));
        done.push(...batch);
      }
    } catch (e) {
      console.error("[Playlist Swipe]", e);
      setError(`Spotify stopped after removing ${done.length} of ${marked.length} songs. The rest are still marked.`);
    }
    const gone = new Set(done.map((t) => t.uid));
    const next = { ...decisions };
    gone.forEach((uid) => delete next[uid]);
    update(next);
    setTracks(tracks.filter((t) => !gone.has(t.uid)));
    setHistory([]);
    if (done.length) {
      setRemoved(done);
      setRestored(false);
      setScreen("done");
    }
    setBusy(false);
  }

  async function restore() {
    setBusy(true);
    setError("");
    try {
      for (let i = 0; i < removed.length; i += 100) {
        const uris = removed.slice(i, i + 100).map((t) => t.uri);
        await api.PlaylistAPI.add(playlist.uri, uris, { after: "end" });
      }
      setRestored(true);
    } catch (e) {
      console.error("[Playlist Swipe]", e);
      setError("Couldn't put all of the songs back. Check the playlist before trying again.");
    }
    setBusy(false);
  }

  function onPointerDown(e) {
    if (leaving.current || e.button !== 0) return;
    start.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ x: 0, y: 0, active: true, leaving: 0 });
  }
  function onPointerMove(e) {
    if (!start.current) return;
    setDrag({ x: e.clientX - start.current.x, y: e.clientY - start.current.y, active: true, leaving: 0 });
  }
  function onPointerUp(e) {
    if (!start.current) return;
    const dx = e.clientX - start.current.x;
    start.current = null;
    if (Math.abs(dx) > 110) decide(dx > 0 ? "keep" : "remove");
    else setDrag({ x: 0, y: 0, active: false, leaving: 0 });
  }
  function onPointerCancel() {
    start.current = null;
    setDrag({ x: 0, y: 0, active: false, leaving: 0 });
  }

  const button = (label, onClick, kind = "", disabled = false) =>
    h("button", { type: "button", className: `ps-button ${kind}`, onClick, disabled: disabled || busy }, label);

  const backToPlaylists = () => {
    setError("");
    setScreen("pick");
  };

  let body;

  if (screen === "pick") {
    body = [
      h("h1", { key: "t" }, "Playlist Swipe"),
      h("p", { key: "s", className: "ps-sub" }, "Pick a playlist to clean out."),
      h(
        "label",
        { key: "o", className: "ps-option" },
        "Show me songs ",
        h(
          "select",
          { value: order, onChange: (e) => setOrder(e.target.value) },
          (Spicetify.manual || counts) && h("option", { value: "least" }, "least played first"),
          h("option", { value: "oldest" }, "oldest added first"),
          h("option", { value: "newest" }, "newest added first"),
          h("option", { value: "playlist" }, "in playlist order"),
          h("option", { value: "shuffle" }, "shuffled")
        )
      ),
      canImport &&
        h(
          "label",
          { key: "i", className: "ps-option" },
          counts ? "Play counts loaded. Update them: " : "Add play counts (your Spotify data zip): ",
          h("input", { type: "file", multiple: true, accept: ".zip,.json", disabled: busy, onChange: (e) => importData(e.target.files) })
        ),
      playlists === null && h("p", { key: "l" }, "Loading playlists..."),
      playlists?.length === 0 && !error && h("p", { key: "n" }, "No playlists you can edit were found."),
      h(
        "div",
        { key: "g", className: "ps-grid" },
        (playlists || []).map((p) =>
          h(
            "button",
            { type: "button", key: p.uri, className: "ps-tile", disabled: busy, onClick: () => open(p) },
            p.images?.[0]?.url ? h("img", { src: p.images[0].url, alt: "" }) : h("div", { className: "ps-noart" }, "♪"),
            h("span", null, p.name)
          )
        )
      ),
    ];
  } else if (screen === "swipe") {
    const decided = tracks.length - queue.length;
    const next = queue[1];
    const art = (t) =>
      coverOf(t)
        ? h("img", { className: "ps-art", src: coverOf(t), alt: "", draggable: false })
        : h("div", { className: "ps-art ps-noart" }, "♪");

    body = [
      h(
        "div",
        { key: "top", className: "ps-bar" },
        Spicetify.paste ? button("← Paste other songs", Spicetify.onBack) : button("← Playlists", backToPlaylists),
        h("strong", null, playlist.name),
        Spicetify.paste
          ? button("Done → back to Spotify", () => setScreen("export"), "ps-primary")
          : button(`Review removals (${marked.length})`, () => setScreen("review"), "", !marked.length)
      ),
      h("div", { key: "count", className: "ps-sub" }, `${decided} of ${tracks.length} sorted`),
      h("progress", { key: "prog", max: tracks.length || 1, value: decided }),
      current
        ? h(
            "div",
            { key: "deck", className: "ps-deck" },
            next && h("div", { key: next.uid, className: "ps-card ps-under" }, art(next)),
            h(
              "div",
              {
                key: current.uid,
                className: `ps-card ${drag.active ? "" : "ps-settle"}`,
                style: {
                  transform: `translate(${drag.x}px, ${drag.y * 0.3}px) rotate(${drag.x / 20}deg)`,
                  opacity: drag.leaving ? 0 : 1,
                },
                onPointerDown,
                onPointerMove,
                onPointerUp,
                onPointerCancel,
              },
              art(current),
              h("div", { className: "ps-stamp ps-stamp-keep", style: { opacity: Math.max(0, drag.x / 110) } }, "KEEP"),
              h("div", { className: "ps-stamp ps-stamp-remove", style: { opacity: Math.max(0, -drag.x / 110) } }, "REMOVE"),
              h("h2", null, current.name || "Loading..."),
              h("p", null, artistsOf(current)),
              h("small", null, addedText(current.addedAt)),
              current.note && h("small", { className: "ps-note" }, current.note)
            )
          )
        : h(
            "div",
            { key: "end", className: "ps-end" },
            h("h2", null, tracks.length ? "You've been through every song" : "This playlist is empty"),
            Spicetify.paste
              ? button("Send the keepers back to Spotify", () => setScreen("export"), "ps-primary")
              : marked.length
              ? button(`Review ${marked.length} to remove`, () => setScreen("review"), "ps-primary")
              : tracks.length > 0 && h("p", null, "Nothing marked for removal."),
            tracks.length > 0 &&
              button("Start over", () => {
                setHistory([]);
                update({});
              })
          ),
      h(
        "div",
        { key: "actions", className: "ps-bar ps-actions" },
        button("✕ Remove", () => decide("remove"), "ps-no", !current),
        button("↶ Undo", undo, "", !history.length),
        button("▶ Play", play, "", !current),
        button("♥ Keep", () => decide("keep"), "ps-yes", !current)
      ),
      !Spicetify.manual && h(
        "label",
        { key: "auto", className: "ps-option" },
        h("input", { type: "checkbox", checked: autoplay, onChange: (e) => setAutoplay(e.target.checked) }),
        " Play each song automatically"
      ),
      h("small", { key: "keys", className: "ps-sub" }, "← remove · → keep · ↓ undo · P play"),
    ];
  } else if (screen === "export") {
    const kept = tracks.filter((t) => decisions[t.uid] !== "remove");
    const copyKept = async () => {
      try {
        await navigator.clipboard.writeText(kept.map((t) => t.uri.replace("spotify:track:", "https://open.spotify.com/track/")).join("\n"));
        setCopied(true);
      } catch {
        setError("Couldn't copy. Allow clipboard access for this page and try again.");
      }
    };
    body = [
      h("h1", { key: "t" }, `Keeping ${kept.length} of ${tracks.length} songs`),
      queue.length > 0 && h("p", { key: "q", className: "ps-sub" }, `Includes ${queue.length} you didn't swipe.`),
      h(
        "div",
        { key: "a", className: "ps-bar" },
        button("← Keep swiping", () => {
          setCopied(false);
          setScreen("swipe");
        }),
        button(copied ? "Copied ✓" : `Copy ${kept.length} songs`, copyKept, "ps-primary", !kept.length)
      ),
      h(
        "ol",
        { key: "steps", className: "ps-steps" },
        h("li", null, "Copy the songs with the button above."),
        h("li", null, "In Spotify, create a new playlist (or open an empty one)."),
        h("li", null, "Click inside the playlist and press Ctrl+V. The songs appear in it."),
        h("li", null, "Happy with it? Delete the old playlist, or swap: open the old one, click a song, Ctrl+A, Delete, then Ctrl+V.")
      ),
    ];
  } else if (screen === "review") {
    body = [
      h("h1", { key: "t" }, `${Spicetify.manual ? "" : "Remove "}${marked.length} ${marked.length === 1 ? "song" : "songs"}${Spicetify.manual ? " to remove" : "?"}`),
      h("p", { key: "s", className: "ps-sub" }, Spicetify.manual
          ? `Open "${playlist.name}" in Spotify and remove these. This page can't change your playlists; the Playlist Swipe tab inside Spotify can.`
          : `From "${playlist.name}". Nothing has been removed yet.`),
      h(
        "div",
        { key: "a", className: "ps-bar" },
        button("← Keep swiping", () => {
          setCopied(false);
          setScreen("swipe");
        }),
        Spicetify.manual
          ? button(copied ? "Copied" : "Copy list", copyList, "ps-primary", !marked.length)
          : button(busy ? "Removing..." : `Remove ${marked.length} from playlist`, removeMarked, "ps-no", !marked.length)
      ),
      h(
        "ul",
        { key: "l", className: "ps-list" },
        marked.map((t) =>
          h(
            "li",
            { key: t.uid },
            coverOf(t) ? h("img", { src: coverOf(t), alt: "" }) : h("div", { className: "ps-noart" }, "♪"),
            h("div", null, h("strong", null, t.name), h("span", null, artistsOf(t))),
            button("Keep it", () => {
              setCopied(false);
              update({ ...decisions, [t.uid]: "keep" });
            })
          )
        )
      ),
    ];
  } else {
    body = [
      h("h1", { key: "t" }, restored ? "Songs put back" : `Removed ${removed.length} ${removed.length === 1 ? "song" : "songs"}`),
      h(
        "p",
        { key: "s", className: "ps-sub" },
        restored ? `They're at the end of "${playlist.name}".` : `"${playlist.name}" is cleaner now.`
      ),
      h(
        "div",
        { key: "a", className: "ps-bar" },
        !restored && button("Undo: put them back", restore),
        queue.length > 0 && button(`Keep swiping (${queue.length} left)`, () => setScreen("swipe")),
        button("Pick another playlist", backToPlaylists, "ps-primary")
      ),
    ];
  }

  return h("div", { className: "ps-root" }, error && h("div", { className: "ps-error", role: "alert" }, error), body);
}

function render() {
  return Spicetify.React.createElement(PlaylistSwipe);
}
