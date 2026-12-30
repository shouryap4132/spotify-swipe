// Page shell: setup, sign-in, tabs and the stats pages.
(() => {
  const h = React.createElement;
  const { useState, useEffect } = React;

  const RANGES = [
    ["short_term", "Last 4 weeks"],
    ["medium_term", "Last 6 months"],
    ["long_term", "Last year"],
  ];

  // Loads data whenever `key` changes, ignoring answers that arrive too late.
  function useLoad(load, key) {
    const [state, setState] = useState({ key: null });
    useEffect(() => {
      let current = true;
      load().then(
        (data) => current && setState({ key, data }),
        (error) => current && setState({ key, error: error.message })
      );
      return () => (current = false);
    }, [key]);
    return state.key === key ? state : {};
  }

  const picture = (images) =>
    images?.[0]?.url ? h("img", { src: images[0].url, alt: "" }) : h("div", { className: "ps-noart" }, "♪");

  const link = (item, children) =>
    h("a", { href: item.external_urls?.spotify, target: "_blank", rel: "noreferrer" }, children);

  const artistNames = (t) => t.artists.map((a) => a.name).join(", ");

  const status = ({ data, error }, empty) =>
    error
      ? h("div", { className: "ps-error", role: "alert" }, error)
      : !data
        ? h("p", { className: "ps-sub" }, "Loading...")
        : data.items.length === 0 && h("p", { className: "ps-sub" }, empty);

  function Top() {
    const [range, setRange] = useState("short_term");
    const [type, setType] = useState("tracks");
    const key = `${type}/${range}`;
    const result = useLoad(() => Spotify.api(`/me/top/${type}?limit=50&time_range=${range}`), key);

    const pill = (value, label, selected, select) =>
      h(
        "button",
        { type: "button", key: value, className: `ps-button ${selected === value ? "ps-primary" : ""}`, onClick: () => select(value) },
        label
      );

    return h(
      "section",
      { className: "sw-page" },
      h("div", { className: "ps-bar" }, pill("tracks", "Top songs", type, setType), pill("artists", "Top artists", type, setType)),
      h("div", { className: "ps-bar" }, RANGES.map(([value, label]) => pill(value, label, range, setRange))),
      status(result, "Spotify doesn't have enough listening history for this yet."),
      result.data &&
        h(
          "ol",
          { className: "sw-list" },
          result.data.items.map((item, i) =>
            h(
              "li",
              { key: item.id },
              h("b", null, i + 1),
              picture(type === "tracks" ? item.album.images : item.images),
              h(
                "div",
                null,
                link(item, item.name),
                type === "tracks" && h("span", null, artistNames(item))
              )
            )
          )
        )
    );
  }

  function Recent() {
    const result = useLoad(() => Spotify.api("/me/player/recently-played?limit=50"), "recent");
    return h(
      "section",
      { className: "sw-page" },
      h("h1", null, "Recently played"),
      status(result, "Nothing played recently."),
      result.data &&
        h(
          "ul",
          { className: "sw-list" },
          result.data.items.map(({ track, played_at }) =>
            h(
              "li",
              { key: played_at },
              picture(track.album.images),
              h("div", null, link(track, track.name), h("span", null, artistNames(track))),
              h(
                "time",
                { dateTime: played_at },
                new Date(played_at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
              )
            )
          )
        )
    );
  }

  function Setup({ onSaved }) {
    const [id, setId] = useState("");
    const valid = /^[0-9a-f]{32}$/i.test(id.trim());
    return h(
      "section",
      { className: "sw-page sw-card" },
      h("h1", null, "One-time setup"),
      h(
        "ol",
        null,
        h(
          "li",
          null,
          "Open the ",
          h("a", { href: "https://developer.spotify.com/dashboard", target: "_blank", rel: "noreferrer" }, "Spotify developer dashboard"),
          " and create an app. Spotify requires Premium for this."
        ),
        h("li", null, "Add this exact Redirect URI: ", h("code", null, Spotify.redirectUri())),
        h("li", null, "Tick Web API, save, then copy the Client ID below. You don't need the client secret.")
      ),
      h("input", { value: id, placeholder: "Client ID", "aria-label": "Client ID", spellCheck: false, onChange: (e) => setId(e.target.value) }),
      h(
        "button",
        {
          type: "button",
          className: "ps-button ps-primary",
          disabled: !valid,
          onClick: () => {
            Spotify.store.set("clientId", id.trim());
            onSaved();
          },
        },
        "Save"
      ),
      h("p", null, h("a", { href: "upload.html" }, "No Premium? Upload your Spotify data instead"))
    );
  }

  const TABS = [
    ["top", "Stats", Top],
    ["recent", "Recent", Recent],
    ["swipe", "Clean playlists", () => window.render()],
  ];

  function App({ startError }) {
    const [, redraw] = useState(0);
    const [tab, setTab] = useState("top");
    const [notice, setNotice] = useState(startError);

    useEffect(() => {
      const onNotice = (e) => setNotice(e.detail);
      const onLogout = () => redraw((n) => n + 1);
      window.addEventListener("sw-notice", onNotice);
      window.addEventListener("sw-logout", onLogout);
      return () => {
        window.removeEventListener("sw-notice", onNotice);
        window.removeEventListener("sw-logout", onLogout);
      };
    }, []);

    const alert =
      notice &&
      h(
        "div",
        { className: "ps-error sw-notice", role: "alert" },
        notice,
        " ",
        h("button", { type: "button", className: "ps-button", onClick: () => setNotice("") }, "OK")
      );

    if (!Spotify.store.get("clientId")) return h("main", null, alert, h(Setup, { onSaved: () => redraw((n) => n + 1) }));

    if (!Spotify.signedIn()) {
      return h(
        "main",
        null,
        alert,
        h(
          "section",
          { className: "sw-page sw-card" },
          h("h1", null, "Playlist Swipe"),
          h("p", { className: "ps-sub" }, "See what you listen to, then clear out what you don't."),
          h("button", { type: "button", className: "ps-button ps-primary", onClick: Spotify.login }, "Sign in with Spotify"),
          h(
            "button",
            {
              type: "button",
              className: "ps-button",
              onClick: () => {
                Spotify.store.del("clientId");
                redraw((n) => n + 1);
              },
            },
            "Change Client ID"
          )
        )
      );
    }

    const Page = TABS.find(([id]) => id === tab)[2];
    return h(
      "main",
      null,
      h(
        "nav",
        null,
        TABS.map(([id, label]) =>
          h("button", { type: "button", key: id, "aria-current": id === tab ? "page" : undefined, onClick: () => setTab(id) }, label)
        ),
        h("button", { type: "button", className: "sw-out", onClick: Spotify.logout }, "Sign out")
      ),
      alert,
      h(Page, { key: tab })
    );
  }

  (async () => {
    let startError = "";
    try {
      await Spotify.handleRedirect();
    } catch (error) {
      startError = error.message;
    }
    ReactDOM.createRoot(document.getElementById("root")).render(h(App, { startError }));
  })();
})();
