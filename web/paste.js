// Copy songs out of Spotify, swipe, paste the keepers back. No sign-in or Premium.
(() => {
  const h = React.createElement;
  const { useState, useEffect } = React;

  const TRACK = /(?:open\.spotify\.com\/(?:intl-[\w-]+\/)?track\/|spotify:track:)([A-Za-z0-9]{22})/g;
  const lookups = new Map();
  let songs = [];
  let listId = "";
  let goBack = () => {};

  // Public lookup for a song's title and cover; needs no account.
  function coverFor(uri) {
    const id = uri.split(":").pop();
    if (!lookups.has(id)) {
      lookups.set(
        id,
        fetch("https://open.spotify.com/oembed?url=" + encodeURIComponent("https://open.spotify.com/track/" + id))
          .then((r) => (r.ok ? r.json() : {}))
          .then((d) => ({ url: d.thumbnail_url || "", title: d.title || "Unknown song" }))
          .catch(() => ({ url: "", title: "Couldn't load this song's name" }))
      );
    }
    return lookups.get(id);
  }

  window.Spicetify = {
    React,
    manual: true,
    paste: true,
    coverFor,
    onBack: () => goBack(),
    Player: { playUri: (uri) => (location.href = uri) }, // opens the song in the Spotify app
    Platform: {
      RootlistAPI: {
        getContents: async () => ({
          items: [{ type: "playlist", uri: listId, name: `${songs.length} songs`, images: [], isOwnedBySelf: true }],
        }),
      },
      PlaylistAPI: {
        getMetadata: async () => ({ canRemove: true }),
        getContents: async () => ({ items: songs.map((uri) => ({ uid: uri, uri, name: "", artists: [] })) }),
      },
    },
  };

  // Same songs pasted again → same id, so swiping picks up where you left off.
  function idFor(list) {
    let hash = 0;
    for (const ch of list.join()) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
    return `paste:${list.length}:${hash}`;
  }

  function App() {
    const [ready, setReady] = useState(false);
    const [text, setText] = useState("");
    const [error, setError] = useState("");
    goBack = () => {
      setText("");
      setReady(false);
    };

    function take(pasted) {
      const found = [...new Set([...pasted.matchAll(TRACK)].map((m) => "spotify:track:" + m[1]))];
      if (!found.length) {
        setError(
          /playlist\//.test(pasted)
            ? "That's a link to the playlist, not its songs. Open the playlist in Spotify, click a song, press Ctrl+A then Ctrl+C."
            : "No songs found in that. In Spotify, click a song in the playlist, press Ctrl+A then Ctrl+C."
        );
        return;
      }
      setError("");
      songs = found;
      listId = idFor(found);
      setReady(true);
    }

    useEffect(() => {
      if (ready) return;
      const onPaste = (e) => {
        if (e.target.tagName === "TEXTAREA") return;
        e.preventDefault();
        take(e.clipboardData.getData("text"));
      };
      window.addEventListener("paste", onPaste);
      return () => window.removeEventListener("paste", onPaste);
    }, [ready]);

    if (ready) return h("main", null, h(window.PlaylistSwipeScreen, { key: listId }));

    return h(
      "main",
      null,
      h(
        "section",
        { className: "sw-page sw-card" },
        h("h1", null, "Playlist Swipe"),
        h("p", { className: "ps-sub" }, "Swipe through a playlist, keep what you love. No sign-in or Premium."),
        h(
          "ol",
          null,
          h("li", null, "In the Spotify desktop app, open a playlist."),
          h("li", null, "Click any song, then press ", h("b", null, "Ctrl+A"), " and ", h("b", null, "Ctrl+C"), "."),
          h("li", null, "Come back here and press ", h("b", null, "Ctrl+V"), ".")
        ),
        h("textarea", {
          className: "sw-paste",
          rows: 3,
          value: text,
          placeholder: "Or paste here",
          "aria-label": "Paste songs",
          onChange: (e) => setText(e.target.value),
          onPaste: (e) => {
            e.preventDefault();
            take(e.clipboardData.getData("text"));
          },
        }),
        text && h("button", { type: "button", className: "ps-button ps-primary", onClick: () => take(text) }, "Start swiping"),
        error && h("div", { className: "ps-error", role: "alert" }, error),
        h("p", { className: "ps-sub" }, h("a", { href: "upload.html" }, "Want play counts and stats? Upload your Spotify data"))
      )
    );
  }

  // app/index.js loads after this file; render once it has.
  window.addEventListener("DOMContentLoaded", () => {
    window.PlaylistSwipeScreen = PlaylistSwipe; // defined in app/index.js
    ReactDOM.createRoot(document.getElementById("root")).render(h(App));
  });
})();
