// The swipe screen (app/index.js) was written for Spicetify. This provides the
// same few functions on top of the Web API so both versions share one screen.
(() => {
  const notice = (message) => window.dispatchEvent(new CustomEvent("sw-notice", { detail: message }));

  // Songs that show up in your top tracks or recent plays get a label on their card.
  async function listeningNotes() {
    const notes = new Map();
    try {
      const [recent, ...tops] = await Promise.all([
        Spotify.api("/me/player/recently-played?limit=50"),
        ...["short_term", "medium_term", "long_term"].map((range) =>
          Spotify.api(`/me/top/tracks?limit=50&time_range=${range}`)
        ),
      ]);
      const labels = ["last 4 weeks", "last 6 months", "last year"];
      // Longest range first so the most recent one wins.
      for (let i = tops.length - 1; i >= 0; i--) {
        tops[i].items.forEach((t) => notes.set(t.uri, `🔥 In your top 50, ${labels[i]}`));
      }
      recent.items.forEach(({ track }) => notes.set(track.uri, "🎧 You played this recently"));
    } catch (error) {
      console.warn("[Playlist Swipe] listening labels unavailable", error);
    }
    return notes;
  }

  const idOf = (uri) => uri.split(":").pop();

  window.Spicetify = {
    React,
    Player: {
      async playUri(uri) {
        try {
          await Spotify.api("/me/player/play", { method: "PUT", body: { uris: [uri] } });
        } catch (error) {
          notice(
            error.reason === "NO_ACTIVE_DEVICE" || error.status === 404
              ? "Open Spotify on a device and play anything once, then try again."
              : error.status === 403
                ? "Playing songs from here needs Spotify Premium."
                : error.message
          );
        }
      },
    },
    Platform: {
      RootlistAPI: {
        async getContents() {
          const [me, playlists] = await Promise.all([Spotify.api("/me"), Spotify.all("/me/playlists?limit=50")]);
          return {
            items: playlists.filter(Boolean).map((p) => ({
              type: "playlist",
              uri: p.uri,
              name: p.name,
              images: p.images || [],
              isOwnedBySelf: p.owner?.id === me.id,
              isCollaborative: p.collaborative,
            })),
          };
        },
      },
      PlaylistAPI: {
        getMetadata: async () => ({ canRemove: true }),

        async getContents(uri) {
          const [entries, notes] = await Promise.all([
            Spotify.all(`/playlists/${idOf(uri)}/items?limit=100&additional_types=track,episode`),
            listeningNotes(),
          ]);
          // The Web API removes every copy of a song at once, so show each song once.
          const songs = new Map();
          for (const entry of entries) {
            const item = entry.item || entry.track;
            if (!item?.uri || entry.is_local || songs.has(item.uri)) continue;
            songs.set(item.uri, {
              ...item,
              uid: item.uri,
              addedAt: entry.added_at,
              note: notes.get(item.uri),
            });
          }
          return { items: [...songs.values()] };
        },

        async remove(uri, items) {
          await Spotify.api(`/playlists/${idOf(uri)}/items`, {
            method: "DELETE",
            body: { items: items.map((i) => ({ uri: i.uri })) },
          });
        },

        async add(uri, uris) {
          await Spotify.api(`/playlists/${idOf(uri)}/items`, { method: "POST", body: { uris } });
        },
      },
    },
  };
})();
